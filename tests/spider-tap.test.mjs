import test from 'node:test';
import assert from 'node:assert/strict';
import { createSpider, loadSpiderReplay } from '../src/spider-core.js';
import { firstTapTarget } from '../src/spider-tap.js';

test('a tapped two joins the first available three, scanning left to right', async () => {
  const game = await createSpider({ seed: 8, suits: 2 });
  const initial = game.state();
  const moving = initial.columns[2].at(-1);
  assert.equal(moving.card % 13, 1);
  assert.ok(game.canMove(2, 1, 1) && game.canMove(2, 5, 1));
  const target = firstTapTarget(game, 2, 1);
  assert.equal(target, 1);
  assert.ok(game.move(2, target, 1));
  assert.equal(game.state().columns[1].at(-1).uid, moving.uid);
});

test('leftmost destination takes precedence over a later card of the same suit', async () => {
  const game = await createSpider({ seed: 3, suits: 2 });
  const { columns } = game.state();
  const suit = card => Math.floor(card / 13);
  assert.notEqual(suit(columns[5].at(-1).card), suit(columns[6].at(-1).card));
  assert.equal(suit(columns[5].at(-1).card), suit(columns[9].at(-1).card));
  assert.ok(game.canMove(5, 6, 1) && game.canMove(5, 9, 1));
  assert.equal(firstTapTarget(game, 5, 1), 6);
});

test('a blocked tap does not move cards or change the score', async () => {
  const game = await createSpider({ seed: 1, suits: 2 });
  const initial = game.state();
  assert.equal(firstTapTarget(game, 2, 1), null);
  assert.deepEqual(game.state(), initial);
});

test('tapping a movable run keeps it together; invalid run counts are refused', async () => {
  const game = await createSpider({ seed: 1, suits: 1 });
  assert.ok(game.move(0, 1, 1));
  const run = game.state().columns[1].slice(-2).map(card => card.uid);
  assert.equal(firstTapTarget(game, 1, 2), 0);
  assert.ok(game.move(1, 0, 2));
  assert.deepEqual(game.state().columns[0].slice(-2).map(card => card.uid), run);
  assert.equal(firstTapTarget(game, 0, 104), null);
});

test('taps leave empty columns for manual dragging, including for kings', async () => {
  const actions = [
    [6, 4, 1], [8, 4, 1], [8, 1, 1], [4, 8, 3], [8, 7, 4],
    [8, 6, 1], [4, 9, 1], [7, 4, 5], [4, 6, 6], [4, 8, 1],
    [5, 8, 1], [6, 5, 8], [5, 1, 9], [1, 4, 11], [4, 1, 12],
  ].map(([from, to, count]) => ({ type: 'move', from, to, count }));
  const game = await loadSpiderReplay({ version: 1, game: 'spider', seed: 1, suits: 1, actions });
  const { columns } = game.state();
  assert.equal(columns[4].length, 0);
  let blocked = 0;
  for (let from = 0; from < columns.length; from++) {
    if (!columns[from].length) continue;
    const count = game.movableCount(from);
    assert.ok(game.canMove(from, 4, count));
    const target = firstTapTarget(game, from, count);
    assert.notEqual(target, 4);
    if (target === null) blocked++;
  }
  assert.ok(blocked > 0, 'even with an empty column, some taps have no matching rank');
});
