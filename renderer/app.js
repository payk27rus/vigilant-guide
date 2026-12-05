const CONFIG_KEY = 'mlvlg_engine_config';
const DEFAULT_CONFIG = { modelKey: 'custom', injectorSize: 440, fuelPressure: 3.0, cylinders: 4, displacement: 2.0, aspiration: 'turbo', fuelType: '98' };
let ENGINE_CONFIG = JSON.parse(localStorage.getItem(CONFIG_KEY) || JSON.stringify(DEFAULT_CONFIG));

let DATA = { time: [], series: [] };
let N = 0;
let seriesByKey = {};
let active = new Set();
let currentFloatIndex = 0;
let playing = false, loopPlayback = false;
let playRAF = null, lastFrameTime = null;
let zoomFactor = 1, panOffset = 0;
let injectorSize = ENGINE_CONFIG.injectorSize;
let cylinderCount = ENGINE_CONFIG.cylinders;
let fuelPressure = ENGINE_CONFIG.fuelPressure;

let tableXAxis = 'RPM', tableYAxis = 'MAP', tableCellChannelName = 'AFR';
let tableBinsX = 10, tableBinsY = 10;
let tableAgg = null;
let MS3_DATA = null, ms3TableType = 've';

const PAD = { top: 16, right: 16, bottom: 22, left: 16 };
const $ = id => document.getElementById(id);

const scrubber = $('scrubber'), curTimeEl = $('curTime'), totalTimeEl = $('totalTime'), playBtn = $('playBtn');
const speedSelect = $('speedSelect'), paramsListEl = $('paramsList'), searchBox = $('searchBox');
const readoutsListEl = $('readoutsList'), holder = $('canvasHolder'), canvas = $('chart'), ctx = canvas.getContext('2d');
const tooltip = $('tooltip'), emptyState = $('emptyState');
const panSlider = $('panSlider'), panSliderWrap = $('panSliderWrap');

function showToast(text) {
  const el = $('toast'); if(!el) return;
  el.textContent = text; el.classList.add('show');
  clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 3000);
}
function fmtVal(v, digits) { return (v===null||v===undefined||isNaN(v)) ? '—' : v.toFixed(digits!==undefined?digits:1); }
function decideDigits(s) { const span = s.max - s.min; return span < 3 ? 2 : span < 50 ? 1 : 0; }

function findFloatIndexForTime(t) {
  if (N === 0) return 0;
  if (t <= DATA.time[0]) return 0;
  if (t >= DATA.time[N-1]) return N - 1;
  let lo = 0, hi = N - 1;
  while (lo + 1 < hi) { const mid = (lo + hi) >> 1; if (DATA.time[mid] <= t) lo = mid; else hi = mid; }
  return DATA.time[hi] === DATA.time[lo] ? lo : lo + (t - DATA.time[lo]) / (DATA.time[hi] - DATA.time[lo]);
}
function interpolateTimeAt(fIdx) {
  if (N === 0) return 0;
  fIdx = Math.max(0, Math.min(N - 1, fIdx));
  const i0 = Math.floor(fIdx), i1 = Math.min(N - 1, i0 + 1);
  return i0 === i1 ? DATA.time[i0] : DATA.time[i0] + (DATA.time[i1] - DATA.time[i0]) * (fIdx - i0);
}
function getInterpolatedValue(series, fIdx) {
  if (!series || !series.values) return null;
  fIdx = Math.max(0, Math.min(N - 1, fIdx));
  const i0 = Math.floor(fIdx), i1 = Math.min(N - 1, i0 + 1), frac = fIdx - i0;
  const v0 = series.values[i0], v1 = series.values[i1];
  if (v0 === null || !isFinite(v0)) return (v1 === null || !isFinite(v1)) ? null : v1;
  if (v1 === null || !isFinite(v1)) return v0;
  return v0 + (v1 - v0) * frac;
}

function xForIndex(i, w) { return PAD.left + panOffset + (i / Math.max(1, N - 1)) * (w - PAD.left - PAD.right) * zoomFactor; }
function yForVal(v, s, h) { return PAD.top + (h - PAD.top - PAD.bottom) * (1 - (v - s.min) / (s.max - s.min || 1)); }

