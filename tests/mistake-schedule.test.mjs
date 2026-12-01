// Spaced review of mistake puzzles. Run: node tests/mistake-schedule.test.mjs
import assert from 'node:assert/strict';
import { DAY_MS, duePhrase, isDue, scheduleAfter } from '../src/mistake-schedule.js';

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`PASS ${name}`); }
  catch (err) { failed++; console.log(`FAIL ${name}\n  ${err.message}`); }
}

const now = 1_700_000_000_000;

test('an unsolved puzzle with no schedule is due', () => {
  assert.equal(isDue({ solved: false }, now), true);
  assert.equal(duePhrase({ solved: false }, now), 'Due');
});

test('a solved puzzle with no schedule is not due', () => {
  assert.equal(isDue({ solved: true }, now), false);
  assert.equal(duePhrase({ solved: true }, now), 'Solved');
});

test('a clean solve waits one day, then three days, then a week', () => {
  const first = scheduleAfter({ solved: false }, true, now);
  assert.equal(first.reviewStage, 1);
  assert.equal(first.dueAt, now + DAY_MS);
  assert.equal(isDue(first, now + DAY_MS - 1), false);
  assert.equal(isDue(first, now + DAY_MS), true);
  assert.equal(duePhrase(first, now), 'Due tomorrow');
  const second = scheduleAfter(first, true, first.dueAt);
  assert.equal(second.reviewStage, 2);
  assert.equal(second.dueAt - first.dueAt, 3 * DAY_MS);
  assert.equal(duePhrase(second, first.dueAt), 'Due in 3 days');
  const third = scheduleAfter(second, true, second.dueAt);
  assert.equal(third.reviewStage, 3);
  assert.equal(third.dueAt - second.dueAt, 7 * DAY_MS);
  const later = scheduleAfter(third, true, third.dueAt);
  assert.equal(later.reviewStage, 3);
  assert.equal(later.dueAt - third.dueAt, 7 * DAY_MS);
});

test('a miss is due immediately and the ladder starts again', () => {
  const solved = scheduleAfter({}, true, now);
  const missed = scheduleAfter(solved, false, now + 1000);
  assert.equal(missed.solved, false);
  assert.equal(missed.reviewStage, 0);
  assert.equal(missed.dueAt, now + 1000);
  assert.equal(isDue(missed, now + 1000), true);
  assert.equal(duePhrase(missed, now + 1000), 'Due');
  const again = scheduleAfter(missed, true, now + 2000);
  assert.equal(again.reviewStage, 1);
  assert.equal(again.dueAt, now + 2000 + DAY_MS);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
