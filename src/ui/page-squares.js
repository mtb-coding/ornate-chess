// Square trainer (#/squares): a 30-second drill for finding and naming
// squares, and for making a given move.
import { mods } from './modules.js';
import { settings, onSettings } from './state.js';
import { Board } from './board.js';
import { esc } from './dom.js';
import { CORNER, DIVIDER, ICONS } from './ornament.js';
import { play as sfx } from './sound.js';
import { Position } from '../engine.js';
import {
  MODE_LABELS, MODES, ROUND_MS, WRONG_FLASH_MS,
  TrainerRound, emptyPosition, parseSquare,
  resolveOrientation, scoresFor,
} from '../square-trainer.js';

const fc = `<span class="fc tl">${CORNER}</span><span class="fc tr">${CORNER}</span><span class="fc bl">${CORNER}</span><span class="fc br">${CORNER}</span>`;
const SIDE_LABEL = { w: 'White', b: 'Black' };

let cleanup = [];
let viewer = null;

function scores() {
  try { return mods.storage.getSquareTrainerScores ? mods.storage.getSquareTrainerScores() : null; } catch { return null; }
}

function saveScore(mode, color, score) {
  try {
    if (mods.storage.recordSquareTrainerScore) return mods.storage.recordSquareTrainerScore(mode, color, score);
  } catch (err) { console.warn('[squares]', err.message); }
  return null;
}

function radio(name, value, label, extra = '') {
  return `<label class="choice"><input type="radio" name="${name}" value="${esc(value)}"><span>${extra}${esc(label)}</span></label>`;
}

