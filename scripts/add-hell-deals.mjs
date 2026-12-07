// Extend the catalog without changing any existing shared/saved deal's level.
// Input: JSONL wins from rank-spider-deals.c with a larger search budget.
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { difficultyScore, runtimeSource, verifyDeal } from './build-ranked-deals.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const destination = join(root, 'data/spider-ranked-deals.json');
const files = process.argv.slice(2);
if (!files.length) throw new Error('Pass native search JSONL files; this command extends the existing catalog.');
const catalog = JSON.parse(await readFile(destination, 'utf8'));
if (catalog.deals.some(deal => deal.level === 'hell')) throw new Error('Hell deals are already published in this catalog. Run npm run verify:deals to preserve their classifications.');
const perSuit = 16, workFloor = { 1: 100000, 2: 100000, 4: 1500000 };
const unique = new Map();
for (const file of files) {
  const contents = await readFile(file, 'utf8'), lines = contents.split('\n');
  if (!contents.endsWith('\n')) lines.pop();
  for (const line of lines.filter(Boolean)) {
    const deal = JSON.parse(line), key = `${deal.suits}:${deal.seed}`;
    if (!unique.has(key) || deal.work < unique.get(key).work) unique.set(key, deal);
  }
}
const original = catalog.deals.filter(deal => deal.level !== 'hell');
const additions = [], ratingFloor = {}, populations = {};
for (const suits of [1, 2, 4]) {
  const preserved = original.filter(deal => deal.suits === suits);
  const used = new Set(preserved.map(deal => deal.seed));
  ratingFloor[suits] = Math.max(...preserved.filter(deal => deal.level === 'hard').map(deal => deal.score));
  const candidates = [...unique.values()].filter(deal => deal.suits === suits && !used.has(deal.seed) && !deal.greedy && deal.work > workFloor[suits])
    .map(deal => ({ ...deal, score: difficultyScore(deal) }))
    .filter(deal => deal.score > ratingFloor[suits])
    .sort((a, b) => a.score - b.score || a.seed - b.seed);
  populations[suits] = candidates.length;
  if (candidates.length < perSuit) throw new Error(`Need ${perSuit} qualified Hell deals for ${suits} suits; have ${candidates.length}`);
  for (let n = 0; n < perSuit; n++) {
    const deal = { ...candidates[Math.floor((n + .5) * candidates.length / perSuit)], level: 'hell' };
    await verifyDeal(deal);
    additions.push(deal);
  }
}
// Verify before writing either file, including the unchanged historical pools.
for (const deal of original) await verifyDeal(deal);
const extended = {
  ...catalog, version: 2,
  poolSizes: { easy: 32, medium: 32, hard: 32, hell: perSuit },
  hellSelection: { ratingFloor, workFloor, populations },
  deals: [...original, ...additions]
};
await writeFile(destination, JSON.stringify(extended, null, 2) + '\n');
await writeFile(join(root, 'src/spider-deals-data.js'), runtimeSource(extended));
console.log(JSON.stringify({ verified: extended.deals.length, hellSelection: extended.hellSelection }, null, 2));
