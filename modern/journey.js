import { JOURNEY_DEALS } from './journey-deals.js';

export function newJourney() { return { mode: 'journey', stage: 1, bank: 0, lost: false }; }
export function restoreJourney(value) {
  if (value?.mode !== 'journey' || !Number.isSafeInteger(value.stage) || value.stage < 1
    || !Number.isFinite(value.bank) || value.bank < 0) return { mode: 'free', stage: 1, bank: 0, lost: false };
  return { mode: 'journey', stage: value.stage, bank: value.bank, lost: value.lost === true };
}
export function journeyScore(run, score) { return run.lost ? 0 : Math.max(0, run.bank + score - 500); }
export function advanceJourney(run, score) {
  if (run.lost) throw new Error('A lost journey must restart');
  return { ...run, stage: run.stage + 1, bank: journeyScore(run, score) };
}
// Three stages per difficulty; later stages stay in the hardest verified pool.
// Stay with one suit: progression changes the deal, never the rules.
export function stageDifficulty(stage) { return ['easy', 'medium', 'hard', 'hell'][Math.min(3, Math.floor((stage - 1) / 3))]; }
export function stageDeal(stage, { avoid = [], random = Math.random } = {}) {
  const level = stageDifficulty(stage), ranked = JOURNEY_DEALS[level];
  const band = level === 'hell' ? Math.min(5, stage - 10) : (stage - 1) % 3;
  const bands = level === 'hell' ? 6 : 3;
  const pool = ranked.slice(Math.floor(band * ranked.length / bands), Math.floor((band + 1) * ranked.length / bands));
  let choices = pool.filter(seed => !avoid.includes(seed));
  if (!choices.length) choices = pool.filter(seed => seed !== avoid[0]);
  if (!choices.length) choices = pool;
  return choices[Math.floor(random() * choices.length)];
}
// Local calendar weeks begin Monday. Use a date key, including the year.
export function weekKey(date = new Date()) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
  return `${monday.getFullYear()}-${String(monday.getMonth()+1).padStart(2,'0')}-${String(monday.getDate()).padStart(2,'0')}`;
}
export function recordWeekly(record, mode, score, date = new Date()) {
  const key = weekKey(date);
  const next = record?.week === key ? { ...record } : { week: key, free: 0, journey: 0 };
  next[mode] = Math.max(Number(next[mode]) || 0, score);
  return next;
}
