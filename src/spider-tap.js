/** The first exposed, occupied column that can take this run, left to right.
 * Empty columns remain available by dragging; a tap only joins matching ranks.
 */
export function firstTapTarget(game, from, count) {
  const { columns } = game.state();
  for (let to = 0; to < columns.length; to++) {
    if (to !== from && columns[to].at(-1)?.faceUp && game.canMove(from, to, count)) return to;
  }
  return null;
}
