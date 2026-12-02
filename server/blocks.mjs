// One-way blocks. The blocked player is not told, so a refusal uses the same
// sentence for a challenge, a message, a follow and a friend request.
import { HttpError } from './errors.mjs';

const USERNAME = /^[A-Za-z0-9_]{3,24}$/;
const BLOCK_LIMIT = 200;
export const BLOCKED_ERROR = 'That could not be completed.';

function checkUsername(username) {
  const name = typeof username === 'string' ? username.trim() : '';
  if (!USERNAME.test(name)) {
    throw new HttpError(400, 'A username must be 3 to 24 characters and use only letters, numbers and underscores.');
  }
  return name;
}

function findUser(db, username) {
  const name = checkUsername(username);
  const row = db.prepare('SELECT id, username FROM users WHERE username_fold = ?').get(name.toLowerCase());
  if (!row) throw new HttpError(404, 'That player could not be found.');
  return row;
}

export function isBlocked(db, blockerId, blockedId) {
  if (!blockerId || !blockedId) return false;
  return !!db.prepare('SELECT 1 AS ok FROM blocks WHERE blocker_id = ? AND blocked_id = ?').get(blockerId, blockedId);
}

/** The actor is trying to reach the target. A block set by the target refuses it. */
export function refuseIfBlocked(db, actorId, targetId) {
  if (isBlocked(db, targetId, actorId)) throw new HttpError(400, BLOCKED_ERROR);
}

export function listBlocked(db, blockerId) {
  const rows = db.prepare(`SELECT u.username FROM blocks b
    JOIN users u ON u.id = b.blocked_id
    WHERE b.blocker_id = ?
    ORDER BY u.username COLLATE NOCASE`).all(blockerId);
  return rows.map((row) => ({ username: row.username }));
}

export function blockPlayer(db, blockerId, username, now = Date.now()) {
  const other = findUser(db, username);
  if (other.id === blockerId) throw new HttpError(400, 'You cannot block your own account.');
  if (isBlocked(db, blockerId, other.id)) return { blocked: true, username: other.username };
  const count = db.prepare('SELECT COUNT(*) AS n FROM blocks WHERE blocker_id = ?').get(blockerId).n;
  if (count >= BLOCK_LIMIT) throw new HttpError(400, 'The blocked list is full.');
  db.prepare('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)').run(blockerId, other.id, now);
  return { blocked: true, username: other.username };
}

export function unblockPlayer(db, blockerId, username) {
  const other = findUser(db, username);
  const existing = db.prepare('SELECT 1 AS ok FROM blocks WHERE blocker_id = ? AND blocked_id = ?').get(blockerId, other.id);
  if (!existing) throw new HttpError(404, 'That player is not blocked.');
  db.prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?').run(blockerId, other.id);
  return { blocked: false, username: other.username };
}
