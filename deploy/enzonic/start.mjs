// Enzonic entry: node deploy/enzonic/start.mjs
// The host sets PORT and runs this from the repository root.
// ORNATE_TUNNEL_KEY is the base64 PKCS8 DER Ed25519 private key.
// Set ORNATE_TRUST_PROXY=1 and ORNATE_DEV_CODES=0 on the host.
import { spawn } from 'node:child_process';
import { createPrivateKey, sign } from 'node:crypto';
import { constants as fsConstants, createWriteStream } from 'node:fs';
import { access, chmod, mkdir } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CLOUDFLARED_URL = 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64';
const NTFY_URL = 'https://ntfy.sh/ornate-chess-api-16e139af3f4f';
const REPUBLISH_MS = 6 * 60 * 60 * 1000;
const BIN = path.join(ROOT, 'bin', 'cloudflared');

export const TUNNEL_URL_RE = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/;

export function parseTunnelUrl(text) {
  const found = String(text).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/g) || [];
  return found.find((url) => TUNNEL_URL_RE.test(url)) || '';
}

export function announcementMessage(url, ts) {
  return JSON.stringify({ url, ts });
}

export function signAnnouncement(message, privateKeyB64) {
  const key = createPrivateKey({
    key: Buffer.from(privateKeyB64, 'base64'),
    format: 'der',
    type: 'pkcs8',
  });
  return sign(null, Buffer.from(message), key).toString('base64');
}

export function announcementEnvelope(message, signature) {
  return JSON.stringify({ m: message, s: signature });
}

async function ensureCloudflared() {
  try {
    await access(BIN, fsConstants.F_OK);
    await chmod(BIN, 0o755);
    return;
  } catch { /* download the binary */ }
  await mkdir(path.dirname(BIN), { recursive: true });
  const response = await fetch(CLOUDFLARED_URL);
  if (!response.ok || !response.body) throw new Error(`cloudflared download failed: ${response.status}`);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(BIN, { mode: 0o755 }));
  await chmod(BIN, 0o755);
}

function sleep(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

let missingKeyLogged = false;

async function publishUrl(url) {
  const key = process.env.ORNATE_TUNNEL_KEY;
  if (!key) {
    if (!missingKeyLogged) {
      missingKeyLogged = true;
      console.log('ORNATE_TUNNEL_KEY is not set, so the tunnel address was not published.');
    }
    return false;
  }
  const message = announcementMessage(url, Date.now());
  let signature = '';
  try {
    signature = signAnnouncement(message, key);
  } catch {
    console.log('The tunnel key could not be used, so the tunnel address was not published.');
    return false;
  }
  const response = await fetch(NTFY_URL, {
    method: 'POST',
    headers: { 'content-type': 'text/plain; charset=utf-8' },
    body: announcementEnvelope(message, signature),
  });
  console.log(`Published ${url}: ${response.status}`);
  return response.ok;
}

function main() {
  const port = String(process.env.PORT || '8488');
  let stopped = false;
  let currentUrl = '';
  let publishedUrl = '';
  let publishedAt = 0;
  const children = new Set();
  const { ORNATE_TUNNEL_KEY: _key, ...childEnv } = process.env;

  function track(child) {
    children.add(child);
    child.on('exit', () => children.delete(child));
    return child;
  }

  function stopAll() {
    stopped = true;
    for (const child of children) child.kill();
  }

  process.on('SIGTERM', stopAll);
  process.on('SIGINT', stopAll);

  function startServer() {
    const child = track(spawn(process.execPath, ['server/index.mjs'], {
      cwd: ROOT,
      env: { ...childEnv, HOST: '127.0.0.1', PORT: port },
      stdio: 'inherit',
    }));
    child.on('exit', (code) => {
      console.log(`Account server exited (${code ?? 'signal'})`);
      if (!stopped) setTimeout(startServer, 1000);
    });
    return child;
  }

  function watchOutput(stream) {
    let pending = '';
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => {
      process.stdout.write(chunk);
      pending += chunk;
      const url = parseTunnelUrl(pending);
      if (url && url !== currentUrl) {
        currentUrl = url;
        console.log(`Tunnel URL: ${url}`);
      }
      if (pending.length > 8000) pending = pending.slice(-2000);
    });
  }

  function startTunnel() {
    const child = track(spawn(BIN, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], {
      cwd: ROOT,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    }));
    watchOutput(child.stdout);
    watchOutput(child.stderr);
    child.on('exit', (code) => {
      console.log(`cloudflared exited (${code ?? 'signal'})`);
      currentUrl = '';
      if (!stopped) setTimeout(startTunnel, 1000);
    });
    return child;
  }

  function bootTunnel() {
    ensureCloudflared().then(() => {
      if (!stopped) startTunnel();
    }).catch((err) => {
      console.log(`cloudflared could not be installed: ${err && err.message ? err.message : 'download failed'}`);
      if (!stopped) setTimeout(bootTunnel, 5000);
    });
  }

  async function publishLoop() {
    while (!stopped) {
      const url = currentUrl;
      const due = url && (url !== publishedUrl || Date.now() - publishedAt >= REPUBLISH_MS);
      if (due) {
        try {
          const ok = await publishUrl(url);
          if (ok && currentUrl === url) {
            publishedUrl = url;
            publishedAt = Date.now();
          }
        } catch (err) {
          console.log(`The tunnel address was not published: ${err && err.message ? err.message : 'request failed'}`);
        }
      }
      await sleep(url && url === publishedUrl ? 60_000 : 5_000);
    }
  }

  startServer();
  bootTunnel();
  void publishLoop();
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) main();
