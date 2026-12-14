import { z } from 'zod';

export const ASSISTANT_IDS = ['vision', 'jarvis', 'friday', 'edith', 'wall-e'] as const;
export type AssistantId = (typeof ASSISTANT_IDS)[number];

export const AssistantIdSchema = z.enum(ASSISTANT_IDS);

export type AssistantState = 'idle' | 'listening' | 'thinking' | 'speaking';

export interface VoiceConfiguration {
  voiceId: string;
  rate: number;
  pitch: number;
  volume: number;
  providerPreference?: 'piper' | 'xtts' | 'edge' | 'sapi';
}

export interface AssistantThemeColors {
  primary: string;
  secondary: string;
  glow: string;
  badgeText: string;
}

export interface AssistantModelConfig {
  preferredModel?: string;
  temperature: number;
  maxTokens: number;
}

export interface AssistantProfile {
  id: AssistantId;
  name: string;
  displayName: string;
  roleTitle: string;
  description: string;
  personality: string;
  expertise?: string[];
  routingKeywords?: string[];
  responsibilities: string[];
  capabilityBoundaries: string[];
  systemPrompt: string;
  responseStyle: string;
  voiceConfiguration: VoiceConfiguration;
  modelConfig?: AssistantModelConfig;
  colors: AssistantThemeColors;
  isActive: boolean;
  isDefault?: boolean;
}

export type MessageRole = 'system' | 'user' | 'assistant';

export interface MessageMetadata {
  model?: string;
  provider?: string;
  latencyMs?: number;
  orchestratedBy?: AssistantId;
  delegatedTo?: AssistantId[];
  respondingAssistantId?: AssistantId;
  respondingAssistantName?: string;
  delegated?: boolean;
  participatingSpecialists?: AssistantId[];
  interrupted?: boolean;
  source?: 'text' | 'voice' | 'android';
}

export interface Message {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  timestamp: string;
  metadata?: MessageMetadata;
}

