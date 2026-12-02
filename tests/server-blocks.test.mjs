// Blocks and the report queue. Run: node tests/server-blocks.test.mjs
import assert from 'node:assert/strict';
import { startTestServer } from './server-harness.mjs';

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try { await fn(); passed += 1; console.log(`ok   ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL ${name}\n  ${err.stack || err.message}`); }
}

function refused(res) {
  assert.equal(res.status, 400);
  assert.equal(res.json.error, 'That could not be completed.');
  assert.doesNotMatch(res.json.error, /block/i);
}

function seat(user) {
  const inbox = [];
  return { user, inbox, send(msg) { inbox.push(msg); } };
}

const srv = await startTestServer();
try {
  const ada = await srv.api('POST', '/api/auth/register', { body: { username: 'Ada_Blk', password: 'correct-horse', email: 'ada.blk@example.com' } });
  const bea = await srv.api('POST', '/api/auth/register', { body: { username: 'Bea_Blk', password: 'correct-horse', email: 'bea.blk@example.com' } });
  const cal = await srv.api('POST', '/api/auth/register', { body: { username: 'Cal_Blk', password: 'correct-horse', email: 'cal.blk@example.com' } });
  const full = await srv.api('POST', '/api/auth/register', { body: { username: 'Full_Blk', password: 'correct-horse', email: 'full.blk@example.com' } });
  const rep = await srv.api('POST', '/api/auth/register', { body: { username: 'Rep_Lim', password: 'correct-horse', email: 'rep.lim@example.com' } });
  assert.equal(ada.status, 200);
  assert.equal(bea.status, 200);
  assert.equal(cal.status, 200);
  assert.equal(full.status, 200);
  assert.equal(rep.status, 200);
  const adaToken = ada.json.token;
  const beaToken = bea.json.token;
  const calToken = cal.json.token;

  await test('a block is one-way and the other player is not told', async () => {
    assert.equal((await srv.api('POST', '/api/blocks', { body: { username: 'Bea_Blk' } })).status, 401);
    const self = await srv.api('POST', '/api/blocks', { token: adaToken, body: { username: 'Ada_Blk' } });
    assert.equal(self.status, 400);
    assert.match(self.json.error, /own account/);
    const followed = await srv.api('POST', '/api/follow', { token: adaToken, body: { username: 'Bea_Blk' } });
    assert.equal(followed.status, 200);
    const blocked = await srv.api('POST', '/api/blocks', { token: adaToken, body: { username: 'Bea_Blk' } });
    assert.equal(blocked.status, 200);
    assert.equal(blocked.json.blocked, true);
    const again = await srv.api('POST', '/api/blocks', { token: adaToken, body: { username: 'bea_blk' } });
    assert.equal(again.status, 200);
    assert.equal(again.json.blocked, true);
    const adaSees = await srv.api('GET', '/api/players/Bea_Blk', { token: adaToken });
    assert.equal(adaSees.json.blocked, true);
    assert.equal(adaSees.json.following, true);
    const beaSees = await srv.api('GET', '/api/players/Ada_Blk', { token: beaToken });
    assert.equal(beaSees.json.blocked, false);
    const guest = await srv.api('GET', '/api/players/Bea_Blk');
    assert.equal(guest.json.blocked, null);
    const adaList = await srv.api('GET', '/api/friends', { token: adaToken });
    assert.deepEqual(adaList.json.blocked.map((row) => row.username), ['Bea_Blk']);
    const beaList = await srv.api('GET', '/api/friends', { token: beaToken });
    assert.deepEqual(beaList.json.blocked, []);

    refused(await srv.api('POST', '/api/challenges', { token: beaToken, body: { username: 'Ada_Blk', baseMs: 300000, incMs: 0, color: 'random' } }));
    refused(await srv.api('POST', '/api/follow', { token: beaToken, body: { username: 'Ada_Blk' } }));
    refused(await srv.api('POST', '/api/friends/request', { token: beaToken, body: { username: 'Ada_Blk' } }));
    refused(await srv.api('POST', '/api/messages/Ada_Blk', { token: beaToken, body: { text: 'Hello' } }));

    const still = await srv.api('POST', '/api/messages/Bea_Blk', { token: adaToken, body: { text: 'Hello' } });
    assert.equal(still.status, 200);
    const offer = await srv.api('POST', '/api/challenges', { token: adaToken, body: { username: 'Bea_Blk', baseMs: 300000, incMs: 0, color: 'w' } });
    assert.equal(offer.status, 200);
    await srv.api('POST', `/api/challenges/${offer.json.id}/decline`, { token: adaToken });
  });

  await test('an existing friend request can still be accepted, and a live game is not ended', async () => {
    const asked = await srv.api('POST', '/api/friends/request', { token: calToken, body: { username: 'Ada_Blk' } });
    assert.equal(asked.status, 200);
    const calBlocks = await srv.api('POST', '/api/blocks', { token: calToken, body: { username: 'Ada_Blk' } });
    assert.equal(calBlocks.status, 200);
    const accepted = await srv.api('POST', '/api/friends/accept', { token: adaToken, body: { username: 'Cal_Blk' } });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.json.friend, 'friends');

    const adaSeat = seat(ada.json.user);
    const beaSeat = seat(bea.json.user);
    srv.hub.connect(adaSeat.user, adaSeat.send);
    srv.hub.connect(beaSeat.user, beaSeat.send);
    const t0 = 2_000_000;
    srv.hub.command(adaSeat.user, { type: 'seek', baseMs: 60000, incMs: 0, color: 'w' }, t0);
    srv.hub.command(beaSeat.user, { type: 'seek', baseMs: 60000, incMs: 0, color: 'b' }, t0);
    const game = [...adaSeat.inbox].reverse().find((msg) => msg.type === 'game');
    assert.ok(game, 'a block does not stop a random pairing');
    assert.equal(game.game.focusEvents, undefined);
    assert.equal(srv.hub.activeSummary(ada.json.user.id).id, game.game.id);
    const during = await srv.api('POST', '/api/blocks', { token: adaToken, body: { username: 'Bea_Blk' } });
    assert.equal(during.status, 200);
    assert.equal(srv.hub.activeSummary(ada.json.user.id).id, game.game.id);
    const early = await srv.api('POST', '/api/reports', { token: calToken, body: { gameId: game.game.id, reason: 'cheating' } });
    assert.equal(early.status, 404);
    srv.hub.command(adaSeat.user, { type: 'resign', gameId: game.game.id }, t0 + 10);
    assert.equal(srv.hub.activeSummary(ada.json.user.id), null);
    const saved = await srv.api('POST', '/api/reports', { token: calToken, body: { gameId: game.game.id, reason: 'cheating', note: 'The clock jumped.' } });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.ok, true);
    const named = await srv.api('POST', '/api/reports', { token: calToken, body: { gameId: game.game.id, reason: 'username' } });
    assert.equal(named.status, 400);
    assert.match(named.json.error, /cheating or abuse/);
    const duplicate = await srv.api('POST', '/api/reports', { token: calToken, body: { gameId: game.game.id, reason: 'cheating' } });
    assert.equal(duplicate.status, 400);
    assert.match(duplicate.json.error, /already reported/);
    const row = srv.db.prepare('SELECT reason, note, target_user_id FROM reports WHERE game_id = ?').get(game.game.id);
    assert.equal(row.reason, 'cheating');
    assert.equal(row.note, 'The clock jumped.');
    assert.equal(row.target_user_id, null);
  });

  await test('a player report is queued and is not announced', async () => {
    assert.equal((await srv.api('POST', '/api/reports', { body: { username: 'Bea_Blk', reason: 'abuse' } })).status, 401);
    assert.equal((await srv.api('GET', '/api/reports', { token: adaToken })).status, 404);
    const own = await srv.api('POST', '/api/reports', { token: adaToken, body: { username: 'Ada_Blk', reason: 'username' } });
    assert.equal(own.status, 400);
    const both = await srv.api('POST', '/api/reports', { token: adaToken, body: { username: 'Bea_Blk', gameId: 'x', reason: 'abuse' } });
    assert.equal(both.status, 400);
    const none = await srv.api('POST', '/api/reports', { token: adaToken, body: { reason: 'abuse' } });
    assert.equal(none.status, 400);
    const long = await srv.api('POST', '/api/reports', { token: adaToken, body: { username: 'Bea_Blk', reason: 'abuse', note: 'x'.repeat(401) } });
    assert.equal(long.status, 400);
    const saved = await srv.api('POST', '/api/reports', { token: adaToken, body: { username: 'Bea_Blk', reason: 'username', note: 'The name is an insult.' } });
    assert.equal(saved.status, 200);
    const other = await srv.api('POST', '/api/reports', { token: adaToken, body: { username: 'Bea_Blk', reason: 'abuse' } });
    assert.equal(other.status, 200);
    const duplicate = await srv.api('POST', '/api/reports', { token: adaToken, body: { username: 'bea_blk', reason: 'username' } });
    assert.equal(duplicate.status, 400);
    assert.match(duplicate.json.error, /already reported/);
    const page = await srv.api('GET', '/api/players/Bea_Blk', { token: beaToken });
    assert.equal(page.json.reports, undefined);
    const stored = srv.db.prepare(`SELECT COUNT(*) AS n FROM reports WHERE reporter_id = ? AND target_user_id = ?`).get(ada.json.user.id, bea.json.user.id);
    assert.equal(stored.n, 2);
  });

  await test('unblocking restores a challenge, a message, a follow and a friend request', async () => {
    const missing = await srv.api('POST', '/api/blocks/remove', { token: beaToken, body: { username: 'Ada_Blk' } });
    assert.equal(missing.status, 404);
    const removed = await srv.api('POST', '/api/blocks/remove', { token: adaToken, body: { username: 'Bea_Blk' } });
    assert.equal(removed.status, 200);
    assert.equal(removed.json.blocked, false);
    const list = await srv.api('GET', '/api/friends', { token: adaToken });
    assert.deepEqual(list.json.blocked, []);
    const follow = await srv.api('POST', '/api/follow', { token: beaToken, body: { username: 'Ada_Blk' } });
    assert.equal(follow.status, 200);
    const accepted = await srv.api('POST', '/api/messages/Ada_Blk/accept', { token: beaToken });
    assert.equal(accepted.status, 200);
    const message = await srv.api('POST', '/api/messages/Ada_Blk', { token: beaToken, body: { text: 'Hello again' } });
    assert.equal(message.status, 200);
    const request = await srv.api('POST', '/api/friends/request', { token: beaToken, body: { username: 'Ada_Blk' } });
    assert.equal(request.status, 200);
    assert.equal(request.json.friend, 'outgoing');
    const offer = await srv.api('POST', '/api/challenges', { token: beaToken, body: { username: 'Ada_Blk', baseMs: 300000, incMs: 0, color: 'random' } });
    assert.equal(offer.status, 200);
  });

  await test('the block list and the report queue each have a limit', async () => {
    const insertUser = srv.db.prepare('INSERT INTO users (id, username, username_fold, password_hash, created_at) VALUES (?, ?, ?, ?, 1)');
    const insertBlock = srv.db.prepare('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 1)');
    for (let i = 0; i < 200; i += 1) {
      const name = `Pad${String(i).padStart(3, '0')}`;
      insertUser.run(`pad-${i}`, name, name.toLowerCase(), 'x');
      insertBlock.run(full.json.user.id, `pad-${i}`);
    }
    const capped = await srv.api('POST', '/api/blocks', { token: full.json.token, body: { username: 'Bea_Blk' } });
    assert.equal(capped.status, 400);
    assert.match(capped.json.error, /full/);
    const insertReport = srv.db.prepare(`INSERT INTO reports (id, reporter_id, target_user_id, game_id, reason, note, created_at)
      VALUES (?, ?, NULL, NULL, 'abuse', '', 1)`);
    for (let i = 0; i < 30; i += 1) insertReport.run(`rep-${i}`, rep.json.user.id);
    const tooMany = await srv.api('POST', '/api/reports', { token: rep.json.token, body: { username: 'Bea_Blk', reason: 'cheating' } });
    assert.equal(tooMany.status, 400);
    assert.match(tooMany.json.error, /too many reports/);
  });
} finally {
  await srv.close();
}

console.log(`\nBlock and report tests: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
