// Square trainer: timed drills for finding and naming squares, and for
// making a given move. Pure functions so Node tests can import them.
import { Position, START_FEN } from './engine.js';

export const FILES = 'abcdefgh';
export const RANKS = '12345678';
export const MODES = Object.freeze(['find', 'name', 'move']);
export const MODE_LABELS = Object.freeze({
  find: 'Find the square',
  name: 'Name the square',
  move: 'Make the move',
});
export const COLORS = Object.freeze(['w', 'b']);
export const COLOR_CHOICES = Object.freeze(['w', 'b', 'random']);
export const ROUND_MS = 30_000;
export const WRONG_FLASH_MS = 450;
export const MAX_RECENT = 8;
export const MAX_SCORE = 999;

export const EMPTY_FEN = '8/8/8/8/8/8/8/8 w - - 0 1';

/** A display-only position the board can render with no pieces. */
export function emptyPosition() {
  return {
    board: Array(64).fill(null),
    turn: 'w',
    inCheck: () => false,
    legalMovesFrom: () => [],
    toFen: () => EMPTY_FEN,
  };
}

export function squareName(sq) {
  if (!Number.isInteger(sq) || sq < 0 || sq > 63) return null;
  return FILES[sq & 7] + ((sq >> 3) + 1);
}

export function parseSquare(text) {
  const s = String(text || '').trim().toLowerCase();
  if (!/^[a-h][1-8]$/.test(s)) return null;
  return (s.charCodeAt(0) - 97) + 8 * (Number(s[1]) - 1);
}

export function fileRankToSquare(file, rank) {
  const f = String(file || '').toLowerCase();
  const r = String(rank || '');
  if (!/^[a-h]$/.test(f) || !/^[1-8]$/.test(r)) return null;
  return (f.charCodeAt(0) - 97) + 8 * (Number(r) - 1);
}

/** Display index 0 is the top-left cell. Matches Board.cellSquare. */
export function displayIndexToSquare(index, orientation) {
  if (!Number.isInteger(index) || index < 0 || index > 63) return null;
  const row = Math.floor(index / 8);
  const col = index % 8;
  return orientation === 'b' ? row * 8 + (7 - col) : (7 - row) * 8 + col;
}

export function squareToDisplayIndex(sq, orientation) {
  if (!Number.isInteger(sq) || sq < 0 || sq > 63) return null;
  const f = sq & 7;
  const r = sq >> 3;
  return orientation === 'b' ? r * 8 + (7 - f) : (7 - r) * 8 + f;
}

export function randomSquare(rng = Math.random, avoid = null) {
  let sq = Math.floor(rng() * 64);
  if (sq < 0 || sq > 63) sq = 0;
  if (sq === avoid) sq = (sq + 1 + Math.floor(rng() * 63)) % 64;
  return sq;
}

export function resolveOrientation(choice, rng = Math.random) {
  if (choice === 'w' || choice === 'b') return choice;
  return rng() < 0.5 ? 'w' : 'b';
}

