import test from 'node:test';
import assert from 'node:assert/strict';
import { createSpider, loadSpiderReplay } from '../src/spider-core.js';
import { playSpider } from '../src/spider-solver.js';
import { loadReplay } from '../src/shared.js';

/** Deterministic test randomness (mulberry32). */
function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rank = card => card % 13;
const suit = card => Math.floor(card / 13);

function assertInvariants(game) {
  const state = game.state({ reveal: true });
  const uids = [...state.columns.flat(), ...state.stockCards].map(card => card.uid);
  assert.equal(uids.length + 13 * state.completed.length, 104, 'card conservation');
  assert.equal(new Set(uids).size, uids.length, 'every physical card appears once');
  assert.ok(uids.every(uid => Number.isInteger(uid) && uid >= 0 && uid < 104));
  assert.equal(state.stock % 10, 0);
  assert.equal(state.dealsLeft, state.stock / 10);
  assert.equal(state.score, 500 - state.moves + 100 * state.completed.length, 'classic score');
  assert.equal(state.status, state.completed.length === 8 ? 'won' : 'playing');
  for (const column of state.columns) {
    const firstUp = column.findIndex(card => card.faceUp);
    if (column.length) {
      assert.ok(column.at(-1).faceUp, 'the top card of a column is always face up');
      assert.ok(column.slice(firstUp).every(card => card.faceUp), 'face-down cards sit under face-up cards');
    }
    // A finished king-to-ace run is always collected automatically.
    if (column.length >= 13) {
      const top = column.slice(-13);
      const complete = top.every((card, i) => card.faceUp && suit(card.card) === suit(top[0].card) && rank(card.card) === 12 - i);
      assert.ok(!complete, 'complete runs never stay on the table');
    }
  }
  // Public state hides face-down cards.
  const hidden = game.state();
  hidden.columns.flat().forEach(card => assert.equal(card.card === null, !card.faceUp));
  assert.equal(hidden.stockCards, undefined);
  return state;
}

function faceCounts(state) {
  const counts = new Map();
  for (const card of [...state.columns.flat(), ...state.stockCards]) counts.set(card.card, (counts.get(card.card) || 0) + 1);
  return counts;
}

test('the classic deal: 54 cards in ten columns, 50 in the stock, tops face up', async () => {
  const game = await createSpider({ seed: 42, suits: 4 });
  const state = assertInvariants(game);
  assert.deepEqual(state.columns.map(column => column.length), [6, 6, 6, 6, 5, 5, 5, 5, 5, 5]);
  assert.deepEqual(state.columns.map(column => column.filter(card => card.faceUp).length), Array(10).fill(1));
  assert.equal(state.stock, 50);
  assert.equal(state.dealsLeft, 5);
  assert.equal(state.score, 500);
  assert.equal(state.moves, 0);
  assert.deepEqual(state.completed, []);
  assert.equal(state.canUndo, false);
  assert.equal(state.canDeal, true);
});

test('each suit count uses the right faces: 1 suit spades, 2 suits spades and hearts, 4 suits two decks', async () => {
  for (const [suits, expected] of [
    [1, Array.from({ length: 13 }, (_, r) => [39 + r, 8])],
    [2, [...Array.from({ length: 13 }, (_, r) => [26 + r, 4]), ...Array.from({ length: 13 }, (_, r) => [39 + r, 4])]],
    [4, Array.from({ length: 52 }, (_, card) => [card, 2])],
  ]) {
    for (let seed = 0; seed < 50; seed++) {
      const game = await createSpider({ seed, suits });
      const counts = faceCounts(game.state({ reveal: true }));
      assert.deepEqual([...counts.entries()].sort((a, b) => a[0] - b[0]), expected, `suits ${suits} seed ${seed}`);
    }
  }
});