function updatePanSlider(w) {
  if (zoomFactor <= 1) {
    panSliderWrap.style.display = 'none';
    return;
  }
  panSliderWrap.style.display = 'flex';
  const usableW = w - PAD.left - PAD.right;
  const zoomedW = usableW * zoomFactor;
  const maxPan = zoomedW - usableW;
  
  // panOffset меняется от 0 до -maxPan
  // Нам нужно конвертировать это в 0..100 для ползунка
  const percent = maxPan > 0 ? (-panOffset / maxPan) * 100 : 0;
  panSlider.value = percent;
}

function clampPan(w) { 
  const usableW = w - PAD.left - PAD.right;
  const zoomedW = usableW * zoomFactor;
  if (zoomedW <= usableW) {
    panOffset = (usableW - zoomedW) / 2; 
  } else {
    panOffset = Math.max(-(zoomedW - usableW), Math.min(0, panOffset));
  }
  updatePanSlider(w);
}

function drawChart() {
  const rect = holder.getBoundingClientRect();
  const w = rect.width, h = rect.height;
  if (w === 0 || h === 0) return;
  const dpr = window.devicePixelRatio || 1;
  
  if (canvas.width !== Math.round(w*dpr) || canvas.height !== Math.round(h*dpr)) {
    canvas.width = Math.round(w * dpr); 
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w+'px'; 
    canvas.style.height = h+'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  ctx.clearRect(0, 0, w, h);
  clampPan(w);

  [...active].forEach(key => {
    const s = seriesByKey[key]; if(!s) return;
    ctx.beginPath(); 
    ctx.strokeStyle = s.color; 
    ctx.lineWidth = 1.5;
    let started = false;
    for (let i = 0; i < N; i += Math.max(1, Math.floor(N / (w * 2)))) {
      const v = s.values[i];
      if (v === null) { started = false; continue; }
      const x = xForIndex(i, w), y = yForVal(v, s, h);
      if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
    }
    ctx.stroke();
  });

  const px = xForIndex(currentFloatIndex, w);
  ctx.strokeStyle = 'rgba(255,176,32,0.8)'; 
  ctx.lineWidth = 1.2; 
  ctx.setLineDash([3,3]);
  ctx.beginPath(); 
  ctx.moveTo(px, PAD.top); 
  ctx.lineTo(px, h - PAD.bottom); 
  ctx.stroke();
  ctx.setLineDash([]);

  [...active].forEach(key => {
    const s = seriesByKey[key]; if(!s) return;
    const val = getInterpolatedValue(s, currentFloatIndex);
    if (val !== null) {
      const y = yForVal(val, s, h);
      ctx.beginPath();
      ctx.fillStyle = s.color;
      ctx.arc(px, y, 4, 0, Math.PI * 2); 
      ctx.fill();
      ctx.beginPath(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.arc(px, y, 4, 0, Math.PI * 2); ctx.stroke();
    }
  });
}

function setFloatIndex(fIdx) {
  if (N === 0) return;
  currentFloatIndex = Math.max(0, Math.min(N - 1, fIdx));
  scrubber.value = currentFloatIndex;
  scrubber.style.setProperty('--scrub-pct', (currentFloatIndex / (N - 1) * 100) + '%');
  curTimeEl.textContent = interpolateTimeAt(currentFloatIndex).toFixed(4) + 's';
  updateReadouts();
  updateActiveCell();
  updateMs3Cell();
  requestAnimationFrame(drawChart);
}

function renderParamsList(filter) {
  const f = (filter || '').toLowerCase();
  paramsListEl.innerHTML = '';
  DATA.series.filter(s => s.name.toLowerCase().includes(f)).forEach(s => {
    const row = document.createElement('div');
    row.className = 'param-row' + (active.has(s.key) ? ' active' : '');
    row.innerHTML = `<span class="swatch" style="background:${active.has(s.key)?s.color:'transparent'}; border-color:${active.has(s.key)?'transparent':s.color}"></span><span class="param-name">${s.name}</span><span class="param-unit">${s.unit || ''}</span>`;
    row.onclick = () => {
      active.has(s.key) ? active.delete(s.key) : active.add(s.key);
      renderParamsList(searchBox.value); 
      renderReadouts();
      requestAnimationFrame(drawChart);
    };
    paramsListEl.appendChild(row);
  });
}

function renderReadouts() {
  if (active.size === 0) { readoutsListEl.innerHTML = '<div class="readouts-empty">Выберите каналы слева.</div>'; return; }
  let html = '';
  [...active].forEach(key => {
    const s = seriesByKey[key];
    html += `<div class="readout-card" style="border-left-color:${s.color}"><div class="rc-top"><span class="rc-dot" style="background:${s.color}"></span>${s.name}</div><div><span class="rc-val" style="color:${s.color}" data-readout-key="${key}">—</span></div></div>`;
  });
  readoutsListEl.innerHTML = html;
  updateReadouts();
}

function updateReadouts() {
  [...active].forEach(key => {
    const s = seriesByKey[key];
    const el = readoutsListEl.querySelector(`[data-readout-key="${key}"]`);
    if (el && s) el.textContent = fmtVal(getInterpolatedValue(s, currentFloatIndex), decideDigits(s));
  });
}

function parseMLG(buffer) {
  const dv = new DataView(buffer), u8 = new Uint8Array(buffer);
  const readStr = (off, len) => { let s = ''; for (let i = 0; i < len; i++) { const c = u8[off + i]; if (c === 0) break; s += String.fromCharCode(c); } return s.trim(); };
  if (readStr(0, 6).indexOf('MLVLG') !== 0) throw new Error('Не MLVLG-файл');
  const version = dv.getUint16(6);
  let p, dataBegin, numFields;
  if (version === 1) { dataBegin = dv.getUint32(14); numFields = dv.getUint16(20); p = 22; } else { dataBegin = dv.getUint32(16); numFields = dv.getUint16(22); p = 24; }
  const FIELD_LEN = version === 1 ? 55 : 89, NAME_LEN = 34, UNITS_LEN = 10;
  const SIZE = {0:1,1:1,2:2,3:2,4:4,5:4,6:8,7:4,10:1,11:2,12:4};
  const fields = []; let payloadSize = 0;
  for (let i = 0; i < numFields; i++) {
    const base = p + i * FIELD_LEN, type = u8[base];
    const name = readStr(base + 1, NAME_LEN), units = readStr(base + 1 + NAME_LEN, UNITS_LEN);
    let scale = 1, transform = 0;
    if (type < 10) { const q = base + 1 + NAME_LEN + UNITS_LEN + 1; scale = dv.getFloat32(q); transform = dv.getFloat32(q + 4); }
    const size = SIZE[type] != null ? SIZE[type] : 1;
    fields.push({ type, name, units, scale, transform, size });
    payloadSize += size;
  }
  const readVal = (o, type) => {
    switch (type) {
      case 0: case 10: return dv.getUint8(o); case 1: return dv.getInt8(o); case 2: case 11: return dv.getUint16(o);
      case 3: return dv.getInt16(o); case 4: case 12: return dv.getUint32(o); case 5: return dv.getInt32(o);
      case 6: return Number(dv.getBigInt64(o)); case 7: return dv.getFloat32(o); default: return 0;
    }
  };
  const cols = fields.map(() => []);
  const dataStride = 4 + payloadSize + 1, markerStride = 4 + 50;
  let o = dataBegin;
  while (o + 1 <= buffer.byteLength) {
    const bt = u8[o];
    if (bt === 0) {
      if (o + dataStride > buffer.byteLength) break;
      let fo = o + 4;
      for (let i = 0; i < numFields; i++) { const f = fields[i]; cols[i].push(readVal(fo, f.type) * f.scale + f.transform); fo += f.size; }
      o += dataStride;
    } else if (bt === 1) { if (o + markerStride > buffer.byteLength) break; o += markerStride; } else break;
  }
  const timeIdx = fields.findIndex(f => f.name.toLowerCase() === 'time');
  const time = timeIdx >= 0 ? cols[timeIdx] : (cols.length > 0 ? cols[0].map((_, i) => i) : []);
  const series = [];
  fields.forEach((f, i) => { if (i === timeIdx) return; series.push({ key: 'p' + i, name: f.name, unit: f.units, category: 'MLG', values: cols[i] }); });
  return { time, series };
}

function parseCSV(text) {
  const clean = s => s == null ? '' : String(s).trim().replace(/^"|"$/g, '');
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) throw new Error('Файл пуст');
  const delim = lines[0].includes('\t') ? '\t' : (lines[0].includes(';') ? ';' : ',');
  const header = lines[0].split(delim).map(clean);
  const timeIdx = header.findIndex(h => /time/i.test(h));
  if (timeIdx === -1) throw new Error('Нет колонки Time');
  const data = { time: [], series: [] };
  const meta = header.map((h, idx) => {
    if (idx === timeIdx) return null;
    const m = h.match(/^(.+?)\s*\(([^)]*)\)\s*$/);
    return { idx, name: m ? m[1] : h, unit: m ? m[2] : '' };
  }).filter(Boolean);
  meta.forEach((m, i) => { data.series[i] = { key: 'p'+i, name: m.name, unit: m.unit, values: [] }; });
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split(delim);
    const t = parseFloat(clean(cells[timeIdx]));
    if (isNaN(t)) continue;
    data.time.push(t);
    meta.forEach((m, col) => {
      const v = parseFloat(clean(cells[m.idx]));
      data.series[col].values.push(isNaN(v) ? null : v);
    });
  }
  return data;
}

