// Sockets, seeks, abort clocks, restarts, codes, review cap and ratings.
// Run: node tests/server-sessions.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../server/db.mjs';
import { ABORT_GRACE_MS, createLive } from '../server/live.mjs';
import { readRatings } from '../server/ratings.mjs';
import { register, requestEmailChange, requestPasswordChange } from '../server/auth.mjs';
import { putSync } from '../server/sync.mjs';
import { startTestServer } from './server-harness.mjs';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('ok   ' + name); }
  catch (err) { failed++; console.log('FAIL ' + name + '\n     ' + (err && err.stack || err)); }
}

function seat(name, sessionId = 's-' + name) {
  const inbox = [];
  const s = { user: { id: name, username: name, sessionId }, inbox, closed: 0 };
  s.send = (msg) => inbox.push(msg);
  s.close = () => { s.closed++; };
  return s;
}
const last = (p, type) => [...p.inbox].reverse().find((m) => !type || m.type === type) || null;
const connect = (live, p) => live.connect(p.user, p.send, p.close);

function pair(live, a, b, t, baseMs = 60000) {
  live.command(a.user, { type: 'seek', baseMs, incMs: 0, color: 'w' }, t);
  live.command(b.user, { type: 'seek', baseMs, incMs: 0, color: 'b' }, t);
  return last(a, 'game').game.id;
}

await test('a second window closes the first socket, which no longer owns the seat (15)', () => {
  const db = openDatabase(':memory:');
  const live = createLive(db);
  const first = seat('Ada');
  const second = seat('Ada');
  connect(live, first);
  connect(live, second);
  assert.equal(first.closed, 1);
  assert.match(last(first, 'error').error, /another window/);
  assert.equal(live.owns('Ada', first.send), false);
  assert.equal(live.owns('Ada', second.send), true);
  live.retire('Ada');
  assert.equal(second.closed, 1);
  db.close();
});

await test('signing out closes the socket of the deleted session only (16)', () => {
  const db = openDatabase(':memory:');
  const live = createLive(db);
  const a = seat('Bea', 'one');
  const b = seat('Cy', 'two');
  connect(live, a);
  connect(live, b);
  pair(live, a, b, 1000);
  live.signOut('Bea', { only: 'other' });
  assert.equal(a.closed, 0);
  live.signOut('Bea', { except: 'one' });
  assert.equal(a.closed, 0);
  live.signOut('Bea', { only: 'one' }, 2000);
  assert.equal(a.closed, 1);
  assert.equal(live.owns('Bea', a.send), false);
  assert.equal(last(b, 'game').game.opponentConnected, false);
  db.close();
});

await test('a rematch cancels the open seek, so nobody can pair with a player in a game (18)', () => {
  const db = openDatabase(':memory:');
  const live = createLive(db);
  const a = seat('Dee');
  const b = seat('Eli');
  const c = seat('Fox');
  [a, b, c].forEach((p) => connect(live, p));
  const id = pair(live, a, b, 1000);
  live.command(a.user, { type: 'resign', gameId: id }, 2000);
  live.command(a.user, { type: 'seek', baseMs: 300000, incMs: 0, color: 'random' }, 3000);
  assert.ok(last(a, 'seeking'));
  live.command(b.user, { type: 'rematch', gameId: id }, 3100);
  live.command(a.user, { type: 'rematch-accept', gameId: id }, 3200);
  const rematch = last(a, 'game').game;
  assert.notEqual(rematch.id, id);
  assert.equal(rematch.status, 'live');
  live.command(c.user, { type: 'seek', baseMs: 300000, incMs: 0, color: 'random' }, 3300);
  assert.ok(last(c, 'seeking'), 'Fox waits instead of joining Dee');
  assert.equal(last(c, 'game'), null);
  db.close();
});

await test('a game started for an absent player starts the abort clock, and an old disconnect time is not reused (17)', () => {
  const db = openDatabase(':memory:');
  const live = createLive(db);
  const a = seat('Gus');
  const b = seat('Hal');
  connect(live, a);
  connect(live, b);
  const first = pair(live, a, b, 1000);
  live.command(a.user, { type: 'move', gameId: first, uci: 'e2e4' }, 1100);
  live.disconnect('Hal', b.send, 1200);
  live.command(a.user, { type: 'resign', gameId: first }, 1300);
  const t0 = 500_000;
  const started = live.startPaired(a.user, b.user, { baseMs: 300000, incMs: 0, color: 'w' }, t0);
  assert.ok(started.id);
  live.tick(t0 + 1000);
  assert.equal(last(a, 'game').game.id, started.id);
  assert.equal(last(a, 'aborted'), null, 'not aborted from the old disconnect time');
  live.tick(t0 + ABORT_GRACE_MS + 1);
  assert.equal(last(a, 'aborted').gameId, started.id);
  db.close();
});