test('deals are deterministic per seed and suit count, and vary across seeds', async () => {
  const layouts = new Set();
  for (let seed = 0; seed < 300; seed++) {
    const first = (await createSpider({ seed, suits: 2 })).state({ reveal: true });
    const second = (await createSpider({ seed, suits: 2 })).state({ reveal: true });
    assert.deepEqual(first, second);
    layouts.add(JSON.stringify(first.columns));
  }
  assert.equal(layouts.size, 300);
  const max = (await createSpider({ seed: 0xffffffff, suits: 1 })).state();
  assert.equal(max.seed, 0xffffffff);
  await assert.rejects(createSpider({ seed: -1 }), RangeError);
  await assert.rejects(createSpider({ seed: 1.5 }), RangeError);
  await assert.rejects(createSpider({ suits: 3 }), RangeError);
});

test('move rules: same-suit runs only, one rank lower, empty columns take anything; undo costs a point', async () => {
  let found = 0;
  for (let seed = 1; seed < 400 && found < 50; seed++) {
    const game = await createSpider({ seed, suits: 4 });
    const state = game.state();
    for (let from = 0; from < 10; from++) {
      for (let to = 0; to < 10; to++) {
        const moving = state.columns[from].at(-1).card;
        const target = state.columns[to].at(-1).card;
        const legal = from !== to && rank(target) === rank(moving) + 1;
        assert.equal(game.canMove(from, to, 1), legal);
        assert.equal(game.canMove(from, to, 2), false, 'only one card is face up after the deal');
        assert.equal(game.canMove(from, to, 0), false);
      }
    }
    const hint = game.hints().find(option => option.type === 'move');
    if (!hint) continue;
    found++;
    const before = game.state({ reveal: true });
    assert.equal(game.move(hint.from, hint.to, hint.count), true);
    const after = game.state({ reveal: true });
    assert.equal(after.moves, 1);
    assert.equal(after.score, 499);
    assert.equal(after.columns[hint.to].length, before.columns[hint.to].length + hint.count);
    assert.deepEqual(game.lastChange().flipped, [hint.from], 'the exposed card flips');
    assert.ok(after.columns[hint.from].at(-1).faceUp);
    assert.equal(game.undo(), true);
    const undone = game.state({ reveal: true });
    assert.deepEqual(undone.columns, before.columns);
    assert.equal(undone.moves, 2);
    assert.equal(undone.score, 498);
    assert.equal(game.undo(), false);
    assert.equal(game.move('c' + hint.from, 'c' + hint.to), true, 'count defaults to the longest fitting run');
    assert.equal(game.move(hint.from, 10, 1), false);
    assert.equal(game.move('x', hint.to, 1), false);
  }
  assert.equal(found, 50);
});

test('a row can only be dealt while every column has a card', async () => {
  const game = await createSpider({ seed: 5, suits: 1 });
  for (let deal = 0; deal < 5; deal++) {
    const before = game.state();
    assert.equal(game.deal(), true);
    const after = game.state();
    assert.equal(after.stock, before.stock - 10);
    after.columns.forEach((column, index) => {
      assert.ok(column.length === before.columns[index].length + 1 || after.completed.length > before.completed.length);
      assert.ok(column.at(-1).faceUp);
    });
  }
  assert.equal(game.canDeal(), false);
  assert.equal(game.deal(), false);
  // Empty a column through the solver, then check the block.
  for (let seed = 1; seed < 200; seed++) {
    const play = await createSpider({ seed, suits: 1 });
    for (let step = 0; step < 400; step++) {
      const state = play.state();
      if (state.columns.some(column => column.length === 0) && state.stock > 0) {
        assert.equal(state.canDeal, false);
        assert.equal(play.deal(), false);
        assert.ok(play.hints().every(option => option.type === 'move'));
        return;
      }
      const option = play.hints()[0];
      if (!option) break;
      if (option.type === 'deal') play.deal(); else play.move(option.from, option.to, option.count);
    }
  }
  assert.fail('no position with an empty column was reached');
});

