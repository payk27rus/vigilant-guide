import { getState, setState, subscribe } from '../core/store.mjs';

let searchBox, paramsListEl;

export function mountParams() {
  searchBox = document.getElementById('searchBox');
  paramsListEl = document.getElementById('paramsList');
  searchBox.addEventListener('input', () => renderParamsList(searchBox.value));
  subscribe((state, changed) => {
    if (changed.includes('active') || changed.includes('DATA')) {
      renderParamsList(searchBox.value);
    }
  });
}

function renderParamsList(filter) {
  const s = getState();
  const f = (filter || '').toLowerCase();
  paramsListEl.innerHTML = '';
  s.DATA.series.filter(x => x.name.toLowerCase().includes(f)).forEach(series => {
    const row = document.createElement('div');
    row.className = 'param-row' + (s.active.has(series.key) ? ' active' : '');
    row.innerHTML = `<span class="swatch" style="background:${s.active.has(series.key)?series.color:'transparent'}; border-color:${s.active.has(series.key)?'transparent':series.color}"></span><span class="param-name">${series.name}</span><span class="param-unit">${series.unit || ''}</span>`;
    row.onclick = () => {
      const active = new Set(s.active);
      if (active.has(series.key)) active.delete(series.key);
      else active.add(series.key);
      setState({ active });
    };
    paramsListEl.appendChild(row);
  });
}
