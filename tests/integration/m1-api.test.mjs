import assert from 'node:assert/strict';
import test from 'node:test';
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

test('API starts, serves assistants, persists settings, and chats with real Ollama LLM', async () => {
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
    const healthRes = await fetch(`${baseUrl}/api/v1/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');
    assert.equal(health.llm.available, true, 'Ollama must be running for M1 integration test');

    const assistantsRes = await fetch(`${baseUrl}/api/v1/assistants`);
    assert.equal(assistantsRes.status, 200);
    const assistantsBody = await assistantsRes.json();
    assert.equal(assistantsBody.assistants.length, 5);

    const chatRes = await fetch(`${baseUrl}/api/v1/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assistantId: 'vision',
        message: 'Reply with two words: Hello VISION.',
        source: 'text',
      }),
    });
    assert.equal(chatRes.status, 200);
    const chatBody = await chatRes.json();
    assert.ok(chatBody.conversationId);
    assert.ok(chatBody.assistantMessage.content.length > 0);

    const convRes = await fetch(`${baseUrl}/api/v1/conversations/${chatBody.conversationId}`);
    assert.equal(convRes.status, 200);
    const convBody = await convRes.json();
    assert.equal(convBody.conversation.messages.length, 2);

    const patchSettings = await fetch(`${baseUrl}/api/v1/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ selectedAssistant: 'jarvis' }),
    });
    assert.equal(patchSettings.status, 200);
    const settingsBody = await patchSettings.json();
    assert.equal(settingsBody.settings.selectedAssistant, 'jarvis');
  } finally {
    await ctx.close();
  }
});
