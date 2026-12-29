import { getState, subscribe } from '../core/store.mjs';
import { interpolateValue } from '../charts/viewport.mjs';
import {
  findMatchingSeriesByName,
  interpolateTimeAt,
  valueAtTime,
} from '../core/compare.mjs';
import { sortKeysByOrder } from '../core/order.mjs';

let readoutsListEl;

function fmtVal(v, digits) {
  return (v === null || v === undefined || isNaN(v)) ? '—' : v.toFixed(digits);
}

function decideDigits(s) {
  const span = s.max - s.min;
  return span < 3 ? 2 : span < 50 ? 1 : 0;
}

function getOrderedActive(state) {
  const active = [...(state.active || [])];
  const order = (state.channelOrderPreview && state.channelOrderPreview.length)
    ? state.channelOrderPreview
    : (state.channelOrder || []);
  return sortKeysByOrder(active, order);
}

export function mountReadouts() {
  readoutsListEl = document.getElementById('readoutsList');

  subscribe((state, changed) => {
    if (
      changed.includes('active') ||
      changed.includes('DATA') ||
      changed.includes('compareEnabled') ||
      changed.includes('DATA_B') ||
      changed.includes('channelOrder') ||
      changed.includes('channelOrderPreview')
    ) {
      renderReadouts();
    }

    if (
      changed.includes('currentFloatIndex') ||
      changed.includes('DATA') ||
      changed.includes('active') ||
      changed.includes('compareEnabled') ||
      changed.includes('DATA_B') ||
      changed.includes('channelOrder') ||
      changed.includes('channelOrderPreview')
    ) {
      updateReadouts();
    }
  });

  renderReadouts();
}

function renderReadouts() {
  const state = getState();
  const { active, seriesByKey, compareEnabled, seriesByKey_B } = state;

  if (active.size === 0) {
    readoutsListEl.innerHTML = '<div class="readouts-empty">Выберите каналы слева.</div>';
    return;
  }

  let html = '';
  for (const key of getOrderedActive(state)) {
    const s = seriesByKey[key];
    if (!s) continue;

    const sb = compareEnabled ? findMatchingSeriesByName(seriesByKey_B, s.name) : null;

    html += `<div class="readout-card" style="--rc-color:${s.color}; border-left-color:${s.color}; border-right-color:${s.color};">
      <div class="rc-top"><span class="rc-dot" style="background:${s.color}"></span>${s.name}</div>
      <div class="rc-value-wrap"><span class="rc-val" style="color:${s.color}" data-readout-key="${key}">—</span></div>
      ${sb ? `<div class="rc-compare"><span class="rc-b-dot" style="background:${sb.color}"></span>B: <span data-readout-b-key="${key}">—</span></div>` : ''}
    </div>`;
  }

  readoutsListEl.innerHTML = html;
  updateReadouts();
}

function updateReadouts() {
  const state = getState();
  const {
    active, seriesByKey, seriesByKey_B,
    currentFloatIndex, N,
    compareEnabled, DATA, DATA_B, N_B,
  } = state;

  const tCur = DATA?.time?.length ? interpolateTimeAt(DATA.time, N, currentFloatIndex) : 0;

  for (const key of getOrderedActive(state)) {
    const s = seriesByKey[key];
    if (!s) continue;

    const aVal = interpolateValue(s.values, currentFloatIndex, N);
    const digits = decideDigits(s);

    const elA = readoutsListEl.querySelector(`[data-readout-key="${key}"]`);
    if (elA) elA.textContent = fmtVal(aVal, digits);

    if (compareEnabled) {
      const sb = findMatchingSeriesByName(seriesByKey_B, s.name);
      const elB = readoutsListEl.querySelector(`[data-readout-b-key="${key}"]`);

      if (elB) {
        if (!sb) {
          elB.textContent = '—';
        } else {
          const bVal = valueAtTime(sb, DATA_B.time, N_B, tCur);
          if (bVal === null || aVal === null) {
            elB.textContent = fmtVal(bVal, digits);
          } else {
            const d = bVal - aVal;
            const sign = d >= 0 ? '+' : '';
            elB.textContent = `${fmtVal(bVal, digits)} (${sign}${d.toFixed(digits)})`;
          }
        }
      }
    }
  }
}
