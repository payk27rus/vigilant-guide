import { getState, subscribe } from '../core/store.mjs';
import { interpolateValue } from '../charts/viewport.mjs';

let readoutsListEl;

function fmtVal(v, digits) { return (v===null||v===undefined||isNaN(v)) ? '—' : v.toFixed(digits!==undefined?digits:1); }
function decideDigits(s) { const span = s.max - s.min; return span < 3 ? 2 : span < 50 ? 1 : 0; }

export function mountReadouts() {
  readoutsListEl = document.getElementById('readoutsList');
  subscribe((state, changed) => {
    if (changed.includes('active') || changed.includes('DATA')) {
      renderReadouts();
    }
    if (changed.includes('currentFloatIndex') || changed.includes('DATA') || changed.includes('active')) {
      updateReadouts();
    }
  });
}

function renderReadouts() {
  const { active, seriesByKey } = getState();
  if (active.size === 0) { readoutsListEl.innerHTML = '<div class="readouts-empty">Выберите каналы слева.</div>'; return; }
  let html = '';
  for (const key of active) {
    const s = seriesByKey[key];
    html += `<div class="readout-card" style="border-left-color:${s.color}"><div class="rc-top"><span class="rc-dot" style="background:${s.color}"></span>${s.name}</div><div><span class="rc-val" style="color:${s.color}" data-readout-key="${key}">—</span></div></div>`;
  }
  readoutsListEl.innerHTML = html;
}

function updateReadouts() {
  const { active, seriesByKey, currentFloatIndex, N } = getState();
  for (const key of active) {
    const s = seriesByKey[key];
    const el = readoutsListEl.querySelector(`[data-readout-key="${key}"]`);
    if (el && s) el.textContent = fmtVal(interpolateValue(s.values, currentFloatIndex, N), decideDigits(s));
  }
}
