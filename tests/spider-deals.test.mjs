import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { RANKED_DEALS } from '../src/spider-deals-data.js';
import { DEAL_LEVELS, rankedDealLevel, pickRankedDeal, dealPreferences, shareDealUrl } from '../src/spider-deals.js';
import { verifyDeal, runtimeSource } from '../scripts/build-ranked-deals.mjs';

const catalog = JSON.parse(await readFile(new URL('../data/spider-ranked-deals.json', import.meta.url), 'utf8'));
const originalPools = JSON.parse(await readFile(new URL('./fixtures/ranked-deals-v1.json', import.meta.url), 'utf8'));

test('all twelve difficulty pools contain distinct, correctly classified deals', () => {
  assert.equal(catalog.perLevel, 32);
  for (const suits of [1, 2, 4]) {
    const seen = new Set(); let previousMax = -Infinity;
    for (const level of DEAL_LEVELS) {
      const records = catalog.deals.filter(deal => deal.suits === suits && deal.level === level);
      assert.equal(records.length, catalog.poolSizes[level]);
      assert.deepEqual(RANKED_DEALS[suits][level], records.map(deal => deal.seed));
      assert.ok(Math.min(...records.map(deal => deal.score)) >= previousMax, 'ratings must be ordered within each suit count');
      previousMax = Math.max(...records.map(deal => deal.score));
      for (const deal of records) {
        assert.ok(!seen.has(deal.seed), 'one seed cannot have two levels in the same suit count'); seen.add(deal.seed);
        assert.equal(rankedDealLevel(deal.seed, suits), level);
      }
    }
  }
  assert.equal(rankedDealLevel(-1, 1), null);
  assert.equal(rankedDealLevel(8, 3), null);
  assert.ok(catalog.deals.filter(deal => deal.suits === 1 && deal.level === 'hard').every(deal => !deal.greedy && deal.work >= 10000), 'hard one-suit deals require substantial backtracking beyond the baseline greedy strategy');
});

test('new Hell pools exceed Hard while preserving all historical deal classifications', () => {
  for (const suits of [1, 2, 4]) {
    for (const level of ['easy', 'medium', 'hard']) assert.deepEqual(RANKED_DEALS[suits][level], originalPools[suits][level]);
    const hardMax = Math.max(...catalog.deals.filter(deal => deal.suits === suits && deal.level === 'hard').map(deal => deal.score));
    const workFloor = suits === 4 ? 1500000 : 100000;
    const hell = catalog.deals.filter(deal => deal.suits === suits && deal.level === 'hell');
    assert.equal(hell.length, 16);
    assert.ok(hell.every(deal => !deal.greedy && deal.score > hardMax && deal.work > workFloor));
  }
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
    const pool = RANKED_DEALS[suits][level], avoid = pool.slice(0, 12);
    for (const random of [() => 0, () => .999999]) {
      const seed = pickRankedDeal(suits, level, { avoid, random });
      assert.ok(pool.includes(seed)); assert.ok(!avoid.includes(seed));
    }
    assert.notEqual(pickRankedDeal(suits, level, { avoid: pool, random: () => 0 }), pool[0]);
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
  assert.ok(source.length < 10000);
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
