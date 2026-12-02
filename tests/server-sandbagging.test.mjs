// Sandbagging: repeated thrown losses stop changing ratings.
// Run: node tests/server-sandbagging.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../server/db.mjs';
import { FARM_NOTE } from '../server/farming.mjs';
import { createLive } from '../server/live.mjs';
import { rateGame, readRatings } from '../server/ratings.mjs';
import {
  SANDBAG_MAX_LOSSES, SANDBAG_MAX_OWN_MOVES, SANDBAG_NOTE, SANDBAG_WINDOW_MS,
  isThrownLoss, ownMoves, thrownLosses,
} from '../server/sandbagging.mjs';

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
let opponent = 0;

// A finished game that Sam lost as Black to a fresh opponent each time.
function addLoss(db, { clock = BLITZ, plies = 2, reason = 'resignation', at = NOW - 1000, loser = 'Sam', result = '1-0', white } = {}) {
  serial += 1;
  opponent += 1;
  const other = white || `Opp${opponent}`;
  const whiteId = result === '1-0' ? other : loser;
  const blackId = result === '1-0' ? loser : other;
  db.prepare(`INSERT INTO live_games (
    id, base_ms, inc_ms, white_id, black_id, white_name, black_name, game_json, w_ms, b_ms,
    status, result, result_reason, created_at, updated_at, move_times_json
  ) VALUES (?, ?, ?, ?, ?, ?, ?, '{}', 0, 0, 'finished', ?, ?, ?, ?, ?)`).run(
    `s${serial}`, clock.baseMs, clock.incMs, whiteId, blackId, whiteId, blackId, result, reason, at, at,
    JSON.stringify(Array.from({ length: plies }, () => 500)),
  );
}

function score(db, { pace = 'blitz', plies = 2, reason = 'resignation', result = '1-0', white = 'Newbie', black = 'Sam' } = {}) {
  serial += 1;
  return rateGame(db, {
    gameId: `current${serial}`, pace, whiteId: white, blackId: black, result, reason, plies, now: NOW, whiteName: white, blackName: black,
  });
}

await test('the thresholds are kept in one place', () => {
  assert.equal(SANDBAG_WINDOW_MS, 7 * DAY);
  assert.equal(SANDBAG_MAX_LOSSES, 3);
  assert.equal(SANDBAG_MAX_OWN_MOVES, 10);
});

await test('own moves are counted per side from the half-moves played', () => {
  assert.equal(ownMoves(3, 'w'), 2);
  assert.equal(ownMoves(3, 'b'), 1);
  assert.equal(ownMoves(20, 'b'), 10);
  assert.equal(isThrownLoss({ result: '1-0', reason: 'resignation', plies: 19 }), true);
  assert.equal(isThrownLoss({ result: '1-0', reason: 'resignation', plies: 20 }), false);
  assert.equal(isThrownLoss({ result: '0-1', reason: 'timeout', plies: 4 }), true);
  assert.equal(isThrownLoss({ result: '1-0', reason: 'checkmate', plies: 4 }), false);
  assert.equal(isThrownLoss({ result: '1/2-1/2', reason: 'agreement', plies: 4 }), false);
});

await test('a player at the threshold stays rated', () => {
  const db = openDatabase(':memory:');
  for (let i = 0; i < SANDBAG_MAX_LOSSES; i++) addLoss(db);
  const out = score(db);
  assert.equal(out.Sam.unrated, undefined);
  assert.ok(out.Sam.delta < 0);
  assert.equal(readRatings(db, 'Sam').blitz.games, 1);
  db.close();
});

await test('a player over the threshold has the next thrown loss unrated and nothing changes', () => {
  const db = openDatabase(':memory:');
  for (let i = 0; i < SANDBAG_MAX_LOSSES + 1; i++) addLoss(db);
  const out = score(db);
  assert.equal(out.Sam.unrated, SANDBAG_NOTE);
  assert.equal(out.Newbie.unrated, SANDBAG_NOTE);
  assert.equal(out.Sam.delta, 0);
  assert.equal(out.Newbie.delta, 0);
  assert.equal(readRatings(db, 'Sam').blitz.games, 0);
  assert.equal(readRatings(db, 'Newbie').blitz.games, 0);
  db.close();
});

await test('timeouts count as thrown losses and the colour of the loser does not matter', () => {
  const db = openDatabase(':memory:');
  for (let i = 0; i < 4; i++) addLoss(db, { reason: 'timeout', result: i % 2 ? '1-0' : '0-1' });
  assert.equal(thrownLosses(db, { pace: 'blitz', userId: 'Sam', now: NOW }), 4);
  const out = score(db, { reason: 'timeout', result: '0-1', white: 'Sam', black: 'Newbie' });
  assert.equal(out.Sam.unrated, SANDBAG_NOTE);
  db.close();
});

await test('a normal long loss stays rated even after many thrown losses', () => {
  const db = openDatabase(':memory:');
  for (let i = 0; i < 6; i++) addLoss(db);
  const out = score(db, { plies: 60 });
  assert.equal(out.Sam.unrated, undefined);
  assert.equal(readRatings(db, 'Sam').blitz.games, 1);
  db.close();
});