await test('a restart does not charge the downtime to the side to move (10)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ornate-restart-'));
  const file = path.join(dir, 'db.sqlite');
  const db = openDatabase(file);
  const live = createLive(db);
  const a = seat('Ivy');
  const b = seat('Jo');
  connect(live, a);
  connect(live, b);
  const id = pair(live, a, b, 1000);
  live.command(a.user, { type: 'move', gameId: id, uci: 'e2e4' }, 2000);
  db.close();
  const db2 = openDatabase(file);
  const restarted = createLive(db2);
  const a2 = seat('Ivy');
  const b2 = seat('Jo');
  connect(restarted, a2);
  connect(restarted, b2);
  restarted.tick(Date.now() + 1000);
  const view = last(b2, 'game').game;
  assert.equal(view.status, 'live');
  assert.equal(view.bMs, 60000);
  assert.ok(view.turnStartedAt >= Date.now() - 5000, 'the turn restarts at server start');
  db2.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

await test('a failed rating keeps the game finished and is retried once (22)', () => {
  const db = openDatabase(':memory:');
  const live = createLive(db);
  const a = seat('Kim');
  const b = seat('Lu');
  connect(live, a);
  connect(live, b);
  db.exec(`CREATE TEMP TRIGGER fail_rating BEFORE INSERT ON pace_ratings BEGIN SELECT RAISE(ABORT, 'rating store is down'); END`);
  live.tick(1); // the first tick runs the retry pass; nothing is pending yet
  const id = pair(live, a, b, 1000, 300000);
  live.command(a.user, { type: 'move', gameId: id, uci: 'e2e4' }, 1100);
  const error = console.error;
  console.error = () => {};
  try { live.command(a.user, { type: 'resign', gameId: id }, 1200); } finally { console.error = error; }
  const stored = db.prepare('SELECT status, rating_pending FROM live_games WHERE id = ?').get(id);
  assert.deepEqual({ ...stored }, { status: 'finished', rating_pending: 1 });
  assert.equal(readRatings(db, 'Kim').blitz.games, 0);
  db.exec('DROP TRIGGER fail_rating');
  live.tick(1 + 60_000);
  live.tick(1 + 120_000);
  assert.equal(db.prepare('SELECT rating_pending FROM live_games WHERE id = ?').get(id).rating_pending, 0);
  assert.equal(readRatings(db, 'Kim').blitz.games, 1);
  assert.equal(readRatings(db, 'Lu').blitz.games, 1);
  const id2 = pair(live, a, b, 200_000, 300000);
  live.command(a.user, { type: 'move', gameId: id2, uci: 'e2e4' }, 200_100);
  live.command(b.user, { type: 'resign', gameId: id2 }, 200_200);
  assert.equal(db.prepare('SELECT rating_pending FROM live_games WHERE id = ?').get(id2).rating_pending, 0);
  assert.equal(readRatings(db, 'Kim').blitz.games, 2);
  db.close();
});

