// Reachability of the account server. Pure enough for Node tests: pass
// fetch, now and apiBase into createServerStatus.
import { DEFAULT_API_BASE, refreshTunnel } from './tunnel-base.js';
export const PING_PATH = '/api/health';
export const PING_TIMEOUT_MS = 2000;
export const MIN_RECHECK_MS = 2000;
export const MAX_BACKOFF_MS = 30_000;

export const ONLINE_PAGES = Object.freeze([
  'account', 'leaderboard', 'following', 'friends', 'messages', 'player',
]);
export const ONLINE_NAV = Object.freeze([
  'account', 'leaderboard', 'following', 'friends', 'messages',
]);
// Play and Home mix online and offline features, so a status change
// refreshes them, but their main nav entries stay enabled.
export const REFRESH_PAGES = Object.freeze([...ONLINE_PAGES, 'play', 'home']);

export function backoffMs(failStreak) {
  const n = Number.isFinite(failStreak) && failStreak > 0 ? Math.floor(failStreak) : 0;
  if (n <= 0) return MIN_RECHECK_MS;
  return Math.min(MAX_BACKOFF_MS, MIN_RECHECK_MS * (2 ** (n - 1)));
}

export function createServerStatus({
  fetch: fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  apiBase,
  timeout = PING_TIMEOUT_MS,
} = {}) {
  if (typeof apiBase !== 'function') throw new Error('createServerStatus requires an apiBase function.');
  let reachable = null; // null unknown, true online, false offline
  let lastCheck = 0;
  let failStreak = 0;
  let inflight = null;
  const listeners = new Set();

  function notify() {
    for (const listener of listeners) {
      try { listener(reachable); } catch { /* The listener reports its own failure. */ }
    }
  }

  function setReachable(next) {
    const was = reachable;
    lastCheck = now();
    if (next) failStreak = 0;
    else failStreak += 1;
    reachable = next;
    if (was !== next) notify();
    return next;
  }

  async function ping() {
    const base = String(apiBase() || '').replace(/\/$/, '');
    try {
      const response = await fetchImpl(`${base}${PING_PATH}`, {
        method: 'GET',
        signal: AbortSignal.timeout(timeout),
      });
      if (!response.ok) return false;
      const json = await response.json().catch(() => null);
      return !!(json && json.ok === true);
    } catch {
      return false;
    }
  }

  function check({ force = false } = {}) {
    if (inflight) return inflight;
    const t = now();
    if (!force && reachable !== null) {
      const wait = reachable ? MIN_RECHECK_MS : backoffMs(failStreak);
      if (t - lastCheck < wait) return Promise.resolve(reachable === true);
    }
    inflight = ping().then((ok) => setReachable(ok)).finally(() => { inflight = null; });
    return inflight;
  }

  function markOffline() {
    if (reachable === false) {
      lastCheck = now();
      return reachable;
    }
    return setReachable(false);
  }

  function markOnline() {
    if (reachable === true) {
      lastCheck = now();
      failStreak = 0;
      return reachable;
    }
    return setReachable(true);
  }

  function onChange(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return {
    check,
    markOffline,
    markOnline,
    onChange,
    isReachable: () => reachable === true,
    isOffline: () => reachable === false,
    isUnknown: () => reachable === null,
    snapshot: () => ({ reachable, lastCheck, failStreak }),
  };
}

let _default = null;
let _apiBase = () => DEFAULT_API_BASE;
let _watched = false;
const unwatch = [];

function maybeRefreshTunnel() {
  const store = globalThis.localStorage;
  if (!store || typeof store.getItem !== 'function') return;
  refreshTunnel(store).then(async (found) => {
    if (!found) return;
    const status = getServerStatus();
    await status.check();
    await status.check({ force: true });
  }).catch(() => { /* the next offline check tries again */ });
}

export function configureServerStatus(opts = {}) {
  if (typeof opts.apiBase === 'function') _apiBase = opts.apiBase;
  _default = createServerStatus({
    fetch: opts.fetch,
    now: opts.now,
    timeout: opts.timeout,
    apiBase: () => _apiBase(),
  });
  _default.onChange((reachable) => {
    if (reachable === false) maybeRefreshTunnel();
  });
  maybeRefreshTunnel();
  return _default;
}

export function resetServerStatus() {
  _default = null;
  _watched = false;
  while (unwatch.length) {
    const off = unwatch.pop();
    try { off(); } catch { /* already gone */ }
  }
}

export function getServerStatus() {
  if (!_default) _default = createServerStatus({ apiBase: () => _apiBase() });
  return _default;
}

export function isServerOffline() { return getServerStatus().isOffline(); }
export function isServerReachable() { return getServerStatus().isReachable(); }
export function checkServer(opts) { return getServerStatus().check(opts); }
export function markServerOffline() { return getServerStatus().markOffline(); }
export function markServerOnline() { return getServerStatus().markOnline(); }
export function onServerStatus(listener) { return getServerStatus().onChange(listener); }

export function watchServerStatus(target = globalThis.window) {
  if (_watched || !target || typeof target.addEventListener !== 'function') return;
  _watched = true;
  const onOnline = () => { checkServer({ force: true }); };
  const onFocus = () => { checkServer(); };
  target.addEventListener('online', onOnline);
  target.addEventListener('focus', onFocus);
  unwatch.push(() => {
    target.removeEventListener('online', onOnline);
    target.removeEventListener('focus', onFocus);
    _watched = false;
  });
  checkServer();
}