async function handleFileLoad(file) {
  if (!file) return;
  try {
    let data;
    const ext = file.name.split('.').pop().toLowerCase();
    if (ext === 'mlg') data = parseMLG(await file.arrayBuffer());
    else if (ext === 'csv') data = parseCSV(await file.text());
    else if (ext === 'json') data = JSON.parse(await file.text());
    else throw new Error('Формат не поддерживается');

    DATA = data; N = DATA.time.length;
    if (N === 0) throw new Error('Файл не содержит данных');
    
    seriesByKey = {};
    DATA.series.forEach((s, i) => {
      s.color = `hsl(${(i * 137.508) % 360}, 78%, 62%)`;
      let mn = Infinity, mx = -Infinity;
      for (let v of s.values) { if (v === null) continue; if (v < mn) mn = v; if (v > mx) mx = v; }
      s.min = mn !== Infinity ? mn : 0; 
      s.max = mx !== -Infinity ? mx : 1;
      seriesByKey[s.key] = s;
    });

    active.clear();
    ['RPM', 'MAP', 'AFR'].forEach(n => { const s = DATA.series.find(x => x.name === n); if (s) active.add(s.key); });
    if (active.size === 0) {
      for(let i=0; i<Math.min(3, DATA.series.length); i++) active.add(DATA.series[i].key);
    }

    totalTimeEl.textContent = (N > 0 ? DATA.time[N-1].toFixed(3) : '0.000') + 's';
    scrubber.max = Math.max(0, N - 1);
    emptyState.style.display = 'none';
    
    renderParamsList('');
    renderReadouts();
    renderTableConfig();
    recomputeTableAgg();
    setFloatIndex(0);
    showToast('Загружено: ' + file.name);
  } catch(e) {
    console.error(e);
    alert('Ошибка: ' + e.message);
  }
}

