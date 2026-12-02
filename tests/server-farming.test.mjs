// Rating farming: a pair that keeps playing one-sided games stops changing ratings.
// Run: node tests/server-farming.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../server/db.mjs';
import {
  FARM_DOMINANCE, FARM_MAX_GAMES, FARM_NOTE, FARM_WINDOW_MS, pairHistory,
} from '../server/farming.mjs';
import { createLive } from '../server/live.mjs';
import { rateGame, readRatings } from '../server/ratings.mjs';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('ok   ' + name); }
  catch (err) { failed++; console.log('FAIL ' + name + '\n     ' + (err && err.stack || err)); }
}

const DAY = 24 * 60 * 60 * 1000;
const NOW = 100 * DAY;
const BLITZ = { baseMs: 300000, incMs: 0 };
const BULLET = { baseMs: 60000, incMs: 0 };
let serial = 0;

function addGame(db, { clock = BLITZ, white = 'Ada', black = 'Bea', result = '1-0', at = NOW - 1000, moves = 1 } = {}) {
  serial += 1;
  db.prepare(`INSERT INTO live_games (
    id, base_ms, inc_ms, white_id, black_id, white_name, black_name, game_json, w_ms, b_ms,
    status, result, created_at, updated_at, move_times_json
  ) VALUES (?, ?, ?, ?, ?, ?, ?, '{}', 0, 0, 'finished', ?, ?, ?, ?)`).run(
    `g${serial}`, clock.baseMs, clock.incMs, white, black, white, black, result, at, at,
    JSON.stringify(Array.from({ length: moves }, () => 500)),
  );
}

function score(db, { pace = 'blitz', result = '1-0', white = 'Ada', black = 'Bea' } = {}) {
  serial += 1;
  return rateGame(db, {
    gameId: `current${serial}`, pace, whiteId: white, blackId: black, result, now: NOW, whiteName: white, blackName: black,
  });
}

await test('the thresholds are kept in one place', () => {
  assert.equal(FARM_WINDOW_MS, 7 * DAY);
  assert.equal(FARM_MAX_GAMES, 3);
  assert.equal(FARM_DOMINANCE, 0.9);
});

await test('a pair at the threshold stays rated', () => {
  const db = openDatabase(':memory:');
  for (let i = 0; i < FARM_MAX_GAMES; i++) addGame(db, { result: '1-0' });
  const out = score(db);
  assert.equal(out.Ada.unrated, undefined);
  assert.ok(out.Ada.delta > 0 && out.Bea.delta < 0);
  assert.equal(readRatings(db, 'Ada').blitz.games, 1);
  db.close();
});

await test('a pair over the threshold with one winner is unrated and nothing changes', () => {
  const db = openDatabase(':memory:');
  for (let i = 0; i < FARM_MAX_GAMES + 1; i++) addGame(db, { result: i % 2 ? '1-0' : '0-1', white: i % 2 ? 'Ada' : 'Bea', black: i % 2 ? 'Bea' : 'Ada' });
  // Ada won all four, as White and as Black.
  const out = score(db, { result: '0-1', white: 'Bea', black: 'Ada' });
  assert.equal(out.Ada.unrated, FARM_NOTE);
  assert.equal(out.Bea.unrated, FARM_NOTE);
  assert.equal(out.Ada.delta, 0);
  assert.equal(out.Bea.delta, 0);
  assert.equal(out.Ada.after, 1500);
  assert.equal(readRatings(db, 'Ada').blitz.games, 0);
  assert.equal(readRatings(db, 'Bea').blitz.games, 0);
  assert.equal(out.Ada.document.blitz.games, 0);
  db.close();
});

await test('the result of the new game does not matter once the pair is farming', () => {
  const db = openDatabase(':memory:');
  for (let i = 0; i < 4; i++) addGame(db, { result: '1-0' });
  const out = score(db, { result: '0-1' });
  assert.equal(out.Ada.unrated, FARM_NOTE);
  assert.equal(readRatings(db, 'Bea').blitz.games, 0);
  db.close();
});

await test('a balanced pair stays rated however many games they play', () => {
  const db = openDatabase(':memory:');
  for (let i = 0; i < 6; i++) addGame(db, { result: i % 2 ? '1-0' : '0-1' });
  const out = score(db);
  assert.equal(out.Ada.unrated, undefined);
  assert.equal(readRatings(db, 'Ada').blitz.games, 1);
  db.close();
});

await test('draws do not count as wins, so a drawn series stays rated', () => {
  const db = openDatabase(':memory:');
  for (let i = 0; i < 5; i++) addGame(db, { result: '1/2-1/2' });
  assert.equal(score(db).Ada.unrated, undefined);
  db.close();
});

await test('nearly all wins count: nine of ten is farming and eight of ten is not', () => {
  const nine = openDatabase(':memory:');
  for (let i = 0; i < 9; i++) addGame(nine, { result: '1-0' });
  addGame(nine, { result: '0-1' });
  assert.equal(score(nine).Ada.unrated, FARM_NOTE);
  nine.close();
  const eight = openDatabase(':memory:');
  for (let i = 0; i < 8; i++) addGame(eight, { result: '1-0' });
  addGame(eight, { result: '0-1' });
  addGame(eight, { result: '0-1' });
  assert.equal(score(eight).Ada.unrated, undefined);
  eight.close();
});

