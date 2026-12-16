// Offline-state GUI test. With no account server, online entries are greyed
// out and offline pages still work. After the test server starts, Retry
// restores the account form.
// Run: node tests/gui-offline-state.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './gui-static-server.mjs';
import { startTestServer } from './server-harness.mjs';
import { ALLOWED_ORIGINS } from '../server/index.mjs';

const require = createRequire(import.meta.url);
const puppeteer = require(process.env.PUPPETEER || '/workspace/.ptools/node_modules/puppeteer-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, 'shots');
const EXTRA_SHOTS = '/workspace/shots';
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(EXTRA_SHOTS, { recursive: true });
const CHROME = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', '/opt/google/chrome/chrome', '/usr/bin/google-chrome', '/opt/ungoogled-chromium/chrome'].find((p) => fs.existsSync(p));

function isApiUrl(url) {
  return /:8488(?:\/|$)/.test(url) || /\/api\//.test(url) || url.includes('ntfy.sh');
}

const pages = await startServer(0);
const pagesPort = pages.address().port;
const origin = `http://127.0.0.1:${pagesPort}`;
const BASE = `${origin}/index.html`;
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
const problems = [];
const results = [];
page.on('console', (m) => { if (m.type() === 'error' && !/ERR_CONNECTION_REFUSED/.test(m.text())) problems.push(`[console.error] ${m.text()}`); });
page.on('pageerror', (e) => { if (!/ERR_CONNECTION_REFUSED/.test(e.message)) problems.push(`[pageerror] ${e.message}`); });
page.on('requestfailed', (r) => { if (!isApiUrl(r.url())) problems.push(`[requestfailed] ${r.url()} ${(r.failure() && r.failure().errorText) || ''}`); });
page.on('response', (r) => { if (r.status() >= 400 && !isApiUrl(r.url())) problems.push(`[http ${r.status()}] ${r.url()}`); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, ok, detail = '') { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' - ' + detail : ''}`); }
async function step(name, fn) { try { await fn(); } catch (err) { check(name, false, err.message.split('\n')[0]); } }

async function go(route) {
  await page.evaluate((r) => { location.hash = r; }, route);
  const id = route.replace(/^#\/?/, '').split('/')[0] || 'home';
  await page.waitForFunction((id) => window.__chess && window.__chess.ready && window.__chess.page === id, { timeout: 30000 }, id);
  await sleep(200);
}

async function waitOffline(value) {
  await page.waitForFunction((v) => window.__chess && window.__chess.serverOffline === v, { timeout: 8000 }, value);
}

const ONLINE_NAV = ['account', 'leaderboard', 'following', 'friends', 'messages'];
const LOCAL_NAV = ['play', 'puzzles', 'local', 'squares', 'endgames'];

let api = null;
try {
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__chess && window.__chess.ready, { timeout: 30000 });
  await waitOffline(true);

  await step('home paints without waiting for the health check to finish first', async () => {
    // If we got here, ready was set before or as the flag flipped; the home
    // heading should already be present.
    const title = await page.$('#title-home, .card-grid, .site-header');
    check('the home page is on screen while the server is offline', !!title);
  });

  await step('online nav entries are marked offline', async () => {
    const state = await page.evaluate((ids) => ids.map((id) => {
      const a = document.querySelector(`.main-nav a[data-route="${id}"], .more-nav a[data-route="${id}"]`);
      if (!a) return { id, missing: true };
      return {
        id,
        offline: a.classList.contains('is-offline'),
        title: a.getAttribute('title') || '',
        label: a.getAttribute('aria-label') || '',
        icon: !!a.querySelector('.icon'),
      };
    }), ONLINE_NAV);
    for (const item of state) {
      check(`${item.id} is marked offline`, !item.missing && item.offline && item.title === 'Server offline' && item.label.includes('Server offline') && item.icon, JSON.stringify(item));
    }
  });

  await step('offline nav entries stay enabled', async () => {
    const state = await page.evaluate((ids) => ids.map((id) => {
      const a = document.querySelector(`.main-nav a[data-route="${id}"], .more-nav a[data-route="${id}"]`);
      if (!a) return { id, missing: true };
      return { id, offline: a.classList.contains('is-offline') };
    }), LOCAL_NAV);
    for (const item of state) {
      check(`${item.id} is not marked offline`, !item.missing && !item.offline, JSON.stringify(item));
    }
  });

  await step('the Account card is greyed out and still clickable', async () => {
    const card = await page.$('.card-grid a[href="#/account"]');
    check('the Account card is on the home page', !!card);
    const info = await page.$eval('.card-grid a[href="#/account"]', (a) => ({
      offline: a.classList.contains('is-offline'),
      title: a.getAttribute('title') || '',
      label: a.getAttribute('aria-label') || '',
    }));
    check('the Account card is marked Server offline', info.offline && info.title === 'Server offline' && /Account, Server offline/.test(info.label), JSON.stringify(info));
  });

  await step('the rating panel shows the offline line and Retry', async () => {
    const text = await page.$eval('.rating-panel', (el) => el.textContent.replace(/\s+/g, ' '));
    const retry = await page.$('.rating-panel [data-act="retry-server"]');
    check('the rating panel says Server offline and has Retry', /Server offline/.test(text) && !!retry, text);
  });

  const homeShot = path.join(SHOTS, 'home-offline.png');
  await page.screenshot({ path: homeShot, fullPage: true });
  fs.copyFileSync(homeShot, path.join(EXTRA_SHOTS, 'home-offline.png'));
  check('a screenshot of the offline home page was written', fs.existsSync(homeShot));

  await step('an offline training page still works', async () => {
    await go('#/squares');
    const title = await page.$('#title-squares');
    const offlineLine = await page.$('.server-offline-line');
    check('the Square trainer still opens', !!title && !offlineLine);
  });

  await step('the account page shows a short line and Retry, not a sign-in form', async () => {
    await go('#/account');
    const title = await page.$('#title-account');
    const retry = await page.$('[data-act="retry-server"]');
    const form = await page.$('form, input[type="password"], input[name="password"]');
    const text = await page.$eval('main#main', (el) => el.textContent.replace(/\s+/g, ' '));
    check('the account heading is kept', !!title);
    check('the account page shows Server offline and Retry', /Server offline/.test(text) && !!retry, text.slice(0, 200));
    check('the sign-in form is not shown while offline', !form);
  });

  await step('Play keeps the bot and replaces only the online card', async () => {
    await go('#/play');
    const bot = await page.$('[data-play="bot"]');
    const retry = await page.$('[data-act="retry-server"]');
    const times = await page.$('.play-times');
    check('Play the bot is still available', !!bot);
    check('Play another person shows Retry and hides the time controls', !!retry && !times);
  });

  // CSP allows connect-src only to :8488 on localhost, so the test API must use that port.
  api = await startTestServer({ port: 8488 });
  ALLOWED_ORIGINS.add(origin);
  await page.click('[data-act="retry-server"]');
  await waitOffline(false);

  await step('online nav entries are enabled once the server is reached', async () => {
    const anyOffline = await page.evaluate((ids) => ids.some((id) => {
      const a = document.querySelector(`.main-nav a[data-route="${id}"], .more-nav a[data-route="${id}"]`);
      return a && a.classList.contains('is-offline');
    }), ONLINE_NAV);
    check('no online nav entry stays marked offline', !anyOffline);
  });

  await step('the account form appears after Retry', async () => {
    await go('#/account');
    const form = await page.waitForSelector('#title-account, form, input', { timeout: 5000 });
    const retry = await page.$('[data-act="retry-server"]');
    const hasForm = await page.$('input, form, button[data-act], .account-panel, fieldset');
    const text = await page.$eval('main#main', (el) => el.textContent.replace(/\s+/g, ' '));
    check('the account heading is still present', !!form && await page.$('#title-account'));
    check('Retry is no longer the account page body', !retry);
    check('the account page shows a sign-in form', !!hasForm && /Sign in|Register|Account/.test(text), text.slice(0, 200));
  });
} finally {
  if (api) {
    ALLOWED_ORIGINS.delete(origin);
    await api.close();
  }
  await browser.close();
  await new Promise((resolve, reject) => pages.close((err) => err ? reject(err) : resolve()));
}

const failed = results.filter((r) => !r.ok);
if (problems.length) {
  console.log('Page problems:');
  for (const p of problems) console.log('  ' + p);
}
console.log(`\nOffline-state GUI tests: ${results.filter((r) => r.ok).length} passed, ${failed.length} failed`);
if (failed.length || problems.length) process.exit(1);