/* ===== ТАБЛИЦА ЛОГА ===== */
function renderTableConfig() {
  const el = $('tpConfig'); if (!el || DATA.series.length === 0) return;
  const names = DATA.series.map(s => s.name).filter(Boolean);
  const mkOpts = (sel) => names.map(n => `<option value="${n}"${n === sel ? ' selected' : ''}>${n}</option>`).join('');
  
  if (!names.includes(tableCellChannelName)) tableCellChannelName = names.includes('AFR') ? 'AFR' : (names[1] || names[0]);

  el.innerHTML = `
    <label><span class="lbl">Ось X</span><select id="tpXSel">${mkOpts(tableXAxis)}</select></label>
    <label><span class="lbl">Ось Y</span><select id="tpYSel">${mkOpts(tableYAxis)}</select></label>
    <label class="tp-full"><span class="lbl">Значение (Z)</span><select id="tpZSel">${mkOpts(tableCellChannelName)}</select></label>
  `;
  $('tpXSel').onchange = (e) => { tableXAxis = e.target.value; recomputeTableAgg(); };
  $('tpYSel').onchange = (e) => { tableYAxis = e.target.value; recomputeTableAgg(); };
  $('tpZSel').onchange = (e) => { tableCellChannelName = e.target.value; recomputeTableAgg(); };
}

