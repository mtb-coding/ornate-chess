// When a mistake puzzle should be shown again. No browser APIs.
// A clean solve waits one day, then three days, then a week.
// A miss is due again the next time the review queue is started.

export const DAY_MS = 24 * 60 * 60 * 1000;
const WAITS = [DAY_MS, 3 * DAY_MS, 7 * DAY_MS];

export function scheduleAfter(puzzle, solved, now = Date.now()) {
  if (!solved) return { solved: false, reviewStage: 0, dueAt: now };
  const stage = Number.isInteger(puzzle && puzzle.reviewStage) && puzzle.reviewStage > 0
    ? Math.min(puzzle.reviewStage, WAITS.length)
    : 0;
  const next = Math.min(stage + 1, WAITS.length);
  const wait = WAITS[Math.min(stage, WAITS.length - 1)];
  return { solved: true, reviewStage: next, dueAt: now + wait };
}

/** A puzzle with no schedule is due only while it has not been solved. */
export function isDue(puzzle, now = Date.now()) {
  if (!puzzle) return false;
  if (puzzle.dueAt == null) return puzzle.solved !== true;
  return puzzle.dueAt <= now;
}

export function duePhrase(puzzle, now = Date.now()) {
  if (!puzzle) return '';
  if (isDue(puzzle, now)) return puzzle.solved === true ? 'Due again' : 'Due';
  if (puzzle.dueAt == null) return 'Solved';
  const left = puzzle.dueAt - now;
  if (left <= DAY_MS) return 'Due tomorrow';
  const days = Math.max(2, Math.round(left / DAY_MS));
  return `Due in ${days} days`;
}
