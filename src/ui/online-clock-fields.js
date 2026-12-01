// Custom minutes and increment for an online seek or challenge.
import { esc } from './dom.js';
import { CUSTOM_LIMITS, customClockLabel, toOnlineClock, validateCustomClock } from '../custom-clock.js';

export function customClockBox(buttonLabel, { disabled = false } = {}) {
  const L = CUSTOM_LIMITS;
  return `<fieldset class="custom-clock online-custom" data-custom-clock ${disabled ? 'disabled' : ''}>
    <legend>Custom time</legend>
    <div class="custom-grid">
      <div><label><span data-min-label>Minutes per side</span>
        <input class="field" type="number" inputmode="decimal" name="ccMinutes" min="${L.minMin}" max="${L.maxMin}" step="any" value="10"></label></div>
      <div class="cc-black" hidden><label><span>Minutes for Black</span>
        <input class="field" type="number" inputmode="decimal" name="ccBlackMinutes" min="${L.minMin}" max="${L.maxMin}" step="any" value="10"></label></div>
      <div><label><span>Increment in seconds</span>
        <input class="field" type="number" inputmode="decimal" name="ccInc" min="${L.minInc}" max="${L.maxInc}" step="any" value="0"></label></div>
    </div>
    <p class="help">Minutes can be from ${L.minMin} to ${L.maxMin}. The increment can be from ${L.minInc} to ${L.maxInc} seconds and is added after each move.</p>
    <label class="toggle"><input type="checkbox" name="ccSplit"><span>Give White and Black different amounts of time.</span></label>
    <div class="cc-errors" role="alert"></div>
    <p class="clock-summary" aria-live="polite"></p>
    <button class="btn" type="button" data-custom-go>${esc(buttonLabel)}</button>
  </fieldset>`;
}

function readBox(box) {
  const split = box.querySelector('[name="ccSplit"]').checked;
  const checked = validateCustomClock({
    minutes: box.querySelector('[name="ccMinutes"]').value,
    inc: box.querySelector('[name="ccInc"]').value,
    split,
    blackMinutes: box.querySelector('[name="ccBlackMinutes"]').value,
  });
  if (checked.errors.length) return { ok: false, errors: checked.errors };
  const clock = toOnlineClock(checked.value);
  if (!clock) return { ok: false, errors: ['The clock must be between 0.5 and 180 minutes, and the increment must be between 0 and 60 seconds.'] };
  return { ok: true, clock, summary: `The custom clock is ready: ${customClockLabel(checked.value)}. This is a ${clock.paceLabel.toLowerCase()} game.` };
}

function paintBox(box) {
  const split = box.querySelector('[name="ccSplit"]').checked;
  box.querySelector('.cc-black').hidden = !split;
  box.querySelector('[data-min-label]').textContent = split ? 'Minutes for White' : 'Minutes per side';
  const result = readBox(box);
  const errors = box.querySelector('.cc-errors');
  const summary = box.querySelector('.clock-summary');
  errors.innerHTML = result.ok ? '' : result.errors.map((line) => `<p class="field-error">${esc(line)}</p>`).join('');
  summary.textContent = result.ok ? result.summary : '';
  return result;
}

export function bindCustomClocks(root, onClock) {
  root.querySelectorAll('[data-custom-clock]').forEach((box) => {
    paintBox(box);
    box.addEventListener('input', () => paintBox(box));
    box.addEventListener('change', () => paintBox(box));
    const button = box.querySelector('[data-custom-go]');
    if (!button) return;
    button.addEventListener('click', () => {
      const result = paintBox(box);
      if (!result.ok) return;
      onClock(result.clock, box);
    });
  });
}
