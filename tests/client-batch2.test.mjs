// Engine and clock rules added in batch 2. Run: node tests/client-batch2.test.mjs
import assert from 'node:assert/strict';
import { Game } from '../src/engine.js';
import { Clock } from '../src/ui/clock.js';

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (err) { failed++; console.log('FAIL ' + name + '\n     ' + (err && err.stack || err)); }
}

test('play refuses moves after a result unless forced (analysis keeps going)', () => {
  const g = new Game();
  g.resign('w');
  assert.ok(g.result());
  const e2e4 = g.position.parseUci('e2e4');
  assert.equal(g.play(e2e4), false, 'a finished game refuses a normal move');
  assert.equal(g.play(e2e4, { force: true }), true, 'a forced move is played');
  assert.equal(g.position.toFen().split(' ')[1], 'b');
});

test('forcing a move works after a computed result such as insufficient material', () => {
  const g = new Game('4k3/8/8/8/8/8/8/4K2B w - - 0 1');
  assert.ok(g.result(), 'king and bishop against king is drawn');
  const move = g.position.parseUci('h1g2');
  assert.equal(g.play(move), false);
  assert.equal(g.play(move, { force: true }), true);
});

test('Clock.restore puts both banks back and stops when no side is given', () => {
  const clock = new Clock({ wMs: 60000, bMs: 60000, incMs: 5000, onTick() {}, onFlag() {} });
  clock.restore({ wMs: 41000, bMs: 52000 }, null);
  assert.equal(Math.round(clock.now('w')), 41000);
  assert.equal(Math.round(clock.now('b')), 52000);
  const before = clock.now('w');
  assert.equal(clock.now('w'), before, 'the clock is not running');
  clock.restore({ wMs: 30000, bMs: 20000 }, 'b');
  assert.equal(Math.round(clock.now('w')), 30000);
  assert.ok(clock.now('b') <= 20000);
  clock.stop();
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
