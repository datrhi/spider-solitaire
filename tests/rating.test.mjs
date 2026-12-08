import { RANKED_DEALS } from '../src/spider-deals-data.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('hidden-card permutations, stock order and seed cannot influence any policy', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'spider-policy-'));
  try {
    const exe = join(tmp, 'test-policy');
    execFileSync('cc', ['-O2', '-fno-builtin', 'scripts/rating/test_policy.c', 'scripts/rating/policy.c', '-o', exe]);
    execFileSync(exe);
    // Compile the policy alone. Its only external dependencies must be pure
    // memory primitives. This also catches an accidental call into the core.
    const object = join(tmp, 'policy.o');
    execFileSync('cc', ['-O2', '-c', 'scripts/rating/policy.c', '-o', object]);
    const symbols = execFileSync('nm', ['-u', object], {encoding:'utf8'});
    for (const line of symbols.trim().split('\n').filter(Boolean))
      assert.match(line, /\b_?(memcpy|memset|memmove|__stack_chk_fail)$/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('partial batches resume and independent reruns produce identical measurements', () => {
  execFileSync('python3', ['scripts/rating/test_resume.py']);
});

test('fresh policy attempts distinguish adjacent active pools within each suit count', () => {
  const results = JSON.parse(readFileSync('data/rating-validation.json','utf8'));
  const counts = new Map(results.active.map(row => [row[0] + '/' + row[2], row]));
  for (const suits of [1,2,4]) {
    let previous;
    for (const level of ['easy','medium','hard','hell']) {
      const seeds = RANKED_DEALS[suits][level];
      const rows = seeds.map(seed => counts.get(suits + '/' + seed));
      assert.deepEqual(rows.map(r=>r[2]),seeds);
      const rates = rows.map(r => r[3].reduce((a,b)=>a+b,0)/(suits===4 ? 256 : 64));
      assert.ok(rates.length >= 2);
      const mean = rates.reduce((a,b)=>a+b,0)/rates.length;
      const variance = rates.reduce((a,b)=>a+(b-mean)**2,0)/Math.max(1,rates.length-1);
      if (previous) {
        assert.ok(previous.mean - mean > 1.96*Math.sqrt(previous.variance/previous.n + variance/rates.length),
          `Fresh seed-level mean win rates must separate ${suits}/${level}`);
      }
      previous = {mean,variance,n:rates.length};
    }
  }
});

test('catalog lookup and recent-aware selection stay inside a small runtime budget', async () => {
  const {pickRankedDeal, rankedDealLevel} = await import('../src/spider-deals.js');
  const {gzipSync} = await import('node:zlib');
  assert.ok(gzipSync(readFileSync('src/spider-deals-data.js')).length < 9 * 1024);
  const options = {avoid:[1,2,3,4],random:()=>.35};
  const start = performance.now();
  for (let i=0;i<10000;i++) assert.equal(rankedDealLevel(pickRankedDeal(1,'hell',options),1),'hell');
  assert.ok(performance.now()-start < 1500);
});

test('freshly compiled policies reproduce archived benchmark counts for seed 93 and active deals', () => {
  const results = JSON.parse(readFileSync('data/rating-validation.json','utf8'));
  const tmp = mkdtempSync(join(tmpdir(),'spider-reproduce-'));
  try {
    const exe = join(tmp,'play');
    execFileSync('cc',['-O3','-fno-builtin','scripts/rating/play.c','scripts/rating/policy.c','-o',exe]);
    const cases = [results.legacy.find(([s,,seed]) => s===1 && seed===93),
      results.active.find(([s,l]) => s===1 && l==='hell'),
      results.active.find(([s,l]) => s===4 && l==='hard')];
    for (const [suits,,seed,recorded] of cases) {
      const [first,last] = results.variants[suits];
      const args = [suits,seed,1,last-first+1,first].map(String);
      const {trials} = JSON.parse(execFileSync(exe,args,{encoding:'utf8'}));
      const wins = Array(8).fill(0);
      for (const [bot,,intervention,won] of trials) if (!intervention) wins[bot] += won;
      assert.deepEqual(wins,recorded);
    }
  } finally {
    rmSync(tmp,{recursive:true,force:true});
  }
});

test('blind recovery trials reproduce both calibration examples', () => {
  const temp = mkdtempSync(join(tmpdir(), 'spider-rewind-'));
  try {
    const exe = join(temp, 'recovery');
    execFileSync('cc', ['-O3','-fno-builtin','scripts/rating/recovery.c','scripts/rating/policy.c','-o',exe]);
    const seeds = '36332\n69222\n';
    for (const offset of [0,512]) {
      const actual = execFileSync(exe,[String(offset)],{input:seeds,encoding:'utf8'}).trim();
      assert.equal(actual, offset === 0 ? '36332,1,1\n69222,0,0' : '36332,0,0\n69222,0,0');
    }
  } finally {
    rmSync(temp, {recursive:true,force:true});
  }
});
