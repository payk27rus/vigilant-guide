import { getState, setState, subscribe } from '../core/store.mjs';

export function mountEvents() {
  const list = document.getElementById('eventsList');
  if (!list) return;

  function render() {
    const { events } = getState();
    list.innerHTML = '';
    if (!events || events.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'dp-hint';
      empty.style.padding = '10px';
      empty.textContent = 'События не найдены';
      list.appendChild(empty);
      return;
    }
    for (const ev of events) {
      const item = document.createElement('div');
      item.className = `event-item sev-${ev.severity || 'low'}`;
      const t = document.createElement('div');
      t.className = 'ev-time';
      t.textContent = `t = ${Number(ev.time).toFixed(3)} s`;
      const l = document.createElement('div');
      l.className = 'ev-label';
      l.textContent = ev.label;
      item.append(t, l);
      item.onclick = () => setState({ currentFloatIndex: ev.index, playing: false });
      list.appendChild(item);
    }
  }

  subscribe((state, changed) => {
    if (changed.includes('events') || changed.includes('DATA')) render();
  });
  render();
}
