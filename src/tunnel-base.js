// Finds the public account server when no api-base override is saved.
// The address is a signed ntfy message. A bad signature is ignored.

export const DEFAULT_API_BASE = 'http://127.0.0.1:8488';
export const API_BASE_KEY = 'ornate-chess:api-base';
export const TUNNEL_CACHE_KEY = 'ornate-chess:tunnel';
export const TUNNEL_URL_RE = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/;
export const TUNNEL_PUBLIC_KEY = 'MCowBQYDK2VwAyEAB4xYXoGSgr6S4BXu36Q4BqIl2yWXfgi1m1Sqm9cjhLM=';
export const NTFY_POLL = 'https://ntfy.sh/ornate-chess-api-16e139af3f4f/json?poll=1&since=24h';

let refreshInflight = null;

function bytesFromBase64(value) {
  const bin = atob(value);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

async function publicKey(b64) {
  return crypto.subtle.importKey('spki', bytesFromBase64(b64), { name: 'Ed25519' }, false, ['verify']);
}

export function readOverride(store) {
  try {
    const saved = store.getItem(API_BASE_KEY);
    if (typeof saved === 'string' && /^https?:\/\//.test(saved)) return saved.replace(/\/$/, '');
  } catch { /* use discovery or the local default */ }
  return '';
}

export function readTunnelCache(store) {
  try {
    const raw = store.getItem(TUNNEL_CACHE_KEY);
    const saved = raw ? JSON.parse(raw) : null;
    if (!saved || typeof saved.url !== 'string' || !TUNNEL_URL_RE.test(saved.url) || !Number.isFinite(saved.ts)) return null;
    return { url: saved.url, ts: saved.ts };
  } catch {
    return null;
  }
}

export function writeTunnelCache(store, announcement) {
  store.setItem(TUNNEL_CACHE_KEY, JSON.stringify({ url: announcement.url, ts: announcement.ts }));
}

export function resolveApiBase(store) {
  const override = readOverride(store);
  if (override) return override;
  const cached = readTunnelCache(store);
  if (cached) return cached.url;
  return DEFAULT_API_BASE;
}

// Returns the announcement when the signature matches the exact message
// bytes, or null when the message is unsigned, tampered, or not a tunnel URL.
export async function verifyAnnouncement(text, publicKeyB64 = TUNNEL_PUBLIC_KEY) {
  let envelope;
  try { envelope = JSON.parse(text); } catch { return null; }
  if (!envelope || typeof envelope.m !== 'string' || typeof envelope.s !== 'string' || !envelope.s) return null;
  let payload;
  try { payload = JSON.parse(envelope.m); } catch { return null; }
  if (!payload || typeof payload.url !== 'string' || !TUNNEL_URL_RE.test(payload.url) || !Number.isFinite(payload.ts)) return null;
  let signature;
  try { signature = bytesFromBase64(envelope.s); } catch { return null; }
  let ok = false;
  try {
    const key = await publicKey(publicKeyB64);
    ok = await crypto.subtle.verify({ name: 'Ed25519' }, key, signature, new TextEncoder().encode(envelope.m));
  } catch {
    return null;
  }
  return ok ? { url: payload.url, ts: payload.ts } : null;
}

export function parseNtfyMessages(text) {
  const messages = [];
  for (const line of String(text).split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const row = JSON.parse(trimmed);
      if (row && row.event === 'message' && typeof row.message === 'string') {
        messages.push({ time: Number(row.time) || 0, message: row.message });
      }
    } catch { /* a keepalive or a partial line is skipped */ }
  }
  return messages;
}

export async function chooseAnnouncement(messages, publicKeyB64 = TUNNEL_PUBLIC_KEY) {
  const ordered = [...messages].sort((a, b) => b.time - a.time);
  for (const row of ordered) {
    const found = await verifyAnnouncement(row.message, publicKeyB64);
    if (found) return found;
  }
  return null;
}

export async function discoverTunnel({ fetch: fetchImpl = globalThis.fetch, store, publicKeyB64 = TUNNEL_PUBLIC_KEY } = {}) {
  if (!store || readOverride(store)) return null;
  let text = '';
  try {
    const response = await fetchImpl(NTFY_POLL, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    text = await response.text();
  } catch {
    return null;
  }
  const found = await chooseAnnouncement(parseNtfyMessages(text), publicKeyB64);
  if (!found) return null;
  const cached = readTunnelCache(store);
  if (!cached || found.ts >= cached.ts) writeTunnelCache(store, found);
  if (!cached || found.url !== cached.url) return found;
  return null;
}

export function refreshTunnel(store, fetchImpl = globalThis.fetch) {
  if (!store || readOverride(store)) return Promise.resolve(null);
  if (refreshInflight) return refreshInflight;
  refreshInflight = discoverTunnel({ fetch: fetchImpl, store }).catch(() => null).finally(() => {
    refreshInflight = null;
  });
  return refreshInflight;
}