await test('each pace is counted separately', () => {
  const db = openDatabase(':memory:');
  for (let i = 0; i < 4; i++) addGame(db, { clock: BLITZ, result: '1-0' });
  assert.equal(score(db, { pace: 'bullet' }).Ada.unrated, undefined);
  assert.equal(readRatings(db, 'Ada').bullet.games, 1);
  assert.equal(score(db, { pace: 'blitz' }).Ada.unrated, FARM_NOTE);
  assert.equal(pairHistory(db, { pace: 'bullet', whiteId: 'Ada', blackId: 'Bea', now: NOW }).games, 0);
  addGame(db, { clock: BULLET, result: '1-0' });
  assert.equal(pairHistory(db, { pace: 'bullet', whiteId: 'Ada', blackId: 'Bea', now: NOW }).games, 1);
  assert.equal(pairHistory(db, { pace: 'blitz', whiteId: 'Ada', blackId: 'Bea', now: NOW }).games, 4);
  db.close();
});

await test('games older than the window and games with other players do not count', () => {
  const db = openDatabase(':memory:');
  for (let i = 0; i < 4; i++) addGame(db, { result: '1-0', at: NOW - FARM_WINDOW_MS - 1000 });
  for (let i = 0; i < 4; i++) addGame(db, { result: '1-0', black: 'Cyd' });
  assert.equal(score(db).Ada.unrated, undefined);
  db.close();
});

await test('fast losses count: a game that ended after one move counts toward the pair', () => {
  const db = openDatabase(':memory:');
  for (let i = 0; i < 4; i++) addGame(db, { result: '1-0', moves: 1 });
  assert.equal(pairHistory(db, { pace: 'blitz', whiteId: 'Ada', blackId: 'Bea', now: NOW }).farming, true);
  db.close();
});

await test('a game with no moves, or one that is not finished, does not count', () => {
  const db = openDatabase(':memory:');
  for (let i = 0; i < 4; i++) addGame(db, { result: '1-0', moves: 0 });
  db.prepare(`UPDATE live_games SET status = 'aborted'`).run();
  addGame(db, { result: '1-0' });
  assert.equal(pairHistory(db, { pace: 'blitz', whiteId: 'Ada', blackId: 'Bea', now: NOW }).games, 1);
  db.close();
});

await test('a game being retried is not counted against itself', () => {
  const db = openDatabase(':memory:');
  for (let i = 0; i < 3; i++) addGame(db, { result: '1-0' });
  addGame(db, { result: '1-0' });
  const own = `g${serial}`;
  const out = rateGame(db, { gameId: own, pace: 'blitz', whiteId: 'Ada', blackId: 'Bea', result: '1-0', now: NOW, whiteName: 'Ada', blackName: 'Bea' });
  assert.equal(out.Ada.unrated, undefined);
  db.close();
});

await test('a database from before the note column is migrated and keeps its games', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ornate-farm-'));
  const file = path.join(dir, 'old.sqlite');
  const first = openDatabase(file);
  addGame(first, { result: '1-0' });
  first.exec('ALTER TABLE live_games DROP COLUMN rating_note');
  first.exec('PRAGMA user_version = 15');
  first.close();
  const db = openDatabase(file);
  const cols = db.prepare('PRAGMA table_info(live_games)').all().map((col) => col.name);
  assert.ok(cols.includes('rating_note'));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM live_games').get().n, 1);
  assert.equal(db.prepare('SELECT rating_note FROM live_games').get().rating_note, null);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

await test('in a live game the fifth one-sided game is unrated and says so', () => {
  const db = openDatabase(':memory:');
  const live = createLive(db);
  const inbox = { Ada: [], Bea: [] };
  const ada = { id: 'Ada', username: 'Ada' };
  const bea = { id: 'Bea', username: 'Bea' };
  live.connect(ada, (msg) => inbox.Ada.push(msg));
  live.connect(bea, (msg) => inbox.Bea.push(msg));
  const lastGame = (name) => [...inbox[name]].reverse().find((msg) => msg.type === 'game').game;
  const t0 = 5_000_000;
  const outcomes = [];
  for (let i = 0; i < FARM_MAX_GAMES + 2; i++) {
    const at = t0 + i * 10000;
    live.command(ada, { type: 'seek', baseMs: 300000, incMs: 0, color: 'w' }, at);
    live.command(bea, { type: 'seek', baseMs: 300000, incMs: 0, color: 'b' }, at);
    const id = lastGame('Ada').id;
    live.command(ada, { type: 'move', gameId: id, uci: 'e2e4' }, at + 10);
    live.command(bea, { type: 'resign', gameId: id }, at + 20);
    outcomes.push({ id, rating: lastGame('Ada').rating });
  }
  assert.equal(outcomes[3].rating.unrated, undefined);
  assert.equal(outcomes[4].rating.unrated, FARM_NOTE);
  assert.equal(outcomes[4].rating.delta, 0);
  assert.equal(readRatings(db, 'Ada').blitz.games, 4);
  assert.equal(readRatings(db, 'Bea').blitz.games, 4);
  assert.equal(db.prepare('SELECT rating_note FROM live_games WHERE id = ?').get(outcomes[4].id).rating_note, FARM_NOTE);
  assert.equal(db.prepare('SELECT rating_note FROM live_games WHERE id = ?').get(outcomes[3].id).rating_note, null);
  assert.equal(db.prepare('SELECT rating_pending FROM live_games WHERE id = ?').get(outcomes[4].id).rating_pending, 0);
  db.close();
});

console.log(`\nRating farming tests: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
