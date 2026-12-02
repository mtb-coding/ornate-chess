// Rating-farming check. When the same two accounts keep playing each other in one
// pace and one side wins nearly every game, later games between them are scored
// as unrated. The games still finish and are saved. Only the rating change is skipped.
// Every finished game with at least one move counts toward the pair, whatever
// the reason it ended, so early resignations, timeouts and abandoned games are included.
import { PACES } from '../src/online-ratings.js';
import { clockMark } from '../src/clock-presets.js';

export const FARM_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const FARM_MAX_GAMES = 3;
export const FARM_DOMINANCE = 0.9;
export const FARM_NOTE = 'farming';

function paceOf(baseMs, incMs) {
  const mark = clockMark(baseMs, incMs);
  return mark ? mark.pace : null;
}

const PAIR_GAMES = `
SELECT white_id, black_id, result, base_ms, black_base_ms, inc_ms
FROM live_games
WHERE status = 'finished'
  AND result IN ('1-0', '0-1', '1/2-1/2')
  AND move_times_json <> '[]'
  AND updated_at >= ? AND updated_at <= ?
  AND id <> ?
  AND ((white_id = ? AND black_id = ?) OR (white_id = ? AND black_id = ?))
`;

/**
 * Looks at the finished games between two players in one pace during the window
 * before now. Returns { farming, games, leaderWins }. farming is true when more than
 * FARM_MAX_GAMES games were played and one player won at least FARM_DOMINANCE of them.
 */
export function pairHistory(db, { pace, whiteId, blackId, gameId = '', now }) {
  if (!PACES.includes(pace) || !whiteId || !blackId || whiteId === blackId) {
    return { farming: false, games: 0, leaderWins: 0 };
  }
  const rows = db.prepare(PAIR_GAMES)
    .all(now - FARM_WINDOW_MS, now, String(gameId || ''), whiteId, blackId, blackId, whiteId)
    .filter((row) => {
      const blackBase = Number.isInteger(row.black_base_ms) ? row.black_base_ms : row.base_ms;
      return paceOf(Math.max(row.base_ms, blackBase), row.inc_ms) === pace;
    });
  const wins = new Map();
  for (const row of rows) {
    if (row.result === '1/2-1/2') continue;
    const winner = row.result === '1-0' ? row.white_id : row.black_id;
    wins.set(winner, (wins.get(winner) || 0) + 1);
  }
  const leaderWins = Math.max(0, ...wins.values());
  const farming = rows.length > FARM_MAX_GAMES && leaderWins / rows.length >= FARM_DOMINANCE;
  return { farming, games: rows.length, leaderWins };
}