function recomputeTableAgg() {
  const grid = $('tpGrid'); if (!grid) return;
  if (N === 0 || !DATA.series.length) { grid.innerHTML=''; return; }
  const xS = DATA.series.find(s => s.name === tableXAxis), yS = DATA.series.find(s => s.name === tableYAxis), zS = DATA.series.find(s => s.name === tableCellChannelName);
  if (!xS || !yS || !zS) return;

  const xSpan = xS.max - xS.min || 1, ySpan = yS.max - yS.min || 1;
  const cells = Array.from({length: tableBinsY}, () => Array.from({length: tableBinsX}, () => ({ sum: 0, count: 0 })));
  
  for (let i = 0; i < N; i++) {
    const xv = xS.values[i], yv = yS.values[i], zv = zS.values[i];
    if (xv === null || yv === null || zv === null) continue;
    const xc = Math.min(tableBinsX - 1, Math.max(0, Math.floor(((xv - xS.min) / xSpan) * tableBinsX)));
    const yc = Math.min(tableBinsY - 1, Math.max(0, Math.floor(((yv - yS.min) / ySpan) * tableBinsY)));
    if (isNaN(xc) || isNaN(yc)) continue;
    cells[yc][xc].sum += zv; cells[yc][xc].count++;
  }
  tableAgg = { cells, xS, yS, zS, xSpan, ySpan };
  renderTableGrid();
}

function renderTableGrid() {
  const grid = $('tpGrid'); if (!grid || !tableAgg) return;
  grid.style.gridTemplateColumns = `repeat(${tableBinsX}, 1fr)`;
  grid.innerHTML = '';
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
        // Добавляем подсказку при наведении
        cell.title = `X (${tableXAxis}): ${xVal.toFixed(1)}\nY (${tableYAxis}): ${yVal.toFixed(1)}\nZ (${tableCellChannelName}): ${val.toFixed(2)}`;
      } else {
        cell.style.background = '#0e1218';
        cell.title = `X (${tableXAxis}): ${xVal.toFixed(1)}\nY (${tableYAxis}): ${yVal.toFixed(1)}\nНет данных`;
      }
      grid.appendChild(cell);
    }
  }

  const xAxisEl = $('logXAxis');
  const yAxisEl = $('logYAxis');
  if (xAxisEl) {
    let html = '';
    for(let c=0; c<=tableBinsX; c+=2) {
      let val = tableAgg.xS.min + (tableAgg.xSpan / tableBinsX) * c;
      html += `<span>${val.toFixed(0)}</span>`;
    }
    xAxisEl.innerHTML = html;
  }
  if (yAxisEl) {
    let html = '';
    for(let r=tableBinsY; r>=0; r-=2) { 
      let val = tableAgg.yS.min + (tableAgg.ySpan / tableBinsY) * r;
      html += `<span>${val.toFixed(0)}</span>`;
    }
    yAxisEl.innerHTML = html;
  }
  
  updateActiveCell();
}

function updateActiveCell() {
  const grid = $('tpGrid'); if (!grid || !tableAgg) return;
  grid.querySelectorAll('.on').forEach(c => c.classList.remove('on'));
  const xv = getInterpolatedValue(tableAgg.xS, currentFloatIndex), yv = getInterpolatedValue(tableAgg.yS, currentFloatIndex);
  if (xv === null || yv === null) return;
  const xc = Math.min(tableBinsX - 1, Math.max(0, Math.floor(((xv - tableAgg.xS.min) / tableAgg.xSpan) * tableBinsX)));
  const yc = Math.min(tableBinsY - 1, Math.max(0, Math.floor(((yv - tableAgg.yS.min) / tableAgg.ySpan) * tableBinsY)));
  if (isNaN(xc) || isNaN(yc)) return;
  const cell = grid.querySelector(`.tp-cell[data-x="${xc}"][data-y="${yc}"]`);
  if (cell) cell.classList.add('on');
}

/* ===== MSQ ПАРСЕР ===== */
function extractMSQTable(text, tableName) {
    let regex = new RegExp(`<constant[^>]*name="${tableName}"[^>]*>([\\s\\S]*?)<\\/constant>`, 'i');
    let match = text.match(regex);
    if (match && match[1]) return match[1].split(/[\s,]+/).map(Number).filter(n => !isNaN(n));
    regex = new RegExp(`<constant[^>]*name="${tableName}"[^>]*value="([^"]+)"`, 'i');
    match = text.match(regex);
    if (match && match[1]) return match[1].split(/[\s,]+/).map(Number).filter(n => !isNaN(n));
    return null;
}

