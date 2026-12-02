// Live games. The server checks every move and owns the Fischer clock.
// Sockets stay in server/index.mjs; this module only keeps the rules.
import { randomUUID } from 'node:crypto';
import { Game } from '../src/engine.js';
import { ONLINE_CLOCK_ERROR, parseOnlineClock } from '../src/clock-presets.js';
import { PREMOVE_LIMIT, PREMOVE_MS, premoveAllowed } from '../src/premove.js';
import { applyUci, clockAfterMove } from './moves.mjs';
import { enqueueJob } from './jobs.mjs';
import { paceForClock, rateGame, readRatings } from './ratings.mjs';

export const ABORT_GRACE_MS = 20_000;
export const FORFEIT_GRACE_MS = 60_000;
const CHAT_LIMIT = 40;
const CHAT_TEXT_MAX = 240;
const CHAT_GAP_MS = 400;
const RECENT_MS = 2 * 60 * 1000;

export function colorsFit(a, b) {
  if (a === 'random' || b === 'random') return true;
  return a !== b;
}

/** The player who has been waiting keeps a requested colour. Both random gives the waiting player White. */
export function assignColors(waiting, joining) {
  if (waiting.color === 'w' || joining.color === 'b') return { white: waiting, black: joining };
  if (waiting.color === 'b' || joining.color === 'w') return { white: joining, black: waiting };
  return { white: waiting, black: joining };
}

function clockFrom(baseMs, incMs, bMs) {
  return parseOnlineClock(baseMs, incMs, bMs == null ? baseMs : bMs);
}

function sameClock(a, b) {
  return a.baseMs === b.baseMs && a.incMs === b.incMs && a.bMs === b.bMs;
}

function blackBaseOf(row) {
  return Number.isInteger(row.blackBaseMs) ? row.blackBaseMs : row.baseMs;
}

function parseGame(json) {
  return Game.fromJSON(typeof json === 'string' ? JSON.parse(json) : json);
}

function chatFrom(stored) {
  let messages = [];
  try {
    const value = JSON.parse((stored && stored.chat_json) || '[]');
    if (Array.isArray(value)) messages = value;
  } catch { messages = []; }
  return {
    chatStatus: stored && stored.chat_status ? stored.chat_status : 'closed',
    chatBy: stored && stored.chat_by ? stored.chat_by : null,
    chatMessages: messages.filter((entry) => entry && typeof entry.text === 'string' && typeof entry.by === 'string').slice(-CHAT_LIMIT),
  };
}

function moveTimesFrom(raw) {
  try {
    const value = JSON.parse(raw || '[]');
    if (!Array.isArray(value)) return [];
    return value.map((ms) => (Number.isFinite(Number(ms)) && Number(ms) >= 0 ? Math.round(Number(ms)) : null));
  } catch {
    return [];
  }
}

function focusFrom(raw) {
  try {
    const value = JSON.parse(raw || '[]');
    if (!Array.isArray(value)) return [];
    return value.filter((event) => event && typeof event.userId === 'string' && typeof event.away === 'boolean' && Number.isInteger(event.ply) && event.ply >= 0).slice(-200);
  } catch {
    return [];
  }
}