// Positions chosen so each SAN is legal and covers a mix of pawn moves,
// captures, piece moves and castling, for both sides to move.
export const MOVE_PROMPTS = Object.freeze([
  { fen: START_FEN, san: 'e4' },
  { fen: START_FEN, san: 'd4' },
  { fen: START_FEN, san: 'c4' },
  { fen: START_FEN, san: 'Nf3' },
  { fen: START_FEN, san: 'Nc3' },
  { fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2', san: 'Nf3' },
  { fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2', san: 'Nc3' },
  { fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2', san: 'Bc4' },
  { fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2', san: 'd4' },
  { fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', san: 'Bb5' },
  { fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', san: 'Bc4' },
  { fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', san: 'd4' },
  { fen: 'rnbqkbnr/ppp2ppp/4p3/3p4/3PP3/8/PPP2PPP/RNBQKBNR w KQkq d6 0 3', san: 'exd5' },
  { fen: 'rnbqkbnr/ppp2ppp/4p3/3p4/3PP3/8/PPP2PPP/RNBQKBNR w KQkq d6 0 3', san: 'e5' },
  { fen: 'rnbqkbnr/ppp2ppp/4p3/3p4/3PP3/8/PPP2PPP/RNBQKBNR w KQkq d6 0 3', san: 'Nc3' },
  { fen: 'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq c6 0 2', san: 'Nf3' },
  { fen: 'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq c6 0 2', san: 'd4' },
  { fen: 'rnbqk2r/pppp1ppp/5n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', san: 'O-O' },
  { fen: 'rnbqk2r/pppp1ppp/5n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', san: 'd3' },
  { fen: 'rnbqk2r/pppp1ppp/5n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 4 4', san: 'O-O' },
  { fen: 'rnbqk2r/pppp1ppp/5n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 4 4', san: 'd6' },
  { fen: 'rnbqkb1r/pppp1ppp/5n2/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', san: 'Nxe5' },
  { fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1', san: 'e5' },
  { fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1', san: 'c5' },
  { fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1', san: 'Nf6' },
  { fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 2', san: 'Nf6' },
  { fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 2', san: 'Nc6' },
  { fen: 'r1bqkbnr/pppp1ppp/2n5/4P3/4P3/8/PPP2PPP/RNBQKBNR b KQkq - 0 3', san: 'Nxe5' },
]);

export function pickMovePrompt(rng = Math.random, avoid = null) {
  let list = MOVE_PROMPTS;
  if (avoid) list = MOVE_PROMPTS.filter((p) => p.fen !== avoid.fen || p.san !== avoid.san);
  if (!list.length) list = MOVE_PROMPTS;
  return list[Math.floor(rng() * list.length) % list.length];
}

export function expectedMove(fen, san) {
  const pos = Position.fromFen(fen);
  return pos.parseSan(san) || null;
}

export function movesMatch(played, expected) {
  if (!played || !expected) return false;
  const pPromo = played.promotion || '';
  const ePromo = expected.promotion || '';
  return played.from === expected.from && played.to === expected.to && pPromo === ePromo;
}

function emptyBucket() {
  return { best: 0, recent: [] };
}

export function emptyScores() {
  return {
    version: 1,
    find: { w: emptyBucket(), b: emptyBucket() },
    name: { w: emptyBucket(), b: emptyBucket() },
    move: { w: emptyBucket(), b: emptyBucket() },
  };
}

function cleanScore(n, { allowZero = false } = {}) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  if (n < 0) return allowZero ? 0 : null;
  return Math.min(Math.floor(n), MAX_SCORE);
}

export function sanitizeScores(raw) {
  const out = emptyScores();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const mode of MODES) {
    const block = raw[mode];
    if (!block || typeof block !== 'object') continue;
    for (const color of COLORS) {
      const b = block[color];
      if (!b || typeof b !== 'object') continue;
      const recent = Array.isArray(b.recent)
        ? b.recent.map((n) => cleanScore(n, { allowZero: true })).filter((n) => n != null).slice(-MAX_RECENT)
        : [];
      const bestFromField = cleanScore(b.best, { allowZero: true }) ?? 0;
      const best = Math.max(bestFromField, ...recent, 0);
      out[mode][color] = { best, recent };
    }
  }
  return out;
}

export function recordScore(scores, mode, color, score) {
  const next = sanitizeScores(scores);
  if (!MODES.includes(mode) || (color !== 'w' && color !== 'b')) return next;
  const n = cleanScore(score, { allowZero: true });
  if (n == null) return next;
  const bucket = next[mode][color];
  if (n > bucket.best) bucket.best = n;
  bucket.recent = [...bucket.recent, n].slice(-MAX_RECENT);
  return next;
}

export function scoresFor(scores, mode, color) {
  const all = sanitizeScores(scores);
  if (!MODES.includes(mode) || (color !== 'w' && color !== 'b')) return emptyBucket();
  return all[mode][color];
}

export class TrainerRound {
  constructor({ mode, orientation, now, random, duration } = {}) {
    this.mode = MODES.includes(mode) ? mode : 'find';
    this.orientation = orientation === 'b' ? 'b' : 'w';
    this.now = now || (() => Date.now());
    this.random = random || Math.random;
    this.duration = typeof duration === 'number' && duration > 0 ? duration : ROUND_MS;
    this.status = 'idle';
    this.score = 0;
    this.startedAt = 0;
    this.targetSquare = null;
    this.prompt = null;
  }

  start() {
    this.status = 'playing';
    this.score = 0;
    this.startedAt = this.now();
    this.targetSquare = null;
    this.prompt = null;
    this.nextTarget();
    return this.snapshot();
  }

  timeLeft() {
    if (this.status !== 'playing') return this.status === 'idle' ? this.duration : 0;
    return Math.max(0, this.duration - (this.now() - this.startedAt));
  }

  nextTarget() {
    if (this.mode === 'move') {
      this.prompt = pickMovePrompt(this.random, this.prompt);
      this.targetSquare = null;
    } else {
      this.targetSquare = randomSquare(this.random, this.targetSquare);
      this.prompt = null;
    }
  }

  _ifPlaying() {
    if (this.status !== 'playing') return { ok: false, ended: this.status === 'over' };
    if (this.timeLeft() <= 0) {
      this.stop();
      return { ok: false, ended: true };
    }
    return null;
  }

  answerSquare(sq) {
    const stopped = this._ifPlaying();
    if (stopped) return stopped;
    if (this.mode === 'move') return { ok: false, ended: false };
    if (sq === this.targetSquare) {
      this.score += 1;
      this.nextTarget();
      return { ok: true, ended: false };
    }
    return { ok: false, ended: false };
  }

  answerName(text) {
    return this.answerSquare(parseSquare(text));
  }

  answerMove(played) {
    const stopped = this._ifPlaying();
    if (stopped) return stopped;
    if (this.mode !== 'move' || !this.prompt) return { ok: false, ended: false };
    const expected = expectedMove(this.prompt.fen, this.prompt.san);
    if (movesMatch(played, expected)) {
      this.score += 1;
      this.nextTarget();
      return { ok: true, ended: false };
    }
    return { ok: false, ended: false };
  }

  stop() {
    if (this.status === 'playing') this.status = 'over';
    return this.snapshot();
  }

  snapshot() {
    return {
      status: this.status,
      mode: this.mode,
      orientation: this.orientation,
      score: this.score,
      timeLeft: this.timeLeft(),
      targetSquare: this.targetSquare,
      targetName: this.targetSquare == null ? null : squareName(this.targetSquare),
      prompt: this.prompt,
    };
  }
}
