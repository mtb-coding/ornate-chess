// Static file server for Ornate Chess, bound to 0.0.0.0 so a public tunnel can reach it.
// Usage: node tools/public-server.mjs [port]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

// Only the files the app needs are served. server/ (and its database), tests,
// tools, notes and dotfiles all get 404. serve.ps1 uses the same list.
const TOP_FILES = new Set(['index.html', 'sw.js', 'manifest.webmanifest', 'LICENSE']);
const TOP_DIRS = new Set(['src', 'assets']);

export function appFile(urlPath, root = ROOT) {
  let p;
  try { p = decodeURIComponent(urlPath); } catch { return null; }
  if (p === '/') p = '/index.html';
  const parts = p.replace(/^\//, '').split('/');
  if (parts.some((part) => !part || part.startsWith('.') || part.includes('\\') || part.includes(':') || part.includes('\0'))) return null;
  if (parts.length === 1 ? !TOP_FILES.has(parts[0]) : !TOP_DIRS.has(parts[0])) return null;
  const file = path.resolve(root, ...parts);
  return file.startsWith(root + path.sep) ? file : null;
}

const server = http.createServer((req, res) => {
  const file = appFile(new URL(req.url, 'http://x').pathname);
  if (!file) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('Not found'); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('Not found'); return; }
    const ext = path.extname(file);
    res.writeHead(200, { 'content-type': TYPES[ext] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(data);
  });
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const PORT = +(process.argv[2] || process.env.PORT || 8477);
  const HOST = process.env.HOST || '0.0.0.0';
  server.listen(PORT, HOST, () => {
    console.log(`Ornate Chess serving ${ROOT} on http://${HOST}:${PORT}/`);
  });
}
