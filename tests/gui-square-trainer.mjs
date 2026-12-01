// GUI tests for the Square trainer (Puppeteer, headless Chrome).
// Run: node tests/gui-square-trainer.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './gui-static-server.mjs';

const require = createRequire(import.meta.url);
const puppeteer = require(process.env.PUPPETEER || '/workspace/.ptools/node_modules/puppeteer-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, 'shots');
const EXTRA = '/workspace/shots';
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(EXTRA, { recursive: true });
const CHROME = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', '/opt/google/chrome/chrome', '/usr/bin/google-chrome'].find((p) => fs.existsSync(p));
const server = await startServer(0);
const BASE = `http://127.0.0.1:${server.address().port}/index.html`;
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
const problems = [];
let pass = 0, fail = 0;
page.on('console', (m) => { if (m.type() === 'error') problems.push(`[console.error] ${m.text()}`); });
page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message}`));
page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('favicon')) problems.push(`[http ${r.status()}] ${r.url()}`); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, ok, detail = '') { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' - ' + detail : ''}`); }
async function step(name, fn) { try { await fn(); } catch (err) { check(name, false, err.message.split('\n')[0]); } }
async function go(route) {
  await page.evaluate((r) => { location.hash = r; }, route);
  const id = route.replace(/^#\/?/, '').split('/')[0] || 'home';
  await page.waitForFunction((id) => window.__chess && window.__chess.ready && window.__chess.page === id, { timeout: 30000 }, id);
  await sleep(400);
}
async function shot(name, width, height) {
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  await sleep(200);
  const file = path.join(SHOTS, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  fs.copyFileSync(file, path.join(EXTRA, `${name}.png`));
  check(`screenshot ${name}`, fs.existsSync(file) && fs.statSync(file).size > 1000, file);
}

await page.setViewport({ width: 1280, height: 800 });
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForFunction(() => window.__chess && window.__chess.ready, { timeout: 30000 });
await page.evaluate(() => { localStorage.clear(); });
await page.reload({ waitUntil: 'load' });
await page.waitForFunction(() => window.__chess && window.__chess.ready, { timeout: 30000 });

await step('home and navigation', async () => {
  await go('#/');
  const card = await page.$('a[href="#/squares"]');
  check('the home page lists a Square trainer card', card !== null);
  const cardText = card ? await page.$eval('a[href="#/squares"]', (e) => e.textContent) : '';
  check('the home card is not tagged Recommended', cardText.includes('Square trainer') && !/recommended/i.test(cardText));
  check('the menu has a Square trainer item', await page.$('#main-nav-list a[data-route="squares"]') !== null);
  const navLabel = await page.$eval('#main-nav-list a[data-route="squares"]', (e) => e.textContent);
  check('the menu label is Square trainer', navLabel.trim() === 'Square trainer');
});

await step('setup page', async () => {
  await go('#/squares');
  const title = await page.$eval('#title-squares', (e) => e.textContent);
  check('the page title is Square trainer', title === 'Square trainer');
  check('the setup offers Find the square', await page.$('input[name="sqt-mode"][value="find"]') !== null);
  check('the setup offers Name the square', await page.$('input[name="sqt-mode"][value="name"]') !== null);
  check('the setup offers Make the move', await page.$('input[name="sqt-mode"][value="move"]') !== null);
  check('the setup offers White, Black and Random', await page.$('input[name="sqt-color"][value="w"]') !== null && await page.$('input[name="sqt-color"][value="b"]') !== null && await page.$('input[name="sqt-color"][value="random"]') !== null);
  const rec = await page.$eval('body', (e) => e.innerText);
  check('the page does not say Recommended', !/recommended/i.test(rec));
});

await step('a find-the-square round', async () => {
  await page.click('input[name="sqt-mode"][value="find"]');
  await page.click('input[name="sqt-color"][value="w"]');
  await page.click('[data-act="start"]');
  await page.waitForFunction(() => window.__chess && window.__chess.squares && window.__chess.squares.status === 'playing', { timeout: 5000 });
  const snap = await page.evaluate(() => window.__chess.squares);
  check('the round starts in Find the square, as White', snap.mode === 'find' && snap.orientation === 'w' && !!snap.targetName);
  const target = await page.$eval('[data-sqt="target"]', (e) => e.textContent.trim());
  check('the target square is shown large', target === snap.targetName && target.length === 2);
  const coordsHidden = await page.$eval('.board-frame', (e) => e.classList.contains('no-coords'));
  check('the board hides coordinates during a round', coordsHidden);
  const wrong = snap.targetName === 'a1' ? 'h8' : 'a1';
  await page.click(`.sq[data-square="${wrong}"]`);
  await sleep(80);
  const afterWrong = await page.evaluate(() => window.__chess.squares);
  check('a wrong click does not score a point', afterWrong.score === 0 && afterWrong.targetName === snap.targetName);
  const flashed = await page.$eval('.page-squares', (e) => e.classList.contains('is-wrong'));
  check('a wrong click flashes red', flashed);
  await page.click(`.sq[data-square="${snap.targetName}"]`);
  await sleep(120);
  const afterRight = await page.evaluate(() => window.__chess.squares);
  check('a correct click scores a point and shows a new target', afterRight.score === 1 && afterRight.targetName && afterRight.targetName !== snap.targetName && afterRight.status === 'playing');
});

await shot('square-trainer-round-1280', 1280, 800);
await shot('square-trainer-round-390', 390, 844);

await step('the page has no unexpected errors', async () => {
  const real = problems.filter((p) => !/favicon|Failed to load resource/.test(p));
  check('no page errors during the trainer', real.length === 0, real.join('; '));
});

await browser.close();
server.close();
console.log(`\nSquare trainer GUI: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
