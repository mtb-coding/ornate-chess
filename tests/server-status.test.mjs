// Reachability state for the account server.
// Run: node tests/server-status.test.mjs
import assert from 'node:assert/strict';
import {
  backoffMs,
  createServerStatus,
  MIN_RECHECK_MS,
  MAX_BACKOFF_MS,
} from '../src/server-status.js';

let passed = 0, failed = 0;
const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}
async function run() {
  for (const { name, fn } of tests) {
    try { await fn(); passed++; console.log('ok   ' + name); }
    catch (err) { failed++; console.log('FAIL ' + name + '\n     ' + (err && err.stack || err)); }
  }
}

function mockFetch({ ok = true, body = { ok: true }, delay = 0, throwError = false } = {}) {
  return async () => {
    if (delay) await new Promise((r) => setTimeout(r, delay));
    if (throwError) throw new Error('network');
    return { ok, json: async () => body };
  };
}

test('backoff grows from two seconds to thirty', () => {
  assert.equal(backoffMs(0), MIN_RECHECK_MS);
  assert.equal(backoffMs(1), 2000);
  assert.equal(backoffMs(2), 4000);
  assert.equal(backoffMs(3), 8000);
  assert.equal(backoffMs(4), 16000);
  assert.equal(backoffMs(5), MAX_BACKOFF_MS);
  assert.equal(backoffMs(8), MAX_BACKOFF_MS);
});

test('a successful health check is online', async () => {
  const status = createServerStatus({ fetch: mockFetch(), apiBase: () => 'http://example.test', now: () => 1000 });
  assert.equal(status.isUnknown(), true);
  assert.equal(status.isOffline(), false);
  assert.equal(await status.check(), true);
  assert.equal(status.isReachable(), true);
  assert.equal(status.isOffline(), false);
});

test('a failed fetch is offline', async () => {
  const status = createServerStatus({ fetch: mockFetch({ throwError: true }), apiBase: () => 'http://example.test', now: () => 1000 });
  assert.equal(await status.check(), false);
  assert.equal(status.isOffline(), true);
});

test('a non-ok response is offline', async () => {
  const status = createServerStatus({ fetch: mockFetch({ ok: false }), apiBase: () => 'http://example.test', now: () => 1000 });
  assert.equal(await status.check(), false);
  assert.equal(status.isOffline(), true);
});

test('a body without ok is offline', async () => {
  const status = createServerStatus({ fetch: mockFetch({ body: { ok: false } }), apiBase: () => 'http://example.test', now: () => 1000 });
  assert.equal(await status.check(), false);
});

test('a hung request times out and is offline', async () => {
  const status = createServerStatus({
    fetch: ({ signal }) => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason || new Error('aborted')));
    }),
    apiBase: () => 'http://example.test',
    now: () => 1000,
    timeout: 40,
  });
  const start = Date.now();
  assert.equal(await status.check(), false);
  assert.ok(Date.now() - start < 1000);
  assert.equal(status.isOffline(), true);
});

test('backoff blocks a non-forced recheck', async () => {
  let now = 1000;
  let calls = 0;
  const status = createServerStatus({
    fetch: async () => { calls += 1; throw new Error('network'); },
    apiBase: () => 'http://example.test',
    now: () => now,
  });
  assert.equal(await status.check(), false);
  assert.equal(calls, 1);
  now += 500;
  assert.equal(await status.check(), false);
  assert.equal(calls, 1);
  now += 2000;
  assert.equal(await status.check(), false);
  assert.equal(calls, 2);
});

test('force bypasses backoff', async () => {
  let now = 1000;
  let calls = 0;
  const status = createServerStatus({
    fetch: async () => { calls += 1; throw new Error('network'); },
    apiBase: () => 'http://example.test',
    now: () => now,
  });
  await status.check();
  now += 10;
  assert.equal(await status.check({ force: true }), false);
  assert.equal(calls, 2);
});

test('an in-flight check is reused even when forced', async () => {
  let started = 0;
  let release;
  const gate = new Promise((r) => { release = r; });
  const status = createServerStatus({
    fetch: async () => { started += 1; await gate; return { ok: true, json: async () => ({ ok: true }) }; },
    apiBase: () => 'http://example.test',
    now: () => 1000,
  });
  const first = status.check();
  const second = status.check({ force: true });
  assert.equal(started, 1);
  release();
  assert.equal(await first, true);
  assert.equal(await second, true);
});

test('listeners fire only when the state changes', async () => {
  const seen = [];
  let now = 1000;
  let ok = false;
  const status = createServerStatus({
    fetch: async () => (ok ? { ok: true, json: async () => ({ ok: true }) } : Promise.reject(new Error('network'))),
    apiBase: () => 'http://example.test',
    now: () => now,
  });
  status.onChange((value) => seen.push(value));
  await status.check();
  assert.deepEqual(seen, [false]);
  now += 10;
  await status.check({ force: true });
  assert.deepEqual(seen, [false]);
  ok = true;
  now += 10;
  await status.check({ force: true });
  assert.deepEqual(seen, [false, true]);
});

test('markOffline and markOnline notify only on change', () => {
  const seen = [];
  const status = createServerStatus({ fetch: mockFetch(), apiBase: () => 'http://example.test', now: () => 1 });
  status.onChange((value) => seen.push(value));
  status.markOffline();
  status.markOffline();
  status.markOnline();
  status.markOnline();
  assert.deepEqual(seen, [false, true]);
});

await run();
console.log(`\nServer status tests: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
