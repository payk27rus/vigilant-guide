import { getState, setState, subscribe } from '../core/store.mjs';
import { interpolateValue } from '../charts/viewport.mjs';

function timeAt(time, fIdx) {
  if (!time.length) return 0;
  fIdx = Math.max(0, Math.min(time.length - 1, fIdx));
  const i0 = Math.floor(fIdx), i1 = Math.min(time.length - 1, i0 + 1);
  return i0 === i1 ? time[i0] : time[i0] + (time[i1] - time[i0]) * (fIdx - i0);
}

function decideDigits(s) {
  const span = s.max - s.min;
  return span < 3 ? 2 : span < 50 ? 1 : 0;
}

function fmt(v, digits) {
  return Number.isFinite(v) ? v.toFixed(digits) : '—';
}

export function mountCursors() {
  const panel = document.getElementById('deltaPanel');

  const bind = (id, fn) => {
    const el = document.getElementById(id);
    if (el) el.onclick = fn;
  };
  bind('setABtn', () => setState({ cursorA: getState().currentFloatIndex }));
  bind('setBBtn', () => setState({ cursorB: getState().currentFloatIndex }));
  bind('clearABBtn', () => setState({ cursorA: null, cursorB: null }));

  function render() {
    if (!panel) return;
    const s = getState();
    const { N, DATA, cursorA, cursorB, active, seriesByKey } = s;

    if (!Number.isFinite(cursorA) && !Number.isFinite(cursorB)) {
      panel.classList.remove('show');
      return;
    }

    panel.classList.add('show');
    panel.innerHTML = '';

    const title = document.createElement('div');
    title.className = 'dp-title';
    title.textContent = 'A / B Δ';
    panel.appendChild(title);

    if (!Number.isFinite(cursorA) || !Number.isFinite(cursorB)) {
      const hint = document.createElement('div');
      hint.className = 'dp-hint';
      hint.textContent = Number.isFinite(cursorA) ? 'Поставьте курсор B (клавиша B)' : 'Поставьте курсор A (клавиша A)';
      panel.appendChild(hint);
      return;
    }

    const tA = timeAt(DATA.time, cursorA);
    const tB = timeAt(DATA.time, cursorB);
    const dt = tB - tA;

    const rowDt = document.createElement('div');
    rowDt.className = 'dp-row';
    rowDt.innerHTML = `<span class="name">Δt</span><span class="val">${dt.toFixed(3)} s</span>`;
    panel.appendChild(rowDt);

    for (const key of active) {
      const ser = seriesByKey[key];
      if (!ser) continue;
      const a = interpolateValue(ser.values, cursorA, N);
      const b = interpolateValue(ser.values, cursorB, N);
      const d = (Number.isFinite(a) && Number.isFinite(b)) ? b - a : null;
      const digits = decideDigits(ser);

      const row = document.createElement('div');
      row.className = 'dp-row';
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = ser.name;
      name.style.color = ser.color;
      const val = document.createElement('span');
      val.className = 'val';
      val.textContent = `${fmt(a, digits)} → ${fmt(b, digits)}`;
      const delta = document.createElement('span');
      delta.className = 'delta';
      delta.textContent = d !== null ? (d >= 0 ? '+' : '') + d.toFixed(digits) : '—';
      row.append(name, val, delta);
      panel.appendChild(row);
    }
  }

  subscribe((state, changed) => {
    if (['currentFloatIndex', 'cursorA', 'cursorB', 'active', 'DATA'].some(k => changed.includes(k))) {
      render();
    }
  });
  render();
}