test('random play over 1,500 deals keeps every invariant; replays and undo round-trip', async () => {
  let steps = 0, completions = 0, flips = 0;
  for (let seed = 1; seed <= 1500; seed++) {
    const suits = [1, 2, 4][seed % 3];
    const rng = random(seed);
    const game = await createSpider({ seed, suits });
    for (let step = 0; step < 40; step++) {
      const options = game.hints();
      const roll = rng();
      let ok;
      if (roll < 0.08 && game.canUndo()) ok = game.undo();
      else if (roll < 0.15) {
        // Random raw attempt: must agree with canMove.
        const from = Math.floor(rng() * 10), to = Math.floor(rng() * 10), count = 1 + Math.floor(rng() * 4);
        const legal = game.canMove(from, to, count);
        ok = game.move(from, to, count);
        assert.equal(ok, legal);
        if (!ok) continue;
      } else if (options.length) {
        const option = options[Math.floor(rng() * Math.min(options.length, 4))];
        if (option.type === 'move') assert.equal(game.canMove(option.from, option.to, option.count), true, 'hints are legal');
        ok = option.type === 'deal' ? game.deal() : game.move(option.from, option.to, option.count);
        assert.equal(ok, true);
      } else break;
      const change = game.lastChange();
      flips += change.flipped.length;
      completions += change.completed.length;
      steps++;
      assertInvariants(game);
    }
    const replayed = await loadSpiderReplay(JSON.stringify(game.replay()));
    assert.deepEqual(replayed.state({ reveal: true }), game.state({ reveal: true }), `replay seed ${seed}`);
  }
  assert.ok(steps > 40000, `random play covered ${steps} steps`);
  assert.ok(flips > 1000);
});

test('the hint cycles through the ranked list and resets after any action', async () => {
  const game = await createSpider({ seed: 9, suits: 1 });
  const list = game.hints();
  assert.ok(list.length > 1);
  const seen = Array.from({ length: list.length + 1 }, () => game.hint());
  assert.deepEqual(seen.slice(0, list.length), list);
  assert.deepEqual(seen[list.length], list[0], 'wraps round');
  assert.equal(list.at(-1).type, 'deal', 'dealing is the last suggestion');
  game.move(list[0].from, list[0].to, list[0].count);
  assert.deepEqual(game.hint(), game.hints()[0]);
});

test('no hints does not mean no moves: 4–3–2–A can move between same-suit fives', async () => {
  const game = await createSpider({ seed: 4, suits: 1 });
  for (let step = 0; step < 46; step++) {
    const hint = game.hints()[0];
    assert.ok(hint);
    assert.ok(hint.type === 'deal' ? game.deal() : game.move(hint.from, hint.to, hint.count));
  }
  const before = game.state();
  assert.deepEqual(game.hints(), [], 'heuristic has no suggestions');
  assert.equal(game.hint(), null);
  assert.equal(before.stock, 0);
  assert.deepEqual(before.columns[2].slice(-5).map(card => rank(card.card) + 1), [5, 4, 3, 2, 1]);
  assert.equal(rank(before.columns[5].at(-1).card) + 1, 5);
  assert.equal(game.canMove(2, 5, 4), true);
  assert.equal(before.hasMoves, true, 'legal moves remain available');
  assert.equal(before.isBlocked, true, 'equivalent transfers cannot make progress');
  const saved = game.replay();
  assert.deepEqual(game.state(), before, 'cached analysis is stable');
  assert.deepEqual(game.replay(), saved, 'analysis never writes replay actions');
  assert.equal(game.hasMoves(), true);
  assert.ok(game.move(2, 5, 4));
  assert.deepEqual(game.state().columns[5].slice(-4), before.columns[2].slice(-4));
  assert.ok(game.undo());
  assert.equal(game.state().hasMoves, true);
  assert.equal(game.state().isBlocked, true);
  assert.ok(game.undo());
  assert.equal(game.state().isBlocked, false, 'undo invalidates blocked analysis');
  assert.equal(game.newGame({ seed: 42, suits: 1 }).isBlocked, false, 'new game clears cached analysis');
  assert.deepEqual((await loadSpiderReplay(game.replay())).state(), game.state());
});

