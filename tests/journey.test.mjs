import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { newJourney, restoreJourney, journeyScore, advanceJourney, stageDifficulty, stageDeal, weekKey, recordWeekly } from '../modern/journey.js';
import { JOURNEY_DEALS } from '../modern/journey-deals.js';
import { RANKED_DEALS } from '../src/spider-deals-data.js';
import { recoverySamples } from '../scripts/one-suit-rating.mjs';

test('journey banks only earned points; next stage keeps score, new and loss reset it', () => {
  let run = newJourney();
  assert.equal(journeyScore(run, 500), 0);
  assert.equal(journeyScore(run, 399), 0);
  assert.equal(journeyScore(run, 1180), 680);
  run = advanceJourney(run, 1180);
  assert.equal(run.stage, 2);
  assert.equal(journeyScore(run, 500), 680);
  assert.equal(journeyScore(run, 499), 679);
  run = advanceJourney(run, 1100);
  assert.equal(run.stage, 3);
  assert.equal(journeyScore(run, 500), 1280);
  assert.equal(journeyScore({...run,lost:true}, 1200), 0);
  assert.throws(() => advanceJourney({...run,lost:true}, 1200));
  assert.equal(journeyScore(newJourney(), 500), 0);
  assert.deepEqual(restoreJourney(JSON.parse(JSON.stringify(run))), run);
  for (const value of [null, {}, {mode:'journey',stage:-1,bank:0}, {mode:'journey',stage:1,bank:NaN}]) assert.equal(restoreJourney(value).mode, 'free');
});

test('stage bands increase measured difficulty using only current verified one-suit deals', async () => {
  const samples = recoverySamples(await readFile(new URL('../data/one-suit-recovery.csv', import.meta.url), 'utf8'));
  const catalog = JSON.parse(await readFile(new URL('../data/spider-ranked-deals.json', import.meta.url)));
  const deals = new Map(catalog.deals.filter(d => d.suits === 1).map(d => [d.seed,d]));
  for (const [level, pool] of Object.entries(JOURNEY_DEALS)) {
    assert.deepEqual([...pool].sort((a,b)=>a-b), [...RANKED_DEALS[1][level]].sort((a,b)=>a-b));
    const pressure = seed => { const s=samples.get(seed), d=deals.get(seed); return (32-s.straight-s.rescued)*10000+d.metrics.hidden*100+d.metrics.emptyTurn; };
    for (let i=1;i<pool.length;i++) assert.ok(pressure(pool[i-1]) <= pressure(pool[i]));
  }
  for (let stage=1;stage<=100;stage++) {
    const level=stageDifficulty(stage), pool=JOURNEY_DEALS[level];
    const first=stageDeal(stage,{random:()=>0});
    assert.ok(pool.includes(first));
    const other=stageDeal(stage,{avoid:[first],random:()=>0});
    assert.notEqual(other,first);
  }
  assert.deepEqual([1,3,4,6,7,9,10,100].map(stageDifficulty), ['easy','easy','medium','medium','hard','hard','hell','hell']);
});

test('weekly best is independent by mode and resets on Monday across year boundaries', () => {
  const sunday=new Date(2027,0,3,23,59), monday=new Date(2027,0,4);
  assert.equal(weekKey(sunday),'2026-12-28');
  assert.equal(weekKey(monday),'2027-01-04');
  let record=recordWeekly(null,'journey',1500,sunday);
  record=recordWeekly(record,'free',900,sunday);
  record=recordWeekly(record,'journey',0,sunday);
  assert.equal(record.journey,1500); assert.equal(record.free,900);
  record=recordWeekly(record,'journey',0,monday);
  assert.equal(record.journey,0); assert.equal(record.free,0);
});
