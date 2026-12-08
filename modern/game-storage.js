// Asset caches never contain gameplay data. Replays reconstruct hidden cards, stock,
// completed runs, score and the core's undo history deterministically.
export const SAVE_KEY = 'spider-club-game-v1';
export const RECOVERY_KEY = `${SAVE_KEY}-recovery`;
export function migrateSave(value) {
  if (!value || typeof value !== 'object' || !value.replay) throw new Error('Invalid saved game');
  if (value.schema !== undefined && value.schema !== 2) throw new Error('Unsupported saved-game schema');
  if (value.replay.version !== 1 || value.replay.game !== 'spider') throw new Error('Unsupported replay');
  return { ...value, schema: 2, elapsed: Number.isFinite(value.elapsed) ? Math.max(0, value.elapsed) : 0 };
}
export function readSave(storage = localStorage) {
  const raw = storage.getItem(SAVE_KEY);
  if (!raw) return null;
  return migrateSave(JSON.parse(raw));
}
// Call before replacing an unreadable or unsupported save. Never silently destroy it.
export function preserveSave(storage = localStorage) {
  const raw = storage.getItem(SAVE_KEY);
  if (raw !== null) storage.setItem(RECOVERY_KEY, raw);
}
