import assert from 'node:assert/strict';
import test from 'node:test';
import { getAllDefaultProfiles, getDefaultProfile } from '../../packages/assistant-profiles/dist/index.js';
import { ConversationManager } from '../../packages/conversation/dist/index.js';
import { VisionDatabase } from '../../packages/database/dist/index.js';
import { ChatRequestSchema, ASSISTANT_IDS } from '../../packages/shared-types/dist/index.js';

test('Assistant profiles load all five distinct assistants with VISION default', () => {
  const profiles = getAllDefaultProfiles();
  assert.equal(profiles.length, 5);
  assert.deepEqual(
    profiles.map((p) => p.id),
    ['vision', 'jarvis', 'friday', 'edith', 'wall-e']
  );

  const vision = getDefaultProfile('vision');
  assert.equal(vision.isDefault, true);
  assert.ok(vision.systemPrompt.includes('V.I.S.I.O.N.'));

  const jarvis = getDefaultProfile('jarvis');
  assert.ok(jarvis.systemPrompt.includes('Security'));
});

test('SQLite database initializes, seeds profiles, and persists conversations/messages', () => {
  const db = new VisionDatabase(':memory:');
  try {
    const assistants = db.listAssistants();
    assert.equal(assistants.length, 5);

    const settings = db.getSettings();
    assert.equal(settings.selectedAssistant, 'vision');

    const conv = db.createConversation('jarvis', 'Security Check');
    assert.equal(conv.assistantId, 'jarvis');

    const manager = new ConversationManager(db);
    manager.recordUserMessage(conv.id, 'Explain TLS 1.3 briefly.');
    manager.recordAssistantMessage(conv.id, 'TLS 1.3 encrypts transport traffic with forward secrecy.');

    const loaded = db.getConversation(conv.id);
    assert.ok(loaded);
    assert.equal(loaded.messages.length, 2);
    assert.equal(loaded.messages[0].role, 'user');
    assert.equal(loaded.messages[1].role, 'assistant');

    const llmMessages = manager.buildLlmMessages(getDefaultProfile('jarvis'), conv.id);
    assert.equal(llmMessages[0].role, 'system');
    assert.equal(llmMessages.length, 3);
  } finally {
    db.close();
  }
});

test('ChatRequestSchema validates assistant IDs and rejects empty messages', () => {
  const ok = ChatRequestSchema.safeParse({
    assistantId: 'friday',
    message: 'Hello FRIDAY!',
  });
  assert.equal(ok.success, true);

  const badAssistant = ChatRequestSchema.safeParse({
    assistantId: 'ultron',
    message: 'Hello',
  });
  assert.equal(badAssistant.success, false);

  const emptyMsg = ChatRequestSchema.safeParse({
    assistantId: 'vision',
    message: '',
  });
  assert.equal(emptyMsg.success, false);
  assert.equal(ASSISTANT_IDS.length, 5);
});
