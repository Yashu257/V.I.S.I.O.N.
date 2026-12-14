import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { WebSocket } from 'ws';
import { VisionDatabase } from '../../packages/database/dist/index.js';
import { createLlmAdapter } from '../../packages/llm-adapters/dist/index.js';
import { createVisionServer } from '../../services/api/dist/app.js';

test('E2E: WebSocket chat, assistant switching, Android pairing, and DB recovery across restart', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vision-e2e-'));
  const dbPath = path.join(tmpDir, 'vision-e2e.db');

  const config = {
    port: 0,
    host: '127.0.0.1',
    logLevel: 'error',
    databasePath: dbPath,
    llmProvider: 'ollama',
    ollamaBaseUrl: 'http://127.0.0.1:11434',
    llmModel: 'qwen2.5:0.5b',
    remoteLlmBaseUrl: '',
    remoteLlmApiKey: '',
    remoteLlmModel: '',
    voiceServiceUrl: 'http://127.0.0.1:3928',
    voiceWsUrl: 'ws://127.0.0.1:3928/ws/voice',
    allowedOrigins: ['http://localhost:5173'],
    pairingSecret: 'e2e-secret',
  };

  let conversationId = '';

  // Session 1: Connect WS, chat with FRIDAY, pair Android device, then close
  {
    const db = new VisionDatabase(dbPath);
    const llm = createLlmAdapter({
      provider: 'ollama',
      ollamaBaseUrl: config.ollamaBaseUrl,
      ollamaModel: config.llmModel,
    });
    const ctx = createVisionServer(config, { db, llm });
    await new Promise((resolve) => ctx.server.listen(0, '127.0.0.1', resolve));
    const port = ctx.server.address().port;

    try {
      // Pair Android device
      const codeRes = await fetch(`http://127.0.0.1:${port}/api/v1/pairing-code`);
      const { code } = await codeRes.json();
      const pairRes = await fetch(`http://127.0.0.1:${port}/api/v1/devices/pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceName: 'Pixel Test',
          deviceType: 'android',
          pairingCode: code,
        }),
      });
      assert.equal(pairRes.status, 201);
      const pairBody = await pairRes.json();
      assert.ok(pairBody.token);

      // WebSocket flow
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      await new Promise((resolve) => ws.once('open', resolve));

      const completed = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('WS timeout')), 30000);
        ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString());
          if (msg.type === 'connection.ready') {
            ws.send(JSON.stringify({ type: 'assistant.select', assistantId: 'friday' }));
          } else if (msg.type === 'assistant.selected') {
            ws.send(
              JSON.stringify({
                type: 'chat.send',
                requestId: 'req-1',
                assistantId: 'friday',
                message: 'Say hi in one short sentence.',
                source: 'text',
              })
            );
          } else if (msg.type === 'chat.completed') {
            clearTimeout(timer);
            resolve(msg.response);
          } else if (msg.type === 'chat.error') {
            clearTimeout(timer);
            reject(new Error(msg.error));
          }
        });
      });

      conversationId = completed.conversationId;
      assert.equal(completed.assistantId, 'friday');
      assert.ok(completed.assistantMessage.content.length > 0);
      ws.close();
    } finally {
      await ctx.close();
    }
  }

  // Session 2: Restart server with same SQLite file and verify conversation history & paired device persist
  {
    const db2 = new VisionDatabase(dbPath);
    const llm2 = createLlmAdapter({
      provider: 'ollama',
      ollamaBaseUrl: config.ollamaBaseUrl,
      ollamaModel: config.llmModel,
    });
    const ctx2 = createVisionServer(config, { db: db2, llm: llm2 });
    await new Promise((resolve) => ctx2.server.listen(0, '127.0.0.1', resolve));
    const port2 = ctx2.server.address().port;

    try {
      const convRes = await fetch(`http://127.0.0.1:${port2}/api/v1/conversations/${conversationId}`);
      assert.equal(convRes.status, 200);
      const convBody = await convRes.json();
      assert.equal(convBody.conversation.assistantId, 'friday');
      assert.equal(convBody.conversation.messages.length, 2);

      const devRes = await fetch(`http://127.0.0.1:${port2}/api/v1/devices`);
      const devBody = await devRes.json();
      assert.equal(devBody.devices.length, 1);
      assert.equal(devBody.devices[0].deviceName, 'Pixel Test');
    } finally {
      await ctx2.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
});
