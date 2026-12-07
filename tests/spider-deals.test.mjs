import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { RANKED_DEALS } from '../src/spider-deals-data.js';
import { DEAL_LEVELS, rankedDealLevel, pickRankedDeal, dealPreferences, shareDealUrl } from '../src/spider-deals.js';
import { activeDealLevel, recoverySamples } from '../scripts/one-suit-rating.mjs';
import { verifyDeal, runtimeSource } from '../scripts/build-ranked-deals.mjs';

const catalog = JSON.parse(await readFile(new URL('../data/spider-ranked-deals.json', import.meta.url), 'utf8'));
const samples = recoverySamples(await readFile(new URL('../data/one-suit-recovery.csv', import.meta.url), 'utf8'));
const originalPools = JSON.parse(await readFile(new URL('./fixtures/ranked-deals-v1.json', import.meta.url), 'utf8'));

test('all twelve difficulty pools contain distinct, correctly classified deals', () => {
  for (const suits of [1, 2, 4]) {
    const seen = new Set();
    for (const level of DEAL_LEVELS) {
      const records = catalog.deals.filter(d => d.suits === suits && activeDealLevel(d, samples) === level);
      assert.ok(records.length > 0);
      assert.deepEqual(RANKED_DEALS[suits][level], records.map(d => d.seed));
      for (const d of records) {
        assert.ok(!seen.has(d.seed));
        seen.add(d.seed);
        assert.equal(rankedDealLevel(d.seed, suits), level);
        if (level === 'hell') {
          assert.ok(d.metrics.rate <= .05 && d.metrics.strong === 0);
          assert.ok(d.metrics.setbacks > 0 && d.audit.forks > 0);
        }
      }
    }
  }
  assert.equal(rankedDealLevel(-1,1), null);
});

test('all historical seed classifications survive replacement of active pools', async () => {
  const legacy = JSON.parse(await readFile(new URL('../data/spider-ranked-deals-v2.json',import.meta.url)));
  for (const d of legacy.deals) assert.equal(rankedDealLevel(d.seed,d.suits,d.level),d.level);
  for (const suits of [1,2,4]) for (const [level,seeds] of Object.entries(originalPools[suits]))
    for (const seed of seeds) assert.equal(rankedDealLevel(seed,suits,level),level);
  assert.equal(new URL(shareDealUrl('https://example.com/',{seed:93,suits:1})).searchParams.get('level'),'hell');
  assert.ok(!RANKED_DEALS[1].hell.includes(93));
});

test('every included deal wins by replaying its witness through the shipped WASM', async () => {
  for (const deal of catalog.deals) await verifyDeal(deal);
});

test('an incomplete witness is rejected, rather than advertised as a winning deal', async () => {
  const deal = catalog.deals[0];
  await assert.rejects(verifyDeal({ ...deal, path: deal.path.slice(0, -2), moves: deal.moves - 1 }), /does not win/);
});

test('new deals respect suit count, level, and recent history, including an exhausted pool', () => {
  for (const suits of [1, 2, 4]) for (const level of DEAL_LEVELS) {
    const pool = RANKED_DEALS[suits][level], avoid = pool.slice(0, Math.min(12, pool.length-1));
    for (const random of [() => 0, () => .999999]) {
      const seed = pickRankedDeal(suits, level, { avoid, random });
      assert.ok(pool.includes(seed)); assert.ok(!avoid.includes(seed));
    }
    if (pool.length > 1) assert.notEqual(pickRankedDeal(suits, level, { avoid: pool, random: () => 0 }), pool[0]);
  }
  assert.throws(() => pickRankedDeal(3, 'hard'), RangeError);
  assert.throws(() => pickRankedDeal(1, 'unknown'), RangeError);
  assert.throws(() => pickRankedDeal(1, 'easy', { random: () => 1 }), RangeError);
});

test('old or malformed preferences get safe defaults and independent per-suit levels', () => {
  assert.deepEqual(dealPreferences(null).levels, { 1: 'medium', 2: 'medium', 4: 'medium' });
  const preferences = dealPreferences({ levels: { 1: 'hard', 2: 'easy', 4: 'invalid' }, recent: { '1:hard': [2, 2, -1, '3', 4] } });
  assert.deepEqual(preferences.levels, { 1: 'hard', 2: 'easy', 4: 'medium' });
  assert.deepEqual(preferences.recent['1:hard'], [2, 4]);
  assert.equal(dealPreferences({ recent: { '1:easy': Array.from({ length: 40 }, (_, i) => i + 1) } }).recent['1:easy'].length, 12);
  const hell = dealPreferences({ levels: { 1: 'hell', 2: 'hard', 4: 'hell' }, recent: { '1:hell': [1, 2, 2, -1] } });
  assert.deepEqual(hell.levels, { 1: 'hell', 2: 'hard', 4: 'hell' });
  assert.deepEqual(hell.recent['1:hell'], [1, 2]);
  assert.deepEqual(dealPreferences(hell), hell);
});

test('the tiny browser catalog matches the offline proofs and contains no solver or witnesses', async () => {
  const source = await readFile(new URL('../src/spider-deals-data.js', import.meta.url), 'utf8');
  assert.equal(source, runtimeSource(catalog));
  assert.ok(Buffer.byteLength(source) < 18000);
  assert.ok(!source.includes('"path"') && !source.includes('playSpider'));
});

test('shared links derive difficulty from the exact deal and keep legacy deals unranked', () => {
  for (const suits of [1, 2, 4]) for (const level of DEAL_LEVELS) {
    const seed = RANKED_DEALS[suits][level][0];
    const url = new URL(shareDealUrl('https://example.com/?level=wrong#old', { suits, seed }));
    assert.equal(url.searchParams.get('deal'), String(seed));
    assert.equal(url.searchParams.get('suits'), String(suits));
    assert.equal(url.searchParams.get('level'), level);
    assert.equal(url.hash, '');
  }
  const legacy = new URL(shareDealUrl('https://example.com/', { suits: 2, seed: 8 }));
  assert.equal(legacy.searchParams.get('deal'), '8'); assert.equal(legacy.searchParams.has('level'), false);
});

test('a saved v1 replay of retired deal 93 keeps its board, moves and original label', async () => {
  const { createSpider, loadSpiderReplay } = await import('../src/spider-core.js');
  const game = await createSpider({ seed: 93, suits: 1 });
  game.deal();
  game.undo();
  game.deal();
  const restored = await loadSpiderReplay(JSON.stringify(game.replay()));
  assert.deepEqual(restored.state(), game.state());
  assert.equal(rankedDealLevel(restored.state().seed, restored.state().suits), 'hell');
});

test('one-suit recovery rating preserves prior shares and saved labels', () => {
  assert.equal(rankedDealLevel(36332,1),'medium');
  assert.equal(rankedDealLevel(69222,1),'hell');
  assert.equal(rankedDealLevel(36332,1,'hell'),'hell');
  assert.equal(rankedDealLevel(36332,1,'easy'),'medium');
  assert.equal(new URL(shareDealUrl('https://example.com',{seed:36332,suits:1},'hell')).searchParams.get('level'),'hell');
  for (const d of catalog.deals) assert.equal(rankedDealLevel(d.seed,d.suits,d.level),d.level);
});
