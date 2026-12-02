// A finished online game: step through the moves, copy the PGN, or open the review.
import { mods } from './modules.js';
import { app } from './state.js';
import { GameController } from './gameview.js';
import { esc, describeResult } from './dom.js';
import { apiBase, readAccount } from './account-client.js';

export async function render(root, { rest } = {}) {
  const id = rest && rest[0] ? decodeURIComponent(rest[0]) : '';
  root.innerHTML = `<h1 class="page-title" id="title-game">Game</h1><p class="muted" role="status">The game is loading.</p>`;
  if (!id) {
    root.innerHTML = `<h1 class="page-title" id="title-game">Game</h1><p>Choose a finished game from a player page.</p>`;
    return;
  }
  const account = readAccount();
  let body;
  try {
    const headers = account ? { authorization: `Bearer ${account.token}` } : {};
    const response = await fetch(`${apiBase()}/api/games/${encodeURIComponent(id)}`, {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    body = await response.json().catch(() => null);
    if (!response.ok) throw new Error((body && body.error) || 'That game could not be loaded.');
  } catch (err) {
    if (!root.isConnected) return;
    root.innerHTML = `<h1 class="page-title" id="title-game">Game</h1><p role="alert">${esc(err.message || 'That game could not be loaded.')}</p>`;
    return;
  }
  if (!root.isConnected) return;
  const names = `${body.white} against ${body.black}`;
  const clock = body.clock ? `${body.clock} ${body.paceLabel}` : body.paceLabel;
  const sentence = describeResult({ result: body.result, reason: body.reason });
  let game;
  try {
    game = mods.engine.Game.fromJSON(body.game);
  } catch {
    root.innerHTML = `<h1 class="page-title" id="title-game">Game</h1><p role="alert">The moves could not be read.</p>`;
    return;
  }
  const report = account
    ? `<button class="btn" type="button" data-report-open aria-expanded="false">Report</button>`
    : '';
  root.innerHTML = `
    <h1 class="page-title" id="title-game">${esc(names)}</h1>
    <p class="lede">${esc(sentence)} ${esc(clock)}.</p>
    <div class="btn-row"><button class="btn" type="button" data-act="review">Review this game</button>${report}</div>
    ${account ? `<form class="appeal-form report-form" hidden aria-label="Report this game">
      <fieldset><legend>Reason</legend><div class="choice-row">
        <label class="choice"><input type="radio" name="report-reason" value="cheating" checked><span>Cheating</span></label>
        <label class="choice"><input type="radio" name="report-reason" value="abuse"><span>Abuse</span></label>
      </div></fieldset>
      <label for="report-note">Note, optional</label>
      <textarea id="report-note" class="field" name="note" maxlength="400"></textarea>
      <div class="btn-row"><button class="btn" type="submit">Send report</button></div>
      <p class="report-status" role="status"></p>
    </form>` : ''}
    <div class="game-host"></div>`;
  const ctrl = new GameController({ mode: 'analysis', game, name: names });
  ctrl.orientation = body.you || 'w';
  ctrl.mount(root.querySelector('.game-host'));
  root.querySelector('[data-act="review"]').addEventListener('click', () => {
    app.pendingLoad = {
      target: 'review',
      record: { name: names, mode: 'online', playerColor: body.you || 'w', game: body.game },
    };
    location.hash = '#/review';
  });
  const reportOpen = root.querySelector('[data-report-open]');
  const reportForm = root.querySelector('.report-form');
  if (reportOpen && reportForm && account) {
    reportOpen.addEventListener('click', () => {
      reportForm.hidden = !reportForm.hidden;
      reportOpen.setAttribute('aria-expanded', reportForm.hidden ? 'false' : 'true');
      if (!reportForm.hidden) {
        const first = reportForm.querySelector('input');
        if (first) first.focus();
      }
    });
    reportForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const status = reportForm.querySelector('.report-status');
      const picked = reportForm.querySelector('input[name="report-reason"]:checked');
      const submit = reportForm.querySelector('button[type="submit"]');
      submit.disabled = true;
      status.textContent = 'The report is being saved.';
      try {
        const response = await fetch(`${apiBase()}/api/reports`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${account.token}` },
          body: JSON.stringify({
            gameId: id,
            reason: picked ? picked.value : '',
            note: reportForm.note.value,
          }),
          signal: AbortSignal.timeout(8000),
        });
        const answer = await response.json().catch(() => null);
        if (!response.ok) throw new Error((answer && answer.error) || 'The report could not be saved.');
        reportForm.note.value = '';
        status.textContent = 'The report was saved.';
      } catch (err) {
        status.textContent = err.message || 'The report could not be saved.';
      }
      submit.disabled = false;
    });
  }
  return () => {
    try { ctrl.destroy(); } catch { /* The board is already gone. */ }
  };
}