export interface Conversation {
  id: string;
  assistantId: AssistantId;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface VoiceSettings {
  sttProvider: 'faster-whisper' | 'whisper' | 'web-speech';
  ttsProvider: 'piper' | 'xtts' | 'edge' | 'sapi';
  vadProvider: 'silero' | 'webrtc';
  vadThreshold: number;
  silenceDurationMs: number;
  bargeInEnabled: boolean;
  echoCancellation: boolean;
  noiseSuppression: boolean;
  inputDeviceId: string;
  outputDeviceId: string;
  muted: boolean;
}

export interface UserSettings {
  id: string;
  theme: 'light' | 'warm';
  language: string;
  selectedAssistant: AssistantId;
  startupEnabled: boolean;
  voiceSettings: VoiceSettings;
}

export type PairingStatus = 'pending' | 'paired' | 'revoked';

export interface Device {
  id: string;
  deviceName: string;
  deviceType: 'desktop' | 'android';
  pairingStatus: PairingStatus;
  tokenHash?: string;
  lastConnectedAt: string;
}

// --- API Request / Response Schemas ---

export const CreateConversationSchema = z.object({
  assistantId: AssistantIdSchema.default('vision'),
  title: z.string().min(1).max(200).optional(),
});
export type CreateConversationInput = z.infer<typeof CreateConversationSchema>;

export const ChatRequestSchema = z.object({
  assistantId: AssistantIdSchema.default('vision'),
  conversationId: z.string().min(1).optional(),
  message: z.string().min(1).max(16000),
  source: z.enum(['text', 'voice', 'android']).default('text'),
  stream: z.boolean().default(false),
});
export type ChatRequestInput = z.infer<typeof ChatRequestSchema>;

export const OrchestrateRequestSchema = z.object({
  conversationId: z.string().min(1).optional(),
  message: z.string().min(1).max(16000),
  source: z.enum(['text', 'voice', 'android']).default('text'),
  maxSpecialists: z.number().int().min(1).max(4).default(3),
  timeoutMs: z.number().int().min(2000).max(120000).default(45000),
});
export type OrchestrateRequestInput = z.infer<typeof OrchestrateRequestSchema>;

export const UpdateSettingsSchema = z.object({
  theme: z.enum(['light', 'warm']).optional(),
  language: z.string().min(2).max(16).optional(),
  selectedAssistant: AssistantIdSchema.optional(),
  startupEnabled: z.boolean().optional(),
  voiceSettings: z
    .object({
      sttProvider: z.enum(['faster-whisper', 'whisper', 'web-speech']).optional(),
      ttsProvider: z.enum(['piper', 'xtts', 'edge', 'sapi']).optional(),
      vadProvider: z.enum(['silero', 'webrtc']).optional(),
      vadThreshold: z.number().min(0.1).max(0.95).optional(),
      silenceDurationMs: z.number().int().min(200).max(3000).optional(),
      bargeInEnabled: z.boolean().optional(),
      echoCancellation: z.boolean().optional(),
      noiseSuppression: z.boolean().optional(),
      inputDeviceId: z.string().optional(),
      outputDeviceId: z.string().optional(),
      muted: z.boolean().optional(),
    })
    .optional(),
});
export type UpdateSettingsInput = z.infer<typeof UpdateSettingsSchema>;

export const PairDeviceSchema = z.object({
  deviceName: z.string().min(1).max(100),
  deviceType: z.enum(['desktop', 'android']).default('android'),
  pairingCode: z.string().min(4).max(64),
});
export type PairDeviceInput = z.infer<typeof PairDeviceSchema>;

export interface OrchestrationStepResult {
  assistantId: AssistantId;
  reason: string;
  response: string;
  latencyMs: number;
  timedOut?: boolean;
  error?: string;
}

export interface ChatResponse {
  conversationId: string;
  messageId?: string;
  assistantId: AssistantId;
  respondingAssistantId?: AssistantId;
  respondingAssistantName?: string;
  delegated?: boolean;
  participatingSpecialists?: AssistantId[];
  userMessage: Message;
  assistantMessage: Message;
  delegations?: OrchestrationStepResult[];
}

// --- WebSocket Protocol ---

export type WsClientEvent =
  | { type: 'ping' }
  | { type: 'session.start'; assistantId: AssistantId; conversationId?: string }
  | { type: 'assistant.select'; assistantId: AssistantId }
  | { type: 'chat.send'; requestId: string; assistantId: AssistantId; conversationId?: string; message: string; source?: 'text' | 'voice' | 'android' }
  | { type: 'response.cancel'; requestId?: string }
  | { type: 'voice.state'; state: AssistantState }
  | { type: 'voice.interrupt'; reason?: string }
  | { type: 'voice.audio_chunk'; sessionId: string; audioBase64: string; sampleRate: number }
  | { type: 'voice.speech_end'; sessionId: string };

export type WsServerEvent =
  | { type: 'pong'; timestamp: string }
  | { type: 'connection.ready'; assistantId: AssistantId; voiceServiceAvailable: boolean; llmAvailable: boolean }
  | { type: 'assistant.selected'; assistantId: AssistantId }
  | { type: 'assistant.state'; state: AssistantState; assistantId: AssistantId }
  | { type: 'chat.started'; requestId: string; conversationId: string; assistantId: AssistantId }
  | { type: 'chat.delegation'; requestId: string; specialists: AssistantId[] }
  | { type: 'assistant.routing'; requestId: string; mode: 'direct' | 'single' | 'multi'; specialists: AssistantId[]; summary: string }
  | { type: 'assistant.started'; requestId: string; assistantId: AssistantId; assistantName: string; summary: string }
  | { type: 'assistant.completed'; requestId: string; assistantId: AssistantId; assistantName: string; latencyMs: number; summary: string }
  | { type: 'assistant.failed'; requestId: string; assistantId: AssistantId; assistantName: string; error: string; timedOut?: boolean }
  | { type: 'orchestration.completed'; requestId: string; respondingAssistantId: AssistantId; respondingAssistantName: string; delegated: boolean; participatingSpecialists: AssistantId[] }
  | { type: 'chat.delta'; requestId: string; delta: string }
  | { type: 'chat.completed'; requestId: string; response: ChatResponse }
  | { type: 'chat.cancelled'; requestId: string }
  | { type: 'chat.error'; requestId?: string; error: string; code?: string }
  | { type: 'voice.transcript'; text: string; isFinal: boolean; confidence?: number }
  | { type: 'voice.tts_chunk'; requestId: string; audioBase64: string; mimeType: string; textChunk: string }
  | { type: 'voice.tts_end'; requestId: string }
  | { type: 'voice.interrupted'; requestId?: string };
