// Reports wait in this table for the operator. There is no admin page yet.
import { randomUUID } from 'node:crypto';
import { HttpError } from './errors.mjs';

const USERNAME = /^[A-Za-z0-9_]{3,24}$/;
const REASONS = new Set(['cheating', 'abuse', 'username']);
const GAME_REASONS = new Set(['cheating', 'abuse']);
const NOTE_MAX = 400;
const REPORT_LIMIT = 30;

function checkUsername(username) {
  const name = typeof username === 'string' ? username.trim() : '';
  if (!USERNAME.test(name)) {
    throw new HttpError(400, 'A username must be 3 to 24 characters and use only letters, numbers and underscores.');
  }
  return name;
}

export function submitReport(db, reporterId, body, now = Date.now()) {
  const reason = body && body.reason;
  if (!REASONS.has(reason)) throw new HttpError(400, 'Choose cheating, abuse or a bad username.');
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  if (note.length > NOTE_MAX) throw new HttpError(400, 'The note must be 400 characters or fewer.');
  const hasUser = body.username != null && body.username !== '';
  const hasGame = body.gameId != null && body.gameId !== '';
  if (hasUser === hasGame) throw new HttpError(400, 'Report a player or a game.');
  const open = db.prepare('SELECT COUNT(*) AS n FROM reports WHERE reporter_id = ?').get(reporterId).n;
  if (open >= REPORT_LIMIT) throw new HttpError(400, 'You have sent too many reports.');

  let targetUserId = null;
  let gameId = null;
  if (hasUser) {
    if (reason === 'username' || GAME_REASONS.has(reason)) {
      const name = checkUsername(body.username);
      const user = db.prepare('SELECT id FROM users WHERE username_fold = ?').get(name.toLowerCase());
      if (!user) throw new HttpError(404, 'That player could not be found.');
      if (user.id === reporterId) throw new HttpError(400, 'You cannot report your own account.');
      targetUserId = user.id;
    }
    const prior = db.prepare(`SELECT 1 AS ok FROM reports
      WHERE reporter_id = ? AND reason = ? AND target_user_id = ?`).get(reporterId, reason, targetUserId);
    if (prior) throw new HttpError(400, 'You have already reported that.');
  } else {
    if (!GAME_REASONS.has(reason)) throw new HttpError(400, 'A game can be reported for cheating or abuse.');
    gameId = String(body.gameId);
    const game = db.prepare(`SELECT id FROM live_games WHERE id = ? AND status = 'finished'`).get(gameId);
    if (!game) throw new HttpError(404, 'That game could not be found.');
    const prior = db.prepare(`SELECT 1 AS ok FROM reports
      WHERE reporter_id = ? AND reason = ? AND game_id = ?`).get(reporterId, reason, gameId);
    if (prior) throw new HttpError(400, 'You have already reported that.');
  }

  db.prepare(`INSERT INTO reports (id, reporter_id, target_user_id, game_id, reason, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(randomUUID(), reporterId, targetUserId, gameId, reason, note, now);
  return { ok: true };
}
