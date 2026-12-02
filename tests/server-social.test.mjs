// Public profiles and follows. Cheat marks stay off these pages.
import assert from 'node:assert/strict';
import { startTestServer } from './server-harness.mjs';

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try { await fn(); passed += 1; console.log(`ok   ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL ${name}\n  ${err.stack || err.message}`); }
}

await test('a player page and the following list stay on the account', async () => {
  const srv = await startTestServer();
  try {
    const ada = await srv.api('POST', '/api/auth/register', { body: { username: 'Ada_social', password: 'correct-horse', email: 'ada_social@example.com' } });
    const bea = await srv.api('POST', '/api/auth/register', { body: { username: 'bea_social', password: 'correct-horse', email: 'bea_social@example.com' } });
    assert.equal(ada.status, 200);
    const hidden = await srv.api('GET', '/api/following');
    assert.equal(hidden.status, 401);
    const missing = await srv.api('GET', '/api/players/nobody_here');
    assert.equal(missing.status, 404);
    const self = await srv.api('POST', '/api/follow', { token: ada.json.token, body: { username: 'ada_social' } });
    assert.equal(self.status, 400);
    const followed = await srv.api('POST', '/api/follow', { token: ada.json.token, body: { username: 'BEA_social' } });
    assert.equal(followed.status, 200);
    assert.equal(followed.json.following, true);
    const again = await srv.api('POST', '/api/follow', { token: ada.json.token, body: { username: 'bea_social' } });
    assert.equal(again.json.following, true);
    srv.db.prepare(`INSERT INTO pace_ratings (
      user_id, pace, rating, deviation, volatility, games, wins, draws, losses, peak,
      white_json, black_json, history_json, updated_at
    ) VALUES (?, 'blitz', 1620, 90, 0.06, 6, 4, 1, 1, 1620, '{}', '{}', '[]', 9)`).run(bea.json.user.id);
    srv.db.prepare(`INSERT INTO live_games (
      id, base_ms, inc_ms, white_id, black_id, white_name, black_name, game_json,
      w_ms, b_ms, turn_started_at, status, result, result_reason, draw_offer, created_at, updated_at
    ) VALUES ('social-game', 180000, 2000, ?, ?, 'bea_social', 'Ada_social', '{}', 1, 1, NULL, 'finished', '1-0', 'checkmate', NULL, 10, 20)`).run(bea.json.user.id, ada.json.user.id);
    const page = await srv.api('GET', '/api/players/bea_social', { token: ada.json.token });
    assert.equal(page.status, 200);
    assert.equal(page.json.username, 'bea_social');
    assert.equal(page.json.following, true);
    assert.equal(page.json.followers, 1);
    assert.equal(page.json.ratings.blitz.rating, 1620);
    assert.equal(page.json.ratings.blitz.provisional, false);
    assert.equal(page.json.ratings.bullet, null);
    assert.equal(page.json.games[0].outcome, 'win');
    assert.equal(page.json.games[0].opponent, 'Ada_social');
    assert.equal(page.json.games[0].pace, 'blitz');
    const feed = await srv.api('GET', '/api/following', { token: ada.json.token });
    assert.deepEqual(feed.json.players.map((row) => row.username), ['bea_social']);
    assert.equal(feed.json.games[0].player, 'bea_social');
    const gone = await srv.api('POST', '/api/unfollow', { token: ada.json.token, body: { username: 'bea_social' } });
    assert.equal(gone.json.following, false);
    const empty = await srv.api('GET', '/api/following', { token: ada.json.token });
    assert.deepEqual(empty.json.players, []);
    const stranger = await srv.api('GET', '/api/players/bea_social');
    assert.equal(stranger.json.following, null);
    assert.equal(stranger.json.followers, 0);
  } finally {
    await srv.close();
  }
});

