// All inputs come from the selection runs. The validation columns are reserved
// for reporting how the chosen groups perform with fresh tie-break orders.
export function recoverySamples(csv) {
  const lines = csv.trimEnd().split(/\r?\n/);
  if (lines.shift() !== 'seed,straight,rescued,validationStraight,validationRescued')
    throw new Error('Invalid recovery experiment header');
  const rows = new Map();
  for (const line of lines) {
    const fields = line.split(',');
    if (fields.length !== 5 || fields.some(field => !/^\d+$/.test(field)))
      throw new Error('Invalid recovery experiment row');
    const [seed, straight, rescued, validationStraight, validationRescued] = fields.map(Number);
    if (rows.has(seed) || straight + rescued > 32 || validationStraight + validationRescued > 32)
      throw new Error(`Invalid recovery counts for ${seed}`);
    rows.set(seed, {straight, rescued, validationStraight, validationRescued});
  }
  return rows;
}

export function activeDealLevel(deal, samples) {
  if (deal.suits !== 1) return deal.level;
  const sample = samples.get(deal.seed);
  if (!sample) throw new Error(`Missing recovery experiment for seed ${deal.seed}`);
  const wins = sample.straight + sample.rescued;
  const {hidden, emptyTurn, dead} = deal.metrics;
  if (wins >= 26 && hidden <= 6) return 'easy';
  if (wins >= 15 || (hidden <= 4 && emptyTurn <= 45 && dead <= .10)) return 'medium';
  if (deal.level === 'hell' && wins <= 4 && hidden >= 18 && emptyTurn >= 90
      && (dead >= .25 || deal.audit.provenLoss > 0)) return 'hell';
  return 'hard';
}
