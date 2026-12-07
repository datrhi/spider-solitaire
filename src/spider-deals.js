import { RANKED_DEALS, LEGACY_DEALS, PREVIOUS_LEVELS } from './spider-deals-data.js';

export const DEAL_LEVELS = ['easy', 'medium', 'hard', 'hell'];
export const DEAL_LABELS = { easy: 'Dễ', medium: 'Vừa', hard: 'Khó', hell: 'Địa ngục', unranked: 'Tự do' };
const SUITS = [1, 2, 4];
const isSeed = seed => Number.isInteger(seed) && seed > 0 && seed <= 0x7fffffff;

const classifications = new Map(SUITS.map(suits => {
  const seeds = new Map();
  for (const level of DEAL_LEVELS) {
    for (const seed of RANKED_DEALS[suits][level]) seeds.set(seed, level);
    for (const seed of LEGACY_DEALS[suits]?.[level] ?? []) seeds.set(seed, level);
  }
  return [suits, seeds];
}));

export function rankedDealLevel(seed, suits, previousLevel) {
  if (DEAL_LEVELS.includes(previousLevel) && PREVIOUS_LEVELS[suits]?.[previousLevel]?.includes(seed)) return previousLevel;
  return classifications.get(Number(suits))?.get(seed) ?? null;
}

export function shareDealUrl(base, { seed, suits }, displayedLevel) {
  const url = new URL(base); url.search = ''; url.hash = '';
  url.searchParams.set('deal', seed); url.searchParams.set('suits', suits);
  const level = rankedDealLevel(seed, suits, displayedLevel);
  if (level) url.searchParams.set('level', level);
  return url.href;
}

function randomFraction() {
  const value = new Uint32Array(1); crypto.getRandomValues(value); return value[0] / 0x100000000;
}

export function pickRankedDeal(suits, level, { avoid = [], random = randomFraction } = {}) {
  const pool = RANKED_DEALS[suits]?.[level];
  if (!pool?.length) throw new RangeError('Unknown Spider deal difficulty');
  const excluded = new Set(avoid);
  let choices = pool.filter(seed => !excluded.has(seed));
  // After a whole pool was played, still avoid immediately repeating its last deal.
  if (!choices.length) choices = pool.filter(seed => seed !== avoid[0]);
  if (!choices.length) choices = pool;
  const value = random();
  if (!Number.isFinite(value) || value < 0 || value >= 1) throw new RangeError('Invalid random fraction');
  return choices[Math.floor(value * choices.length)];
}

export function dealPreferences(input) {
  const levels = {}, recent = {};
  for (const suits of SUITS) {
    levels[suits] = DEAL_LEVELS.includes(input?.levels?.[suits]) ? input.levels[suits] : 'medium';
    for (const level of DEAL_LEVELS) {
      const key = `${suits}:${level}`, list = input?.recent?.[key];
      recent[key] = Array.isArray(list) ? [...new Set(list.filter(isSeed))].slice(0, 12) : [];
    }
  }
  return { levels, recent };
}