$('loadMsqBtn').onclick = () => $('msqInput').click();
$('msqInput').onchange = async (e) => {
  if (!e.target.files.length) return;
  try {
    const text = await e.target.files[0].text();
    const ve = extractMSQTable(text, 'veTable1Tbl') || extractMSQTable(text, 'veTable1');
    const afr = extractMSQTable(text, 'afrTable1Tbl') || extractMSQTable(text, 'afrTable1');
    const adv = extractMSQTable(text, 'advanceTable1Tbl') || extractMSQTable(text, 'advanceTable1');
    
    const rpmBins = extractMSQTable(text, 'veTable1RpmBins') || extractMSQTable(text, 'rpmBins') || [500,800,1100,1400,1700,2000,2300,2600,3000,3500,4000,4500,5000,5500,6000,7000];
    const mapBins = extractMSQTable(text, 'veTable1MapBins') || extractMSQTable(text, 'mapBins') || [20,30,40,50,60,70,80,90,100,110,120,140,160,180,200,250];

    MS3_DATA = { ve, afr, adv, rpmBins, mapBins };
    if (!MS3_DATA.ve) throw new Error("Таблицы VE не найдены в файле MSQ.");
    showToast("Прошивка MS3 загружена!");
    renderMs3Table();
  } catch(err) { alert("Ошибка MSQ: " + err.message); }
};

$('ms3TableSelect').onchange = (e) => { ms3TableType = e.target.value; renderMs3Table(); };

function renderMs3Table() {
  const grid = $('ms3Grid'); if (!grid) return;
  grid.style.gridTemplateColumns = `repeat(16, 1fr)`;
  grid.innerHTML = '';
  if (!MS3_DATA) return;
  const tableArr = MS3_DATA[ms3TableType];
  if (!tableArr) { $('ms3Readout').textContent = "Эта таблица отсутствует"; return; }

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

      grid.appendChild(cell);
    }
  }

  const xAxisEl = $('ms3XAxis');
  const yAxisEl = $('ms3YAxis');
  if (xAxisEl && MS3_DATA.rpmBins) {
    let html = '';
    MS3_DATA.rpmBins.forEach((val, i) => {
      if (i % 2 === 0) html += `<span>${val}</span>`;
    });
    xAxisEl.innerHTML = html;
  }
  if (yAxisEl && MS3_DATA.mapBins) {
    let html = '';
    for (let i = 15; i >= 0; i -= 2) {
      html += `<span>${MS3_DATA.mapBins[i]}</span>`;
    }
    yAxisEl.innerHTML = html;
  }

  updateMs3Cell();
}

function updateMs3Cell() {
  const grid = $('ms3Grid'); if (!grid || !MS3_DATA || N === 0) return;
  grid.querySelectorAll('.on').forEach(c => c.classList.remove('on'));
  const rpmS = DATA.series.find(s => s.name === 'RPM');
  const mapS = DATA.series.find(s => s.name === 'MAP');
  if (!rpmS || !mapS) return;
  
  const rpm = getInterpolatedValue(rpmS, currentFloatIndex) || 0;
  const map = getInterpolatedValue(mapS, currentFloatIndex) || 0;
  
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

  const cell = grid.querySelector(`.tp-cell[data-x="${c}"][data-y="${15-r}"]`);
  if (cell) {
    cell.classList.add('on');
    $('ms3Readout').innerHTML = `Ячейка: <b>X=${c}, Y=${15-r}</b> | RPM: ${rpm.toFixed(0)}, MAP: ${map.toFixed(0)}<br>Значение: <b>${cell.textContent}</b>`;
  }
}

/* ===== ИИ АССИСТЕНТ ===== */
$('aiBtn').onclick = () => {
  if (N === 0) return showToast('Сначала загрузите лог!');
  const rpmS = DATA.series.find(s => s.name === 'RPM');
  const mapS = DATA.series.find(s => s.name === 'MAP');
  let maxRpm = 0, maxMap = 0;
  if (rpmS) maxRpm = Math.max(...rpmS.values.filter(v => v !== null && isFinite(v)));
  if (mapS) maxMap = Math.max(...mapS.values.filter(v => v !== null && isFinite(v)));
  
  const prompt = `Ты — профессиональный инженер-калибровщик ЭБУ. Проанализируй данные лога и настройки двигателя. Найди потенциальные проблемы.
  
### КОНФИГУРАЦИЯ ДВИГАТЕЛЯ:
- Объём: ${ENGINE_CONFIG.displacement}L
- Цилиндры: ${ENGINE_CONFIG.cylinders}
- Форсунки: ${injectorSize} cc/min
- Давление топлива: ${fuelPressure} бар

### СТАТИСТИКА ЛОГА:
- Всего записей: ${N}
- Длительность: ${DATA.time[N-1].toFixed(2)} сек
- Максимальные обороты (RPM): ${maxRpm.toFixed(0)}
- Максимальный наддув (MAP): ${maxMap.toFixed(0)} кПа

### ВОПРОСЫ:
1. Безопасен ли данный лог для двигателя?
2. На что обратить внимание при дальнейшей настройке?
3. Если есть подозрения на проблемы, как их исправить?`;

  $('aiPrompt').value = prompt;
  $('aiModal').classList.add('open');
};
$('aiCloseBtn').onclick = () => $('aiModal').classList.remove('open');
$('aiCopyBtn').onclick = () => { $('aiPrompt').select(); document.execCommand('copy'); showToast('Скопировано!'); };

