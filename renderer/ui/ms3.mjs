import { getState, subscribe } from '../core/store.mjs';
import { interpolateValue } from '../charts/viewport.mjs';

let ms3Grid, ms3XAxis, ms3YAxis, ms3Readout;

export function mountMs3() {
  ms3Grid = document.getElementById('ms3Grid');
  ms3XAxis = document.getElementById('ms3XAxis');
  ms3YAxis = document.getElementById('ms3YAxis');
  ms3Readout = document.getElementById('ms3Readout');

  subscribe((state, changed) => {
    if (changed.includes('MS3_DATA') || changed.includes('ms3TableType')) {
      renderMs3Table();
    }
    if (changed.includes('currentFloatIndex')) {
      updateMs3Cell();
    }
  });
}

function renderMs3Table() {
  if (!ms3Grid) return;
  const { MS3_DATA, ms3TableType } = getState();
  ms3Grid.style.gridTemplateColumns = `repeat(16, 1fr)`;
  ms3Grid.innerHTML = '';
  if (!MS3_DATA) return;
  const tableArr = MS3_DATA[ms3TableType];
  if (!tableArr) { if (ms3Readout) ms3Readout.textContent = 'Эта таблица отсутствует'; return; }

  for (let r = 15; r >= 0; r--) {
    for (let c = 0; c < 16; c++) {
      const idx = r * 16 + c;
      const val = tableArr[idx] || 0;
      const cell = document.createElement('div');
      cell.className = 'tp-cell'; cell.dataset.x = c; cell.dataset.y = r;
      if (ms3TableType === 've') cell.style.background = `hsl(${240 - (val/150)*240}, 60%, 40%)`;
      else if (ms3TableType === 'afr') cell.style.background = `hsl(${240 - (val/20)*240}, 60%, 40%)`;
      else cell.style.background = `hsl(${240 - (val/50)*240}, 60%, 40%)`;
      cell.textContent = val.toFixed(1);
      const xVal = MS3_DATA.rpmBins[c];
      const yVal = MS3_DATA.mapBins[r];
      cell.title = `Обороты (RPM): ${xVal}\nНаддув (MAP): ${yVal} кПа\nЗначение: ${val.toFixed(2)}`;
      ms3Grid.appendChild(cell);
    }
  }

  if (ms3XAxis && MS3_DATA.rpmBins) {
    let html = '';
    MS3_DATA.rpmBins.forEach((val, i) => { if (i % 2 === 0) html += `<span>${val}</span>`; });
    ms3XAxis.innerHTML = html;
  }
  if (ms3YAxis && MS3_DATA.mapBins) {
    let html = '';
    for (let i = 15; i >= 0; i -= 2) html += `<span>${MS3_DATA.mapBins[i]}</span>`;
    ms3YAxis.innerHTML = html;
  }

  updateMs3Cell();
}

function updateMs3Cell() {
  const { MS3_DATA, currentFloatIndex, DATA, N } = getState();
  if (!ms3Grid || !MS3_DATA || N === 0) return;
  ms3Grid.querySelectorAll('.on').forEach(c => c.classList.remove('on'));
  const rpmS = DATA.series.find(s => s.name === 'RPM');
  const mapS = DATA.series.find(s => s.name === 'MAP');
  if (!rpmS || !mapS) return;

  const rpm = interpolateValue(rpmS.values, currentFloatIndex, N) || 0;
  const map = interpolateValue(mapS.values, currentFloatIndex, N) || 0;

  let c = 0, r = 0;
  if (MS3_DATA.rpmBins) {
    let minDiff = Infinity;
    MS3_DATA.rpmBins.forEach((v, i) => { let d = Math.abs(v - rpm); if (d < minDiff) { minDiff = d; c = i; } });
  } else {
    c = Math.min(15, Math.max(0, Math.floor((rpm / 7000) * 16)));
  }
  if (MS3_DATA.mapBins) {
    let minDiff = Infinity;
    MS3_DATA.mapBins.forEach((v, i) => { let d = Math.abs(v - map); if (d < minDiff) { minDiff = d; r = i; } });
  } else {
    r = Math.min(15, Math.max(0, Math.floor((map / 250) * 16)));
  }

  const cell = ms3Grid.querySelector(`.tp-cell[data-x="${c}"][data-y="${15-r}"]`);
  if (cell) {
    cell.classList.add('on');
    if (ms3Readout) ms3Readout.innerHTML = `Ячейка: <b>X=${c}, Y=${15-r}</b> | RPM: ${rpm.toFixed(0)}, MAP: ${map.toFixed(0)}<br>Значение: <b>${cell.textContent}</b>`;
  }
}