await test('a bio and a country are saved, shown on the player page, and carried into a live game', async () => {
  const srv = await startTestServer();
  try {
    const ada = await srv.api('POST', '/api/auth/register', { body: { username: 'Ada_page', password: 'correct-horse', email: 'ada_page@example.com' } });
    const bea = await srv.api('POST', '/api/auth/register', { body: { username: 'Bea_page', password: 'correct-horse', email: 'bea_page@example.com' } });
    assert.equal(ada.status, 200);
    assert.equal(bea.status, 200);
    const guest = await srv.api('POST', '/api/profile', { body: { bio: 'Hello', country: 'fr' } });
    assert.equal(guest.status, 401);
    const fresh = await srv.api('GET', '/api/auth/me', { token: ada.json.token });
    assert.equal(fresh.json.user.bio, '');
    assert.equal(fresh.json.user.country, '');
    const tooLong = await srv.api('POST', '/api/profile', { token: ada.json.token, body: { bio: 'a'.repeat(161), country: 'fr' } });
    assert.equal(tooLong.status, 400);
    assert.equal(tooLong.json.error, 'A bio must be 160 characters or fewer.');
    const unknown = await srv.api('POST', '/api/profile', { token: ada.json.token, body: { bio: 'Hello', country: 'zz' } });
    assert.equal(unknown.status, 400);
    assert.equal(unknown.json.error, 'Choose a country from the list.');
    const dirty = await srv.api('POST', '/api/profile', { token: ada.json.token, body: { bio: 'Hello\u0000there', country: 'fr' } });
    assert.equal(dirty.status, 400);
    assert.equal(dirty.json.error, 'A bio cannot include control characters.');
    const untouched = srv.db.prepare('SELECT bio, country FROM users WHERE id = ?').get(ada.json.user.id);
    assert.equal(untouched.bio, '');
    assert.equal(untouched.country, '');
    const saved = await srv.api('POST', '/api/profile', { token: ada.json.token, body: { bio: 'Plays the Italian.\nSlowly.', country: 'fr' } });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.bio, 'Plays the Italian. Slowly.');
    assert.equal(saved.json.country, 'fr');
    const beaSaved = await srv.api('POST', '/api/profile', { token: bea.json.token, body: { bio: "King's pawn.", country: 'it' } });
    assert.equal(beaSaved.status, 200);
    const me = await srv.api('GET', '/api/auth/me', { token: ada.json.token });
    assert.equal(me.json.user.bio, 'Plays the Italian. Slowly.');
    assert.equal(me.json.user.country, 'fr');
    const page = await srv.api('GET', '/api/players/Ada_page');
    assert.equal(page.status, 200);
    assert.equal(page.json.bio, 'Plays the Italian. Slowly.');
    assert.equal(page.json.country, 'fr');
    const cleared = await srv.api('POST', '/api/profile', { token: ada.json.token, body: { bio: '   ', country: '' } });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.json.bio, '');
    assert.equal(cleared.json.country, '');
    const again = await srv.api('POST', '/api/profile', { token: ada.json.token, body: { bio: 'Plays the Italian. Slowly.', country: 'fr' } });
    assert.equal(again.status, 200);
    const row = srv.db.prepare('SELECT bio, country FROM users WHERE id = ?').get(ada.json.user.id);
    assert.equal(row.bio, 'Plays the Italian. Slowly.');
    assert.equal(row.country, 'fr');

    const inbox = { ada: [], bea: [] };
    const adaUser = { id: ada.json.user.id, username: ada.json.user.username };
    const beaUser = { id: bea.json.user.id, username: bea.json.user.username };
    srv.hub.connect(adaUser, (msg) => { inbox.ada.push(msg); });
    srv.hub.connect(beaUser, (msg) => { inbox.bea.push(msg); });
    const t0 = Date.now();
    srv.hub.command(adaUser, { type: 'seek', baseMs: 180000, incMs: 2000, color: 'w' }, t0);
    srv.hub.command(beaUser, { type: 'seek', baseMs: 180000, incMs: 2000, color: 'b' }, t0);
    const game = inbox.ada.filter((msg) => msg.type === 'game').pop().game;
    assert.equal(game.white.bio, 'Plays the Italian. Slowly.');
    assert.equal(game.white.country, 'fr');
    assert.equal(game.black.bio, "King's pawn.");
    assert.equal(game.black.country, 'it');
    const updated = await srv.api('POST', '/api/profile', { token: ada.json.token, body: { bio: 'Updated.', country: 'de' } });
    assert.equal(updated.status, 200);
    srv.hub.command(adaUser, { type: 'move', gameId: game.id, uci: 'e2e4' }, t0 + 1000);
    const next = inbox.bea.filter((msg) => msg.type === 'game').pop().game;
    assert.equal(next.white.bio, 'Updated.');
    assert.equal(next.white.country, 'de');
    assert.equal(next.black.bio, "King's pawn.");
    assert.equal(next.black.country, 'it');
  } finally {
    await srv.close();
  }
});

console.log(failed ? `\n${failed} failed` : '\nSocial checks passed');
process.exit(failed ? 1 : 0);
