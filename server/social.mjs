// Public player pages and one-way follows. Ratings and finished games are visible.
// Cheat marks are not.
import { clockMark } from '../src/clock-presets.js';
import { BIO_MAX, isCountry } from '../src/countries.js';
import { PACES } from '../src/online-ratings.js';
import { PROVISIONAL_DEVIATION } from '../src/glicko.js';
import { HttpError } from './errors.mjs';
import { friendState } from './friends.mjs';
import { isBlocked, refuseIfBlocked } from './blocks.mjs';

const USERNAME = /^[A-Za-z0-9_]{3,24}$/;
const FOLLOW_LIMIT = 200;
const PROFILE_GAMES = 12;
const FEED_GAMES = 15;

function checkUsername(username) {
  const name = typeof username === 'string' ? username.trim() : '';
  if (!USERNAME.test(name)) {
    throw new HttpError(400, 'A username must be 3 to 24 characters and use only letters, numbers and underscores.');
  }
  return name;
}

function findUser(db, username) {
  const name = checkUsername(username);
  const row = db.prepare('SELECT id, username, created_at, bio, country FROM users WHERE username_fold = ?').get(name.toLowerCase());
  if (!row) throw new HttpError(404, 'That player could not be found.');
  return row;
}

function paceView(row) {
  if (!row) return null;
  return {
    rating: Math.round(row.rating),
    provisional: row.deviation > PROVISIONAL_DEVIATION,
    games: row.games,
    wins: row.wins,
    draws: row.draws,
    losses: row.losses,
  };
}

function ratingsFor(db, userId) {
  const rows = db.prepare(`SELECT pace, rating, deviation, games, wins, draws, losses
    FROM pace_ratings WHERE user_id = ?`).all(userId);
  const byPace = Object.fromEntries(rows.map((row) => [row.pace, row]));
  return Object.fromEntries(PACES.map((pace) => [pace, paceView(byPace[pace])]));
}

function outcome(result, side) {
  if (result === '1/2-1/2') return 'draw';
  if (result === '1-0') return side === 'w' ? 'win' : 'loss';
  if (result === '0-1') return side === 'b' ? 'win' : 'loss';
  return null;
}

function recentGames(db, userIds, limit) {
  if (!userIds.length) return [];
  const marks = userIds.map(() => '?').join(',');
  const rows = db.prepare(`SELECT id, white_id AS whiteId, black_id AS blackId,
      white_name AS whiteName, black_name AS blackName, result,
      result_reason AS reason, base_ms AS baseMs, inc_ms AS incMs, updated_at AS at
    FROM live_games
    WHERE status = 'finished' AND result IS NOT NULL
      AND (white_id IN (${marks}) OR black_id IN (${marks}))
    ORDER BY updated_at DESC
    LIMIT ${limit}`).all(...userIds, ...userIds);
  const wanted = new Set(userIds);
  const games = [];
  for (const row of rows) {
    // When both players are followed, the winner is named first, so the line reads the same whoever's page it is.
    const bothFollowed = wanted.has(row.whiteId) && wanted.has(row.blackId);
    const side = bothFollowed ? (row.result === '0-1' ? 'b' : 'w') : wanted.has(row.whiteId) ? 'w' : 'b';
    const result = outcome(row.result, side);
    if (!result) continue;
    const mark = clockMark(row.baseMs, row.incMs);
    games.push({
      id: row.id,
      player: side === 'w' ? row.whiteName : row.blackName,
      opponent: side === 'w' ? row.blackName : row.whiteName,
      outcome: result,
      reason: row.reason,
      pace: mark ? mark.pace : null,
      paceLabel: mark ? mark.paceLabel : 'Online',
      clock: mark ? mark.short : '',
      at: row.at,
    });
  }
  return games;
}

