import { randomInt } from 'node:crypto';
import http from 'node:http';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { ConversationManager } from '@vision/conversation';
import { VisionDatabase } from '@vision/database';
import { type LlmAdapter, LlmUnavailableError, createLlmAdapter } from '@vision/llm-adapters';
import { VisionOrchestrator } from '@vision/orchestration';
import {
  type AssistantId,
  AssistantIdSchema,
  type ChatResponse,
  ChatRequestSchema,
  CreateConversationSchema,
  OrchestrateRequestSchema,
  PairDeviceSchema,
  UpdateSettingsSchema,
  type WsClientEvent,
  type WsServerEvent,
} from '@vision/shared-types';
import {
  HttpVoiceClient,
  SentenceChunker,
  VoiceServiceUnavailableError,
  VoiceSessionController,
} from '@vision/voice-adapters';
import type { ApiConfig } from './config.js';
import {
  createSimpleRateLimiter,
  generateDeviceToken,
  hashToken,
  isLocalRequest,
  isOriginAllowed,
} from './security.js';

export interface VisionServerContext {
  app: express.Express;
  server: http.Server;
  wss: WebSocketServer;
  db: VisionDatabase;
  llm: LlmAdapter;
  conversations: ConversationManager;
  getPairingCode: () => { code: string; expiresAt: string };
  close: () => Promise<void>;
}

