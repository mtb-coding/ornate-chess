// Ranks, the following feed, long reviews, reset messages and email wording.
// Run: node tests/server-batch2.test.mjs
import assert from 'node:assert/strict';
import { openDatabase } from '../server/db.mjs';
import { leaderboard } from '../server/cheat.mjs';
import { followingFeed } from '../server/social.mjs';
import { STALE_MS, claimJob, enqueueJob, touchJob } from '../server/jobs.mjs';
import { confirmPasswordRecovery, register, requestEmailChange, requestPasswordRecovery } from '../server/auth.mjs';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('ok   ' + name); }
  catch (err) { failed++; console.log('FAIL ' + name + '\n     ' + (err && err.stack || err)); }
}

function addUser(db, id) {
  db.prepare('INSERT INTO users (id, username, username_fold, password_hash, created_at) VALUES (?, ?, ?, ?, 1)').run(id, id, id.toLowerCase(), 'x');
}
function addRating(db, id, rating) {
  db.prepare(`INSERT INTO pace_ratings (user_id, pace, rating, deviation, volatility, games, wins, draws, losses, peak, white_json, black_json, history_json, updated_at)
    VALUES (?, 'blitz', ?, 60, 0.06, 12, 7, 3, 2, ?, '{}', '{}', '[]', 1)`).run(id, rating, rating);
}

await test('players on the same rating share a rank in the table and in their own rank (25)', () => {
  const db = openDatabase(':memory:');
  for (const [id, rating] of [['Ada', 1700], ['Bea', 1600.2], ['Cy', 1599.8], ['Di', 1500]]) { addUser(db, id); addRating(db, id, rating); }
  const board = leaderboard(db, 'blitz', 'Cy');
  assert.deepEqual(board.players.map((p) => [p.username, p.rank]), [['Ada', 1], ['Bea', 2], ['Cy', 2], ['Di', 4]]);
  assert.equal(board.you.rank, 2);
  assert.equal(leaderboard(db, 'blitz', 'Bea').you.rank, 2);
  assert.equal(leaderboard(db, 'blitz', 'Di').you.rank, 4);
  db.close();
});

await test('a feed game between two followed players names the winner, and one followed player keeps their own side (26)', () => {
  const db = openDatabase(':memory:');
  for (const id of ['Me', 'Wes', 'Bo', 'Out']) addUser(db, id);
  for (const id of ['Wes', 'Bo']) db.prepare('INSERT INTO follows (follower_id, followed_id, created_at) VALUES (?, ?, 1)').run('Me', id);
  const game = (id, white, black, result, at) => db.prepare(`INSERT INTO live_games (id, base_ms, inc_ms, white_id, black_id, white_name, black_name, game_json, w_ms, b_ms, status, result, result_reason, created_at, updated_at)
    VALUES (?, 300000, 0, ?, ?, ?, ?, '{}', 1, 1, 'finished', ?, 'resignation', 1, ?)`).run(id, white, black, white, black, result, at);
  game('g1', 'Wes', 'Bo', '0-1', 30);
  game('g2', 'Bo', 'Wes', '1/2-1/2', 20);
  game('g3', 'Out', 'Bo', '1-0', 10);
  const games = Object.fromEntries(followingFeed(db, 'Me').games.map((g) => [g.id, g]));
  assert.deepEqual([games.g1.player, games.g1.opponent, games.g1.outcome], ['Bo', 'Wes', 'win']);
  assert.equal(games.g2.outcome, 'draw');
  assert.deepEqual([games.g3.player, games.g3.opponent, games.g3.outcome], ['Bo', 'Out', 'loss']);
  db.close();
});

await test('a review that runs for longer than ten minutes is not claimed again while it reports in (24)', () => {
  const db = openDatabase(':memory:');
  enqueueJob(db, { kind: 'review', payload: { gameId: 'g' }, now: 0 });
  const job = claimJob(db, 1);
  assert.ok(job);
  for (let t = STALE_MS / 4; t <= 3 * STALE_MS; t += STALE_MS / 4) touchJob(db, job.id, t);
  assert.equal(claimJob(db, 3 * STALE_MS + 1), null);
  assert.equal(claimJob(db, 4 * STALE_MS + 2)?.id, job.id, 'a job whose worker died is still taken back');
  db.close();
});

await test('confirming a reset code gives one message for every failure (19)', async () => {
  const db = openDatabase(':memory:');
  await register(db, { username: 'reset_user', password: 'correct-horse', email: 'reset_user@example.com' });
  const messages = new Set();
  const attempt = async (body) => {
    try { confirmPasswordRecovery(db, body); } catch (err) { messages.add(err.message); return; }
    assert.fail('the code must not be accepted');
  };
  await attempt({ username: 'nobody_here', code: '123456' });
  await attempt({ username: 'reset_user', code: '123456' });
  await requestPasswordRecovery(db, { username: 'reset_user', next: 'battery-staple-1' });
  for (let i = 0; i < 6; i++) await attempt({ username: 'reset_user', code: '000000' });
  db.prepare("UPDATE password_resets SET expires_at = 1").run();
  await attempt({ username: 'reset_user', code: '000000' });
  assert.equal(messages.size, 1, [...messages].join(' | '));
  db.close();
});

await test('a failed email change names the email address, not the password (23)', async () => {
  const db = openDatabase(':memory:');
  const { user } = await register(db, { username: 'mail_user', password: 'correct-horse', email: 'mail_user@example.com' });
  process.env.ORNATE_SMTP_HOST = 'smtp.invalid';
  try {
    await assert.rejects(requestEmailChange(db, user.id, { current: 'correct-horse', email: 'new@example.com' }), /email address was not changed/);
    const { requestPasswordChange } = await import('../server/auth.mjs');
    await assert.rejects(requestPasswordChange(db, user.id, { current: 'correct-horse', next: 'battery-staple-1' }, Date.now() + 60000), /password was not changed/);
  } finally { delete process.env.ORNATE_SMTP_HOST; }
  db.close();
});

console.log(`\nBatch 2 server tests: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
