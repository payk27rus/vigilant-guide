import { getState, setState, subscribe } from '../core/store.mjs';
import { interpolateValue } from '../charts/viewport.mjs';

let tpConfig, tpGrid, logXAxis, logYAxis;

export function mountTable() {
  tpConfig = document.getElementById('tpConfig');
  tpGrid = document.getElementById('tpGrid');
  logXAxis = document.getElementById('logXAxis');
  logYAxis = document.getElementById('logYAxis');

  renderTableConfig();

  subscribe((state, changed) => {
    if (changed.includes('DATA')) {
      renderTableConfig();
    }
    if (['DATA', 'tableXAxis', 'tableYAxis', 'tableCellChannelName', 'tableBinsX', 'tableBinsY'].some(k => changed.includes(k))) {
      recomputeTableAgg();
    }
    if (changed.includes('tableAgg')) {
      renderTableGrid();
    }
    if (changed.includes('currentFloatIndex')) {
      updateActiveCell();
    }
  });
}

function renderTableConfig() {
  const { DATA, tableXAxis, tableYAxis, tableCellChannelName } = getState();
  if (!tpConfig) return;
  if (!DATA || DATA.series.length === 0) { tpConfig.innerHTML = ''; return; }
  const names = DATA.series.map(s => s.name).filter(Boolean);
  const mkOpts = (sel) => names.map(n => `<option value="${n}"${n === sel ? ' selected' : ''}>${n}</option>`).join('');
  tpConfig.innerHTML = `
    <label><span class="lbl">Ось X</span><select id="tpXSel">${mkOpts(tableXAxis)}</select></label>
    <label><span class="lbl">Ось Y</span><select id="tpYSel">${mkOpts(tableYAxis)}</select></label>
    <label class="tp-full"><span class="lbl">Значение (Z)</span><select id="tpZSel">${mkOpts(tableCellChannelName)}</select></label>
  `;
  document.getElementById('tpXSel').onchange = (e) => setState({ tableXAxis: e.target.value });
  document.getElementById('tpYSel').onchange = (e) => setState({ tableYAxis: e.target.value });
  document.getElementById('tpZSel').onchange = (e) => setState({ tableCellChannelName: e.target.value });
}

function recomputeTableAgg() {
  const { DATA, N, tableXAxis, tableYAxis, tableCellChannelName, tableBinsX, tableBinsY } = getState();
  if (N === 0 || !DATA.series.length) { setState({ tableAgg: null }); return; }
  const xS = DATA.series.find(s => s.name === tableXAxis);
  const yS = DATA.series.find(s => s.name === tableYAxis);
  const zS = DATA.series.find(s => s.name === tableCellChannelName);
  if (!xS || !yS || !zS) { setState({ tableAgg: null }); return; }

  const xSpan = xS.max - xS.min || 1, ySpan = yS.max - yS.min || 1;
  const cells = Array.from({length: tableBinsY}, () => Array.from({length: tableBinsX}, () => ({ sum: 0, count: 0 })));

  for (let i = 0; i < N; i++) {
    const xv = xS.values[i], yv = yS.values[i], zv = zS.values[i];
    if (!Number.isFinite(xv) || !Number.isFinite(yv) || !Number.isFinite(zv)) continue;
    const xc = Math.min(tableBinsX - 1, Math.max(0, Math.floor(((xv - xS.min) / xSpan) * tableBinsX)));
    const yc = Math.min(tableBinsY - 1, Math.max(0, Math.floor(((yv - yS.min) / ySpan) * tableBinsY)));
    if (isNaN(xc) || isNaN(yc)) continue;
    cells[yc][xc].sum += zv; cells[yc][xc].count++;
  }
  setState({ tableAgg: { cells, xS, yS, zS, xSpan, ySpan } });
}

function renderTableGrid() {
  const { tableAgg, tableBinsX, tableBinsY, tableXAxis, tableYAxis, tableCellChannelName } = getState();
  if (!tpGrid || !tableAgg) { if (tpGrid) tpGrid.innerHTML = ''; return; }
  tpGrid.style.gridTemplateColumns = `repeat(${tableBinsX}, 1fr)`;
  tpGrid.innerHTML = '';
  const zSpan = tableAgg.zS.max - tableAgg.zS.min || 1;

  for (let r = tableBinsY - 1; r >= 0; r--) {
    for (let c = 0; c < tableBinsX; c++) {
      const d = tableAgg.cells[r][c];
      const cell = document.createElement('div');
      cell.className = 'tp-cell'; cell.dataset.x = c; cell.dataset.y = r;
      const xVal = tableAgg.xS.min + (tableAgg.xSpan / tableBinsX) * (c + 0.5);
      const yVal = tableAgg.yS.min + (tableAgg.ySpan / tableBinsY) * (r + 0.5);
      if (d.count > 0) {
        const val = d.sum / d.count;
        cell.style.background = `hsl(${240 - ((val - tableAgg.zS.min) / zSpan) * 240}, 60%, 40%)`;
        cell.textContent = val.toFixed(1);
        cell.title = `X (${tableXAxis}): ${xVal.toFixed(1)}\nY (${tableYAxis}): ${yVal.toFixed(1)}\nZ (${tableCellChannelName}): ${val.toFixed(2)}`;
      } else {
        cell.style.background = '#0e1218';
        cell.title = `X (${tableXAxis}): ${xVal.toFixed(1)}\nY (${tableYAxis}): ${yVal.toFixed(1)}\nНет данных`;
      }
      tpGrid.appendChild(cell);
    }
  }

  if (logXAxis) {
    let html = '';
    for (let c = 0; c <= tableBinsX; c += 2) {
      const val = tableAgg.xS.min + (tableAgg.xSpan / tableBinsX) * c;
      html += `<span>${val.toFixed(0)}</span>`;
    }
    logXAxis.innerHTML = html;
  }
  if (logYAxis) {
    let html = '';
    for (let r = tableBinsY; r >= 0; r -= 2) {
      const val = tableAgg.yS.min + (tableAgg.ySpan / tableBinsY) * r;
      html += `<span>${val.toFixed(0)}</span>`;
    }
    logYAxis.innerHTML = html;
  }

  updateActiveCell();
}

function updateActiveCell() {
  const { tableAgg, tableBinsX, tableBinsY, currentFloatIndex, N } = getState();
  if (!tpGrid || !tableAgg || N === 0) return;
  tpGrid.querySelectorAll('.on').forEach(c => c.classList.remove('on'));
  const xv = interpolateValue(tableAgg.xS.values, currentFloatIndex, N);
  const yv = interpolateValue(tableAgg.yS.values, currentFloatIndex, N);
  if (xv === null || yv === null) return;
  const xc = Math.min(tableBinsX - 1, Math.max(0, Math.floor(((xv - tableAgg.xS.min) / tableAgg.xSpan) * tableBinsX)));
  const yc = Math.min(tableBinsY - 1, Math.max(0, Math.floor(((yv - tableAgg.yS.min) / tableAgg.ySpan) * tableBinsY)));
  if (isNaN(xc) || isNaN(yc)) return;
  const cell = tpGrid.querySelector(`.tp-cell[data-x="${xc}"][data-y="${yc}"]`);
  if (cell) cell.classList.add('on');
}
