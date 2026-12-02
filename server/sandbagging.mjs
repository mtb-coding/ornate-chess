// Anti-sandbagging check. Sandbagging means losing rated games on purpose to
// push a rating down. A thrown loss is a loss by resignation or timeout in which
// the loser made fewer than SANDBAG_MAX_OWN_MOVES moves of their own. Abandoned
// games are saved as resignations, so they count too. A player's thrown losses are
// counted per pace over a rolling window. Once a player has more than
// SANDBAG_MAX_LOSSES earlier thrown losses, a further thrown loss is saved as
// finished but unrated, so it cannot lower either rating. Normal losses always count.
import { PACES } from '../src/online-ratings.js';
import { clockMark } from '../src/clock-presets.js';

export const SANDBAG_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const SANDBAG_MAX_LOSSES = 3;
export const SANDBAG_MAX_OWN_MOVES = 10;
export const SANDBAG_REASONS = ['resignation', 'timeout'];
export const SANDBAG_NOTE = 'sandbagging';

function paceOf(baseMs, incMs) {
  const mark = clockMark(baseMs, incMs);
  return mark ? mark.pace : null;
}

/** Moves a side made of its own, given the number of half-moves in the game. */
export function ownMoves(plies, color) {
  const count = Math.max(0, Math.floor(Number(plies) || 0));
  return color === 'w' ? Math.ceil(count / 2) : Math.floor(count / 2);
}

/** Colour of the loser, or null for a draw or an unknown result. */
export function loserOf(result) {
  if (result === '1-0') return 'b';
  if (result === '0-1') return 'w';
  return null;
}

/** True when the loser gave up or ran out of time after only a few moves of their own. */
export function isThrownLoss({ result, reason, plies }) {
  const loser = loserOf(result);
  if (!loser || !SANDBAG_REASONS.includes(reason)) return false;
  return ownMoves(plies, loser) < SANDBAG_MAX_OWN_MOVES;
}

const LOSSES = `
SELECT white_id, black_id, result, result_reason, move_times_json, base_ms, black_base_ms, inc_ms
FROM live_games
WHERE status = 'finished'
  AND result IN ('1-0', '0-1')
  AND result_reason IN (${SANDBAG_REASONS.map(() => '?').join(', ')})
  AND updated_at >= ? AND updated_at <= ?
  AND id <> ?
  AND ((white_id = ? AND result = '0-1') OR (black_id = ? AND result = '1-0'))
`;

function pliesOf(raw) {
  try {
    const value = JSON.parse(raw || '[]');
    return Array.isArray(value) ? value.length : 0;
  } catch {
    return 0;
  }
}

/**
 * Number of earlier thrown losses by one player in one pace during the window
 * before now. Unrated games count too, so a player who keeps going stays blocked.
 */
export function thrownLosses(db, { pace, userId, gameId = '', now }) {
  if (!PACES.includes(pace) || !userId) return 0;
  const rows = db.prepare(LOSSES)
    .all(...SANDBAG_REASONS, now - SANDBAG_WINDOW_MS, now, String(gameId || ''), userId, userId);
  return rows.filter((row) => {
    const blackBase = Number.isInteger(row.black_base_ms) ? row.black_base_ms : row.base_ms;
    if (paceOf(Math.max(row.base_ms, blackBase), row.inc_ms) !== pace) return false;
    return isThrownLoss({ result: row.result, reason: row.result_reason, plies: pliesOf(row.move_times_json) });
  }).length;
}

/**
 * True when this finished game is a thrown loss by a player who already has more than
 * SANDBAG_MAX_LOSSES earlier ones in the pace, so it should not change ratings.
 */
export function sandbagging(db, { pace, whiteId, blackId, result, reason, plies, gameId = '', now }) {
  if (!isThrownLoss({ result, reason, plies })) return false;
  const loserId = loserOf(result) === 'w' ? whiteId : blackId;
  return thrownLosses(db, { pace, userId: loserId, gameId, now }) > SANDBAG_MAX_LOSSES;
}
