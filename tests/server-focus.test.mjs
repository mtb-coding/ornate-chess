// Tab-focus reports. A signal is stored and does not change a rating or a leaderboard.
// Run: node tests/server-focus.test.mjs
import assert from 'node:assert/strict';
import { openDatabase } from '../server/db.mjs';
import { focusAwayMoves, leaderboard, recordFocusSignals } from '../server/cheat.mjs';
import { createLive } from '../server/live.mjs';
import { runReview } from '../server/jobs.mjs';

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try { await fn(); passed += 1; console.log(`ok   ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL ${name}\n  ${err.stack || err.message}`); }
}

function seat(name) {
  const inbox = [];
  return { user: { id: name, username: name }, inbox, send(msg) { inbox.push(msg); } };
}

function last(player, type) {
  for (let i = player.inbox.length - 1; i >= 0; i -= 1) {
    if (!type || player.inbox[i].type === type) return player.inbox[i];
  }
  return null;
}

function strong(index, extra = {}) {
  return {
    ply: index + 1,
    color: 'w',
    uci: 'e2e4',
    bestUci: 'e2e4',
    isBook: false,
    forced: false,
    legalCount: 20,
    ...extra,
  };
}

await test('an away report counts the move index, not the one-based ply', () => {
  const moves = [
    strong(0),
    strong(1, { isBook: true }),
    strong(2, { forced: true }),
    strong(3, { legalCount: 1 }),
    strong(4),
    strong(5, { uci: 'd2d4', bestUci: 'e2e4' }),
    strong(6),
  ];
  const events = [
    { userId: 'ada', ply: 0, away: true },
    { userId: 'ada', ply: 1, away: true },
    { userId: 'ada', ply: 4, away: true },
    { userId: 'ada', ply: 5, away: false },
    { userId: 'ada', ply: 6, away: true },
    { userId: 'bea', ply: 4, away: true },
  ];
  const count = focusAwayMoves(moves, events, 'ada', 'w');
  assert.equal(count.strong, 3);
  assert.equal(count.away, 3);
  assert.deepEqual(focusAwayMoves(moves, events, 'bea', 'b'), { strong: 0, away: 0 });
});

