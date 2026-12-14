import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SentenceChunker,
  VoiceSessionController,
  normalizeForSpeech,
} from '../../packages/voice-adapters/dist/index.js';

test('SentenceChunker splits streaming text deltas on sentence boundaries', () => {
  const chunker = new SentenceChunker();
  assert.deepEqual(chunker.push('Hello '), []);
  assert.deepEqual(chunker.push('VISION. How '), ['Hello VISION.']);
  assert.deepEqual(chunker.push('are you? Fine'), ['How are you?']);
  assert.equal(chunker.flush(), 'Fine');
  assert.equal(chunker.flush(), null);
});

test('VoiceSessionController aborts active turn and invalidates generation on barge-in interrupt', () => {
  const ctrl = new VoiceSessionController();
  const turn1 = ctrl.beginTurn();
  assert.equal(ctrl.isCurrent(turn1.generation), true);
  assert.equal(turn1.signal.aborted, false);

  ctrl.interrupt();
  assert.equal(turn1.signal.aborted, true);
  assert.equal(ctrl.isCurrent(turn1.generation), false);
  assert.equal(ctrl.getState(), 'listening');

  const turn2 = ctrl.beginTurn();
  assert.equal(ctrl.isCurrent(turn2.generation), true);
  assert.equal(turn2.signal.aborted, false);
  ctrl.completeTurn(turn2.generation);
  assert.equal(ctrl.getState(), 'idle');
});

test('normalizeForSpeech converts all five assistant names without altering ordinary words', () => {
  const input =
    'V.I.S.I.O.N. coordinates J.A.R.V.I.S., F.R.I.D.A.Y., E.D.I.T.H., and W.A.L.L-E. for computer vision on a Friday meeting.';
  const out = normalizeForSpeech(input);
  assert.equal(
    out,
    'Vision coordinates Jarvis, Friday, Edith, and Wall-ee for computer vision on a Friday meeting.'
  );
  assert.equal(normalizeForSpeech('VISION JARVIS FRIDAY EDITH WALL-E'), 'Vision Jarvis Friday Edith Wall-ee');
});
