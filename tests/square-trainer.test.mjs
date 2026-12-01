// Square trainer: square-name mapping, scoring and saved best scores.
// Run: node tests/square-trainer.test.mjs
import assert from 'node:assert/strict';
import {
  squareName, parseSquare, fileRankToSquare,
  displayIndexToSquare, squareToDisplayIndex,
  randomSquare, resolveOrientation,
  MOVE_PROMPTS, expectedMove, movesMatch, pickMovePrompt,
  emptyScores, sanitizeScores, recordScore, scoresFor,
  TrainerRound, MAX_RECENT, ROUND_MS,
} from '../src/square-trainer.js';
import { Position } from '../src/engine.js';
import { MemoryStorage, ChessStorage } from '../src/storage.js';

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; }
  catch (e) { failed++; console.error(`FAIL  ${name}\n  ${e.message}`); }
}

function rngFrom(values) {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
}

test('squareName and parseSquare are inverses for every square', () => {
  for (let sq = 0; sq < 64; sq++) {
    const name = squareName(sq);
    assert.equal(parseSquare(name), sq, name);
  }
  assert.equal(parseSquare('e4'), 28);
  assert.equal(parseSquare('E4'), 28);
  assert.equal(parseSquare(' e4 '), 28);
  assert.equal(parseSquare('e9'), null);
  assert.equal(parseSquare('i4'), null);
  assert.equal(parseSquare(''), null);
  assert.equal(fileRankToSquare('e', '4'), 28);
  assert.equal(fileRankToSquare('h', '8'), 63);
  assert.equal(fileRankToSquare('a', '1'), 0);
  assert.equal(fileRankToSquare('z', '1'), null);
});

test('display mapping matches White and Black board orientations', () => {
  // White: top-left is a8, bottom-left is a1, bottom-right is h1, top-right is h8.
  assert.equal(squareName(displayIndexToSquare(0, 'w')), 'a8');
  assert.equal(squareName(displayIndexToSquare(7, 'w')), 'h8');
  assert.equal(squareName(displayIndexToSquare(56, 'w')), 'a1');
  assert.equal(squareName(displayIndexToSquare(63, 'w')), 'h1');
  assert.equal(squareName(displayIndexToSquare(36, 'w')), 'e4');
  // Black: top-left is h1, bottom-left is h8, bottom-right is a8, top-right is a1.
  assert.equal(squareName(displayIndexToSquare(0, 'b')), 'h1');
  assert.equal(squareName(displayIndexToSquare(7, 'b')), 'a1');
  assert.equal(squareName(displayIndexToSquare(56, 'b')), 'h8');
  assert.equal(squareName(displayIndexToSquare(63, 'b')), 'a8');
  assert.equal(squareName(displayIndexToSquare(27, 'b')), 'e4');
  for (const color of ['w', 'b']) {
    for (let i = 0; i < 64; i++) {
      const sq = displayIndexToSquare(i, color);
      assert.equal(squareToDisplayIndex(sq, color), i);
    }
  }
});

test('a correct click scores a point and a wrong click does not', () => {
  let t = 0;
  const round = new TrainerRound({
    mode: 'find',
    orientation: 'w',
    now: () => t,
    random: rngFrom([28 / 64, 0, 0]), // first target e4 (sq 28)
    duration: 30_000,
  });
  round.start();
  assert.equal(round.snapshot().targetName, 'e4');
  assert.equal(round.score, 0);
  const miss = round.answerSquare(parseSquare('d4'));
  assert.equal(miss.ok, false);
  assert.equal(round.score, 0);
  assert.equal(round.snapshot().targetName, 'e4');
  const hit = round.answerSquare(parseSquare('e4'));
  assert.equal(hit.ok, true);
  assert.equal(round.score, 1);
  assert.notEqual(round.snapshot().targetName, 'e4');
  const named = new TrainerRound({
    mode: 'name',
    orientation: 'b',
    now: () => t,
    random: rngFrom([0]), // a1
    duration: 30_000,
  });
  named.start();
  assert.equal(named.snapshot().targetName, 'a1');
  assert.equal(named.answerName('h1').ok, false);
  assert.equal(named.score, 0);
  assert.equal(named.answerName('A1').ok, true);
  assert.equal(named.score, 1);
});