await test('three away engine-matching moves are recorded and do not hide a leaderboard name', () => {
  const db = openDatabase(':memory:');
  db.prepare('INSERT INTO users (id, username, username_fold, password_hash, created_at) VALUES (?, ?, ?, ?, 1)')
    .run('ada', 'Ada', 'ada', 'x');
  db.prepare('INSERT INTO users (id, username, username_fold, password_hash, created_at) VALUES (?, ?, ?, ?, 1)')
    .run('bea', 'Bea', 'bea', 'x');
  db.prepare(`INSERT INTO pace_ratings (
    user_id, pace, rating, deviation, volatility, games, wins, draws, losses, peak,
    white_json, black_json, history_json, updated_at
  ) VALUES ('ada', 'blitz', 1600, 80, 0.06, 12, 7, 3, 2, 1600, '{}', '{}', '[]', 1)`).run();
  const moves = [strong(0), strong(1), strong(2), strong(3)];
  const events = [0, 1, 2].map((ply) => ({ userId: 'ada', ply, away: true }));
  const saved = recordFocusSignals(db, {
    gameId: 'game-1', whiteId: 'ada', blackId: 'bea', pace: 'blitz', moves, events, now: 10,
  });
  assert.equal(saved.signals, 1);
  const row = db.prepare('SELECT pace, strong_moves, away_moves FROM focus_signals WHERE game_id = ? AND user_id = ?').get('game-1', 'ada');
  assert.equal(row.pace, 'blitz');
  assert.equal(row.strong_moves, 4);
  assert.equal(row.away_moves, 3);
  const board = leaderboard(db, 'blitz', 'ada');
  assert.equal(board.you.held, false);
  assert.equal(board.players.length, 1);
  assert.equal(board.players[0].username, 'Ada');
  const quieter = recordFocusSignals(db, {
    gameId: 'game-1', whiteId: 'ada', blackId: 'bea', pace: 'blitz', moves, events: events.slice(0, 2), now: 11,
  });
  assert.equal(quieter.signals, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM focus_signals').get().n, 0);
  const ignored = recordFocusSignals(db, {
    gameId: 'game-1', whiteId: 'ada', blackId: 'bea', pace: 'casual', moves, events, now: 12,
  });
  assert.equal(ignored.signals, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM focus_signals').get().n, 0);
  db.close();
});

await test('a focus report is stored on the game and is not sent to either player', () => {
  const db = openDatabase(':memory:');
  const live = createLive(db);
  const white = seat('Ada');
  const black = seat('Bea');
  const outsider = seat('Cal');
  live.connect(white.user, white.send);
  live.connect(black.user, black.send);
  live.connect(outsider.user, outsider.send);
  const t0 = 3_000_000;
  live.command(white.user, { type: 'seek', baseMs: 180000, incMs: 2000, color: 'w' }, t0);
  live.command(black.user, { type: 'seek', baseMs: 180000, incMs: 2000, color: 'b' }, t0);
  const id = last(white, 'game').game.id;
  white.inbox.length = 0;
  black.inbox.length = 0;
  const before = outsider.inbox.length;
  live.command(white.user, { type: 'focus', gameId: id, away: true }, t0 + 1);
  live.command(white.user, { type: 'focus', gameId: id, away: true }, t0 + 2);
  live.command(white.user, { type: 'focus', gameId: id, away: 'yes' }, t0 + 3);
  live.command(outsider.user, { type: 'focus', gameId: id, away: true }, t0 + 4);
  assert.equal(white.inbox.length, 0);
  assert.equal(black.inbox.length, 0);
  assert.equal(outsider.inbox.length, before);
  let stored = JSON.parse(db.prepare('SELECT focus_json FROM live_games WHERE id = ?').get(id).focus_json);
  assert.equal(stored.length, 1);
  assert.equal(stored[0].userId, 'Ada');
  assert.equal(stored[0].ply, 0);
  assert.equal(stored[0].away, true);
  for (let i = 0; i < 200; i += 1) {
    live.command(white.user, { type: 'focus', gameId: id, away: i % 2 === 1 }, t0 + 10 + i);
  }
  stored = JSON.parse(db.prepare('SELECT focus_json FROM live_games WHERE id = ?').get(id).focus_json);
  assert.equal(stored.length, 200);
  live.command(white.user, { type: 'resign', gameId: id }, t0 + 500);
  const finished = JSON.parse(db.prepare('SELECT focus_json FROM live_games WHERE id = ?').get(id).focus_json);
  assert.equal(finished.length, 200);
  white.inbox.length = 0;
  live.command(white.user, { type: 'focus', gameId: id, away: false }, t0 + 600);
  assert.equal(white.inbox.length, 0);
  assert.equal(JSON.parse(db.prepare('SELECT focus_json FROM live_games WHERE id = ?').get(id).focus_json).length, 200);
  const shown = last(black, 'game').game;
  assert.equal(shown.focusEvents, undefined);
  assert.equal(shown.focus, undefined);
  db.close();
});

await test('a review records a signal when the tab was away before three engine-matching moves', async () => {
  const db = openDatabase(':memory:');
  const live = createLive(db);
  const white = seat('Ada');
  const black = seat('Bea');
  live.connect(white.user, white.send);
  live.connect(black.user, black.send);
  const t0 = 4_000_000;
  live.command(white.user, { type: 'seek', baseMs: 180000, incMs: 2000, color: 'w' }, t0);
  live.command(black.user, { type: 'seek', baseMs: 180000, incMs: 2000, color: 'b' }, t0);
  const id = last(white, 'game').game.id;
  const moves = ['a2a3', 'h7h6', 'a3a4', 'h6h5', 'b2b4', 'h5h4', 'b1c3'];
  moves.forEach((uci, index) => {
    const player = index % 2 === 0 ? white : black;
    if (player === white) live.command(white.user, { type: 'focus', gameId: id, away: true }, t0 + 10 + index);
    live.command(player.user, { type: 'move', gameId: id, uci }, t0 + 20 + index);
  });
  live.command(white.user, { type: 'resign', gameId: id }, t0 + 40);
  let call = 0;
  const result = await runReview(db, { payload_json: JSON.stringify({ gameId: id }) }, {
    now: t0 + 50,
    analyse: async () => {
      const move = moves[call] || 'a2a3';
      call += 1;
      return [
        { move, kind: 'cp', value: 30, pv: [move] },
        { move: 'a2a3', kind: 'cp', value: 0, pv: ['a2a3'] },
      ];
    },
  });
  assert.equal(result.focusSignals, 1);
  const row = db.prepare('SELECT user_id, pace, away_moves, strong_moves FROM focus_signals WHERE game_id = ?').get(id);
  assert.equal(row.user_id, 'Ada');
  assert.equal(row.pace, 'blitz');
  assert.equal(row.away_moves, 3);
  assert.equal(row.strong_moves, 3);
  db.close();
});

console.log(`\nFocus tests: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