test('move availability agrees with all legal moves and dealing across suit counts', async () => {
  for (const suits of [1, 2, 4]) {
    for (let seed = 1; seed <= 16; seed++) {
      const game = await createSpider({ seed, suits });
      for (let step = 0; step < 100; step++) {
        const state = game.state();
        let expected = game.canDeal();
        for (let from = 0; from < 10 && !expected; from++) {
          for (let to = 0; to < 10 && !expected; to++) {
            for (let count = 1; count <= game.movableCount(from); count++) {
              if (game.canMove(from, to, count)) { expected = true; break; }
            }
          }
        }
        assert.equal(state.hasMoves, expected, `suits ${suits}, seed ${seed}, step ${step}`);
        assert.equal(game.hasMoves(), expected);
        const hint = game.hints()[0];
        if (!hint) break;
        assert.ok(hint.type === 'deal' ? game.deal() : game.move(hint.from, hint.to, hint.count));
      }
    }
  }
});

test('replay loading rejects tampered logs and goes through shared.js', async () => {
  const game = await createSpider({ seed: 77, suits: 2 });
  const option = game.hints()[0];
  game.move(option.from, option.to, option.count);
  game.deal();
  game.undo();
  const replay = game.replay();
  assert.deepEqual(replay.actions.map(action => action.type), ['move', 'deal', 'undo']);
  const viaShared = await loadReplay(JSON.stringify(replay));
  assert.deepEqual(viaShared.state(), game.state());
  await assert.rejects(loadSpiderReplay({ ...replay, suits: 3 }), RangeError);
  await assert.rejects(loadSpiderReplay({ ...replay, game: 'freecell' }), TypeError);
  await assert.rejects(loadSpiderReplay({ ...replay, actions: [{ type: 'undo' }] }), /index 0/);
  await assert.rejects(loadSpiderReplay({ ...replay, actions: [{ type: 'move', from: 0, to: 1 }] }), /index 0/);
  await assert.rejects(loadSpiderReplay({ ...replay, actions: [{ type: 'teleport' }] }), /index 0/);
});

test('solver: a simple strategy wins most one-suit deals and its wins replay to a won game', async t => {
  let greedyWins = 0, searchWins = 0;
  const GREEDY = 300, SEARCH = 100;
  for (let seed = 1; seed <= GREEDY; seed++) {
    const game = await createSpider({ seed, suits: 1 });
    const result = playSpider(game, { strategy: 'greedy', budget: 20000 });
    greedyWins += result.won;
    if (result.won && seed <= 40) {
      const state = game.state();
      assert.equal(state.status, 'won');
      assert.deepEqual(state.columns.flat(), []);
      assert.deepEqual(state.completed, Array(8).fill(3));
      assert.equal(state.score, 500 - state.moves + 800);
      const replayed = await loadSpiderReplay(game.replay());
      assert.equal(replayed.state().status, 'won');
      assert.equal(replayed.hint(), null);
      assert.equal(replayed.hasMoves(), false);
      assert.equal(replayed.move(0, 1, 1), false);
      assert.equal(replayed.deal(), false);
    }
  }
  for (let seed = 1; seed <= SEARCH; seed++) {
    searchWins += playSpider(await createSpider({ seed, suits: 1 }), { strategy: 'search', budget: 20000 }).won;
  }
  t.diagnostic(`one-suit greedy ${greedyWins}/${GREEDY} (${(100 * greedyWins / GREEDY).toFixed(1)}%)`);
  t.diagnostic(`one-suit search ${searchWins}/${SEARCH} (${(100 * searchWins / SEARCH).toFixed(1)}%)`);
  assert.ok(greedyWins / GREEDY > 0.35);
  assert.ok(searchWins / SEARCH > 0.65);
});

