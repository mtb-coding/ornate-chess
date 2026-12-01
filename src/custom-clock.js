// Custom clock limits shared by bot, local and online games. No browser APIs.
import { parseOnlineClock } from './clock-presets.js';

export const CUSTOM_LIMITS = { minMin: 0.5, maxMin: 180, minInc: 0, maxInc: 60 };

function plural(n, unit) { return `${n} ${unit}${n === 1 ? '' : 's'}`; }
function minutesText(m) { return m < 1 ? plural(Math.round(m * 60), 'second') : plural(m, 'minute'); }

/** Plain-sentence label, for example "7 minutes plus 3 seconds per move". */
export function customClockLabel({ minutes, inc, split, blackMinutes }) {
  const base = split && blackMinutes !== minutes ? `${minutesText(minutes)} for White and ${minutesText(blackMinutes)} for Black` : minutesText(minutes);
  return inc > 0 ? `${base} plus ${plural(inc, 'second')} per move` : base;
}

/** Returns {errors:[sentence], value} for raw input strings. */
export function validateCustomClock(raw) {
  const errors = [];
  const num = (v) => (String(v).trim() === '' ? NaN : Number(String(v).replace(',', '.')));
  const L = CUSTOM_LIMITS;
  const minutes = num(raw.minutes), inc = num(raw.inc), blackMinutes = raw.split ? num(raw.blackMinutes) : minutes;
  const checkMin = (v, who) => {
    if (!Number.isFinite(v)) errors.push(`Enter the minutes ${who} as a number between ${L.minMin} and ${L.maxMin}.`);
    else if (v < L.minMin || v > L.maxMin) errors.push(`The minutes ${who} must be between ${L.minMin} and ${L.maxMin}.`);
  };
  checkMin(minutes, raw.split ? 'for White' : 'per side');
  if (raw.split) checkMin(blackMinutes, 'for Black');
  if (!Number.isFinite(inc)) errors.push(`Enter the increment as a number of seconds between ${L.minInc} and ${L.maxInc}.`);
  else if (inc < L.minInc || inc > L.maxInc) errors.push(`The increment must be between ${L.minInc} and ${L.maxInc} seconds.`);
  if (errors.length) return { errors, value: null };
  const r = (v, d) => Math.round(v * d) / d;
  return { errors, value: { minutes: r(minutes, 100), inc: r(inc, 10), split: !!raw.split, blackMinutes: r(blackMinutes, 100) } };
}

/** Milliseconds for an online seek, or null when the clock is outside the online range. */
export function toOnlineClock(value) {
  if (!value) return null;
  const baseMs = Math.round(value.minutes * 60e3);
  const blackMs = Math.round((value.split ? value.blackMinutes : value.minutes) * 60e3);
  const incMs = Math.round(value.inc * 1000);
  return parseOnlineClock(baseMs, incMs, blackMs);
}