test('time running out ends the round without a point for a late answer', () => {
  let t = 1_000;
  const round = new TrainerRound({
    mode: 'find',
    orientation: 'w',
    now: () => t,
    random: rngFrom([28 / 64]),
    duration: 30_000,
  });
  round.start();
  t = 1_000 + 30_000;
  assert.equal(round.timeLeft(), 0);
  const late = round.answerSquare(parseSquare('e4'));
  assert.equal(late.ok, false);
  assert.equal(late.ended, true);
  assert.equal(round.status, 'over');
  assert.equal(round.score, 0);
  assert.equal(round.timeLeft(), 0);
});

test('recordScore keeps the best score for each mode and colour, and the last few scores', () => {
  let scores = emptyScores();
  scores = recordScore(scores, 'find', 'w', 12);
  scores = recordScore(scores, 'find', 'w', 8);
  scores = recordScore(scores, 'find', 'w', 15);
  scores = recordScore(scores, 'find', 'b', 4);
  scores = recordScore(scores, 'name', 'w', 9);
  const whiteFind = scoresFor(scores, 'find', 'w');
  assert.equal(whiteFind.best, 15);
  assert.deepEqual(whiteFind.recent, [12, 8, 15]);
  assert.equal(scoresFor(scores, 'find', 'b').best, 4);
  assert.equal(scoresFor(scores, 'name', 'w').best, 9);
  assert.equal(scoresFor(scores, 'move', 'w').best, 0);
  let padded = emptyScores();
  for (let i = 1; i <= MAX_RECENT + 3; i++) padded = recordScore(padded, 'find', 'w', i);
  const kept = scoresFor(padded, 'find', 'w');
  assert.equal(kept.best, MAX_RECENT + 3);
  assert.equal(kept.recent.length, MAX_RECENT);
  assert.equal(kept.recent[0], 4);
  assert.equal(kept.recent.at(-1), MAX_RECENT + 3);
  const cleaned = sanitizeScores({
    find: { w: { best: '12', recent: [3, -1, 2.9, 'x', 4000] }, b: null },
    name: 'nope',
  });
  assert.equal(cleaned.find.w.best, 999);
  assert.deepEqual(cleaned.find.w.recent, [3, 0, 2, 999]);
  assert.equal(cleaned.find.b.best, 0);
  assert.equal(recordScore(scores, 'find', 'x', 10).find.w.best, 15);
});

test('ChessStorage saves the best score for a mode and colour', () => {
  const s = new ChessStorage({ backend: new MemoryStorage() });
  const empty = s.getSquareTrainerScores();
  assert.equal(empty.find.w.best, 0);
  s.recordSquareTrainerScore('find', 'w', 11);
  s.recordSquareTrainerScore('find', 'w', 7);
  const saved = s.getSquareTrainerScores();
  assert.equal(saved.find.w.best, 11);
  assert.deepEqual(saved.find.w.recent, [11, 7]);
  s.backend.setItem('ornate-chess:square-trainer', '{"find":{"w":{"best":"no","recent":[5]}}}');
  assert.equal(s.getSquareTrainerScores().find.w.best, 5);
});

test('every move prompt is a legal SAN in its position', () => {
  assert.ok(MOVE_PROMPTS.length >= 20);
  for (const p of MOVE_PROMPTS) {
    const pos = Position.fromFen(p.fen);
    const mv = expectedMove(p.fen, p.san);
    assert.ok(mv, `${p.san} should parse`);
    assert.equal(pos.toSan(mv), p.san);
  }
  const prompt = pickMovePrompt(() => 0);
  const pos = Position.fromFen(prompt.fen);
  const right = pos.parseSan(prompt.san);
  const wrong = pos.legalMoves().find((m) => !movesMatch(m, right));
  let t = 0;
  const round = new TrainerRound({
    mode: 'move',
    orientation: 'w',
    now: () => t,
    random: () => 0,
    duration: 30_000,
  });
  round.start();
  assert.equal(round.prompt.san, prompt.san);
  if (wrong) {
    assert.equal(round.answerMove(wrong).ok, false);
    assert.equal(round.score, 0);
    assert.equal(round.prompt.san, prompt.san);
  }
  assert.equal(round.answerMove(right).ok, true);
  assert.equal(round.score, 1);
  assert.ok(round.prompt.san !== prompt.san || round.prompt.fen !== prompt.fen);
});

test('resolveOrientation keeps White and Black and picks a side for Random', () => {
  assert.equal(resolveOrientation('w'), 'w');
  assert.equal(resolveOrientation('b'), 'b');
  assert.equal(resolveOrientation('random', () => 0.49), 'w');
  assert.equal(resolveOrientation('random', () => 0.5), 'b');
  assert.equal(ROUND_MS, 30_000);
});

console.log(`\nSquare trainer tests: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