/* ===== UI И УПРАВЛЕНИЕ ===== */
function stopPlaying() { playing = false; playBtn.textContent = '▶'; if (playRAF) cancelAnimationFrame(playRAF); lastFrameTime = null; }
function startPlaying() {
  if (N === 0) return;
  playing = true; playBtn.textContent = '⏸'; lastFrameTime = null;
  playRAF = requestAnimationFrame(playTick);
}
function playTick(ts) {
  if (!playing) return;
  if (lastFrameTime === null) lastFrameTime = ts;
  const dt = Math.min(1.0, (ts - lastFrameTime) / 1000); lastFrameTime = ts;
  const speed = parseFloat(speedSelect.value) || 1;
  const targetT = interpolateTimeAt(currentFloatIndex) + dt * speed;
  if (targetT >= DATA.time[N - 1]) {
    if (loopPlayback) { setFloatIndex(0); playRAF = requestAnimationFrame(playTick); return; }
    setFloatIndex(N - 1); stopPlaying(); return;
  }
  setFloatIndex(findFloatIndexForTime(targetT));
  playRAF = requestAnimationFrame(playTick);
}

playBtn.onclick = () => {
  if (playing) { stopPlaying(); } 
  else { if (currentFloatIndex >= N - 1) setFloatIndex(0); startPlaying(); }
};
$('prevBtn').onclick = () => { stopPlaying(); setFloatIndex(currentFloatIndex - 1); };
$('nextBtn').onclick = () => { stopPlaying(); setFloatIndex(currentFloatIndex + 1); };
$('loopBtn').onclick = () => { loopPlayback = !loopPlayback; $('loopBtn').classList.toggle('on', loopPlayback); };
scrubber.oninput = () => { stopPlaying(); setFloatIndex(parseFloat(scrubber.value)); };
searchBox.oninput = () => renderParamsList(searchBox.value);

window.onkeydown = (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  if (e.code === 'Space') { e.preventDefault(); playBtn.click(); }
  if (e.key === 'ArrowLeft') { stopPlaying(); setFloatIndex(currentFloatIndex - (e.shiftKey ? 10 : 1)); }
  if (e.key === 'ArrowRight') { stopPlaying(); setFloatIndex(currentFloatIndex + (e.shiftKey ? 10 : 1)); }
};

document.querySelectorAll('.ro-tab').forEach(tab => {
  tab.onclick = () => {
    document.querySelectorAll('.ro-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.ro-pane').forEach(p => p.classList.remove('active'));
    tab.classList.add('active');
    document.querySelector(`.ro-pane[data-pane="${tab.dataset.tab}"]`).classList.add('active');
    if (tab.dataset.tab === 'table') renderTableGrid();
    if (tab.dataset.tab === 'ms3') renderMs3Table();
  };
});

async function openLogDialog() {
  if (window.electronAPI && window.electronAPI.isElectron) {
    try {
      const path = await window.electronAPI.pickFile();
      if (path) {
        const f = await window.electronAPI.readFile(path);
        if (f && f.buffer) handleFileLoad(new File([f.buffer], f.name));
      }
    } catch(e) { alert("Ошибка диалога: " + e.message); }
  } else $('fileInput').click();
}
$('loadBtn').onclick = openLogDialog;
$('emptyLoadBtn').onclick = openLogDialog;
$('fileInput').onchange = (e) => { if (e.target.files.length > 0) handleFileLoad(e.target.files[0]); };

window.ondragover = (e) => e.preventDefault();
window.ondrop = (e) => {
  e.preventDefault();
  if (e.dataTransfer.files.length > 0) {
    if (e.dataTransfer.files[0].name.endsWith('.msq')) {
      $('msqInput').files = e.dataTransfer.files;
      $('msqInput').onchange({target: $('msqInput')});
    } else handleFileLoad(e.dataTransfer.files[0]);
  }
};