await test('long losses and checkmates in the history are not counted', () => {
  const db = openDatabase(':memory:');
  for (let i = 0; i < 6; i++) addLoss(db, { plies: 60 });
  for (let i = 0; i < 6; i++) addLoss(db, { reason: 'checkmate' });
  assert.equal(thrownLosses(db, { pace: 'blitz', userId: 'Sam', now: NOW }), 0);
  assert.equal(score(db).Sam.unrated, undefined);
  db.close();
});

await test('winning the game never counts, even when the opponent threw it', () => {
  const db = openDatabase(':memory:');
  for (let i = 0; i < 6; i++) addLoss(db);
  const out = score(db, { result: '1-0', white: 'Sam', black: 'Newbie' });
  assert.equal(out.Sam.unrated, undefined);
  assert.ok(out.Sam.delta > 0);
  db.close();
});

await test('each pace is counted separately', () => {
  const db = openDatabase(':memory:');
  for (let i = 0; i < 4; i++) addLoss(db, { clock: BLITZ });
  assert.equal(score(db, { pace: 'bullet' }).Sam.unrated, undefined);
  assert.equal(readRatings(db, 'Sam').bullet.games, 1);
  assert.equal(score(db, { pace: 'blitz' }).Sam.unrated, SANDBAG_NOTE);
  assert.equal(thrownLosses(db, { pace: 'bullet', userId: 'Sam', now: NOW }), 0);
  addLoss(db, { clock: BULLET });
  assert.equal(thrownLosses(db, { pace: 'bullet', userId: 'Sam', now: NOW }), 1);
  db.close();
});

await test('losses older than the window stop counting', () => {
  const db = openDatabase(':memory:');
  for (let i = 0; i < 4; i++) addLoss(db, { at: NOW - SANDBAG_WINDOW_MS - 1000 });
  assert.equal(score(db).Sam.unrated, undefined);
  const db2 = openDatabase(':memory:');
  for (let i = 0; i < 4; i++) addLoss(db2, { at: NOW - SANDBAG_WINDOW_MS + 1000 });
  assert.equal(score(db2).Sam.unrated, SANDBAG_NOTE);
  db.close();
  db2.close();
});

await test('a game being retried is not counted against itself', () => {
  const db = openDatabase(':memory:');
  for (let i = 0; i < 4; i++) addLoss(db);
  const own = `s${serial}`;
  const out = rateGame(db, {
    gameId: own, pace: 'blitz', whiteId: 'Opp4', blackId: 'Sam', result: '1-0', reason: 'resignation', plies: 2, now: NOW, whiteName: 'Opp4', blackName: 'Sam',
  });
  assert.equal(out.Sam.unrated, undefined);
  db.close();
});

await test('when both checks apply, the farming mark is kept', () => {
  const db = openDatabase(':memory:');
  for (let i = 0; i < 4; i++) addLoss(db, { white: 'Newbie' });
  const out = score(db);
  assert.equal(out.Sam.unrated, FARM_NOTE);
  db.close();
});

await test('no new column is needed: an old database keeps working and uses the existing note', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ornate-sandbag-'));
  const file = path.join(dir, 'old.sqlite');
  const first = openDatabase(file);
  addLoss(first);
  first.exec('ALTER TABLE live_games DROP COLUMN rating_note');
  first.exec('PRAGMA user_version = 15');
  first.close();
  const db = openDatabase(file);
  assert.equal(thrownLosses(db, { pace: 'blitz', userId: 'Sam', now: NOW }), 1);
  assert.equal(db.prepare('SELECT rating_note FROM live_games').get().rating_note, null);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

await test('in a live game the fifth quick resignation is unrated and is saved with the note', () => {
  const db = openDatabase(':memory:');
  const live = createLive(db);
  const inbox = {};
  const sam = { id: 'Sam', username: 'Sam' };
  inbox.Sam = [];
  live.connect(sam, (msg) => inbox.Sam.push(msg));
  const lastGame = () => [...inbox.Sam].reverse().find((msg) => msg.type === 'game').game;
  const t0 = 5_000_000;
  const outcomes = [];
  for (let i = 0; i < SANDBAG_MAX_LOSSES + 2; i++) {
    const foe = { id: `Foe${i}`, username: `Foe${i}` };
    inbox[foe.id] = [];
    live.connect(foe, (msg) => inbox[foe.id].push(msg));
    const at = t0 + i * 10000;
    live.command(foe, { type: 'seek', baseMs: 300000, incMs: 0, color: 'w' }, at);
    live.command(sam, { type: 'seek', baseMs: 300000, incMs: 0, color: 'b' }, at);
    const id = lastGame().id;
    live.command(foe, { type: 'move', gameId: id, uci: 'e2e4' }, at + 10);
    live.command(sam, { type: 'resign', gameId: id }, at + 20);
    outcomes.push({ id, rating: lastGame().rating });
  }
  assert.equal(outcomes[3].rating.unrated, undefined);
  assert.equal(outcomes[4].rating.unrated, SANDBAG_NOTE);
  assert.equal(outcomes[4].rating.delta, 0);
  assert.equal(readRatings(db, 'Sam').blitz.games, 4);
  assert.equal(db.prepare('SELECT rating_note FROM live_games WHERE id = ?').get(outcomes[4].id).rating_note, SANDBAG_NOTE);
  assert.equal(db.prepare('SELECT rating_note FROM live_games WHERE id = ?').get(outcomes[3].id).rating_note, null);
  db.close();
});

console.log(`\nSandbagging tests: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
