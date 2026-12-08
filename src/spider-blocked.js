/** Prove that every reachable move is only a rearrangement of existing runs.
 * Unknown (search budget exhausted) stays playable. Never inspects hidden faces
 * or mutates the engine, its undo history, score, or replay.
 */
export function isSpiderBlocked({ columns, stock, status }, { maxStates = 2000 } = {}) {
  if (status === 'won') return false;
  const rank = card => card % 13;
  const joins = (parent, child) => parent !== null && child !== null
    && Math.floor(parent / 13) === Math.floor(child / 13) && rank(parent) === rank(child) + 1;
  const key = board => board.map(col => col.join(',')).sort().join('|');
  const initial = columns.map(col => col.map(card => card.faceUp ? card.card : null));
  const queue = [initial], seen = new Set([key(initial)]);
  for (let at = 0; at < queue.length; at++) {
    if (at >= maxStates) return false;
    const board = queue[at];
    if (stock > 0 && board.every(col => col.length)) return false;
    for (let from = 0; from < board.length; from++) {
      const source = board[from];
      if (!source.length || source.at(-1) === null) continue;
      for (let count = 1; count <= source.length; count++) {
        const start = source.length - count, moving = source[start];
        if (moving === null || (count > 1 && !joins(moving, source[start + 1]))) break;
        for (let to = 0; to < board.length; to++) {
          if (from === to) continue;
          const target = board[to], parent = target.at(-1);
          if (target.length && (parent === null || rank(parent) !== rank(moving) + 1)) continue;
          // A flipped card, freed column, or broken bad join is real progress.
          if ((start === 0 && target.length) || (start > 0 && !joins(source[start - 1], moving))) return false;
          let run = count;
          if (target.length && joins(parent, moving)) {
            run++;
            for (let i = target.length - 1; i > 0 && joins(target[i - 1], target[i]); i--) run++;
          }
          if (run >= 13) return false;
          const next = board.slice();
          next[from] = source.slice(0, start);
          next[to] = target.concat(source.slice(start));
          const id = key(next);
          if (!seen.has(id)) {
            if (seen.size >= maxStates) return false;
            seen.add(id); queue.push(next);
          }
        }
      }
    }
  }
  return true;
}