test('xpc spider: new, move, deal, undo, hint, play and replay through saved state', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { Readable } = await import('node:stream');
  const { runCLI } = await import('../scripts/xpc.mjs');
  const directory = await mkdtemp(join(tmpdir(), 'stillplay-spider-'));
  const run = async args => {
    let stdout = '';
    await runCLI([...args, '--state', 'spider.json'], { cwd: directory, env: {}, stdin: Readable.from([]), stdout: { write: chunk => { stdout += chunk; } } });
    return stdout;
  };
  try {
    const first = JSON.parse(await run(['spider', 'new', '--suits', '2', '--seed', '7', '--json']));
    assert.equal(first.suits, 2);
    assert.equal(first.seed, 7);
    const hint = JSON.parse(await run(['spider', 'hint', '--json']));
    assert.equal(hint.type, 'move');
    const moved = JSON.parse(await run(['spider', 'move', `c${hint.from}`, `c${hint.to}`, '--json']));
    assert.equal(moved.moves, 1);
    assert.equal(moved.columns[hint.to].length, first.columns[hint.to].length + hint.count);
    await assert.rejects(run(['spider', 'move', 'c0', 'c0']), /not legal/);
    await assert.rejects(run(['spider', 'move', 'c0', 'c12']), /c0 to c9/);
    await assert.rejects(run(['spider', 'new', '--suits', '3']), /1, 2 or 4/);
    const dealt = JSON.parse(await run(['spider', 'deal', '--json']));
    assert.equal(dealt.stock, 40);
    const undone = JSON.parse(await run(['spider', 'undo', '--json']));
    assert.deepEqual(undone.columns, moved.columns);
    assert.match(await run(['spider', 'state']), /^Spider 2 suits · seed 7 · playing · score 497 · 3 moves/);
    const played = JSON.parse(await run(['spider', 'play', '--budget', '500', '--json']));
    assert.ok(played.moves > 3);
    const replay = JSON.parse(await run(['replay', 'export']));
    assert.equal(replay.game, 'spider');
    const loaded = await loadReplay(replay);
    assert.deepEqual(loaded.state(), played);
  } finally { await rm(directory, { recursive: true, force: true }); }
});


test('blocked search detects the reported board despite legal sideways moves', async () => {
  const { isSpiderBlocked } = await import('../src/spider-blocked.js');
  const state = rows => ({ status: 'playing', stock: 0, columns: rows.map(row => row.map(rank => ({ card: rank === null ? null : 38 + rank, faceUp: rank !== null }))) });
  const board = state([
    [null, 13], [13], [null, null, null, 3, 2, 7, 1, 5],
    [null, null, null, 2], [13], [7, 2], [11, 10, 9, 8],
    [null, 11, 10, 9], [null, 6, 5, 4], [null, null, null, 3, 10, 9, 8],
  ]);
  const original = structuredClone(board);
  assert.equal(isSpiderBlocked(board), true);
  assert.deepEqual(board, original, 'analysis leaves the live board untouched');
  assert.equal(isSpiderBlocked(board, { maxStates: 0 }), false, 'unknown is never declared blocked');
  assert.equal(isSpiderBlocked({ ...board, stock: 10 }), false, 'dealing remains progress');
  assert.equal(isSpiderBlocked({ ...board, status: 'won' }), false);
  assert.equal(isSpiderBlocked(state([[null, 5], [6]])), false, 'can expose a hidden card');
  assert.equal(isSpiderBlocked(state([[5], [6]])), false, 'can free a column');
  assert.equal(isSpiderBlocked(state([[7, 2], [3]])), false, 'can break a bad join');
  assert.equal(isSpiderBlocked(state([[13, 12, 11, 10, 9, 8, 7], [6, 5, 4, 3, 2, 1]])), false, 'can complete a run');
  assert.equal(isSpiderBlocked(state([[5, 4], [5]])), true, 'only equivalent parents remain');
});