export function createVisionServer(
  config: ApiConfig,
  overrides?: { db?: VisionDatabase; llm?: LlmAdapter }
): VisionServerContext {
  const db = overrides?.db ?? new VisionDatabase(config.databasePath);
  const llm =
    overrides?.llm ??
    createLlmAdapter({
      provider: config.llmProvider,
      ollamaBaseUrl: config.ollamaBaseUrl,
      ollamaModel: config.llmModel,
      remoteBaseUrl: config.remoteLlmBaseUrl,
      remoteApiKey: config.remoteLlmApiKey,
      remoteModel: config.remoteLlmModel,
      brainsBaseUrl: config.brainsBaseUrl,
    });

  const conversations = new ConversationManager(db);
  const orchestrator = new VisionOrchestrator(db, llm, conversations);
  const voiceClient = new HttpVoiceClient(config.voiceServiceUrl);
  const app = express();

  let activePairingCode = String(randomInt(100000, 999999));
  let pairingExpiresAt = Date.now() + 10 * 60 * 1000;

  function getPairingCode(): { code: string; expiresAt: string } {
    if (Date.now() > pairingExpiresAt) {
      activePairingCode = String(randomInt(100000, 999999));
      pairingExpiresAt = Date.now() + 10 * 60 * 1000;
    }
    return {
      code: activePairingCode,
      expiresAt: new Date(pairingExpiresAt).toISOString(),
    };
  }

  app.use(express.json({ limit: '1mb' }));
  app.use(
    cors({
      origin: (origin, callback) => {
        if (isOriginAllowed(origin, config.allowedOrigins)) {
          callback(null, true);
        } else {
          callback(new Error(`Origin ${origin} not allowed by CORS`));
        }
      },
      credentials: true,
    })
  );
  app.use(createSimpleRateLimiter(120, 60_000));

  // Device authentication middleware for non-localhost requests
  const requireLocalOrPaired = (req: Request, res: Response, next: NextFunction): void => {
    if (isLocalRequest(req)) {
      next();
      return;
    }
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'Authentication required for remote device access' });
      return;
    }
    const device = db.getDeviceByTokenHash(hashToken(token));
    if (!device) {
      res.status(403).json({ error: 'Invalid or revoked device token' });
      return;
    }
    next();
  };

  // Health endpoint (always accessible for discovery/readiness)
  app.get('/api/v1/health', async (_req, res) => {
    const llmHealth = await llm.healthCheck();
    let voiceAvailable = false;
    try {
      const voiceRes = await fetch(`${config.voiceServiceUrl}/health`, {
        signal: AbortSignal.timeout(1500),
      });
      voiceAvailable = voiceRes.ok;
    } catch {
      voiceAvailable = false;
    }

    res.json({
      status: 'ok',
      service: 'vision-api',
      version: '0.1.0',
      timestamp: new Date().toISOString(),
      llm: llmHealth,
      voice: { available: voiceAvailable, url: config.voiceServiceUrl },
    });
  });

  // Pairing endpoint (for Android companion)
  app.post('/api/v1/devices/pair', (req, res) => {
    const parsed = PairDeviceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid pairing payload', details: parsed.error.flatten() });
      return;
    }

    const current = getPairingCode();
    if (parsed.data.pairingCode !== current.code) {
      res.status(403).json({ error: 'Invalid or expired pairing code' });
      return;
    }

    const token = generateDeviceToken();
    const device = db.registerDevice(
      parsed.data.deviceName,
      parsed.data.deviceType,
      'paired',
      hashToken(token)
    );

    // Rotate pairing code after successful pair
    activePairingCode = String(randomInt(100000, 999999));
    pairingExpiresAt = Date.now() + 10 * 60 * 1000;

    res.status(201).json({
      device: {
        id: device.id,
        deviceName: device.deviceName,
        deviceType: device.deviceType,
        pairingStatus: device.pairingStatus,
        lastConnectedAt: device.lastConnectedAt,
      },
      token,
    });
  });

  app.get('/api/v1/pairing-code', (req, res) => {
    if (!isLocalRequest(req)) {
      res.status(403).json({ error: 'Pairing code can only be viewed locally on the host' });
      return;
    }
    res.json(getPairingCode());
  });

  app.use('/api/v1', requireLocalOrPaired);

  // Assistants
  app.get('/api/v1/assistants', (_req, res) => {
    res.json({ assistants: db.listAssistants() });
  });

  app.get('/api/v1/assistants/:id', (req, res) => {
    const idParsed = AssistantIdSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      res.status(400).json({ error: 'Invalid assistant ID' });
      return;
    }
    const profile = db.getAssistant(idParsed.data);
    if (!profile) {
      res.status(404).json({ error: 'Assistant not found' });
      return;
    }
    res.json({ assistant: profile });
  });

  // Conversations
  app.get('/api/v1/conversations', (req, res) => {
    const assistantParam = req.query.assistantId as string | undefined;
    let assistantId: AssistantId | undefined;
    if (assistantParam) {
      const parsed = AssistantIdSchema.safeParse(assistantParam);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid assistantId query parameter' });
        return;
      }
      assistantId = parsed.data;
    }
    res.json({ conversations: db.listConversations(assistantId) });
  });

  app.post('/api/v1/conversations', (req, res) => {
    const parsed = CreateConversationSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid request body', details: parsed.error.flatten() });
      return;
    }
    const conversation = db.createConversation(parsed.data.assistantId, parsed.data.title);
    res.status(201).json({ conversation });
  });

  app.get('/api/v1/conversations/:id', (req, res) => {
    const conversation = db.getConversation(req.params.id);
    if (!conversation) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }
    res.json({ conversation });
  });

  app.delete('/api/v1/conversations/:id', (req, res) => {
    const deleted = db.deleteConversation(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }
    res.json({ deleted: true });
  });

  // Chat endpoint
  app.post('/api/v1/chat', async (req, res) => {
    const parsed = ChatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid chat request', details: parsed.error.flatten() });
      return;
    }

    const { assistantId, conversationId, message, source } = parsed.data;
    const profile = db.getAssistant(assistantId);
    if (!profile) {
      res.status(404).json({ error: `Assistant "${assistantId}" not found` });
      return;
    }

    const conversation = conversations.ensureConversation(assistantId, conversationId);
    const userMessage = conversations.recordUserMessage(conversation.id, message, source);
    const llmMessages = conversations.buildLlmMessages(profile, conversation.id);

    try {
      const result = await llm.chat(llmMessages);
      const assistantMessage = conversations.recordAssistantMessage(conversation.id, result.content, {
        model: result.model,
        provider: result.provider,
        latencyMs: result.latencyMs,
        respondingAssistantId: assistantId,
        respondingAssistantName: profile.name,
        delegated: false,
        participatingSpecialists: [],
        source,
      });

      const payload: ChatResponse = {
        conversationId: conversation.id,
        messageId: assistantMessage.id,
        assistantId,
        respondingAssistantId: assistantId,
        respondingAssistantName: profile.name,
        delegated: false,
        participatingSpecialists: [],
        userMessage,
        assistantMessage,
      };
      res.json(payload);
    } catch (error) {
      if (error instanceof LlmUnavailableError) {
        res.status(503).json({
          error: error.message,
          setupHint: error.setupHint,
        });
        return;
      }
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Unexpected chat error',
      });
    }
  });

  // Orchestration endpoint (Milestone 3)
  app.post('/api/v1/vision/orchestrate', async (req, res) => {
    const parsed = OrchestrateRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid orchestrate request', details: parsed.error.flatten() });
      return;
    }

    const { conversationId, message, source, maxSpecialists, timeoutMs } = parsed.data;
    const conversation = conversations.ensureConversation('vision', conversationId);
    const userMessage = conversations.recordUserMessage(conversation.id, message, source);

    try {
      const outcome = await orchestrator.orchestrate({
        conversationId: conversation.id,
        message,
        source,
        maxSpecialists,
        timeoutMs: timeoutMs ?? config.orchestrationTimeoutMs,
      });

      const assistantMessage = conversations.recordAssistantMessage(conversation.id, outcome.finalText, {
        model: outcome.model,
        provider: outcome.provider,
        latencyMs: outcome.latencyMs,
        orchestratedBy: 'vision',
        delegatedTo: outcome.participatingSpecialists,
        respondingAssistantId: outcome.respondingAssistantId,
        respondingAssistantName: outcome.respondingAssistantName,
        delegated: outcome.delegated,
        participatingSpecialists: outcome.participatingSpecialists,
        source,
      });

      res.json({
        conversationId: conversation.id,
        messageId: assistantMessage.id,
        assistantId: 'vision',
        respondingAssistantId: outcome.respondingAssistantId,
        respondingAssistantName: outcome.respondingAssistantName,
        delegated: outcome.delegated,
        participatingSpecialists: outcome.participatingSpecialists,
        userMessage,
        assistantMessage,
        delegations: outcome.delegations,
      });
    } catch (error) {
      if (error instanceof LlmUnavailableError) {
        res.status(503).json({ error: error.message, setupHint: error.setupHint });
        return;
      }
      res.status(500).json({ error: error instanceof Error ? error.message : 'Orchestration failed' });
    }
  });

  // Settings
  app.get('/api/v1/settings', (_req, res) => {
    res.json({ settings: db.getSettings() });
  });

  app.patch('/api/v1/settings', (req, res) => {
    const parsed = UpdateSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid settings update', details: parsed.error.flatten() });
      return;
    }
    const updated = db.updateSettings(parsed.data);
    res.json({ settings: updated });
  });

  // Devices
  app.get('/api/v1/devices', (_req, res) => {
    res.json({ devices: db.listDevices() });
  });

  app.post('/api/v1/devices/:id/revoke', (req, res) => {
    const revoked = db.revokeDevice(req.params.id);
    if (!revoked) {
      res.status(404).json({ error: 'Device not found' });
      return;
    }
    res.json({ revoked: true });
  });

  // Voice endpoints (STT, TTS, VAD)
  app.post('/api/v1/voice/stt', express.raw({ type: 'application/octet-stream', limit: '15mb' }), async (req, res) => {
    try {
      const sampleRate = Number(req.query.sampleRate ?? 16000);
      const audioBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body ?? '');
      const result = await voiceClient.transcribe(audioBuf, sampleRate);
      res.json(result);
    } catch (error) {
      if (error instanceof VoiceServiceUnavailableError) {
        res.status(503).json({ error: error.message, setupHint: error.setupHint });
        return;
      }
      res.status(500).json({ error: error instanceof Error ? error.message : 'STT error' });
    }
  });

  app.post('/api/v1/voice/tts', async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const assistantIdParsed = AssistantIdSchema.safeParse(req.body?.assistantId ?? 'vision');
    if (!text) {
      res.status(400).json({ error: 'Missing text for TTS' });
      return;
    }
    const assistantId = assistantIdParsed.success ? assistantIdParsed.data : 'vision';
    const profile = db.getAssistant(assistantId);
    if (!profile) {
      res.status(404).json({ error: 'Assistant not found' });
      return;
    }
    try {
      const tts = await voiceClient.synthesize(text, profile.voiceConfiguration, undefined, assistantId);
      res.setHeader('Content-Type', tts.mimeType);
      res.setHeader('X-TTS-Provider', tts.provider);
      if (tts.voiceUsed) res.setHeader('X-TTS-Voice', tts.voiceUsed);
      if (tts.voiceIdUsed) res.setHeader('X-TTS-Voice-Id', tts.voiceIdUsed);
      res.setHeader('X-TTS-Fallback', tts.fallbackUsed ? 'true' : 'false');
      res.send(tts.audioBuffer);
    } catch (error) {
      if (error instanceof VoiceServiceUnavailableError) {
        res.status(503).json({ error: error.message, setupHint: error.setupHint });
        return;
      }
      res.status(500).json({ error: error instanceof Error ? error.message : 'TTS error' });
    }
  });

  app.get('/api/v1/voice/diagnostics', async (_req, res) => {
    try {
      const voiceRes = await fetch(`${config.voiceServiceUrl}/diagnostics/voice`, {
        signal: AbortSignal.timeout(2500),
      });
      if (!voiceRes.ok) {
        res.status(voiceRes.status).json({ error: `Voice diagnostics returned HTTP ${voiceRes.status}` });
        return;
      }
      res.json(await voiceRes.json());
    } catch (error) {
      res.status(503).json({
        error: error instanceof Error ? error.message : 'Voice diagnostics unavailable',
      });
    }
  });

  app.post('/api/v1/voice/vad', express.raw({ type: 'application/octet-stream', limit: '256kb' }), async (req, res) => {
    try {
      const sampleRate = Number(req.query.sampleRate ?? 16000);
      const frame = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body ?? '');
      const result = await voiceClient.detect(frame, sampleRate);
      res.json(result);
    } catch (error) {
      res.status(503).json({ error: error instanceof Error ? error.message : 'VAD unavailable' });
    }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws: WebSocket, req) => {
    const origin = req.headers.origin;
    if (!isOriginAllowed(origin, config.allowedOrigins)) {
      ws.close(1008, 'Origin not allowed');
      return;
    }

    const remoteAddr = req.socket.remoteAddress ?? '';
    const isLocal = remoteAddr === '127.0.0.1' || remoteAddr === '::1' || remoteAddr === '::ffff:127.0.0.1';
    if (!isLocal) {
      const url = new URL(req.url ?? '/ws', 'http://localhost');
      const token = url.searchParams.get('token') ?? '';
      if (!token || !db.getDeviceByTokenHash(hashToken(token))) {
        ws.close(1008, 'Unauthorized device');
        return;
      }
    }

    let currentAssistant: AssistantId = db.getSettings().selectedAssistant ?? 'vision';
    const sessionController = new VoiceSessionController();
    const activeControllers = new Map<string, AbortController>();
    const completedResponses = new Map<string, ChatResponse>();

    const send = (event: WsServerEvent): void => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(event));
      }
    };

    void (async () => {
      const [llmHealth, voiceHealth] = await Promise.all([
        llm.healthCheck(),
        voiceClient.healthCheck(),
      ]);
      send({
        type: 'connection.ready',
        assistantId: currentAssistant,
        voiceServiceAvailable: voiceHealth.available,
        llmAvailable: llmHealth.available,
      });
    })();

    ws.on('message', async (raw) => {
      let event: WsClientEvent;
      try {
        event = JSON.parse(raw.toString()) as WsClientEvent;
      } catch {
        send({ type: 'chat.error', error: 'Invalid JSON WebSocket message' });
        return;
      }

      if (event.type === 'ping') {
        send({ type: 'pong', timestamp: new Date().toISOString() });
        return;
      }

      if (event.type === 'assistant.select') {
        const parsed = AssistantIdSchema.safeParse(event.assistantId);
        if (!parsed.success) {
          send({ type: 'chat.error', error: 'Invalid assistantId' });
          return;
        }
        currentAssistant = parsed.data;
        db.updateSettings({ selectedAssistant: currentAssistant });
        send({ type: 'assistant.selected', assistantId: currentAssistant });
        return;
      }

      if (event.type === 'response.cancel' || event.type === 'voice.interrupt') {
        const targetId = 'requestId' in event ? event.requestId : undefined;
        sessionController.interrupt();
        if (targetId && activeControllers.has(targetId)) {
          activeControllers.get(targetId)?.abort();
          activeControllers.delete(targetId);
          send({ type: 'chat.cancelled', requestId: targetId });
        } else {
          for (const [id, ctrl] of activeControllers.entries()) {
            ctrl.abort();
            activeControllers.delete(id);
            send({ type: 'chat.cancelled', requestId: id });
          }
        }
        send({ type: 'voice.interrupted', requestId: targetId });
        send({ type: 'assistant.state', state: 'idle', assistantId: currentAssistant });
        return;
      }

      if (event.type === 'chat.send') {
        const parsed = ChatRequestSchema.safeParse({
          assistantId: event.assistantId ?? currentAssistant,
          conversationId: event.conversationId,
          message: event.message,
          source: event.source ?? 'text',
          stream: true,
        });
        if (!parsed.success) {
          send({ type: 'chat.error', requestId: event.requestId, error: 'Invalid chat.send payload' });
          return;
        }

        if (activeControllers.has(event.requestId)) {
          return;
        }
        const cachedResponse = completedResponses.get(event.requestId);
        if (cachedResponse) {
          send({ type: 'chat.completed', requestId: event.requestId, response: cachedResponse });
          return;
        }

        const profile = db.getAssistant(parsed.data.assistantId);
        if (!profile) {
          send({ type: 'chat.error', requestId: event.requestId, error: 'Assistant not found' });
          return;
        }

        const { generation, signal } = sessionController.beginTurn();
        const controller = new AbortController();
        signal.addEventListener('abort', () => controller.abort(), { once: true });
        activeControllers.set(event.requestId, controller);

        const conversation = conversations.ensureConversation(
          parsed.data.assistantId,
          parsed.data.conversationId
        );
        const userMessage = conversations.recordUserMessage(
          conversation.id,
          parsed.data.message,
          parsed.data.source
        );

        send({
          type: 'chat.started',
          requestId: event.requestId,
          conversationId: conversation.id,
          assistantId: parsed.data.assistantId,
        });
        send({ type: 'assistant.state', state: 'thinking', assistantId: parsed.data.assistantId });

        const shouldSpeak = parsed.data.source === 'voice' || parsed.data.source === 'android';
        const chunker = new SentenceChunker();
        const ttsQueue: Promise<void>[] = [];

        const enqueueTts = (sentence: string): void => {
          if (!shouldSpeak || !sessionController.isCurrent(generation)) return;
          const job = (async () => {
            if (!sessionController.isCurrent(generation) || controller.signal.aborted) return;
            try {
              const tts = await voiceClient.synthesize(
                sentence,
                profile.voiceConfiguration,
                controller.signal,
                parsed.data.assistantId,
                event.requestId
              );
              if (!sessionController.isCurrent(generation) || controller.signal.aborted) return;
              send({
                type: 'voice.tts_chunk',
                requestId: event.requestId,
                audioBase64: tts.audioBuffer.toString('base64'),
                mimeType: tts.mimeType,
                textChunk: sentence,
              });
            } catch {
              // If voice service is offline or aborted, text streaming still completes cleanly
            }
          })();
          ttsQueue.push(job);
        };

        try {
          if (parsed.data.assistantId === 'vision') {
            let firstDelta = true;
            const outcome = await orchestrator.orchestrate({
              conversationId: conversation.id,
              message: parsed.data.message,
              source: parsed.data.source,
              timeoutMs: config.orchestrationTimeoutMs,
              signal: controller.signal,
              onRouting: (info) => {
                send({
                  type: 'assistant.routing',
                  requestId: event.requestId,
                  mode: info.mode,
                  specialists: info.specialists,
                  summary: info.summary,
                });
              },
              onDelegation: (specialists) => {
                send({ type: 'chat.delegation', requestId: event.requestId, specialists });
              },
              onSpecialistStarted: (info) => {
                send({
                  type: 'assistant.started',
                  requestId: event.requestId,
                  assistantId: info.assistantId,
                  assistantName: info.assistantName,
                  summary: info.summary,
                });
              },
              onSpecialistCompleted: (info) => {
                send({
                  type: 'assistant.completed',
                  requestId: event.requestId,
                  assistantId: info.assistantId,
                  assistantName: info.assistantName,
                  latencyMs: info.latencyMs,
                  summary: info.summary,
                });
              },
              onSpecialistFailed: (info) => {
                send({
                  type: 'assistant.failed',
                  requestId: event.requestId,
                  assistantId: info.assistantId,
                  assistantName: info.assistantName,
                  error: info.error,
                  timedOut: info.timedOut,
                });
              },
              onDelta: (delta) => {
                if (!sessionController.isCurrent(generation)) return;
                if (firstDelta) {
                  firstDelta = false;
                  sessionController.setState('speaking');
                  send({ type: 'assistant.state', state: 'speaking', assistantId: 'vision' });
                }
                send({ type: 'chat.delta', requestId: event.requestId, delta });
                for (const sentence of chunker.push(delta)) {
                  enqueueTts(sentence);
                }
              },
            });

            if (!sessionController.isCurrent(generation)) {
              controller.abort();
            } else {
              const lastSentence = chunker.flush();
              if (lastSentence) enqueueTts(lastSentence);
              await Promise.allSettled(ttsQueue);
              if (shouldSpeak && sessionController.isCurrent(generation)) {
                send({ type: 'voice.tts_end', requestId: event.requestId });
              }

              const assistantMessage = conversations.recordAssistantMessage(
                conversation.id,
                outcome.finalText,
                {
                  model: outcome.model,
                  provider: outcome.provider,
                  latencyMs: outcome.latencyMs,
                  orchestratedBy: 'vision',
                  delegatedTo: outcome.participatingSpecialists,
                  respondingAssistantId: outcome.respondingAssistantId,
                  respondingAssistantName: outcome.respondingAssistantName,
                  delegated: outcome.delegated,
                  participatingSpecialists: outcome.participatingSpecialists,
                  source: parsed.data.source,
                }
              );

              const completedPayload: ChatResponse = {
                conversationId: conversation.id,
                messageId: assistantMessage.id,
                assistantId: 'vision',
                respondingAssistantId: outcome.respondingAssistantId,
                respondingAssistantName: outcome.respondingAssistantName,
                delegated: outcome.delegated,
                participatingSpecialists: outcome.participatingSpecialists,
                userMessage,
                assistantMessage,
                delegations: outcome.delegations,
              };
              completedResponses.set(event.requestId, completedPayload);
              if (completedResponses.size > 50) {
                const oldest = completedResponses.keys().next().value;
                if (oldest) completedResponses.delete(oldest);
              }

              send({
                type: 'orchestration.completed',
                requestId: event.requestId,
                respondingAssistantId: outcome.respondingAssistantId,
                respondingAssistantName: outcome.respondingAssistantName,
                delegated: outcome.delegated,
                participatingSpecialists: outcome.participatingSpecialists,
              });

              send({
                type: 'chat.completed',
                requestId: event.requestId,
                response: completedPayload,
              });
              sessionController.completeTurn(generation);
              send({ type: 'assistant.state', state: 'idle', assistantId: 'vision' });
            }
          } else {
            const llmMessages = conversations.buildLlmMessages(profile, conversation.id);
            const stream = llm.chatStream(llmMessages, { signal: controller.signal });
            let fullText = '';
            let firstChunk = true;

            while (true) {
              const { value, done } = await stream.next();
              if (!sessionController.isCurrent(generation)) {
                controller.abort();
                break;
              }
              if (done) {
                const finalResult = value;
                const lastSentence = chunker.flush();
                if (lastSentence) enqueueTts(lastSentence);
                await Promise.allSettled(ttsQueue);
                if (shouldSpeak && sessionController.isCurrent(generation)) {
                  send({ type: 'voice.tts_end', requestId: event.requestId });
                }

                const assistantMessage = conversations.recordAssistantMessage(
                  conversation.id,
                  finalResult.content || fullText.trim(),
                  {
                    model: finalResult.model,
                    provider: finalResult.provider,
                    latencyMs: finalResult.latencyMs,
                    respondingAssistantId: parsed.data.assistantId,
                    respondingAssistantName: profile.name,
                    delegated: false,
                    participatingSpecialists: [],
                    source: parsed.data.source,
                  }
                );

                const completedPayload: ChatResponse = {
                  conversationId: conversation.id,
                  messageId: assistantMessage.id,
                  assistantId: parsed.data.assistantId,
                  respondingAssistantId: parsed.data.assistantId,
                  respondingAssistantName: profile.name,
                  delegated: false,
                  participatingSpecialists: [],
                  userMessage,
                  assistantMessage,
                };
                completedResponses.set(event.requestId, completedPayload);
                if (completedResponses.size > 50) {
                  const oldest = completedResponses.keys().next().value;
                  if (oldest) completedResponses.delete(oldest);
                }

                send({
                  type: 'chat.completed',
                  requestId: event.requestId,
                  response: completedPayload,
                });
                sessionController.completeTurn(generation);
                send({ type: 'assistant.state', state: 'idle', assistantId: parsed.data.assistantId });
                break;
              }

              if (firstChunk) {
                firstChunk = false;
                sessionController.setState('speaking');
                send({ type: 'assistant.state', state: 'speaking', assistantId: parsed.data.assistantId });
              }
              if (value.delta) {
                fullText += value.delta;
                send({ type: 'chat.delta', requestId: event.requestId, delta: value.delta });
                for (const sentence of chunker.push(value.delta)) {
                  enqueueTts(sentence);
                }
              }
            }
          }
        } catch (error) {
          if (error instanceof Error && error.name === 'AbortError') {
            send({ type: 'chat.cancelled', requestId: event.requestId });
          } else {
            send({
              type: 'chat.error',
              requestId: event.requestId,
              error: error instanceof Error ? error.message : 'Streaming failed',
            });
          }
          send({ type: 'assistant.state', state: 'idle', assistantId: parsed.data.assistantId });
        } finally {
          activeControllers.delete(event.requestId);
        }
      }
    });

    ws.on('close', () => {
      for (const ctrl of activeControllers.values()) {
        ctrl.abort();
      }
      activeControllers.clear();
    });
  });

  return {
    app,
    server,
    wss,
    db,
    llm,
    conversations,
    getPairingCode,
    close: async () => {
      await new Promise<void>((resolve) => {
        wss.close(() => {
          server.close(() => {
            db.close();
            resolve();
          });
        });
      });
    },
  };
}
