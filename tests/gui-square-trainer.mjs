// GUI tests for the Square trainer (Puppeteer, headless Chrome).
// Run: node tests/gui-square-trainer.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './gui-static-server.mjs';
import { Position } from '../src/engine.js';
import {
  MOVE_PROMPTS, expectedMove, movesMatch, parseSquare, squareName,
  displayIndexToSquare, squareToDisplayIndex,
} from '../src/square-trainer.js';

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
page.on('console', (m) => { if (m.type() === 'error' && !/ERR_CONNECTION_REFUSED/.test(m.text())) problems.push(`[console.error] ${m.text()}`); });
page.on('pageerror', (e) => { if (!/ERR_CONNECTION_REFUSED/.test(e.message)) problems.push(`[pageerror] ${e.message}`); });
page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('favicon') && !r.url().includes('ntfy.sh')) problems.push(`[http ${r.status()}] ${r.url()}`); });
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

const sq = (n) => `.board .sq[data-square="${n}"]`;
async function state() { return page.evaluate(() => window.__chess.squares); }
async function stopIfPlaying() {
  const playing = await page.evaluate(() => window.__chess && window.__chess.squares && window.__chess.squares.status === 'playing');
  if (!playing) return;
  await page.click('[data-act="stop"]');
  await page.waitForFunction(() => window.__chess.squares && window.__chess.squares.status !== 'playing', { timeout: 5000 });
  await sleep(100);
}
async function startRound(mode, color) {
  await stopIfPlaying();
  await page.evaluate(() => { if (window.__chess) window.__chess.squaresTest = null; });
  await page.click(`input[name="sqt-mode"][value="${mode}"]`);
  await page.click(`input[name="sqt-color"][value="${color}"]`);
  await page.click('[data-act="start"]');
  await page.waitForFunction(() => window.__chess && window.__chess.squares && window.__chess.squares.status === 'playing', { timeout: 5000 });
  await sleep(80);
}
function otherSquare(name) { return name === 'a1' ? 'h8' : 'a1'; }
function whiteMirror(name) {
  const sqn = parseSquare(name);
  return squareName(displayIndexToSquare(squareToDisplayIndex(sqn, 'w'), 'b'));
}
function moveSquares(prompt) {
  const mv = expectedMove(prompt.fen, prompt.san);
  return { from: squareName(mv.from), to: squareName(mv.to), move: mv };
}
function otherLegal(prompt, expected) {
  const pos = Position.fromFen(prompt.fen);
  const alt = pos.legalMoves().find((m) => !movesMatch(m, expected) && !m.promotion);
  if (!alt) return null;
  return { from: squareName(alt.from), to: squareName(alt.to) };
}
async function clickMove(from, to) {
  await page.click(sq(from));
  await sleep(80);
  await page.click(sq(to));
  await sleep(120);
}
async function dragMove(from, to) {
  const a = await (await page.$(sq(from))).boundingBox();
  const b = await (await page.$(sq(to))).boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2 + 10, { steps: 3 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
  await page.mouse.up();
  await sleep(120);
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

await step('a find-the-square round as White', async () => {
  await startRound('find', 'w');
  const snap = await state();
  check('the round starts in Find the square, as White', snap.mode === 'find' && snap.orientation === 'w' && !!snap.targetName);
  const target = await page.$eval('[data-sqt="target"]', (e) => e.textContent.trim());
  check('the target square is shown large', target === snap.targetName && target.length === 2);
  const coordsHidden = await page.$eval('.board-frame', (e) => e.classList.contains('no-coords'));
  check('the board hides coordinates during a round', coordsHidden);
  const wrong = otherSquare(snap.targetName);
  await page.click(sq(wrong));
  await sleep(80);
  const afterWrong = await state();
  check('a wrong click does not score a point', afterWrong.score === 0 && afterWrong.targetName === snap.targetName);
  const flashed = await page.$eval('.page-squares', (e) => e.classList.contains('is-wrong'));
  check('a wrong click flashes red', flashed);
  await page.click(sq(snap.targetName));
  await sleep(120);
  const afterRight = await state();
  check('a correct click scores a point and shows a new target', afterRight.score === 1 && afterRight.targetName && afterRight.targetName !== snap.targetName && afterRight.status === 'playing');
});

await shot('square-trainer-round-1280', 1280, 800);
await shot('square-trainer-round-390', 390, 844);
await page.setViewport({ width: 1280, height: 800 });
await sleep(200);

await step('a find-the-square round as Black', async () => {
  await startRound('find', 'b');
  const snap = await state();
  check('the round starts in Find the square, as Black', snap.mode === 'find' && snap.orientation === 'b' && !!snap.targetName);
  const topLeft = await page.$eval('.board .sq', (e) => e.dataset.square);
  check('the board is flipped so the top-left square is h1', topLeft === 'h1');
  const mirrored = whiteMirror(snap.targetName);
  check('the mirrored square is not the target', mirrored !== snap.targetName, `${snap.targetName} mirrors to ${mirrored}`);
  await page.click(sq(mirrored));
  await sleep(80);
  const afterWrong = await state();
  check('a click on the White-view mirror does not score', afterWrong.score === 0 && afterWrong.targetName === snap.targetName && afterWrong.status === 'playing');
  const flashed = await page.$eval('.page-squares', (e) => e.classList.contains('is-wrong'));
  check('a mirrored wrong click flashes red', flashed);
  await page.click(sq(snap.targetName));
  await sleep(120);
  const afterRight = await state();
  check('a click on the target scores when the board is flipped', afterRight.score === 1 && afterRight.targetName && afterRight.targetName !== snap.targetName && afterRight.status === 'playing');
});

await step('name the square with the picker and the keyboard', async () => {
  await startRound('name', 'w');
  const snap = await state();
  check('the round starts in Name the square', snap.mode === 'name' && !!snap.targetName);
  const hinted = await page.$eval(sq(snap.targetName), (e) => e.classList.contains('hint'));
  check('the target square is highlighted', hinted);
  const pickerVisible = await page.$eval('[data-sqt="picker"]', (e) => !e.classList.contains('hidden'));
  check('the file and rank picker is shown', pickerVisible);
  const wrong = otherSquare(snap.targetName);
  await page.click(`[data-file="${wrong[0]}"]`);
  await page.click(`[data-rank="${wrong[1]}"]`);
  await sleep(80);
  const afterWrong = await state();
  check('a wrong name from the picker does not score', afterWrong.score === 0 && afterWrong.targetName === snap.targetName);
  const flashed = await page.$eval('.page-squares', (e) => e.classList.contains('is-wrong'));
  check('a wrong name flashes red', flashed);
  await page.click(`[data-file="${snap.targetName[0]}"]`);
  await page.click(`[data-rank="${snap.targetName[1]}"]`);
  await sleep(120);
  const afterPicker = await state();
  check('the correct name from the picker scores and shows a new target', afterPicker.score === 1 && afterPicker.targetName && afterPicker.targetName !== snap.targetName && afterPicker.status === 'playing');
  const next = afterPicker.targetName;
  await page.click('[data-sqt="type"]', { clickCount: 3 });
  await page.keyboard.type(next);
  await sleep(120);
  const afterType = await state();
  check('typing the square name on the keyboard scores', afterType.score === 2 && afterType.targetName && afterType.targetName !== next && afterType.status === 'playing', next);
});

await step('make the shown move by click and by drag', async () => {
  await startRound('move', 'w');
  const snap = await state();
  check('the round starts in Make the move', snap.mode === 'move' && !!(snap.prompt && snap.prompt.san));
  const shown = await page.$eval('[data-sqt="target"]', (e) => e.textContent.trim());
  check('the move is shown large', shown === snap.prompt.san);
  const right = moveSquares(snap.prompt);
  const wrong = otherLegal(snap.prompt, right.move);
  check('another legal move is available to test a miss', !!wrong, snap.prompt.san);
  if (wrong) {
    await clickMove(wrong.from, wrong.to);
    const afterWrong = await state();
    check('a different legal move does not score', afterWrong.score === 0 && afterWrong.prompt && afterWrong.prompt.san === snap.prompt.san && afterWrong.prompt.fen === snap.prompt.fen);
    const flashed = await page.$eval('.page-squares', (e) => e.classList.contains('is-wrong'));
    check('a different legal move flashes red', flashed);
  }
  await clickMove(right.from, right.to);
  const afterClick = await state();
  check('clicking the shown move scores and shows a new prompt', afterClick.score === 1 && afterClick.status === 'playing' && afterClick.prompt && (afterClick.prompt.san !== snap.prompt.san || afterClick.prompt.fen !== snap.prompt.fen));
  const next = afterClick.prompt;
  const drag = moveSquares(next);
  await dragMove(drag.from, drag.to);
  const afterDrag = await state();
  check('dragging the shown move scores', afterDrag.score === 2 && afterDrag.status === 'playing' && afterDrag.prompt && (afterDrag.prompt.san !== next.san || afterDrag.prompt.fen !== next.fen), next.san);
});

await step('castling is accepted in Make the move', async () => {
  await stopIfPlaying();
  const castle = MOVE_PROMPTS.findIndex((p) => p.san === 'O-O' && / w /.test(p.fen));
  check('the prompt list includes White castling', castle >= 0);
  const n = MOVE_PROMPTS.length;
  const pick = (castle + 0.5) / n;
  await page.evaluate((value) => { window.__chess.squaresTest = { random: () => value }; }, pick);
  await page.click('input[name="sqt-mode"][value="move"]');
  await page.click('input[name="sqt-color"][value="w"]');
  await page.click('[data-act="start"]');
  await page.waitForFunction(() => window.__chess && window.__chess.squares && window.__chess.squares.status === 'playing', { timeout: 5000 });
  await sleep(80);
  const snap = await state();
  check('the seeded prompt is White castling', snap.mode === 'move' && snap.prompt && snap.prompt.san === 'O-O', snap.prompt && snap.prompt.san);
  await clickMove('e1', 'g1');
  const after = await state();
  check('castling on the board scores', after.score === 1 && after.status === 'playing');
  await page.evaluate(() => { if (window.__chess) window.__chess.squaresTest = null; });
});

await step('the page has no unexpected errors', async () => {
  const real = problems.filter((p) => !/favicon|Failed to load resource/.test(p));
  check('no page errors during the trainer', real.length === 0, real.join('; '));
});

await browser.close();
server.close();
console.log(`\nSquare trainer GUI: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
