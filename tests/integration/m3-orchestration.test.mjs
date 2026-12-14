import assert from 'node:assert/strict';
import test from 'node:test';
import { WebSocket } from 'ws';
import { VisionDatabase } from '../../packages/database/dist/index.js';
import { createLlmAdapter } from '../../packages/llm-adapters/dist/index.js';
import { createVisionServer } from '../../services/api/dist/app.js';

const testConfig = {
  port: 0,
  host: '127.0.0.1',
  logLevel: 'error',
  databasePath: ':memory:',
  llmProvider: 'ollama',
  ollamaBaseUrl: 'http://127.0.0.1:11434',
  llmModel: 'qwen2.5:0.5b',
  remoteLlmBaseUrl: '',
  remoteLlmApiKey: '',
  remoteLlmModel: '',
  voiceServiceUrl: 'http://127.0.0.1:3928',
  voiceWsUrl: 'ws://127.0.0.1:3928/ws/voice',
  allowedOrigins: ['http://localhost:5173'],
  pairingSecret: 'test-secret',
};

test('VISION orchestrates single and multi-specialist queries with real Ollama and metadata', async () => {
  const db = new VisionDatabase(':memory:');
  const llm = createLlmAdapter({
    provider: 'ollama',
    ollamaBaseUrl: testConfig.ollamaBaseUrl,
    ollamaModel: testConfig.llmModel,
  });
  const ctx = createVisionServer(testConfig, { db, llm });

  await new Promise((resolve) => ctx.server.listen(0, '127.0.0.1', resolve));
  const address = ctx.server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. Direct VISION self-introduction
    const introRes = await fetch(`${baseUrl}/api/v1/vision/orchestrate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Hello VISION. Introduce yourself and explain your five assistants.',
        source: 'text',
      }),
    });
    assert.equal(introRes.status, 200);
    const introBody = await introRes.json();
    assert.equal(introBody.respondingAssistantId, 'vision');
    assert.equal(introBody.delegated, false);
    assert.ok(introBody.assistantMessage.content.length > 0);

    // 2. Multi-specialist AI security coordination
    const multiRes = await fetch(`${baseUrl}/api/v1/vision/orchestrate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Help me build an AI application securely.',
        source: 'text',
        maxSpecialists: 2,
        timeoutMs: 60000,
      }),
    });
    assert.equal(multiRes.status, 200);
    const multiBody = await multiRes.json();
    assert.equal(multiBody.respondingAssistantId, 'vision');
    assert.equal(multiBody.delegated, true);
    assert.ok(multiBody.participatingSpecialists.includes('jarvis'));
    assert.ok(multiBody.participatingSpecialists.includes('friday'));
    assert.equal(multiBody.delegations.length, 2);
  } finally {
    await ctx.close();
  }
});

test('7. Duplicate WebSocket requestId submission produces only one user and one assistant message', async () => {
  const db = new VisionDatabase(':memory:');
  const llm = createLlmAdapter({
    provider: 'ollama',
    ollamaBaseUrl: testConfig.ollamaBaseUrl,
    ollamaModel: testConfig.llmModel,
  });
  const ctx = createVisionServer(testConfig, { db, llm });

  await new Promise((resolve) => ctx.server.listen(0, '127.0.0.1', resolve));
  const port = ctx.server.address().port;

  try {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
      headers: { Origin: 'file://' },
    });
    await new Promise((resolve) => ws.once('open', resolve));

    const completed = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WS timeout')), 30000);
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'connection.ready') {
          const payload = JSON.stringify({
            type: 'chat.send',
            requestId: 'dup-req-1',
            assistantId: 'jarvis',
            message: 'How do I protect my laptop?',
            source: 'text',
          });
          // Send exact same requestId twice immediately
          ws.send(payload);
          ws.send(payload);
        } else if (msg.type === 'chat.completed') {
          clearTimeout(timer);
          resolve(msg.response);
        } else if (msg.type === 'chat.error') {
          clearTimeout(timer);
          reject(new Error(msg.error));
        }
      });
    });

    const conv = db.getConversation(completed.conversationId);
    assert.ok(conv);
    assert.equal(conv.messages.length, 2, 'Should contain exactly 1 user and 1 assistant message');
    assert.equal(conv.messages[0].role, 'user');
    assert.equal(conv.messages[1].role, 'assistant');
    assert.equal(completed.respondingAssistantId, 'jarvis');
    ws.close();
  } finally {
    await ctx.close();
  }
});