export function readFinishedGame(db, id, viewerId = null) {
  const row = db.prepare(`SELECT id, white_id, black_id, white_name, black_name, result, result_reason,
      base_ms, inc_ms, game_json, status
    FROM live_games WHERE id = ?`).get(id);
  if (!row || row.status !== 'finished' || !row.result) throw new HttpError(404, 'That game is not stored.');
  let game;
  try { game = JSON.parse(row.game_json); } catch { throw new HttpError(404, 'That game is not stored.'); }
  const mark = clockMark(row.base_ms, row.inc_ms);
  const you = viewerId === row.white_id ? 'w' : viewerId === row.black_id ? 'b' : null;
  let review = null;
  if (you) {
    const stored = db.prepare('SELECT 1 AS ok FROM game_reviews WHERE game_id = ?').get(row.id);
    review = stored ? 'ready' : 'pending';
  }
  return {
    id: row.id,
    white: row.white_name,
    black: row.black_name,
    result: row.result,
    reason: row.result_reason,
    baseMs: row.base_ms,
    incMs: row.inc_ms,
    pace: mark ? mark.pace : null,
    paceLabel: mark ? mark.paceLabel : 'Online',
    clock: mark ? mark.short : '',
    game,
    you,
    review,
  };
}

export function playerProfile(db, username, viewerId = null) {
  const user = findUser(db, username);
  const followers = db.prepare('SELECT COUNT(*) AS n FROM follows WHERE followed_id = ?').get(user.id).n;
  const followingCount = db.prepare('SELECT COUNT(*) AS n FROM follows WHERE follower_id = ?').get(user.id).n;
  let following = null;
  if (viewerId) {
    following = !!db.prepare('SELECT 1 AS ok FROM follows WHERE follower_id = ? AND followed_id = ?').get(viewerId, user.id);
  }
  return {
    username: user.username,
    you: viewerId === user.id,
    following,
    friend: viewerId ? friendState(db, viewerId, user.id) : null,
    blocked: viewerId ? isBlocked(db, viewerId, user.id) : null,
    followers,
    followingCount,
    bio: user.bio || '',
    country: user.country || '',
    ratings: ratingsFor(db, user.id),
    games: recentGames(db, [user.id], PROFILE_GAMES),
  };
}

export function updateProfile(db, userId, body) {
  if (!body || typeof body.bio !== 'string') throw new HttpError(400, 'A bio must be 160 characters or fewer.');
  const bio = body.bio.replace(/[\t\r\n]+/g, ' ').trim();
  if (bio.length > BIO_MAX) throw new HttpError(400, 'A bio must be 160 characters or fewer.');
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(bio)) {
    throw new HttpError(400, 'A bio cannot include control characters.');
  }
  const country = body && typeof body.country === 'string' ? body.country : null;
  if (country == null || (country !== '' && !isCountry(country))) {
    throw new HttpError(400, 'Choose a country from the list.');
  }
  db.prepare('UPDATE users SET bio = ?, country = ? WHERE id = ?').run(bio, country, userId);
  return { bio, country };
}

export function followPlayer(db, followerId, username, now = Date.now()) {
  const user = findUser(db, username);
  if (user.id === followerId) throw new HttpError(400, 'You cannot follow your own account.');
  refuseIfBlocked(db, followerId, user.id);
  const existing = db.prepare('SELECT 1 AS ok FROM follows WHERE follower_id = ? AND followed_id = ?').get(followerId, user.id);
  if (existing) return { following: true, username: user.username };
  const count = db.prepare('SELECT COUNT(*) AS n FROM follows WHERE follower_id = ?').get(followerId).n;
  if (count >= FOLLOW_LIMIT) throw new HttpError(400, 'The following list is full.');
  db.prepare('INSERT INTO follows (follower_id, followed_id, created_at) VALUES (?, ?, ?)').run(followerId, user.id, now);
  return { following: true, username: user.username };
}

export function unfollowPlayer(db, followerId, username) {
  const user = findUser(db, username);
  db.prepare('DELETE FROM follows WHERE follower_id = ? AND followed_id = ?').run(followerId, user.id);
  return { following: false, username: user.username };
}

export function followingFeed(db, userId) {
  const people = db.prepare(`SELECT u.id, u.username FROM follows f
    JOIN users u ON u.id = f.followed_id
    WHERE f.follower_id = ?
    ORDER BY u.username COLLATE NOCASE`).all(userId);
  return {
    players: people.map((person) => ({ username: person.username, ratings: ratingsFor(db, person.id) })),
    games: recentGames(db, people.map((person) => person.id), FEED_GAMES),
  };
}
