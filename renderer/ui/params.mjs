import { getState, setState, subscribe } from '../core/store.mjs';
import { moveKeyInOrder } from '../core/order.mjs';

let searchBox, paramsListEl;

let draggingKey = null;
let suppressClick = false;

function getOrderedSeries(state) {
  const all = state.DATA?.series || [];
  const order = state.channelOrder || [];
  if (!order.length) return all;

  const idx = new Map(order.map((k, i) => [k, i]));
  return [...all].sort((a, b) => {
    const ia = idx.has(a.key) ? idx.get(a.key) : 1e9;
    const ib = idx.has(b.key) ? idx.get(b.key) : 1e9;
    return ia - ib;
  });
}

function clearDropIndicators() {
  if (!paramsListEl) return;
  paramsListEl.querySelectorAll('.param-row').forEach(el => {
    el.classList.remove('drop-before', 'drop-after');
  });
}

function getBaseOrder() {
  const state = getState();
  const order = (state.channelOrder && state.channelOrder.length)
    ? [...state.channelOrder]
    : (state.DATA?.series || []).map(s => s.key);

  if (draggingKey && !order.includes(draggingKey)) order.push(draggingKey);
  return order;
}

function applyDrop(targetKey, after) {
  if (!draggingKey) return;
  if (draggingKey === targetKey) return;

  const baseOrder = getBaseOrder();
  const newOrder = moveKeyInOrder(baseOrder, draggingKey, targetKey, after);
  setState({ channelOrder: newOrder });

  suppressClick = true;
  setTimeout(() => { suppressClick = false; }, 100);
  draggingKey = null;
  clearDropIndicators();
}

export function mountParams() {
  searchBox = document.getElementById('searchBox');
  paramsListEl = document.getElementById('paramsList');

  searchBox.addEventListener('input', () => renderParamsList(searchBox.value));

  paramsListEl.addEventListener('dragover', (e) => {
    if (!draggingKey) return;
    e.preventDefault();
  });

  paramsListEl.addEventListener('drop', (e) => {
    if (!draggingKey) return;
    if (e.target !== paramsListEl) return;
    e.preventDefault();
    applyDrop(null, true);
  });

  subscribe((state, changed) => {
    if (
      changed.includes('active') ||
      changed.includes('DATA') ||
      changed.includes('channelOrder')
    ) {
      renderParamsList(searchBox.value);
    }
  });

  renderParamsList('');
}

function renderParamsList(filter) {
  const state = getState();
  const f = (filter || '').toLowerCase();

  paramsListEl.innerHTML = '';
  clearDropIndicators();

  const series = getOrderedSeries(state)
    .filter(x => x.name.toLowerCase().includes(f));

  series.forEach(seriesItem => {
    const row = document.createElement('div');
    const isActive = state.active.has(seriesItem.key);
    row.className = 'param-row' + (isActive ? ' active' : '');
    row.draggable = true;
    row.dataset.key = seriesItem.key;

    row.innerHTML = `
      <span class="swatch" style="background:${isActive ? seriesItem.color : 'transparent'}; border-color:${isActive ? 'transparent' : seriesItem.color}"></span>
      <span class="param-name">${seriesItem.name}</span>
      <span class="param-unit">${seriesItem.unit || ''}</span>
    `;

    row.addEventListener('click', () => {
      if (suppressClick) return;
      const st = getState();
      const active = new Set(st.active);
      if (active.has(seriesItem.key)) active.delete(seriesItem.key);
      else active.add(seriesItem.key);
      setState({ active });
    });

    row.addEventListener('dragstart', (e) => {
      draggingKey = seriesItem.key;
      row.classList.add('dragging');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        try { e.dataTransfer.setData('text/plain', seriesItem.key); } catch {}
      }
    });

    row.addEventListener('dragover', (e) => {
      if (!draggingKey) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';

      const rect = row.getBoundingClientRect();
      const after = e.clientY > rect.top + rect.height / 2;

      clearDropIndicators();
      row.classList.add(after ? 'drop-after' : 'drop-before');
    });

    row.addEventListener('dragleave', (e) => {
      if (!row.contains(e.relatedTarget)) {
        row.classList.remove('drop-before', 'drop-after');
      }
    });

    row.addEventListener('drop', (e) => {
      if (!draggingKey) return;
      e.preventDefault();

      const rect = row.getBoundingClientRect();
      const after = e.clientY > rect.top + rect.height / 2;

      applyDrop(seriesItem.key, after);
      row.classList.remove('drop-before', 'drop-after');
      row.classList.remove('dragging');
    });

    row.addEventListener('dragend', () => {
      row.classList.remove('dragging');
      clearDropIndicators();
      draggingKey = null;
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 100);
    });

    paramsListEl.appendChild(row);
  });
}
