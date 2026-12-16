// GUI tests for batch 2: clock on undo/redo, touch long-press, position editor keyboard, analysis after a result.
// Run: node tests/gui-batch2.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './gui-static-server.mjs';

const require = createRequire(import.meta.url);
const puppeteer = require(process.env.PUPPETEER || '/workspace/.ptools/node_modules/puppeteer-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = ['/opt/google/chrome/chrome', '/usr/bin/google-chrome'].find((p) => fs.existsSync(p));
const server = await startServer(0);
const BASE = `http://127.0.0.1:${server.address().port}/index.html`;
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
const problems = [];
let pass = 0, fail = 0;
page.on('console', (m) => { if (m.type() === 'error' && !/ERR_CONNECTION_REFUSED/.test(m.text())) problems.push(`[console.error] ${m.text()}`); });
page.on('pageerror', (e) => { if (!/ERR_CONNECTION_REFUSED/.test(e.message)) problems.push(`[pageerror] ${e.message}`); });
page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('ntfy.sh')) problems.push(`[http ${r.status()}] ${r.url()}`); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, ok, detail = '') { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' - ' + detail : ''}`); }
async function step(name, fn) { try { await fn(); } catch (err) { check(name, false, err.message.split('\n')[0]); } }
async function go(route) {
  await page.evaluate((r) => { location.hash = r; }, route);
  const id = route.replace(/^#\/?/, '').split('/')[0] || 'home';
  await page.waitForFunction((id) => window.__chess && window.__chess.ready && window.__chess.page === id, { timeout: 30000 }, id);
  await sleep(400);
}
const sq = (n) => `.board .sq[data-square="${n}"]`;
async function clickMove(from, to) { await page.click(sq(from)); await sleep(80); await page.click(sq(to)); await sleep(200); }

await page.setViewport({ width: 1280, height: 800, hasTouch: true });
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForFunction(() => window.__chess && window.__chess.ready, { timeout: 30000 });
await page.evaluate(() => { localStorage.clear(); });
await page.reload({ waitUntil: 'load' });
await page.waitForFunction(() => window.__chess && window.__chess.ready, { timeout: 30000 });

// ---- Undo and redo restore the clock ----
await step('undo and redo restore the clock', async () => {
  await go('#/local');
  if (await page.$('.game-root [data-act="new"]')) { await page.click('.game-root [data-act="new"]'); await sleep(300); }
  if (await page.$('dialog[open] .btn.primary')) { await page.click('dialog[open] .btn.primary'); await sleep(300); }
  await page.waitForSelector('.setup-card #setup-clock');
  await page.select('#setup-clock', '3+2');
  await page.click('.setup-card button[type="submit"]');
  await page.waitForSelector('.board .sq');
  const snap = () => page.evaluate(() => window.__chess.controller.clock.snapshot());
  await sleep(1200);
  await clickMove('e2', 'e4');
  await sleep(1200);
  await clickMove('e7', 'e5');
  const afterTwo = await snap();
  check('the increment is added after each move', afterTwo.wMs > 180000 - 2500 && afterTwo.bMs > 180000 - 2500, JSON.stringify(afterTwo));
  await page.click('[data-act="undo"]'); await sleep(300);
  await page.click('[data-act="undo"]'); await sleep(300);
  const atStart = await snap();
  check('after undoing everything White has the starting time and no increment', atStart.wMs <= 180000 && atStart.wMs > 178500, JSON.stringify(atStart));
  check('and Black still has the full time', atStart.bMs === 180000, JSON.stringify(atStart));
  await page.click('[data-act="redo"]'); await sleep(300);
  await page.click('[data-act="redo"]'); await sleep(300);
  const redone = await snap();
  check('redo restores the times from after the second move', Math.abs(redone.wMs - afterTwo.wMs) < 1500 && Math.abs(redone.bMs - afterTwo.bMs) < 1500, `${JSON.stringify(redone)} vs ${JSON.stringify(afterTwo)}`);
});

// ---- Touch long-press clears premoves ----
await step('a long press clears premoves on a touch screen', async () => {
  await page.evaluate(async () => {
    const { Board } = await import('/src/ui/board.js');
    const { Position, START_FEN } = await import('/src/engine.js');
    const { pieceBoard } = await import('/src/premove.js');
    const host = document.createElement('div');
    host.id = 'lp-host';
    host.style.cssText = 'position:fixed;left:20px;top:20px;width:480px;z-index:9999;background:#fff';
    document.body.appendChild(host);
    window.__lp = { cleared: 0 };
    const pos = Position.fromFen(START_FEN);
    const board = new Board(host, { orientation: 'b', onClearPremoves() { window.__lp.cleared++; } });
    board.setPosition(pos);
    board.setPremove({ color: 'b', board: pieceBoard(pos), marks: [52, 36], enabled: true });
    window.__lp.board = board;
  });
  const box = await page.$eval('#lp-host .sq[data-square="e7"]', (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.touchscreen.touchStart(box.x, box.y);
  await sleep(150);
  await page.touchscreen.touchEnd();
  await sleep(700);
  check('a short tap does not clear the premoves', (await page.evaluate(() => window.__lp.cleared)) === 0);
  await page.touchscreen.touchStart(box.x, box.y);
  await sleep(800);
  check('holding for half a second clears them', (await page.evaluate(() => window.__lp.cleared)) === 1);
  await page.touchscreen.touchEnd();
  await sleep(200);
  check('letting go after the hold does not also select a square', (await page.evaluate(() => window.__lp.board.selected)) === null);
  await page.evaluate(() => { document.getElementById('lp-host').remove(); });
});

// ---- Position editor keyboard flow ----
await step('position editor keyboard flow', async () => {
  await go('#/analysis');
  await page.click('[data-load="setup"]');
  await page.waitForSelector('.editor-host:not([hidden]) .editor-piece');
  const fen = () => page.$eval('#editor-fen', (e) => e.value);
  const active = () => page.evaluate(() => document.activeElement && document.activeElement.dataset.sq);
  await page.click('[data-editor="clear"]');
  await sleep(100);
  await page.focus('.editor-piece[data-color="w"][data-type="q"]');
  await page.keyboard.press('Enter');
  check('a tray button can be chosen with the keyboard', await page.$eval('.editor-piece[data-color="w"][data-type="q"]', (e) => e.getAttribute('aria-pressed') === 'true'));
  await page.focus('.editor-host .sq[data-sq="28"]');
  await page.keyboard.press('Enter');
  await sleep(100);
  check('Enter on a square places the chosen piece', (await fen()).startsWith('8/8/8/8/4Q3/8/8/8'), await fen());
  await page.keyboard.press('ArrowRight');
  check('the arrow keys move the focus between squares', (await active()) === '29', await active());
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Delete');
  await sleep(100);
  check('Delete removes the piece on the focused square', (await fen()).startsWith('8/8/8/8/8/8/8/8'), await fen());
  await page.focus('#editor-fen');
  await page.keyboard.press('Escape');
  await sleep(300);
  check('Escape in the FEN field closes the editor', await page.$eval('.editor-host', (e) => e.hidden));
});

// ---- Editor counts ----
await step('editor fifty-move count', async () => {
  await page.click('[data-load="setup"]');
  await page.waitForSelector('.editor-host:not([hidden]) #editor-half');
  await page.click('[data-editor="start"]');
  await page.$eval('#editor-half', (e) => { e.value = '100'; e.dispatchEvent(new Event('change', { bubbles: true })); });
  await sleep(100);
  check('the fifty-move field is stored in the FEN', /\s100\s1$/.test(await page.$eval('#editor-fen', (e) => e.value)));
  await page.click('[data-editor="analyze"]');
  await sleep(300);
  check('a count of 100 is refused', await page.$eval('.editor-host', (e) => !e.hidden));
  await page.$eval('#editor-half', (e) => { e.value = '12'; e.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.keyboard.press('Escape');
  await sleep(300);
});

// ---- Analysis continues after a result ----
await step('analysis continues after resignation', async () => {
  await go('#/analysis');
  await page.click('[data-load="start"]');
  await page.waitForFunction(() => window.__chess.controller && window.__chess.controller.mode === 'analysis', { timeout: 30000 });
  await page.evaluate(() => window.__chess.controller.game.resign('w'));
  await clickMove('e2', 'e4');
  check('a move can be played after a resignation', (await page.evaluate(() => window.__chess.controller.game.moves.length)) === 1);
});
await step('analysis continues from a drawn position', async () => {
  await go('#/analysis');
  await page.$eval('.load-panel', (d) => { d.open = true; });
  await page.$eval('#an-fen', (e) => { e.value = ''; });
  await page.type('#an-fen', '4k3/8/8/8/8/8/8/4K2B w - - 0 1');
  await page.click('[data-load="fen"]');
  await sleep(500);
  check('the drawn position is loaded', (await page.evaluate(() => window.__chess.controller.game.position.toFen())).startsWith('4k3/8/8/8/8/8/8/4K2B'));
  check('and it is already a draw', await page.evaluate(() => !!window.__chess.controller.game.result()));
  await clickMove('h1', 'g2');
  check('a move can be played in a drawn position', (await page.evaluate(() => window.__chess.controller.game.moves.length)) === 1);
});

check('no console errors, page errors or failed requests', problems.length === 0, problems.slice(0, 5).join(' | '));
console.log(`\nGUI batch 2 tests: ${pass} passed, ${fail} failed`);
await browser.close(); server.close();
process.exit(fail ? 1 : 0);
