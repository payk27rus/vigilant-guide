import { getState, setState, subscribe } from '../core/store.mjs';
import { interpolateValue } from '../charts/viewport.mjs';
import { computeRangeStats } from '../core/stats.mjs';
import { sortKeysByOrder } from '../core/order.mjs';

function timeAt(time, fIdx) {
  if (!time || !time.length) return 0;
  fIdx = Math.max(0, Math.min(time.length - 1, fIdx));
  const i0 = Math.floor(fIdx);
  const i1 = Math.min(time.length - 1, i0 + 1);
  return i0 === i1
    ? time[i0]
    : time[i0] + (time[i1] - time[i0]) * (fIdx - i0);
}

function decideDigits(s) {
  const span = s.max - s.min;
  return span < 3 ? 2 : span < 50 ? 1 : 0;
}

function fmt(v, digits) {
  return Number.isFinite(v) ? v.toFixed(digits) : '—';
}

function getOrderedActive(state) {
  const active = [...(state.active || [])];
  const order = (state.channelOrderPreview && state.channelOrderPreview.length)
    ? state.channelOrderPreview
    : (state.channelOrder || []);
  return sortKeysByOrder(active, order);
}

export function mountCursors() {
  const panel = document.getElementById('deltaPanel');
  if (!panel) return;

  const bind = (id, fn) => {
    const el = document.getElementById(id);
    if (el) el.onclick = fn;
  };

  bind('setABtn', () => setState({ cursorA: getState().currentFloatIndex }));
  bind('setBBtn', () => setState({ cursorB: getState().currentFloatIndex }));
  bind('clearABBtn', () => setState({ cursorA: null, cursorB: null }));

  function render() {
    const s = getState();
    const { N, DATA, cursorA, cursorB, active, seriesByKey } = s;

    if (!Number.isFinite(cursorA) && !Number.isFinite(cursorB)) {
      panel.classList.remove('show');
      panel.innerHTML = '';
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
      hint.textContent = Number.isFinite(cursorA)
        ? 'Поставьте курсор B (клавиша B)'
        : 'Поставьте курсор A (клавиша A)';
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

    for (const key of getOrderedActive(s)) {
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
      name.style.color = ser.color;

      const dot = document.createElement('span');
      dot.className = 'dp-dot';
      dot.style.background = ser.color;
      name.appendChild(dot);
      name.appendChild(document.createTextNode(ser.name));

      const val = document.createElement('span');
      val.className = 'val';
      val.textContent = `${fmt(a, digits)} → ${fmt(b, digits)}`;

      const delta = document.createElement('span');
      delta.className = 'delta';
      delta.textContent = d !== null
        ? (d >= 0 ? '+' : '') + d.toFixed(digits)
        : '—';

      row.append(name, val, delta);
      panel.appendChild(row);

      const stats = computeRangeStats(ser, DATA.time, N, cursorA, cursorB);
      if (stats) {
        const statsRow = document.createElement('div');
        statsRow.className = 'dp-stats';

        const label = document.createElement('span');
        label.className = 'stats-label';
        label.textContent = 'min / max / avg';

        const val2 = document.createElement('span');
        val2.className = 'stats-val';
        const u = ser.unit ? ' ' + ser.unit : '';
        val2.textContent = `${fmt(stats.min, digits)} / ${fmt(stats.max, digits)} / ${fmt(stats.avg, digits)}${u}`;

        statsRow.append(label, val2);
        panel.appendChild(statsRow);
      }
    }
  }

  subscribe((state, changed) => {
    if (
      changed.includes('cursorA') ||
      changed.includes('cursorB') ||
      changed.includes('active') ||
      changed.includes('DATA') ||
      changed.includes('channelOrder') ||
      changed.includes('channelOrderPreview')
    ) {
      render();
    }
  });

  render();
}
