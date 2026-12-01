// Online custom clocks. Run: node tests/custom-clock.test.mjs
import assert from 'node:assert/strict';
import { parseOnlineClock } from '../src/clock-presets.js';
import { toOnlineClock, validateCustomClock } from '../src/custom-clock.js';

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`PASS ${name}`); }
  catch (err) { failed++; console.log(`FAIL ${name}\n  ${err.message}`); }
}

test('a listed clock keeps its preset name and pace', () => {
  const clock = parseOnlineClock(180000, 2000);
  assert.equal(clock.label, '3 minutes plus 2 seconds per move');
  assert.equal(clock.short, '3 + 2');
  assert.equal(clock.pace, 'blitz');
  assert.equal(clock.blackMs, 180000);
});

test('a custom clock is accepted inside the online range', () => {
  const clock = parseOnlineClock(120000, 1000);
  assert.equal(clock.pace, 'bullet');
  assert.equal(clock.short, '2 + 1');
  assert.match(clock.label, /2 minutes plus 1 second/);
});

test('an unequal clock uses the longer side for the pace', () => {
  const clock = parseOnlineClock(600000, 0, 300000);
  assert.equal(clock.pace, 'rapid');
  assert.equal(clock.short, '10 / 5 + 0');
  assert.match(clock.label, /10 minutes for White and 5 minutes for Black/);
});

test('a clock under half a minute or over three hours is refused', () => {
  assert.equal(parseOnlineClock(1000, 0), null);
  assert.equal(parseOnlineClock(180 * 60000 + 1000, 0), null);
  assert.equal(parseOnlineClock(60000, 61000), null);
  assert.equal(parseOnlineClock(60000, 0, 1000), null);
});

test('the form converts minutes into the same online clock', () => {
  const checked = validateCustomClock({ minutes: '7', inc: '3', split: true, blackMinutes: '5' });
  assert.equal(checked.errors.length, 0);
  const clock = toOnlineClock(checked.value);
  assert.equal(clock.baseMs, 420000);
  assert.equal(clock.blackMs, 300000);
  assert.equal(clock.incMs, 3000);
  assert.equal(clock.pace, 'blitz');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