await test('two code requests at the same time cannot both pass the wait (21)', async () => {
  const db = openDatabase(':memory:');
  const { user } = await register(db, { username: 'code_user', password: 'correct-horse', email: 'code_user@example.com' });
  const outbox = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server', 'data', 'outbox');
  const before = new Set(fs.existsSync(outbox) ? fs.readdirSync(outbox) : []);
  const now = Date.now();
  const both = await Promise.allSettled([
    requestPasswordChange(db, user.id, { current: 'correct-horse', next: 'battery-staple-1' }, now, { preview: true }),
    requestPasswordChange(db, user.id, { current: 'correct-horse', next: 'battery-staple-2' }, now, { preview: true }),
  ]);
  assert.deepEqual(both.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(both.find((r) => r.status === 'rejected').reason.status, 429);
  await assert.rejects(
    requestEmailChange(db, user.id, { current: 'correct-horse', email: 'other@example.com' }, now + 1000),
    (err) => err.status === 429,
  );
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM password_resets WHERE user_id = ?').get(user.id).n, 1);
  for (const name of fs.existsSync(outbox) ? fs.readdirSync(outbox) : []) if (!before.has(name)) fs.unlinkSync(path.join(outbox, name));
  db.close();
});

await test('a failed send leaves no code behind (21)', async () => {
  const db = openDatabase(':memory:');
  const { user } = await register(db, { username: 'fail_user', password: 'correct-horse', email: 'fail_user@example.com' });
  process.env.ORNATE_SMTP_HOST = 'smtp.invalid';
  try {
    await assert.rejects(requestEmailChange(db, user.id, { current: 'correct-horse', email: 'new@example.com' }, Date.now()));
  } finally { delete process.env.ORNATE_SMTP_HOST; }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM password_resets WHERE user_id = ?').get(user.id).n, 0);
  db.close();
});

await test('deleting reviews with older stamps does not grow the list past 30 (20)', async () => {
  const db = openDatabase(':memory:');
  const { user } = await register(db, { username: 'review_user', password: 'correct-horse', email: 'review_user@example.com' });
  const now = Date.now();
  const review = (i, at = now) => ({ key: `review:r${i}`, updatedAt: at, value: { i } });
  putSync(db, user.id, Array.from({ length: 30 }, (_, i) => review(i)), now);
  assert.throws(() => putSync(db, user.id, [{ key: 'review:r0', updatedAt: now - 1000, deleted: true }, review(30)], now), /30 reviews/);
  const live = db.prepare("SELECT COUNT(*) AS n FROM sync_entries WHERE user_id = ? AND key LIKE 'review:%' AND deleted = 0").get(user.id).n;
  assert.equal(live, 30);
  putSync(db, user.id, [{ key: 'review:r0', updatedAt: now + 1, deleted: true }, review(30, now + 1)], now + 1);
  db.close();
});

// End to end through the real socket server.
const srv = await startTestServer();
try {
  const reg = (name) => srv.api('POST', '/api/auth/register', { body: { username: name, password: 'correct-horse', email: `${name}@example.com` } }).then((r) => r.json.token);
  const open = (token) => new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`);
    ws.inbox = [];
    ws.closed = new Promise((done) => ws.addEventListener('close', () => done(true)));
    ws.addEventListener('message', (e) => {
      const msg = JSON.parse(e.data);
      ws.inbox.push(msg);
      if (msg.type === 'welcome') resolve(ws);
    });
    ws.addEventListener('error', reject);
    ws.addEventListener('open', () => ws.send(JSON.stringify({ type: 'hello', token })));
  });
  const closesSoon = (ws) => Promise.race([ws.closed, new Promise((r) => setTimeout(() => r(false), 2000))]);

  await test('over the network: a second window, logout and a password change close the old sockets (15, 16)', async () => {
    const token = await reg('net_ada');
    const w1 = await open(token);
    const w2 = await open(token);
    assert.equal(await closesSoon(w1), true, 'the first window is closed');
    assert.equal((await srv.api('POST', '/api/auth/logout', { token })).status, 200);
    assert.equal(await closesSoon(w2), true, 'logout closes the socket');

    const login = (await srv.api('POST', '/api/auth/login', { body: { username: 'net_ada', password: 'correct-horse' } })).json.token;
    const other = (await srv.api('POST', '/api/auth/login', { body: { username: 'net_ada', password: 'correct-horse' } })).json.token;
    const keep = await open(login);
    const asked = await srv.api('POST', '/api/auth/password', { token: login, body: { current: 'correct-horse', next: 'battery-staple' } });
    assert.match(asked.json.preview, /^\d{6}$/);
    // The socket belongs to `login`, the session that changes the password, so it stays.
    assert.equal((await srv.api('POST', '/api/auth/password/confirm', { token: login, body: { code: asked.json.preview } })).status, 200);
    assert.equal(await closesSoon(keep), false, 'the session that changed the password keeps its socket');
    assert.equal((await srv.api('GET', '/api/auth/me', { token: other })).status, 401);
    keep.close();
  });

  await test('over the network: a socket on another session is closed by a password change (16)', async () => {
    const token = await reg('net_bea');
    const second = (await srv.api('POST', '/api/auth/login', { body: { username: 'net_bea', password: 'correct-horse' } })).json.token;
    const ws = await open(second);
    const asked = await srv.api('POST', '/api/auth/password', { token, body: { current: 'correct-horse', next: 'battery-staple' } });
    assert.equal((await srv.api('POST', '/api/auth/password/confirm', { token, body: { code: asked.json.preview } })).status, 200);
    assert.equal(await closesSoon(ws), true);
  });
} finally {
  await srv.close();
  const outbox = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server', 'data', 'outbox');
  void outbox;
}

console.log(`\nSession tests: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