export function createLive(db) {
  const games = new Map();
  const byUser = new Map();
  const seeks = new Map();
  const sockets = new Map();
  const disconnectedAt = new Map();
  const rematches = new Map();

  const persist = db.prepare(`
    INSERT INTO live_games (
      id, base_ms, inc_ms, black_base_ms, white_id, black_id, white_name, black_name,
      game_json, w_ms, b_ms, turn_started_at, status, result, result_reason,
      draw_offer, created_at, updated_at, move_times_json, chat_status, chat_by, chat_json, rating_pending, rating_note, focus_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      game_json = excluded.game_json,
      w_ms = excluded.w_ms,
      b_ms = excluded.b_ms,
      turn_started_at = excluded.turn_started_at,
      status = excluded.status,
      result = excluded.result,
      result_reason = excluded.result_reason,
      draw_offer = excluded.draw_offer,
      updated_at = excluded.updated_at,
      move_times_json = excluded.move_times_json,
      chat_status = excluded.chat_status,
      chat_by = excluded.chat_by,
      chat_json = excluded.chat_json,
      rating_pending = excluded.rating_pending,
      rating_note = excluded.rating_note,
      focus_json = excluded.focus_json
  `);
  const recentStmt = db.prepare(`
    SELECT * FROM live_games
    WHERE status = 'finished' AND updated_at >= ? AND (white_id = ? OR black_id = ?)
    ORDER BY updated_at DESC LIMIT 1
  `);
  const finishedStmt = db.prepare('SELECT * FROM live_games WHERE id = ?');
  const pendingRatingsStmt = db.prepare(`SELECT * FROM live_games WHERE status = 'finished' AND rating_pending = 1 LIMIT 20`);
  const ratingDoneStmt = db.prepare('UPDATE live_games SET rating_pending = 0 WHERE id = ? AND rating_pending = 1');
  const profileStmt = db.prepare('SELECT bio, country FROM users WHERE id = ?');
  const RATING_RETRY_MS = 60_000;
  let lastRatingRetry = 0;

  function remember(row) {
    games.set(row.id, row);
    if (row.status === 'live') {
      byUser.set(row.whiteId, row.id);
      byUser.set(row.blackId, row.id);
    }
  }

  function forgetActive(row) {
    if (byUser.get(row.whiteId) === row.id) byUser.delete(row.whiteId);
    if (byUser.get(row.blackId) === row.id) byUser.delete(row.blackId);
    games.delete(row.id);
    disconnectedAt.delete(row.whiteId);
    disconnectedAt.delete(row.blackId);
  }

  function gameFor(userId) {
    const id = byUser.get(userId);
    const row = id ? games.get(id) : null;
    return row && row.status === 'live' ? row : null;
  }

  function sideOf(row, userId) {
    if (row.whiteId === userId) return 'w';
    if (row.blackId === userId) return 'b';
    return null;
  }

  function opponentId(row, userId) {
    return row.whiteId === userId ? row.blackId : row.whiteId;
  }

  function save(row) {
    persist.run(
      row.id, row.baseMs, row.incMs, blackBaseOf(row), row.whiteId, row.blackId, row.whiteName, row.blackName,
      row.gameJson, row.wMs, row.bMs, row.turnStartedAt, row.status, row.result, row.resultReason,
      row.drawOffer, row.createdAt, row.updatedAt, JSON.stringify(row.moveTimes || []),
      row.chatStatus || 'closed', row.chatBy || null, JSON.stringify(row.chatMessages || []),
      row.ratingPending ? 1 : 0,
      row.ratingNote || null,
      JSON.stringify(row.focusEvents || []),
    );
  }

  function seatProfile(id, username) {
    // A socket can close after the database is already closed.
    let stored = null;
    try { stored = profileStmt.get(id); }
    catch (err) {
      if (!err || err.code !== 'ERR_INVALID_STATE') throw err;
    }
    return {
      id,
      username,
      bio: stored && stored.bio ? stored.bio : '',
      country: stored && stored.country ? stored.country : '',
    };
  }

  function view(row, userId, now) {
    const you = sideOf(row, userId);
    const other = opponentId(row, userId);
    return {
      id: row.id,
      baseMs: row.baseMs,
      incMs: row.incMs,
      white: seatProfile(row.whiteId, row.whiteName),
      black: seatProfile(row.blackId, row.blackName),
      you,
      game: JSON.parse(row.gameJson),
      wMs: row.wMs,
      bMs: row.bMs,
      turnStartedAt: row.turnStartedAt,
      serverNow: now,
      status: row.status,
      result: row.result,
      resultReason: row.resultReason,
      drawOffer: row.drawOffer,
      opponentConnected: sockets.has(other),
      rating: row.ratingFor && row.ratingFor[userId] ? row.ratingFor[userId] : null,
      chat: {
        state: row.chatStatus || 'closed',
        outgoing: row.chatBy === userId,
        messages: (row.chatMessages || []).map((entry) => ({
          yours: entry.by === userId,
          text: entry.text,
          at: entry.at,
        })),
      },
      premoves: queues(row)[you] ? queues(row)[you].slice() : [],
      premoveGeneration: generations(row)[you] || 0,
    };
  }

  function send(userId, payload) {
    const seat = sockets.get(userId);
    if (!seat) return;
    try { seat.send(payload); } catch { /* The socket layer drops a closed connection. */ }
  }

  function broadcast(row, now) {
    send(row.whiteId, { type: 'game', game: view(row, row.whiteId, now) });
    send(row.blackId, { type: 'game', game: view(row, row.blackId, now) });
  }

  function finish(row, game, now) {
    const info = game.result();
    const json = game.toJSON();
    if (info && !json.resultInfo) json.resultInfo = { result: info.result, reason: info.reason, ply: game.length };
    row.gameJson = JSON.stringify(json);
    row.status = 'finished';
    row.result = info ? info.result : null;
    row.resultReason = info ? info.reason : null;
    row.turnStartedAt = null;
    row.drawOffer = null;
    row.updatedAt = now;
    row.ply = game.length;
    // The finished game and both rating updates are written together. If the
    // rating fails, the game is still saved as finished with rating_pending
    // set, and retryRatings scores it later exactly once.
    const pace = row.ply >= 1 ? paceForClock(Math.max(row.baseMs, blackBaseOf(row)), row.incMs) : null;
    const rated = Boolean(pace && row.result);
    row.ratingFor = null;
    row.ratingNote = null;
    row.ratingPending = rated;
    db.exec('BEGIN IMMEDIATE');
    try {
      if (rated) {
        row.ratingFor = rateRow(row, pace, now);
        row.ratingNote = noteOf(row.ratingFor);
        row.ratingPending = false;
      }
      save(row);
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* The transaction may already be closed. */ }
      console.error('[rating]', err && err.message ? err.message : err);
      row.ratingFor = null;
      row.ratingNote = null;
      row.ratingPending = rated;
      save(row);
    }
    if (row.ply >= 1) {
      try {
        enqueueJob(db, { kind: 'review', payload: { gameId: row.id }, now });
      } catch (err) {
        console.error('[jobs]', err && err.message ? err.message : err);
      }
    }
    broadcast(row, now);
    forgetActive(row);
  }

  function noteOf(ratingFor) {
    const first = ratingFor ? Object.values(ratingFor)[0] : null;
    return first && first.unrated ? first.unrated : null;
  }

  function rateRow(row, pace, now) {
    return rateGame(db, {
      gameId: row.id,
      reason: row.resultReason,
      plies: Array.isArray(row.moveTimes) ? row.moveTimes.length : row.ply,
      pace,
      whiteId: row.whiteId,
      blackId: row.blackId,
      result: row.result,
      now,
      whiteName: row.whiteName,
      blackName: row.blackName,
    });
  }

  function retryRatings(now) {
    for (const stored of pendingRatingsStmt.all()) {
      const blackBase = Number.isInteger(stored.black_base_ms) ? stored.black_base_ms : stored.base_ms;
      const pace = paceForClock(Math.max(stored.base_ms, blackBase), stored.inc_ms);
      db.exec('BEGIN IMMEDIATE');
      try {
        if (ratingDoneStmt.run(stored.id).changes === 1 && pace) {
          const scored = rateRow({
            id: stored.id,
            resultReason: stored.result_reason,
            moveTimes: moveTimesFrom(stored.move_times_json),
            whiteId: stored.white_id, blackId: stored.black_id, result: stored.result,
            whiteName: stored.white_name, blackName: stored.black_name,
          }, pace, stored.updated_at || now);
          const note = noteOf(scored);
          if (note) db.prepare('UPDATE live_games SET rating_note = ? WHERE id = ?').run(note, stored.id);
        }
        db.exec('COMMIT');
      } catch (err) {
        try { db.exec('ROLLBACK'); } catch { /* The transaction may already be closed. */ }
        console.error('[rating retry]', err && err.message ? err.message : err);
      }
    }
  }

  function stopClock(row, now) {
    if (row.turnStartedAt == null) return;
    const elapsed = Math.max(0, now - row.turnStartedAt);
    const key = row.turn === 'w' ? 'wMs' : 'bMs';
    row[key] = Math.max(0, row[key] - elapsed);
    row.turnStartedAt = null;
  }

  function abort(row, now) {
    row.status = 'aborted';
    row.turnStartedAt = null;
    row.updatedAt = now;
    save(row);
    const payload = { type: 'aborted', gameId: row.id, error: 'The game was cancelled before any moves were played.' };
    send(row.whiteId, payload);
    send(row.blackId, payload);
    forgetActive(row);
  }

  function flag(row, now) {
    const elapsed = Math.max(0, now - row.turnStartedAt);
    const clock = clockAfterMove({ wMs: row.wMs, bMs: row.bMs, incMs: row.incMs, turn: row.turn, elapsedMs: elapsed });
    row.wMs = clock.wMs;
    row.bMs = clock.bMs;
    const game = parseGame(row.gameJson);
    game.timeout(row.turn);
    finish(row, game, now);
  }

  function loadActive(now) {
    const rows = db.prepare(`SELECT * FROM live_games WHERE status = 'live'`).all();
    for (const stored of rows) {
      let parsed;
      try { parsed = JSON.parse(stored.game_json); } catch { continue; }
      const game = Game.fromJSON(parsed);
      const row = {
        id: stored.id,
        baseMs: stored.base_ms,
        incMs: stored.inc_ms,
        blackBaseMs: Number.isInteger(stored.black_base_ms) ? stored.black_base_ms : stored.base_ms,
        whiteId: stored.white_id,
        blackId: stored.black_id,
        whiteName: stored.white_name,
        blackName: stored.black_name,
        gameJson: stored.game_json,
        wMs: stored.w_ms,
        bMs: stored.b_ms,
        // The clock resumes from server start, so downtime is not charged.
        turnStartedAt: stored.turn_started_at == null ? null : now,
        status: 'live',
        result: null,
        resultReason: null,
        drawOffer: stored.draw_offer,
        createdAt: stored.created_at,
        updatedAt: stored.updated_at,
        turn: game.turn,
        ply: game.length,
        moveTimes: moveTimesFrom(stored.move_times_json),
        focusEvents: focusFrom(stored.focus_json),
        ...chatFrom(stored),
        premoves: { w: [], b: [] },
        premoveGeneration: { w: 0, b: 0 },
      };
      remember(row);
      disconnectedAt.set(row.whiteId, now);
      disconnectedAt.set(row.blackId, now);
    }
  }

  function recentFor(userId, now) {
    const stored = recentStmt.get(now - RECENT_MS, userId, userId);
    if (!stored) return null;
    return {
      id: stored.id,
      baseMs: stored.base_ms,
      incMs: stored.inc_ms,
      whiteId: stored.white_id,
      blackId: stored.black_id,
      whiteName: stored.white_name,
      blackName: stored.black_name,
      gameJson: stored.game_json,
      wMs: stored.w_ms,
      bMs: stored.b_ms,
      turnStartedAt: null,
      status: 'finished',
      result: stored.result,
      resultReason: stored.result_reason,
      drawOffer: null,
      createdAt: stored.created_at,
      updatedAt: stored.updated_at,
      ...chatFrom(stored),
    };
  }

  loadActive(Date.now());

  function fail(userId, error, extra) {
    send(userId, extra ? { type: 'error', error, ...extra } : { type: 'error', error });
  }

  function queues(row) {
    if (!row.premoves) row.premoves = { w: [], b: [] };
    return row.premoves;
  }

  function generations(row) {
    if (!row.premoveGeneration) row.premoveGeneration = { w: 0, b: 0 };
    return row.premoveGeneration;
  }

  function premoveState(row, side) {
    return { premoves: queues(row)[side].slice(), premoveGeneration: generations(row)[side] || 0 };
  }

  function opposite(side) { return side === 'w' ? 'b' : 'w'; }

  // Plays one move that has already been accepted as this side's turn.
  // 'flag' and 'finished' have already told the players. A string is an error.
  function applyPlayed(row, side, uci, elapsedMs, now) {
    const clock = clockAfterMove({ wMs: row.wMs, bMs: row.bMs, incMs: row.incMs, turn: side, elapsedMs });
    if (clock.flagged) {
      flag(row, now);
      return 'flag';
    }
    const applied = applyUci(JSON.parse(row.gameJson), uci);
    if (!applied.ok) return applied.error;
    if (!Array.isArray(row.moveTimes)) row.moveTimes = [];
    row.moveTimes.push(row.turnStartedAt == null ? null : elapsedMs);
    row.wMs = clock.wMs;
    row.bMs = clock.bMs;
    row.gameJson = JSON.stringify(applied.game);
    row.drawOffer = null;
    row.updatedAt = now;
    row.ply = applied.game.uci.length;
    if (applied.result) {
      finish(row, parseGame(applied.game), now);
      return 'finished';
    }
    row.turn = opposite(side);
    row.turnStartedAt = now;
    return 'ok';
  }

  function drainPremoves(row, now) {
    for (let n = 0; n < PREMOVE_LIMIT * 2; n++) {
      if (row.status !== 'live') return;
      const side = row.turn;
      const queue = queues(row)[side];
      if (!queue.length) return;
      const bank = side === 'w' ? row.wMs : row.bMs;
      if (!(bank > PREMOVE_MS)) {
        queue.length = 0;
        return;
      }
      const uci = queue[0];
      const trial = applyUci(JSON.parse(row.gameJson), uci);
      if (!trial.ok) {
        queue.length = 0;
        return;
      }
      queue.shift();
      const outcome = applyPlayed(row, side, uci, PREMOVE_MS, now);
      if (outcome !== 'ok') return;
    }
  }

  // Starts a game unless either player is already in one. Open seeks are
  // cancelled, and a player without a connected socket starts on the abort
  // clock right away instead of keeping a stale disconnect time.
  function startGame(waiting, joining, now) {
    if (gameFor(waiting.userId) || gameFor(joining.userId)) return null;
    for (const id of [waiting.userId, joining.userId]) {
      seeks.delete(id);
      if (sockets.has(id)) disconnectedAt.delete(id);
      else disconnectedAt.set(id, now);
    }
    endRematches(waiting.userId);
    endRematches(joining.userId);
    const seats = assignColors(waiting, joining);
    const game = new Game();
    const blackBase = Number.isInteger(waiting.bMs) ? waiting.bMs : waiting.baseMs;
    const row = {
      id: randomUUID(),
      baseMs: waiting.baseMs,
      incMs: waiting.incMs,
      blackBaseMs: blackBase,
      whiteId: seats.white.userId,
      blackId: seats.black.userId,
      whiteName: seats.white.username,
      blackName: seats.black.username,
      gameJson: JSON.stringify(game.toJSON()),
      wMs: waiting.baseMs,
      bMs: blackBase,
      turnStartedAt: now,
      status: 'live',
      result: null,
      resultReason: null,
      drawOffer: null,
      createdAt: now,
      updatedAt: now,
      turn: 'w',
      ply: 0,
      moveTimes: [],
      focusEvents: [],
      chatStatus: 'closed',
      chatBy: null,
      chatMessages: [],
      premoves: { w: [], b: [] },
      premoveGeneration: { w: 0, b: 0 },
    };
    remember(row);
    save(row);
    broadcast(row, now);
    return row;
  }

  function handleChat(row, userId, msg, now) {
    if (row.status !== 'live') {
      fail(userId, 'Chat is only available during the game.');
      return;
    }
    if (!Array.isArray(row.chatMessages)) row.chatMessages = [];
    if (msg.type === 'chat-request') {
      if (row.chatStatus === 'open') { fail(userId, 'Chat is already open.'); return; }
      if (row.chatStatus === 'declined') { fail(userId, 'Chat was declined for this game.'); return; }
      if (row.chatStatus === 'requested') { fail(userId, 'A chat request is already waiting.'); return; }
      row.chatStatus = 'requested';
      row.chatBy = userId;
      row.updatedAt = now;
      save(row);
      broadcast(row, now);
      return;
    }
    if (msg.type === 'chat-accept' || msg.type === 'chat-decline') {
      if (row.chatStatus !== 'requested' || row.chatBy === userId) {
        fail(userId, 'There is no chat request to answer.');
        return;
      }
      row.chatStatus = msg.type === 'chat-accept' ? 'open' : 'declined';
      row.updatedAt = now;
      save(row);
      broadcast(row, now);
      return;
    }
    if (row.chatStatus !== 'open') {
      fail(userId, 'Ask to chat, and wait for the other player to accept.');
      return;
    }
    const text = typeof msg.text === 'string' ? msg.text.trim() : '';
    if (!text || text.length > CHAT_TEXT_MAX) {
      fail(userId, 'A chat message must be 1 to 240 characters.');
      return;
    }
    if (row.chatMessages.length >= CHAT_LIMIT) {
      fail(userId, 'This chat is full.');
      return;
    }
    const last = row.chatMessages[row.chatMessages.length - 1];
    if (last && last.by === userId && now - last.at < CHAT_GAP_MS) {
      fail(userId, 'Wait a moment before sending another message.');
      return;
    }
    row.chatMessages.push({ by: userId, text, at: now });
    row.updatedAt = now;
    save(row);
    broadcast(row, now);
  }

  function endRematches(userId) {
    for (const offer of [...rematches.values()]) {
      if (offer.by !== userId && offer.opponentId !== userId) continue;
      rematches.delete(offer.gameId);
      const otherId = offer.by === userId ? offer.opponentId : offer.by;
      const leftName = offer.by === userId ? offer.byName : offer.opponentName;
      send(otherId, { type: 'rematch', gameId: offer.gameId, state: 'left', username: leftName });
    }
  }

  function handleRematch(user, msg, now) {
    if (gameFor(user.id)) {
      fail(user.id, 'Finish the current game before a rematch.');
      return;
    }
    const gameId = typeof msg.gameId === 'string' ? msg.gameId : '';
    const stored = gameId ? finishedStmt.get(gameId) : null;
    if (!stored || stored.status !== 'finished' || (stored.white_id !== user.id && stored.black_id !== user.id)) {
      fail(user.id, 'That game cannot be rematched.');
      return;
    }
    const opponentId = stored.white_id === user.id ? stored.black_id : stored.white_id;
    const opponentName = stored.white_id === user.id ? stored.black_name : stored.white_name;
    const myName = stored.white_id === user.id ? stored.white_name : stored.black_name;
    const offer = rematches.get(gameId);
    if (msg.type === 'rematch-decline') {
      if (!offer || offer.opponentId !== user.id) {
        fail(user.id, 'There is no rematch to decline.');
        return;
      }
      rematches.delete(gameId);
      send(offer.by, { type: 'rematch', gameId, state: 'declined', username: myName });
      send(user.id, { type: 'rematch', gameId, state: 'idle', username: opponentName });
      return;
    }
    const incoming = offer && offer.by !== user.id;
    if (msg.type === 'rematch-accept' || (msg.type === 'rematch' && incoming)) {
      if (!offer || offer.by === user.id) {
        fail(user.id, 'There is no rematch to accept.');
        return;
      }
      if (!sockets.has(offer.by)) {
        rematches.delete(gameId);
        fail(user.id, 'Your opponent has left the game.');
        return;
      }
      if (gameFor(offer.by)) {
        fail(user.id, 'Your opponent is already in a game.');
        return;
      }
      rematches.delete(gameId);
      const offererWasWhite = stored.white_id === offer.by;
      const blackBase = Number.isInteger(stored.black_base_ms) ? stored.black_base_ms : stored.base_ms;
      startGame({
        userId: offer.by,
        username: offer.byName,
        baseMs: stored.base_ms,
        bMs: blackBase,
        incMs: stored.inc_ms,
        color: offererWasWhite ? 'b' : 'w',
      }, {
        userId: user.id,
        username: user.username,
        baseMs: stored.base_ms,
        bMs: blackBase,
        incMs: stored.inc_ms,
        color: offererWasWhite ? 'w' : 'b',
      }, now);
      return;
    }
    if (msg.type !== 'rematch') {
      fail(user.id, 'That action is not recognised.');
      return;
    }
    if (offer && offer.by === user.id) {
      send(user.id, { type: 'rematch', gameId, state: 'outgoing', username: opponentName });
      return;
    }
    if (!sockets.has(opponentId)) {
      fail(user.id, 'Your opponent has left the game.');
      return;
    }
    if (gameFor(opponentId)) {
      fail(user.id, 'Your opponent is already in a game.');
      return;
    }
    rematches.set(gameId, { gameId, by: user.id, byName: myName, opponentId, opponentName });
    send(user.id, { type: 'rematch', gameId, state: 'outgoing', username: opponentName });
    send(opponentId, { type: 'rematch', gameId, state: 'incoming', username: myName });
  }

  function disconnect(userId, sendFn, now = Date.now()) {
    const seat = sockets.get(userId);
    if (!seat || seat.send !== sendFn) return;
    sockets.delete(userId);
    seeks.delete(userId);
    endRematches(userId);
    const row = gameFor(userId);
    if (!row) return;
    disconnectedAt.set(userId, now);
    broadcast(row, now);
  }

  function closeSeat(seat, error) {
    try { seat.send({ type: 'error', error }); } catch { /* The socket may already be closed. */ }
    try { if (seat.close) seat.close(); } catch { /* Closing is optional for tests. */ }
  }

  return {
    connect(user, sendFn, closeFn) {
      const prev = sockets.get(user.id);
      sockets.set(user.id, { send: sendFn, user, close: typeof closeFn === 'function' ? closeFn : null });
      disconnectedAt.delete(user.id);
      if (prev && prev.send !== sendFn) closeSeat(prev, 'This account is open in another window. This window was disconnected.');
      const live = gameFor(user.id);
      const now = Date.now();
      if (live) broadcast(live, now);
      const recent = live ? null : recentFor(user.id, now);
      sendFn({
        type: 'welcome',
        user: { id: user.id, username: user.username },
        game: live ? view(live, user.id, now) : null,
        recent: recent ? view(recent, user.id, now) : null,
        ratings: readRatings(db, user.id),
      });
    },

    disconnect,

    /** True when sendFn belongs to the user's current socket. */
    owns(userId, sendFn) {
      const seat = sockets.get(userId);
      return Boolean(seat && seat.send === sendFn);
    },

    /**
     * Closes the user's socket after its session was deleted. `only` limits it
     * to one session and `except` keeps one session open.
     */
    signOut(userId, { only = null, except = null } = {}, now = Date.now()) {
      const seat = sockets.get(userId);
      if (!seat) return;
      const sessionId = seat.user && seat.user.sessionId;
      if (only != null && sessionId !== only) return;
      if (except != null && sessionId === except) return;
      disconnect(userId, seat.send, now);
      closeSeat(seat, 'You were signed out. Sign in again to play.');
    },

    retire(userId, now = Date.now()) {
      const wasSeeking = seeks.delete(userId);
      const row = gameFor(userId);
      if (row) {
        if ((row.ply || 0) === 0) abort(row, now);
        else {
          stopClock(row, now);
          const game = parseGame(row.gameJson);
          game.resign(sideOf(row, userId));
          finish(row, game, now);
        }
      }
      endRematches(userId);
      const seat = sockets.get(userId);
      sockets.delete(userId);
      disconnectedAt.delete(userId);
      if (!seat) return;
      try {
        if (wasSeeking) seat.send({ type: 'cancelled' });
        seat.send({ type: 'error', error: 'This account has been deleted.' });
      } catch { /* The socket may already be closed. */ }
      try { if (seat.close) seat.close(); } catch { /* Closing is optional for tests. */ }
    },

    command(user, msg, now = Date.now()) {
      if (!msg || typeof msg !== 'object') {
        fail(user.id, 'The message is not valid.');
        return;
      }
      if (msg.type === 'seek') {
        const row = gameFor(user.id);
        if (row) {
          fail(user.id, 'You are already in a game. Finish it or resign before starting another.');
          return;
        }
        const clock = clockFrom(msg.baseMs, msg.incMs, msg.bMs);
        if (!clock) {
          fail(user.id, ONLINE_CLOCK_ERROR);
          return;
        }
        if (msg.color !== 'w' && msg.color !== 'b' && msg.color !== 'random') {
          fail(user.id, 'Choose White, Black or Random.');
          return;
        }
        const mine = { userId: user.id, username: user.username, baseMs: clock.baseMs, bMs: clock.blackMs, incMs: clock.incMs, color: msg.color, label: clock.label };
        const waiting = [...seeks.values()].find((seek) => seek.userId !== user.id && sameClock(seek, mine) && colorsFit(seek.color, mine.color));
        seeks.delete(user.id);
        if (!waiting) {
          seeks.set(user.id, mine);
          send(user.id, { type: 'seeking', seek: { baseMs: mine.baseMs, bMs: mine.bMs, incMs: mine.incMs, color: mine.color, label: mine.label } });
          return;
        }
        startGame(waiting, mine, now);
        return;
      }
      if (msg.type === 'cancel') {
        if (seeks.delete(user.id)) {
          send(user.id, { type: 'cancelled' });
          return;
        }
        const row = gameFor(user.id);
        if (row && row.ply === 0) {
          abort(row, now);
          return;
        }
        if (row) fail(user.id, 'Resign to leave a game that has started.');
        else send(user.id, { type: 'cancelled' });
        return;
      }
      if (msg.type === 'rematch' || msg.type === 'rematch-accept' || msg.type === 'rematch-decline') {
        handleRematch(user, msg, now);
        return;
      }
      // Stored for a later review. It is not broadcast, and it does not change the clock or the rating.
      if (msg.type === 'focus') {
        const seated = gameFor(user.id);
        if (!seated || seated.status !== 'live') return;
        if (msg.gameId && msg.gameId !== seated.id) return;
        if (typeof msg.away !== 'boolean') return;
        if (!Array.isArray(seated.focusEvents)) seated.focusEvents = [];
        const ply = seated.ply || 0;
        const lastEvent = seated.focusEvents[seated.focusEvents.length - 1];
        if (lastEvent && lastEvent.userId === user.id && lastEvent.away === msg.away && lastEvent.ply === ply) return;
        seated.focusEvents.push({ userId: user.id, ply, away: msg.away, at: now });
        if (seated.focusEvents.length > 200) seated.focusEvents.splice(0, seated.focusEvents.length - 200);
        seated.updatedAt = now;
        save(seated);
        return;
      }
      const row = gameFor(user.id);
      if (!row || (msg.gameId && msg.gameId !== row.id)) {
        fail(user.id, 'That game is not the one you are playing.');
        return;
      }
      const side = sideOf(row, user.id);
      if (msg.type === 'premove' || msg.type === 'premove-clear') {
        if (row.status !== 'live') {
          fail(user.id, 'The game is over.', premoveState(row, side));
          return;
        }
        const queue = queues(row)[side];
        const gens = generations(row);
        if (msg.type === 'premove-clear') {
          const generation = Number.isInteger(msg.generation) ? msg.generation : gens[side] + 1;
          gens[side] = generation;
          queue.length = 0;
          broadcast(row, now);
          return;
        }
        const generation = Number.isInteger(msg.generation) ? msg.generation : gens[side];
        if (generation !== gens[side]) {
          fail(user.id, 'That premove was cancelled.', premoveState(row, side));
          return;
        }
        if (row.turn === side) {
          fail(user.id, 'Premoves are kept while the opponent is to move.', premoveState(row, side));
          return;
        }
        if (queue.length >= PREMOVE_LIMIT) {
          fail(user.id, 'Five premoves are already queued.', premoveState(row, side));
          return;
        }
        if (!premoveAllowed(parseGame(row.gameJson).position, side, queue, msg.uci)) {
          fail(user.id, 'That premove is not possible.', premoveState(row, side));
          return;
        }
        queue.push(String(msg.uci));
        broadcast(row, now);
        return;
      }
      if (msg.type === 'move') {
        if (row.turn !== side) {
          fail(user.id, 'It is not your turn.');
          return;
        }
        const elapsed = Math.max(0, now - (row.turnStartedAt == null ? now : row.turnStartedAt));
        const outcome = applyPlayed(row, side, msg.uci, elapsed, now);
        if (outcome === 'flag' || outcome === 'finished') return;
        if (outcome !== 'ok') {
          fail(user.id, outcome);
          return;
        }
        queues(row)[side] = [];
        drainPremoves(row, now);
        if (row.status !== 'live') return;
        save(row);
        broadcast(row, now);
        return;
      }
      if (msg.type === 'resign') {
        stopClock(row, now);
        const game = parseGame(row.gameJson);
        game.resign(side);
        finish(row, game, now);
        return;
      }
      if (msg.type === 'draw') {
        if (row.drawOffer && row.drawOffer !== side) {
          stopClock(row, now);
          const game = parseGame(row.gameJson);
          game.drawByAgreement();
          finish(row, game, now);
          return;
        }
        row.drawOffer = side;
        row.updatedAt = now;
        save(row);
        broadcast(row, now);
        return;
      }
      if (msg.type === 'decline') {
        if (row.drawOffer && row.drawOffer !== side) {
          row.drawOffer = null;
          row.updatedAt = now;
          save(row);
          broadcast(row, now);
        }
        return;
      }
      if (msg.type === 'chat-request' || msg.type === 'chat-accept' || msg.type === 'chat-decline' || msg.type === 'chat') {
        handleChat(row, user.id, msg, now);
        return;
      }
      fail(user.id, 'That action is not recognised.');
    },

    activeSummary(userId) {
      const row = gameFor(userId);
      if (!row || row.status !== 'live') return null;
      const you = sideOf(row, userId);
      return {
        id: row.id,
        opponent: you === 'w' ? row.blackName : row.whiteName,
        ply: row.ply || 0,
      };
    },

    startPaired(from, to, spec, now = Date.now()) {
      if (gameFor(from.id)) return { error: 'You are already in a game. Finish it or resign before starting another.' };
      if (gameFor(to.id)) return { error: 'That player is already in a game.' };
      const clock = clockFrom(spec.baseMs, spec.incMs, spec.bMs);
      if (!clock) return { error: ONLINE_CLOCK_ERROR };
      if (spec.color !== 'w' && spec.color !== 'b' && spec.color !== 'random') {
        return { error: 'Choose White, Black or Random.' };
      }
      const otherColor = spec.color === 'w' ? 'b' : spec.color === 'b' ? 'w' : 'random';
      const row = startGame(
        { userId: from.id, username: from.username, baseMs: clock.baseMs, bMs: clock.blackMs, incMs: clock.incMs, color: spec.color },
        { userId: to.id, username: to.username, baseMs: clock.baseMs, bMs: clock.blackMs, incMs: clock.incMs, color: otherColor },
        now,
      );
      return { id: row ? row.id : null };
    },

    tick(now = Date.now()) {
      if (now - lastRatingRetry >= RATING_RETRY_MS) {
        lastRatingRetry = now;
        retryRatings(now);
      }
      for (const row of [...games.values()]) {
        if (row.status !== 'live') continue;
        if (row.turnStartedAt != null) {
          const remaining = row.turn === 'w' ? row.wMs : row.bMs;
          if (now - row.turnStartedAt >= remaining) {
            flag(row, now);
            continue;
          }
        }
        for (const userId of [row.whiteId, row.blackId]) {
          const leftAt = disconnectedAt.get(userId);
          if (leftAt == null || sockets.has(userId)) continue;
          const other = opponentId(row, userId);
          if (!sockets.has(other)) continue;
          const grace = row.ply === 0 ? ABORT_GRACE_MS : FORFEIT_GRACE_MS;
          if (now - leftAt < grace) continue;
          if (row.ply === 0) abort(row, now);
          else {
            stopClock(row, now);
            const game = parseGame(row.gameJson);
            game.resign(sideOf(row, userId));
            const json = game.toJSON();
            if (json.resultInfo) json.resultInfo.reason = 'disconnect';
            row.gameJson = JSON.stringify(json);
            finish(row, parseGame(json), now);
          }
          break;
        }
      }
    },
  };
}