test('December 9 screenshot is playable: uncover the ace and finish column seven', async () => {
  const { isSpiderBlocked } = await import('../src/spider-blocked.js');
  const rows = [
    [null, null, null, 13, 12, 11, 10, 9, 8, 7], [null, 13],
    [null, null, null, null, 2, 9, 8, 7], [5], [11, 1, 2],
    [9, 8, 7, 6, 5, 4, 3], [null, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2],
    [null, null, null, 8, 6, 5, 4, 2], [null, 13], [5, 4, 3, 2],
  ];
  const board = { status: 'playing', stock: 0, columns: rows.map(row => row.map(rank => ({
    card: rank === null ? null : 38 + rank, faceUp: rank !== null,
  }))) };
  assert.equal(isSpiderBlocked(board), false, 'must not end the Journey on this board');
  function move(from, to) {
    const source = board.columns[from], target = board.columns[to];
    assert.equal(target.at(-1).card % 13, source.at(-1).card % 13 + 1);
    target.push(source.pop());
  }
  move(4, 5); // 2 from column 5 onto 3 in column 6, exposing A.
  move(4, 6); // A onto 2 in column 7 completes K–A.
  assert.deepEqual(board.columns[6].slice(-13).map(card => card.card % 13 + 1),
    [13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
});


test('optional empty-column dealing stays consistent through hints, undo, replay and new games', async () => {
  const classic = await createSpider({ seed: 1, suits: 1 });
  for (let step = 0; step < 400; step++) {
    const before = classic.state();
    if (before.stock && before.columns.some(column => !column.length)) {
      assert.equal(classic.canDeal(), false);
      const legacy = classic.replay();
      delete legacy.allowEmptyDeal;
      assert.equal((await loadSpiderReplay(legacy)).state().allowEmptyDeal, false);
      const relaxed = await loadSpiderReplay({ ...legacy, allowEmptyDeal: true });
      assert.equal(relaxed.canDeal(), true);
      assert.equal(relaxed.state().isBlocked, false);
      assert.ok(relaxed.hints().some(hint => hint.type === 'deal'));
      assert.equal(relaxed.deal(), true);
      const dealt = assertInvariants(relaxed);
      assert.equal(dealt.stock, before.stock - 10);
      assert.ok(dealt.columns.every(column => column.length > 0));
      assert.deepEqual((await loadSpiderReplay(relaxed.replay())).state(), relaxed.state());
      assert.equal(relaxed.undo(), true);
      assert.deepEqual(relaxed.state().columns, before.columns);
      assert.equal(relaxed.state().stock, before.stock);
      assert.equal(relaxed.canDeal(), true);
      assert.deepEqual((await loadSpiderReplay(relaxed.replay())).state(), relaxed.state());
      relaxed.newGame({ seed: 5 });
      assert.equal(relaxed.state().allowEmptyDeal, true);
      for (let i = 0; i < 5; i++) assert.equal(relaxed.deal(), true);
      assert.equal(relaxed.deal(), false);
      relaxed.newGame({ seed: 1, allowEmptyDeal: false });
      assert.equal(relaxed.state().allowEmptyDeal, false);
      return;
    }
    const hint = classic.hints()[0];
    if (!hint) break;
    if (hint.type === 'deal') classic.deal(); else classic.move(hint.from, hint.to, hint.count);
  }
  assert.fail('expected an empty column before stock runs out');
});

test('hint never sends the cards just moved straight back while other suggestions exist', async () => {
  let checked = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const game = await createSpider({ seed, suits: 1 });
    for (let step = 0; step < 12; step++) {
      const move = game.hints().find(option => option.type === 'move');
      if (!move) break;
      game.move(move.from, move.to, move.count);
      const reverse = option => option.type === 'move' && option.from === move.to && option.to === move.from && option.count === move.count;
      const options = game.hints();
      if (!options.some(reverse) || options.length < 2) continue;
      checked++;
      for (let i = 0; i < options.length * 2; i++) assert.equal(reverse(game.hint()), false);
    }
  }
  assert.ok(checked > 0, 'some positions offer the reverse move');
});