/* ===== ИСПРАВЛЕННЫЙ ЗУМ И ПАНОРАМИРОВАНИЕ ===== */
holder.addEventListener('wheel', (e) => {
  if (N === 0) return;
  e.preventDefault(); 
  
  const rect = holder.getBoundingClientRect();
  const mouseX = e.clientX - rect.left;
  const oldZoom = zoomFactor;
  
  zoomFactor = Math.max(0.1, Math.min(50, zoomFactor * (e.deltaY > 0 ? 0.85 : 1.15)));
  
  const usableW = rect.width - PAD.left - PAD.right;
  const norm = (mouseX - PAD.left - panOffset) / (usableW * oldZoom);
  panOffset = mouseX - PAD.left - norm * usableW * zoomFactor;
  
  clampPan(rect.width);
  $('zoomIndicator').textContent = zoomFactor.toFixed(1) + '×';
  requestAnimationFrame(drawChart);
}, { passive: false });

holder.ondblclick = () => { zoomFactor = 1; panOffset = 0; $('zoomIndicator').textContent = '1.0×'; requestAnimationFrame(drawChart); };

$('zoomInBtn').onclick = () => { 
  zoomFactor = Math.min(50, zoomFactor * 1.4); 
  $('zoomIndicator').textContent = zoomFactor.toFixed(1) + '×'; 
  requestAnimationFrame(drawChart); 
};
$('zoomOutBtn').onclick = () => { 
  zoomFactor = Math.max(0.1, zoomFactor / 1.4); 
  if (zoomFactor <= 1) panOffset = 0;
  $('zoomIndicator').textContent = zoomFactor.toFixed(1) + '×'; 
  requestAnimationFrame(drawChart); 
};
$('zoomResetBtn').onclick = () => { zoomFactor = 1; panOffset = 0; $('zoomIndicator').textContent = '1.0×'; requestAnimationFrame(drawChart); };

/* ===== ПОЛЗУНОК ПРОКРУТКИ ГРАФИКА ===== */
panSlider.oninput = () => {
  if (N === 0) return;
  const rect = holder.getBoundingClientRect();
  const usableW = rect.width - PAD.left - PAD.right;
  const zoomedW = usableW * zoomFactor;
  const maxPan = zoomedW - usableW;
  
  // panOffset должен быть от 0 до -maxPan
  panOffset = -(panSlider.value / 100) * maxPan;
  
  requestAnimationFrame(drawChart);
};

/* ===== МЕНЮ НАСТРОЕК ===== */
function openEngineDrawer() {
  const emBody = $('emBody');
  emBody.innerHTML = `
    <div class="em-section">
      <div class="em-section-title">Настройки двигателя</div>
      <div class="em-grid">
        <label>Объём, л <input type="number" id="cfgDisp" step="0.1" value="${ENGINE_CONFIG.displacement}"></label>
        <label>Цилиндров <input type="number" id="cfgCyl" value="${ENGINE_CONFIG.cylinders}"></label>
        <label>Форсунки (cc) <input type="number" id="cfgInj" value="${injectorSize}"></label>
        <label>Давление (бар) <input type="number" id="cfgPress" step="0.1" value="${fuelPressure}"></label>
      </div>
    </div>
  `;
  $('engineOverlay').classList.add('open'); $('engineModal').classList.add('open');
}

$('menuBtn').onclick = openEngineDrawer;
$('emCloseBtn').onclick = () => { $('engineOverlay').classList.remove('open'); $('engineModal').classList.remove('open'); };
$('engineOverlay').onclick = $('emCloseBtn').onclick;

$('emSaveBtn').onclick = () => {
  ENGINE_CONFIG.displacement = parseFloat($('cfgDisp').value) || 2.0;
  ENGINE_CONFIG.cylinders = parseInt($('cfgCyl').value) || 4;
  injectorSize = parseFloat($('cfgInj').value) || 440;
  fuelPressure = parseFloat($('cfgPress').value) || 3.0;
  localStorage.setItem(CONFIG_KEY, JSON.stringify(ENGINE_CONFIG));
  showToast('Настройки сохранены'); 
  $('emCloseBtn').click();
};

window.onresize = () => requestAnimationFrame(drawChart);
renderParamsList('');
