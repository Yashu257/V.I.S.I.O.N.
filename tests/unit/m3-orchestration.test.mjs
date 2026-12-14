import assert from 'node:assert/strict';
import test from 'node:test';
import { ConversationManager } from '../../packages/conversation/dist/index.js';
import { VisionDatabase } from '../../packages/database/dist/index.js';
import { VisionOrchestrator, planRouting } from '../../packages/orchestration/dist/index.js';

test('1. Direct greeting & self-intro routes directly to VISION', () => {
  const plan = planRouting('Hello VISION. Introduce yourself and explain your five assistants.');
  assert.equal(plan.mode, 'direct');
  assert.equal(plan.specialists.length, 0);
});

test('2. Laptop security question routes to J.A.R.V.I.S.', () => {
  const plan = planRouting('How do I protect my laptop?');
  assert.equal(plan.mode, 'single');
  assert.deepEqual(
    plan.specialists.map((s) => s.id),
    ['jarvis']
  );
});

test('3. Social communication request routes to F.R.I.D.A.Y.', () => {
  const plan = planRouting('Help me respond to this message naturally.');
  assert.equal(plan.mode, 'single');
  assert.deepEqual(
    plan.specialists.map((s) => s.id),
    ['friday']
  );
});

test('4. Game strategy request routes to E.D.I.T.H.', () => {
  const plan = planRouting('Create a strategy to win this game.');
  assert.equal(plan.mode, 'single');
  assert.deepEqual(
    plan.specialists.map((s) => s.id),
    ['edith']
  );
});

test('5. Curiosity/science question routes to W.A.L.L-E.', () => {
  const plan = planRouting('Why do birds migrate?');
  assert.equal(plan.mode, 'single');
  assert.deepEqual(
    plan.specialists.map((s) => s.id),
    ['wall-e']
  );
});

test('6. Complex AI security project routes to multi-specialist coordination', () => {
  const plan = planRouting('Help me build an AI application securely.');
  assert.equal(plan.mode, 'multi');
  const ids = plan.specialists.map((s) => s.id);
  assert.ok(ids.includes('jarvis'));
  assert.ok(ids.includes('friday'));
});

test('8. Missing/failed specialist response falls back gracefully without pretending delegation succeeded', async () => {
  const db = new VisionDatabase(':memory:');
  const conversations = new ConversationManager(db);
  let callCount = 0;

  const mockLlm = {
    providerName: 'mock',
    defaultModel: 'mock-model',
    async healthCheck() {
      return { available: true, provider: 'mock', model: 'mock-model' };
    },
    async listModels() {
      return ['mock-model'];
    },
    async chat(messages) {
      callCount += 1;
      const sys = messages[0]?.content ?? '';
      if (sys.includes('You are J.A.R.V.I.S.')) {
        throw new Error('Simulated specialist timeout');
      }
      return {
        content: 'VISION direct fallback answer.',
        model: 'mock-model',
        provider: 'mock',
        latencyMs: 5,
      };
    },
    async *chatStream(messages) {
      const res = await this.chat(messages);
      yield { delta: res.content, done: true };
      return res;
    },
  };

  try {
    const orchestrator = new VisionOrchestrator(db, mockLlm, conversations);
    const outcome = await orchestrator.orchestrate({
      message: 'How do I protect my laptop?',
    });
    assert.equal(callCount, 2); // 1 failed specialist + 1 VISION fallback
    assert.equal(outcome.delegations.length, 1);
    assert.ok(outcome.delegations[0].error);
    assert.equal(outcome.delegated, false);
    assert.deepEqual(outcome.participatingSpecialists, []);
    assert.equal(outcome.finalText, 'VISION direct fallback answer.');
  } finally {
    db.close();
  }
});
