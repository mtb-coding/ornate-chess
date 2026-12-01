// Listed clocks and the pace each one belongs to. No browser APIs.
export const CLOCK_PRESETS = [
  { id: 'none', label: 'No clock', baseMs: 0, incMs: 0 },
  { id: '1+0', label: '1 minute', baseMs: 60e3, incMs: 0 },
  { id: '3+2', label: '3 minutes plus 2 seconds per move', baseMs: 180e3, incMs: 2e3 },
  { id: '5+0', label: '5 minutes', baseMs: 300e3, incMs: 0 },
  { id: '5+3', label: '5 minutes plus 3 seconds per move', baseMs: 300e3, incMs: 3e3 },
  { id: '10+5', label: '10 minutes plus 5 seconds per move', baseMs: 600e3, incMs: 5e3 },
  { id: '15+10', label: '15 minutes plus 10 seconds per move', baseMs: 900e3, incMs: 10e3 },
  { id: '30+0', label: '30 minutes', baseMs: 1800e3, incMs: 0 },
];

const PACE_NAME = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid' };

// Compact "3 + 2" name, plus bullet, blitz or rapid. The length used for the
// pace is the starting time plus forty increments, which is how a game of
// that control usually goes. Under three minutes is bullet, under ten is
// blitz, and ten or more is rapid.
export function clockMark(baseMs, incMs) {
  const base = Number(baseMs);
  const inc = Number(incMs) || 0;
  if (!(base > 0)) return null;
  const mins = base / 60000;
  const minutes = Number.isInteger(mins) ? String(mins) : String(Math.round(mins * 100) / 100);
  const seconds = Math.round(inc / 1000);
  const estimate = base + 40 * inc;
  const pace = estimate < 3 * 60e3 ? 'bullet' : estimate < 10 * 60e3 ? 'blitz' : 'rapid';
  return { short: `${minutes} + ${seconds}`, pace, paceLabel: PACE_NAME[pace] };
}

// Online clocks, including a custom one. Half a minute through three hours,
// and an increment of at most one minute. The pace uses the longer starting
// time, so an unequal clock is not classed by the shorter side alone.
export const ONLINE_MIN_MS = 30_000;
export const ONLINE_MAX_MS = 180 * 60_000;
export const ONLINE_MAX_INC_MS = 60_000;
export const ONLINE_CLOCK_ERROR = 'The clock must be between 0.5 and 180 minutes, and the increment must be between 0 and 60 seconds.';

function amountText(n, unit) {
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

function minutesText(ms) {
  const mins = ms / 60000;
  if (mins < 1) return amountText(Math.round(ms / 1000), 'second');
  const text = Number.isInteger(mins) ? mins : Math.round(mins * 100) / 100;
  return amountText(text, 'minute');
}

export function onlineClockSentence(baseMs, incMs, blackMs = baseMs) {
  const preset = baseMs === blackMs ? CLOCK_PRESETS.find((item) => item.baseMs === baseMs && item.incMs === incMs) : null;
  if (preset) return preset.label;
  const base = baseMs === blackMs ? minutesText(baseMs) : `${minutesText(baseMs)} for White and ${minutesText(blackMs)} for Black`;
  const seconds = Math.round(incMs / 1000);
  return seconds > 0 ? `${base} plus ${amountText(seconds, 'second')} per move` : base;
}

export function onlineClockShort(baseMs, incMs, blackMs = baseMs) {
  const mark = clockMark(baseMs, incMs);
  if (!mark) return '';
  if (baseMs === blackMs) return mark.short;
  const black = clockMark(blackMs, incMs);
  const seconds = Math.round(incMs / 1000);
  const whiteMinutes = mark.short.split(' + ')[0];
  const blackMinutes = black ? black.short.split(' + ')[0] : whiteMinutes;
  return `${whiteMinutes} / ${blackMinutes} + ${seconds}`;
}

/** A legal online clock, or null. `blackMs` defaults to the same time as White. */
export function parseOnlineClock(baseMs, incMs, blackMs = baseMs) {
  if (blackMs == null) blackMs = baseMs;
  if (!Number.isInteger(baseMs) || !Number.isInteger(incMs) || !Number.isInteger(blackMs)) return null;
  if (baseMs < ONLINE_MIN_MS || baseMs > ONLINE_MAX_MS) return null;
  if (blackMs < ONLINE_MIN_MS || blackMs > ONLINE_MAX_MS) return null;
  if (incMs < 0 || incMs > ONLINE_MAX_INC_MS) return null;
  const mark = clockMark(Math.max(baseMs, blackMs), incMs);
  if (!mark) return null;
  return {
    baseMs,
    incMs,
    blackMs,
    label: onlineClockSentence(baseMs, incMs, blackMs),
    short: onlineClockShort(baseMs, incMs, blackMs),
    pace: mark.pace,
    paceLabel: mark.paceLabel,
  };
}
