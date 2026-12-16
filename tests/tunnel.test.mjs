// Tunnel address signing and the quick-tunnel log line.
// Run: node tests/tunnel.test.mjs
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import {
  announcementEnvelope,
  announcementMessage,
  parseTunnelUrl,
  signAnnouncement,
  TUNNEL_URL_RE,
} from '../deploy/enzonic/start.mjs';
import {
  chooseAnnouncement,
  DEFAULT_API_BASE,
  discoverTunnel,
  resolveApiBase,
  TUNNEL_CACHE_KEY,
  TUNNEL_PUBLIC_KEY,
  verifyAnnouncement,
} from '../src/tunnel-base.js';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('ok   ' + name); }
  catch (err) { failed++; console.log('FAIL ' + name + '\n     ' + (err && err.stack || err)); }
}

function memoryStore(initial = {}) {
  const data = { ...initial };
  return {
    getItem(key) { return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null; },
    setItem(key, value) { data[key] = String(value); },
  };
}

function keyPair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    privateKey: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
    publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
  };
}

function signed(url, ts, keys, extra) {
  const message = extra || announcementMessage(url, ts);
  return announcementEnvelope(message, signAnnouncement(message, keys.privateKey));
}

const log = `
2026-12-16T01:00:00Z INF Requesting new quick Tunnel on trycloudflare.com...
2026-12-16T01:00:01Z INF |  https://random-name.trycloudflare.com                                                    |
`;

await test('a cloudflared log yields the https tunnel origin', () => {
  assert.equal(parseTunnelUrl(log), 'https://random-name.trycloudflare.com');
  assert.equal(TUNNEL_URL_RE.test(parseTunnelUrl(log)), true);
});

await test('other addresses in the log are ignored', () => {
  assert.equal(parseTunnelUrl('http://abcd.trycloudflare.com'), '');
  assert.equal(parseTunnelUrl('https://Evil.trycloudflare.com'), '');
  assert.equal(parseTunnelUrl('https://not-a-tunnel.example'), '');
  assert.equal(parseTunnelUrl('no address here'), '');
  assert.equal(parseTunnelUrl('see https://abc.trycloudflare.com/extra'), 'https://abc.trycloudflare.com');
});

await test('a signed announcement is accepted and a tampered one is not', async () => {
  const keys = keyPair();
  const url = 'https://random-name.trycloudflare.com';
  const body = signed(url, 1700000000000, keys);
  const ok = await verifyAnnouncement(body, keys.publicKey);
  assert.deepEqual(ok, { url, ts: 1700000000000 });
  const envelope = JSON.parse(body);
  const tampered = JSON.parse(envelope.m);
  tampered.ts = 1;
  envelope.m = JSON.stringify(tampered);
  assert.equal(await verifyAnnouncement(JSON.stringify(envelope), keys.publicKey), null);
});

await test('the wrong host and an unsigned message are rejected', async () => {
  const keys = keyPair();
  const wrongHost = signed('https://evil.example', 10, keys);
  assert.equal(await verifyAnnouncement(wrongHost, keys.publicKey), null);
  const message = announcementMessage('https://abc.trycloudflare.com', 10);
  assert.equal(await verifyAnnouncement(JSON.stringify({ m: message }), keys.publicKey), null);
  assert.equal(await verifyAnnouncement(JSON.stringify({ m: message, s: '' }), keys.publicKey), null);
});

await test('a signature from another key is rejected', async () => {
  const keys = keyPair();
  const body = signed('https://abc.trycloudflare.com', 10, keys);
  assert.equal(await verifyAnnouncement(body, TUNNEL_PUBLIC_KEY), null);
});

await test('the newest verified message is used', async () => {
  const keys = keyPair();
  const older = signed('https://older-name.trycloudflare.com', 10, keys);
  const newer = signed('https://newer-name.trycloudflare.com', 20, keys);
  const broken = JSON.parse(newer);
  broken.m = broken.m.replace('newer-name', 'stolen-name');
  const chosen = await chooseAnnouncement([
    { time: 1, message: older },
    { time: 3, message: JSON.stringify(broken) },
    { time: 2, message: newer },
  ], keys.publicKey);
  assert.equal(chosen.url, 'https://newer-name.trycloudflare.com');
});

await test('discovery caches a verified address and leaves an override alone', async () => {
  const keys = keyPair();
  const body = signed('https://cached-name.trycloudflare.com', 50, keys);
  const feed = `${JSON.stringify({ event: 'message', time: 5, message: body })}\n`;
  const store = memoryStore();
  const found = await discoverTunnel({
    store,
    publicKeyB64: keys.publicKey,
    fetch: async () => ({ ok: true, text: async () => feed }),
  });
  assert.equal(found.url, 'https://cached-name.trycloudflare.com');
  assert.equal(resolveApiBase(store), 'https://cached-name.trycloudflare.com');
  store.setItem('ornate-chess:api-base', 'http://127.0.0.1:9999/');
  assert.equal(resolveApiBase(store), 'http://127.0.0.1:9999');
  const skipped = await discoverTunnel({
    store,
    publicKeyB64: keys.publicKey,
    fetch: async () => { throw new Error('should not be called'); },
  });
  assert.equal(skipped, null);
  assert.equal(JSON.parse(store.getItem(TUNNEL_CACHE_KEY)).url, 'https://cached-name.trycloudflare.com');
  const empty = memoryStore();
  assert.equal(resolveApiBase(empty), DEFAULT_API_BASE);
});

console.log(`\nTunnel tests: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
