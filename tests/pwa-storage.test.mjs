import { test } from 'node:test';
import assert from 'node:assert/strict';
import { migrateSave, readSave, preserveSave, SAVE_KEY, RECOVERY_KEY } from '../modern/game-storage.js';
import { consumeUpdateTransaction } from '../modern/pwa.js';
import { createSpider, loadSpiderReplay } from '../src/spider-core.js';
const memory = () => {
  const entries = new Map();
  return { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value), removeItem: key => entries.delete(key) };
};
test('legacy save migrates without losing hidden cards, stock, score or undo history', async () => {
  const game = await createSpider({ seed: 93, suits: 1 });
  for (let i = 0; i < 5; i++) {
    const move = game.hints().find(hint => hint.type === 'move');
    if (move) game.move(move.from, move.to, move.count);
  }
  game.deal(); game.undo();
  const record = migrateSave({ replay: game.replay(), elapsed: 123, level: 'hell' });
  assert.equal(record.schema, 2);
  const restored = await loadSpiderReplay(record.replay);
  assert.deepEqual(restored.state({ reveal: true }), game.state({ reveal: true }));
  assert.deepEqual(restored.replay(), game.replay());
  assert.equal(record.elapsed, 123);
  assert.equal(record.level, 'hell');
  restored.undo(); game.undo();
  assert.deepEqual(restored.state({ reveal: true }), game.state({ reveal: true }));
});
test('unsupported/corrupt save remains recoverable and failed backup propagates', () => {
  const storage = memory();
  for (const raw of ['{broken', JSON.stringify({ schema: 99, replay: {} })]) {
    storage.setItem(SAVE_KEY, raw);
    assert.throws(() => readSave(storage));
    preserveSave(storage);
    assert.equal(storage.getItem(SAVE_KEY), raw);
    assert.equal(storage.getItem(RECOVERY_KEY), raw);
  }
  assert.throws(() => preserveSave({ getItem: () => 'data', setItem() { throw Error('quota'); } }));
});
test('new game intent consumed once only after correct target build; mismatches suppress auto retry', () => {
  const storage = memory();
  const transaction = { from: 'old', build: 'new', intent: { type: 'new', suits: 2, level: 'hard' } };
  storage.setItem('spider-club-update', JSON.stringify(transaction));
  assert.deepEqual(consumeUpdateTransaction('new', storage)?.intent, transaction.intent);
  assert.equal(consumeUpdateTransaction('new', storage), null);
  storage.setItem('spider-club-update', JSON.stringify(transaction));
  assert.equal(consumeUpdateTransaction('old', storage), null);
  assert.equal(storage.getItem('spider-club-update-failed'), 'old');
});