export function render(root) {
  cleanup.forEach((f) => f()); cleanup = [];
  const s = settings();
  const state = {
    mode: 'find',
    colorChoice: 'w',
    file: '',
    rank: '',
    flashTimer: 0,
    tickTimer: 0,
  };
  let round = null;
  let board = null;

  root.innerHTML = `
    <h1 class="page-title" id="title-squares">Square trainer</h1>
    <p class="lede sqt-lede">A thirty-second round. Find a named square, name a highlighted square, or make a given move.</p>
    <div class="game-layout mode-squares">
      <div class="board-col">
        <div class="sqt-stage">
          <p class="sqt-target" data-sqt="target" aria-live="polite"></p>
          <div class="sqt-hud" aria-live="polite">
            <span class="sqt-score"><span class="sqt-label">Score</span> <strong data-sqt="score">0</strong></span>
            <span class="sqt-time"><span class="sqt-label">Time</span> <strong data-sqt="time">30</strong></span>
          </div>
        </div>
        <div class="board-row-wrap"><div class="board-host"></div></div>
        <div class="sqt-picker hidden" data-sqt="picker">
          <div class="sqt-keys" role="group" aria-label="File" data-sqt="files">${[...'abcdefgh'].map((f) => `<button type="button" class="btn sqt-key" data-file="${f}">${f}</button>`).join('')}</div>
          <div class="sqt-keys" role="group" aria-label="Rank" data-sqt="ranks">${[...'12345678'].map((r) => `<button type="button" class="btn sqt-key" data-rank="${r}">${r}</button>`).join('')}</div>
          <label class="sqt-type-wrap"><span class="visually-hidden">Square name</span><input class="sqt-type" data-sqt="type" type="text" maxlength="2" autocomplete="off" spellcheck="false" inputmode="text" aria-label="Square name"></label>
        </div>
      </div>
      <aside class="side-col"><div class="frame panel">${fc}<div class="frame-inner">
        <div class="sqt-setup" data-sqt="setup">
          <fieldset><legend>Mode</legend><div class="choice-row" data-sqt="modes">
            ${MODES.map((id) => radio('sqt-mode', id, MODE_LABELS[id])).join('')}
          </div></fieldset>
          <fieldset><legend>Side</legend><div class="choice-row" data-sqt="colors">
            <label class="choice"><input type="radio" name="sqt-color" value="w"><span><span class="pb-dot w" aria-hidden="true"></span>White</span></label>
            <label class="choice"><input type="radio" name="sqt-color" value="b"><span><span class="pb-dot b" aria-hidden="true"></span>Black</span></label>
            <label class="choice"><input type="radio" name="sqt-color" value="random"><span>Random</span></label>
          </div></fieldset>
          <p class="sqt-best muted" data-sqt="best"></p>
          <div class="btn-row"><button class="btn primary" type="button" data-act="start">${ICONS.play}<span>Start</span></button></div>
        </div>
        <div class="sqt-live hidden" data-sqt="live">
          <p class="status sqt-status" data-sqt="status" role="status"></p>
          <div class="btn-row"><button class="btn" type="button" data-act="stop">${ICONS.stop}<span>Stop</span></button></div>
        </div>
        <div class="sqt-result hidden" data-sqt="result">
          ${DIVIDER}
          <p class="sqt-final" data-sqt="final"></p>
          <p class="sqt-best-line" data-sqt="result-best"></p>
          <p class="muted sqt-recent hidden" data-sqt="recent"></p>
          <div class="btn-row"><button class="btn primary" type="button" data-act="again">${ICONS.retry}<span>Again</span></button></div>
        </div>
      </div></div></aside>
    </div>`;

  const host = root.querySelector('.board-host');
  board = new Board(host, {
    pieceSet: s.pieceSet,
    orientation: 'w',
    showLegal: false,
    showCoords: s.showCoords !== false,
    animations: false,
    autoQueen: true,
    label: 'Square trainer board',
    onMove: (move) => onBoardMove(move),
    onSquare: (sq) => onBoardSquare(sq),
  });
  board.setPosition(emptyPosition());
  board.setMovable(null);

  const offSettings = onSettings((ns) => {
    const playing = round && round.status === 'playing';
    board.setOptions({
      pieceSet: ns.pieceSet,
      showCoords: playing ? false : ns.showCoords !== false,
      autoQueen: true,
    });
  });
  cleanup.push(offSettings);

  function $(sel) { return root.querySelector(sel); }
  function playing() { return !!(round && round.status === 'playing'); }

  function setChoice(name, value) {
    const el = root.querySelector(`input[name="${name}"][value="${value}"]`);
    if (el) el.checked = true;
  }

  setChoice('sqt-mode', state.mode);
  setChoice('sqt-color', state.colorChoice);

  function currentBest() {
    const rec = scores();
    if (state.colorChoice === 'random') {
      const w = scoresFor(rec, state.mode, 'w');
      const b = scoresFor(rec, state.mode, 'b');
      const parts = [];
      if (w.best) parts.push(`White ${w.best}`);
      if (b.best) parts.push(`Black ${b.best}`);
      return parts.length ? `Best ${parts.join(', ')}.` : 'No score yet.';
    }
    const bucket = scoresFor(rec, state.mode, state.colorChoice);
    return bucket.best ? `Best ${bucket.best}.` : 'No score yet.';
  }

  function paintSetup() {
    const best = $('[data-sqt="best"]');
    if (best) best.textContent = currentBest();
  }

  function show(el, on) { if (el) el.classList.toggle('hidden', !on); }

  function paintHud() {
    const snap = round ? round.snapshot() : null;
    const scoreEl = $('[data-sqt="score"]');
    const timeEl = $('[data-sqt="time"]');
    const targetEl = $('[data-sqt="target"]');
    if (scoreEl) scoreEl.textContent = snap ? String(snap.score) : '0';
    const left = snap && snap.status === 'playing' ? Math.ceil(snap.timeLeft / 1000) : (snap && snap.status === 'over' ? 0 : Math.round(ROUND_MS / 1000));
    if (timeEl) timeEl.textContent = String(left);
    if (targetEl) {
      if (snap && snap.status === 'playing') {
        targetEl.textContent = snap.mode === 'move' ? (snap.prompt && snap.prompt.san) || '' : snap.targetName || '';
      } else if (snap && snap.status === 'over') {
        targetEl.textContent = '';
      } else {
        targetEl.textContent = '';
      }
    }
    const live = $('[data-sqt="status"]');
    if (live && snap && snap.status === 'playing') {
      if (snap.mode === 'find') live.textContent = `Find ${snap.targetName}.`;
      else if (snap.mode === 'name') live.textContent = 'Name the highlighted square.';
      else live.textContent = `Play ${snap.prompt && snap.prompt.san}.`;
    }
    expose();
  }

  function expose() {
    if (!window.__chess) return;
    const snap = round ? round.snapshot() : null;
    window.__chess.squares = snap ? { ...snap, colorChoice: state.colorChoice } : { status: 'idle', mode: state.mode, colorChoice: state.colorChoice, score: 0 };
  }

  function setWrong(on) {
    root.classList.toggle('is-wrong', on);
    if (state.flashTimer) { clearTimeout(state.flashTimer); state.flashTimer = 0; }
    if (on) {
      state.flashTimer = setTimeout(() => {
        root.classList.remove('is-wrong');
        state.flashTimer = 0;
      }, WRONG_FLASH_MS);
    }
  }

  function clearPicker() {
    state.file = '';
    state.rank = '';
    root.querySelectorAll('[data-file], [data-rank]').forEach((b) => b.classList.remove('is-on'));
    const input = $('[data-sqt="type"]');
    if (input) input.value = '';
  }

  function applyTargetToBoard() {
    if (!round || !board) return;
    const snap = round.snapshot();
    board.setOptions({ orientation: snap.orientation, showCoords: snap.status === 'playing' ? false : settings().showCoords !== false });
    if (snap.mode === 'move' && snap.prompt && snap.status === 'playing') {
      const pos = Position.fromFen(snap.prompt.fen);
      board.setPosition(pos);
      board.setMovable(pos.turn);
      board.setHint([]);
    } else {
      board.setPosition(emptyPosition());
      board.setMovable(null);
      board.setHint(snap.status === 'playing' && snap.mode === 'name' && snap.targetSquare != null ? [snap.targetSquare] : []);
    }
  }

  function endRound() {
    if (!round) return;
    if (round.status === 'playing') round.stop();
    if (state.tickTimer) { clearInterval(state.tickTimer); state.tickTimer = 0; }
    const snap = round.snapshot();
    const saved = saveScore(snap.mode, snap.orientation, snap.score) || scores();
    const bucket = scoresFor(saved, snap.mode, snap.orientation);
    const side = SIDE_LABEL[snap.orientation];
    const final = $('[data-sqt="final"]');
    if (final) final.textContent = `Score ${snap.score}.`;
    const bestLine = $('[data-sqt="result-best"]');
    if (bestLine) bestLine.textContent = `Best for ${MODE_LABELS[snap.mode]}, ${side}: ${bucket.best}.`;
    const recent = $('[data-sqt="recent"]');
    if (recent) {
      if (bucket.recent.length) {
        recent.textContent = `Recent ${bucket.recent.join(', ')}.`;
        recent.classList.remove('hidden');
      } else {
        recent.textContent = '';
        recent.classList.add('hidden');
      }
    }
    show($('[data-sqt="setup"]'), true);
    show($('[data-sqt="live"]'), false);
    show($('[data-sqt="result"]'), true);
    show($('[data-sqt="picker"]'), false);
    show(root.querySelector('.sqt-lede'), true);
    board.setOptions({ showCoords: settings().showCoords !== false });
    board.setMovable(null);
    if (snap.mode !== 'move') { board.setPosition(emptyPosition()); board.setHint([]); }
    setWrong(false);
    clearPicker();
    paintHud();
    paintSetup();
    expose();
  }

  function startRound() {
    const modeEl = root.querySelector('input[name="sqt-mode"]:checked');
    const colorEl = root.querySelector('input[name="sqt-color"]:checked');
    state.mode = modeEl && MODES.includes(modeEl.value) ? modeEl.value : 'find';
    state.colorChoice = colorEl && ['w', 'b', 'random'].includes(colorEl.value) ? colorEl.value : 'w';
    const testOpts = (window.__chess && window.__chess.squaresTest) || {};
    const random = typeof testOpts.random === 'function' ? testOpts.random : Math.random;
    const orientation = resolveOrientation(state.colorChoice, random);
    if (state.tickTimer) { clearInterval(state.tickTimer); state.tickTimer = 0; }
    setWrong(false);
    clearPicker();
    round = new TrainerRound({ mode: state.mode, orientation, random });
    round.start();
    show($('[data-sqt="setup"]'), false);
    show($('[data-sqt="live"]'), true);
    show($('[data-sqt="result"]'), false);
    show($('[data-sqt="picker"]'), state.mode === 'name');
    show(root.querySelector('.sqt-lede'), false);
    applyTargetToBoard();
    paintHud();
    if (state.mode === 'name') {
      const input = $('[data-sqt="type"]');
      if (input) input.focus();
    } else {
      board.focusCell(board.opts.orientation === 'w' ? 12 : 52);
    }
    state.tickTimer = setInterval(() => {
      if (!playing()) { endRound(); return; }
      if (round.timeLeft() <= 0) { endRound(); return; }
      paintHud();
    }, 100);
    expose();
  }

  function onCorrect() {
    setWrong(false);
    try { sfx('move'); } catch { /* optional */ }
    clearPicker();
    applyTargetToBoard();
    paintHud();
    if (playing() && state.mode === 'name') {
      const input = $('[data-sqt="type"]');
      if (input) input.focus();
    }
  }

  function onIncorrect() {
    setWrong(true);
    if (playing() && state.mode === 'move' && round.prompt) {
      const pos = Position.fromFen(round.prompt.fen);
      board.setPosition(pos);
      board.setMovable(pos.turn);
    }
    if (playing() && state.mode === 'name') clearPicker();
    paintHud();
  }

  function handleSquare(sq) {
    if (!playing()) return;
    if (round.mode !== 'find') return;
    const result = round.answerSquare(sq);
    if (result.ended) { endRound(); return; }
    if (result.ok) onCorrect();
    else onIncorrect();
  }

  function handleName(text) {
    if (!playing() || round.mode !== 'name') return;
    const result = round.answerName(text);
    if (result.ended) { endRound(); return; }
    if (result.ok) onCorrect();
    else onIncorrect();
  }

  function onBoardSquare(sq) {
    handleSquare(sq);
  }

  function onBoardMove(move) {
    if (!playing() || round.mode !== 'move') return;
    const result = round.answerMove(move);
    if (result.ended) { endRound(); return; }
    if (result.ok) onCorrect();
    else onIncorrect();
  }

  function tryPicker() {
    if (!state.file || !state.rank) return;
    handleName(state.file + state.rank);
  }

  root.querySelector('[data-sqt="modes"]').addEventListener('change', (e) => {
    const v = e.target.value;
    if (MODES.includes(v)) { state.mode = v; paintSetup(); }
  });
  root.querySelector('[data-sqt="colors"]').addEventListener('change', (e) => {
    const v = e.target.value;
    if (v === 'w' || v === 'b' || v === 'random') {
      state.colorChoice = v;
      if (!playing()) {
        board.setOptions({ orientation: v === 'b' ? 'b' : 'w' });
        board.setPosition(emptyPosition());
      }
      paintSetup();
    }
  });

  root.addEventListener('click', (e) => {
    const act = e.target.closest && e.target.closest('[data-act]');
    if (act) {
      const name = act.dataset.act;
      if (name === 'start' || name === 'again') startRound();
      else if (name === 'stop' && playing()) endRound();
      return;
    }
    const fileBtn = e.target.closest && e.target.closest('[data-file]');
    if (fileBtn && playing()) {
      state.file = fileBtn.dataset.file;
      root.querySelectorAll('[data-file]').forEach((b) => b.classList.toggle('is-on', b === fileBtn));
      tryPicker();
      return;
    }
    const rankBtn = e.target.closest && e.target.closest('[data-rank]');
    if (rankBtn && playing()) {
      state.rank = rankBtn.dataset.rank;
      root.querySelectorAll('[data-rank]').forEach((b) => b.classList.toggle('is-on', b === rankBtn));
      tryPicker();
    }
  });

  const typeInput = $('[data-sqt="type"]');
  typeInput.addEventListener('input', () => {
    const v = typeInput.value.trim().toLowerCase();
    typeInput.value = v;
    if (parseSquare(v) != null) handleName(v);
  });
  typeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (typeInput.value) handleName(typeInput.value);
    }
  });

  paintSetup();
  paintHud();
  expose();

  viewer = { startRound, endRound, get round() { return round; } };

  return () => {
    cleanup.forEach((f) => f()); cleanup = [];
    if (state.tickTimer) clearInterval(state.tickTimer);
    if (state.flashTimer) clearTimeout(state.flashTimer);
    viewer = null;
    if (window.__chess) window.__chess.squares = null;
  };
}

export function onKey(e) {
  if (!viewer) return false;
  const round = viewer.round;
  if (!round || round.status !== 'playing') {
    if (e.key === 'Enter') { viewer.startRound(); return true; }
    return false;
  }
  if (e.key === 'Escape') { viewer.endRound(); return true; }
  if (round.mode === 'name') {
    const k = e.key.toLowerCase();
    if (/^[a-h]$/.test(k) || /^[1-8]$/.test(k)) {
      // The page input handles typing when it has focus. When it does not,
      // treat the key as part of a square name.
      const t = e.target;
      if (t && t.classList && t.classList.contains('sqt-type')) return false;
      const input = document.querySelector('.page-squares .sqt-type');
      if (input) {
        input.value = (input.value + k).slice(-2);
        input.focus();
        if (parseSquare(input.value) != null) {
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        return true;
      }
    }
  }
  return false;
}

