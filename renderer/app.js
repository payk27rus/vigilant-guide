/* ===== ПРЕДУСТАНОВКИ ===== */
const ENGINE_PRESETS = {
  custom: { label: '— Свой —', data: {} },
  vaz21126: { label: 'ВАЗ 21126', data: { displacement:1.6, cylinders:4, injectorSize:250, fuelPressure:3.0 } },
  '2jz-gte': { label: 'Toyota 2JZ-GTE', data: { displacement:3.0, cylinders:6, injectorSize:440, fuelPressure:3.0 } },
  ls3: { label: 'GM LS3', data: { displacement:6.2, cylinders:8, injectorSize:440, fuelPressure:4.0 } }
};
const CONFIG_KEY = 'mlvlg_engine_config';
const DEFAULT_CONFIG = { modelKey:'custom', injectorSize:630, fuelPressure:3.0, cylinders:4, displacement:2.0 };
let ENGINE_CONFIG = JSON.parse(localStorage.getItem(CONFIG_KEY) || JSON.stringify(DEFAULT_CONFIG));

/* ===== СОСТОЯНИЕ ===== */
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
let markerA = null, markerB = null;

// Таблицы лога
let tableXAxis = 'RPM', tableYAxis = 'MAP', tableCellChannelName = 'AFR';
let tableAggMode = 'avg', tableBinsX = 10, tableBinsY = 10;
let tableAgg = null;

// MS3 Таблицы
let MS3_DATA = null;
let ms3TableType = 've';

const PAD = { top: 16, right: 14, bottom: 22, left: 14 };

/* DOM */
const $ = id => document.getElementById(id);
const scrubber = $('scrubber'), curTimeEl = $('curTime'), totalTimeEl = $('totalTime'), playBtn = $('playBtn');
const speedSelect = $('speedSelect'), paramsListEl = $('paramsList'), searchBox = $('searchBox');
const readoutsListEl = $('readoutsList'), holder = $('canvasHolder'), canvas = $('chart'), ctx = canvas.getContext('2d');
const overview = $('overview'), octx = overview.getContext('2d');
const tooltip = $('tooltip'), emptyState = $('emptyState');

/* ===== УТИЛИТЫ ===== */
function showToast(text) {
  const el = $('toast'); if(!el) return;
  el.textContent = text; el.classList.add('show');
  clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 3000);
}
function fmtVal(v, digits) { return (v===null||v===undefined||isNaN(v)) ? '—' : v.toFixed(digits!==undefined?digits:1); }
function decideDigits(s) { const span = s.max - s.min; return span < 3 ? 2 : span < 50 ? 1 : 0; }

/* ===== ИНТЕРПОЛЯЦИЯ ===== */
function findFloatIndexForTime(t) {
  if (N === 0) return 0;
  if (t <= DATA.time[0]) return 0;
  if (t >= DATA.time[N-1]) return N - 1;
  let lo = 0, hi = N - 1;
  while (lo + 1 < hi) { const mid = (lo + hi) >> 1; if (DATA.time[mid] <= t) lo = mid; else hi = mid; }
  const t0 = DATA.time[lo], t1 = DATA.time[hi];
  return t1 === t0 ? lo : lo + (t - t0) / (t1 - t0);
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

/* ===== РАСЧЁТЫ ===== */
function calculateHP() {
  if (N === 0) return 0;
  const dutyS = DATA.series.find(s => s.name === 'Duty Cycle1');
  const afrS = DATA.series.find(s => s.name === 'AFR');
  if (!dutyS || !afrS) return 0;
  const duty = getInterpolatedValue(dutyS, currentFloatIndex);
  const afr = getInterpolatedValue(afrS, currentFloatIndex);
  if (duty === null || afr === null || !isFinite(duty) || !isFinite(afr)) return 0;
  const eff = injectorSize * Math.sqrt(fuelPressure / 3.0);
  return Math.max(0, (cylinderCount * eff * ((duty / 100) * 60) / 1000) * 0.75 * afr * 0.34);
}
function calculateAirVolume() {
  return { kgPerHour: 0, cfm: 0 }; // Заглушка, чтобы не ломать интерфейс
}

/* ===== ОТРИСОВКА ГРАФИКА ===== */
function xForIndex(i, w) { return PAD.left + panOffset + (i / Math.max(1, N - 1)) * (w - PAD.left - PAD.right) * zoomFactor; }
function yForVal(v, s, h) { return PAD.top + (h - PAD.top - PAD.bottom) * (1 - (v - s.min) / (s.max - s.min)); }
function clampPan(w) { panOffset = Math.max(-((w - PAD.left - PAD.right) * zoomFactor - (w - PAD.left - PAD.right)), Math.min(0, panOffset)); }

function drawChart() {
  const rect = holder.getBoundingClientRect();
  const w = rect.width, h = rect.height;
  const dpr = window.devicePixelRatio || 1;
  
  if (canvas.width !== w*dpr || canvas.height !== h*dpr) {
    canvas.width = w * dpr; canvas.height = h * dpr;
    canvas.style.width = w+'px'; canvas.style.height = h+'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  ctx.clearRect(0, 0, w, h);
  clampPan(w);

  const keys = [...active];
  keys.forEach(key => {
    const s = seriesByKey[key]; if(!s) return;
    ctx.beginPath(); ctx.strokeStyle = s.color; ctx.lineWidth = 1.4;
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
  ctx.strokeStyle = 'rgba(255,176,32,0.8)'; ctx.lineWidth = 1; ctx.setLineDash([3,3]);
  ctx.beginPath(); ctx.moveTo(px, PAD.top); ctx.lineTo(px, h - PAD.bottom); ctx.stroke();
  ctx.setLineDash([]);

  const drawMarker = (fIdx, color, label) => {
    if (fIdx === null) return;
    const mx = xForIndex(fIdx, w);
    ctx.strokeStyle = color; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(mx, PAD.top); ctx.lineTo(mx, h - PAD.bottom); ctx.stroke();
    ctx.fillStyle = color; ctx.font = 'bold 10px monospace'; ctx.fillText(label, mx + 4, PAD.top + 12);
  };
  drawMarker(markerA, '#4ec9ff', 'A');
  drawMarker(markerB, '#ff6b6b', 'B');

  drawOverview();
}

function drawOverview() {
  const rect = overview.getBoundingClientRect();
  if (overview.width !== rect.width || overview.height !== rect.height) {
    overview.width = rect.width; overview.height = rect.height;
  }
  const w = overview.width, h = overview.height;
  octx.clearRect(0, 0, w, h);
  if (N === 0) return;

  [...active].forEach(key => {
    const s = seriesByKey[key]; if(!s) return;
    octx.beginPath(); octx.strokeStyle = s.color; octx.lineWidth = 1; octx.globalAlpha = 0.5;
    for (let i = 0; i < N; i += Math.max(1, Math.floor(N / w))) {
      const v = s.values[i]; if(v === null) continue;
      const x = (i / (N - 1)) * w, y = h - ((v - s.min) / (s.max - s.min)) * h;
      if (i === 0) octx.moveTo(x, y); else octx.lineTo(x, y);
    }
    octx.stroke();
  });
  octx.globalAlpha = 1.0;

  if (zoomFactor > 1) {
    const viewW = w / zoomFactor;
    const normPan = -panOffset / ((w - PAD.left - PAD.right) * zoomFactor);
    octx.strokeStyle = 'rgba(255,176,32,0.8)'; octx.lineWidth = 1;
    octx.strokeRect(normPan * w, 0, viewW, h);
    octx.fillStyle = 'rgba(255,176,32,0.1)'; octx.fillRect(normPan * w, 0, viewW, h);
  }
}

function setFloatIndex(fIdx) {
  if (N === 0) return;
  currentFloatIndex = Math.max(0, Math.min(N - 1, fIdx));
  scrubber.value = currentFloatIndex;
  curTimeEl.textContent = interpolateTimeAt(currentFloatIndex).toFixed(4) + 's';
  updateReadouts();
  updateActiveCell();
  updateMs3Cell();
  requestAnimationFrame(drawChart);
}

/* ===== UI КАНАЛОВ И ЗНАЧЕНИЙ ===== */
function renderParamsList(filter) {
  const f = (filter || '').toLowerCase();
  paramsListEl.innerHTML = '';
  const cats = [];
  DATA.series.forEach(s => { if (!cats.includes(s.category)) cats.push(s.category); });

  cats.forEach(cat => {
    const items = DATA.series.filter(s => s.category === cat && s.name.toLowerCase().includes(f));
    if (!items.length) return;
    const hdr = document.createElement('div');
    hdr.className = 'cat-label'; hdr.textContent = cat;
    paramsListEl.appendChild(hdr);

    items.forEach(s => {
      const row = document.createElement('div');
      row.className = 'param-row' + (active.has(s.key) ? ' active' : '');
      row.innerHTML = `<span class="swatch" style="background:${active.has(s.key)?s.color:'transparent'}; border-color:${active.has(s.key)?'transparent':s.color}"></span><span class="param-name">${s.name}</span><span class="param-unit">${s.unit || ''}</span>`;
      row.onclick = () => {
        active.has(s.key) ? active.delete(s.key) : active.add(s.key);
        renderParamsList(searchBox.value); renderReadouts(); saveSession();
      };
      paramsListEl.appendChild(row);
    });
  });
}

function renderReadouts() {
  if (active.size === 0) { readoutsListEl.innerHTML = '<div class="readouts-empty">Выберите каналы слева.</div>'; return; }
  const hp = calculateHP();
  let html = `<div class="readout-card" style="border-left-color:#ff6b6b;"><div class="rc-top"><span class="rc-dot" style="background:#ff6b6b"></span>Мощность</div><div><span class="rc-val" style="color:#ff6b6b" data-calc="hp">${hp.toFixed(0)}</span><span class="rc-unit">л.с.</span></div></div>`;
  [...active].forEach(key => {
    const s = seriesByKey[key];
    html += `<div class="readout-card" style="border-left-color:${s.color}"><div class="rc-top"><span class="rc-dot" style="background:${s.color}"></span>${s.name}</div><div><span class="rc-val" style="color:${s.color}" data-readout-key="${key}">—</span></div></div>`;
  });
  readoutsListEl.innerHTML = html;
}

function updateReadouts() {
  const hp = calculateHP();
  const hpEl = readoutsListEl.querySelector('[data-calc="hp"]');
  if(hpEl) hpEl.textContent = hp.toFixed(0);
  [...active].forEach(key => {
    const s = seriesByKey[key];
    const el = readoutsListEl.querySelector(`[data-readout-key="${key}"]`);
    if (el && s) el.textContent = fmtVal(getInterpolatedValue(s, currentFloatIndex), decideDigits(s));
  });
  
  const abPanel = $('abPanel');
  if (markerA !== null && markerB !== null) {
    abPanel.style.opacity = '1';
    $('valA').textContent = interpolateTimeAt(markerA).toFixed(2) + 's';
    $('valB').textContent = interpolateTimeAt(markerB).toFixed(2) + 's';
    $('deltaVal').textContent = `Δt = ${Math.abs(interpolateTimeAt(markerB) - interpolateTimeAt(markerA)).toFixed(3)}s`;
  } else { abPanel.style.opacity = '0'; }
}

/* ===== ПАРСИНГ ЛОГОВ ===== */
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
  const time = timeIdx >= 0 ? cols[timeIdx] : cols[0].map((_, i) => i);
  const series = [];
  fields.forEach((f, i) => { if (i === timeIdx) return; series.push({ key: 'p' + i, name: f.name, unit: f.units, category: 'MLG', values: cols[i] }); });
  return { time, series };
}

function parseCSV(text) {
  const clean = s => s == null ? '' : String(s).trim().replace(/^"|"$/g, '');
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) throw new Error('Файл пуст');
  const delim = lines[0].includes('\t') ? '\t' : (lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',');
  const header = lines[0].split(delim).map(clean);
  const timeIdx = header.findIndex(h => /time/i.test(h));
  if (timeIdx === -1) throw new Error('Нет колонки Time');
  const data = { time: [], series: [] };
  const meta = header.map((h, idx) => {
    if (idx === timeIdx) return null;
    const m = h.match(/^(.+?)\s*\(([^)]*)\)\s*$/);
    return { idx, name: m ? m[1] : h, unit: m ? m[2] : '' };
  }).filter(Boolean);
  meta.forEach((m, i) => { data.series[i] = { key: 'p'+i, name: m.name, unit: m.unit, category: 'Imported', values: [] }; });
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
  try {
    let data;
    const ext = file.name.split('.').pop().toLowerCase();
    if (ext === 'mlg') data = parseMLG(await file.arrayBuffer());
    else if (ext === 'csv') data = parseCSV(await file.text());
    else if (ext === 'json') data = JSON.parse(await file.text());
    else throw new Error('Формат не поддерживается');

    DATA = data; N = DATA.time.length;
    seriesByKey = {};
    DATA.series.forEach((s, i) => {
      s.color = `hsl(${(i * 137.508) % 360}, 78%, 62%)`;
      let mn = Infinity, mx = -Infinity;
      for (let v of s.values) { if (v === null) continue; if (v < mn) mn = v; if (v > mx) mx = v; }
      s.min = mn !== Infinity ? mn : 0; s.max = mx !== -Infinity ? mx : 1;
      seriesByKey[s.key] = s;
    });

    active.clear();
    ['RPM', 'MAP', 'AFR'].forEach(n => { const s = DATA.series.find(x => x.name === n); if (s) active.add(s.key); });
    if (active.size === 0 && DATA.series.length > 0) active.add(DATA.series[0].key);

    totalTimeEl.textContent = (N > 0 ? DATA.time[N-1].toFixed(3) : '0.000') + 's';
    scrubber.max = Math.max(0, N - 1);
    emptyState.style.display = 'none';
    
    renderParamsList('');
    renderReadouts();
    renderTableConfig(); 
    recomputeTableAgg();
    setFloatIndex(0);
    showToast('Загружено: ' + file.name);
    document.title = `MLVLG // ${file.name}`;
  } catch(e) {
    console.error(e);
    alert('Ошибка загрузки лога: ' + e.message);
  }
}

/* ===== ЛОГИКА ТАБЛИЦЫ ЛОГА (Восстановлена) ===== */
function renderTableConfig() {
  const el = $('tpConfig'); if (!el || DATA.series.length === 0) return;
  const names = DATA.series.map(s => s.name).filter(Boolean);
  const mkOpts = (sel) => names.map(n => `<option value="${n}"${n === sel ? ' selected' : ''}>${n}</option>`).join('');
  const cellChan = names.includes(tableCellChannelName) ? tableCellChannelName : (names.includes('AFR') ? 'AFR' : names[0]);
  
  el.innerHTML = `
    <label><span class="lbl">X</span><select id="tpXSel">${mkOpts(tableXAxis)}</select></label>
    <label><span class="lbl">Y</span><select id="tpYSel">${mkOpts(tableYAxis)}</select></label>
    <label class="tp-full"><span class="lbl">Значение в ячейке</span><select id="tpCellChan">${mkOpts(cellChan)}</select></label>
  `;
  tableCellChannelName = cellChan;
  $('tpXSel').onchange = (e) => { tableXAxis = e.target.value; recomputeTableAgg(); };
  $('tpYSel').onchange = (e) => { tableYAxis = e.target.value; recomputeTableAgg(); };
  $('tpCellChan').onchange = (e) => { tableCellChannelName = e.target.value; recomputeTableAgg(); };
}

function recomputeTableAgg() {
  const grid = $('tpGrid'); if (!grid) return;
  if (N === 0 || !DATA.series.length) { tableAgg = null; grid.innerHTML=''; return; }
  const xS = DATA.series.find(s => s.name === tableXAxis), yS = DATA.series.find(s => s.name === tableYAxis), cS = DATA.series.find(s => s.name === tableCellChannelName);
  if (!xS || !yS || !cS) return;

  const xRange = { min: xS.min, max: xS.max }, yRange = { min: yS.min, max: yS.max };
  const cells = Array.from({length: tableBinsY}, () => Array.from({length: tableBinsX}, () => ({ sum: 0, count: 0, min: Infinity, max: -Infinity })));
  
  for (let i = 0; i < N; i++) {
    const xv = xS.values[i], yv = yS.values[i], cv = cS.values[i];
    if (xv === null || yv === null || cv === null) continue;
    const xc = Math.min(tableBinsX - 1, Math.max(0, Math.floor(((xv - xRange.min) / (xRange.max - xRange.min)) * tableBinsX)));
    const yc = Math.min(tableBinsY - 1, Math.max(0, Math.floor(((yv - yRange.min) / (yRange.max - yRange.min)) * tableBinsY)));
    const cell = cells[yc][xc];
    cell.sum += cv; cell.count++;
  }
  
  tableAgg = { cells, channel: cS, xS, yS, xRange, yRange };
  renderTableGrid(); updateActiveCell();
}

function renderTableGrid() {
  const grid = $('tpGrid'); if (!grid) return;
  grid.style.gridTemplateColumns = `repeat(${tableBinsX}, 1fr)`;
  grid.innerHTML = '';
  if (!tableAgg) return;
  
  for (let r = tableBinsY - 1; r >= 0; r--) {
    for (let c = 0; c < tableBinsX; c++) {
      const d = tableAgg.cells[r][c];
      const cell = document.createElement('div');
      cell.className = 'tp-cell'; cell.dataset.x = c; cell.dataset.y = r;
      if (d.count > 0) {
        const v = d.sum / d.count;
        cell.style.background = `hsl(${240 - (v / tableAgg.channel.max) * 240}, 60%, 40%)`;
        cell.textContent = v.toFixed(1);
      }
      grid.appendChild(cell);
    }
  }
}

function updateActiveCell() {
  const grid = $('tpGrid'); if (!grid || !tableAgg) return;
  grid.querySelectorAll('.on').forEach(c => c.classList.remove('on'));
  const xv = getInterpolatedValue(tableAgg.xS, currentFloatIndex), yv = getInterpolatedValue(tableAgg.yS, currentFloatIndex);
  if (xv === null || yv === null) return;
  const xc = Math.min(tableBinsX - 1, Math.max(0, Math.floor(((xv - tableAgg.xRange.min) / (tableAgg.xRange.max - tableAgg.xRange.min)) * tableBinsX)));
  const yc = Math.min(tableBinsY - 1, Math.max(0, Math.floor(((yv - tableAgg.yRange.min) / (tableAgg.yRange.max - tableAgg.yRange.min)) * tableBinsY)));
  const cell = grid.querySelector(`.tp-cell[data-x="${xc}"][data-y="${yc}"]`);
  if (cell) cell.classList.add('on');
}

/* ===== MS3 PROJECT (.msq) ===== */
$('loadMsqBtn').onclick = () => $('msqInput').click();
$('msqInput').onchange = async (e) => {
  if (!e.target.files.length) return;
  const file = e.target.files[0];
  try {
    const text = await file.text();
    const parser = new DOMParser();
    const xml = parser.parseFromString(text, "text/xml");
    
    const getTable = (name) => {
      const node = xml.querySelector(`constant[name="${name}"]`);
      if (!node) return null;
      return node.textContent.split(',').map(Number);
    };

    MS3_DATA = {
      ve: getTable('veTable1Tbl'),
      afr: getTable('afrTable1Tbl'),
      adv: getTable('advanceTable1Tbl')
    };
    if (!MS3_DATA.ve) throw new Error("Не удалось найти VE Table в файле MSQ");
    
    showToast("Прошивка MS3 загружена!");
    renderMs3Table();
  } catch(err) {
    alert("Ошибка MSQ: " + err.message);
  }
};

$('ms3TableSelect').onchange = (e) => { ms3TableType = e.target.value; renderMs3Table(); };

function renderMs3Table() {
  const grid = $('ms3Grid'); if (!grid) return;
  grid.style.gridTemplateColumns = `repeat(16, 1fr)`;
  grid.innerHTML = '';
  if (!MS3_DATA) return;

  const tableArr = MS3_DATA[ms3TableType];
  if (!tableArr) { $('ms3Readout').textContent = "Эта таблица отсутствует в прошивке"; return; }

  // В MS3 таблицы 16x16, данные идут построчно снизу вверх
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
      grid.appendChild(cell);
    }
  }
  updateMs3Cell();
}

function updateMs3Cell() {
  const grid = $('ms3Grid'); if (!grid || !MS3_DATA || N === 0) return;
  grid.querySelectorAll('.on').forEach(c => c.classList.remove('on'));
  
  const rpmS = DATA.series.find(s => s.name === 'RPM');
  const mapS = DATA.series.find(s => s.name === 'MAP');
  if (!rpmS || !mapS) return;

  const rpm = getInterpolatedValue(rpmS, currentFloatIndex);
  const map = getInterpolatedValue(mapS, currentFloatIndex);
  if (rpm === null || map === null) return;

  // Грубый расчет ячейки (предполагая стандартную сетку MS3)
  const c = Math.min(15, Math.max(0, Math.floor((rpm / 7000) * 16)));
  const r = Math.min(15, Math.max(0, Math.floor((map / 250) * 16)));

  const cell = grid.querySelector(`.tp-cell[data-x="${c}"][data-y="${r}"]`);
  if (cell) {
    cell.classList.add('on');
    $('ms3Readout').innerHTML = `Ячейка: <b>X=${c}, Y=${r}</b> | RPM: ${rpm.toFixed(0)}, MAP: ${map.toFixed(0)}<br>Значение в прошивке: <b>${cell.textContent}</b>`;
  }
}

/* ===== ВОСПРОИЗВЕДЕНИЕ И UI ===== */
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

playBtn.onclick = () => playing ? stopPlaying() : startPlaying();
$('prevBtn').onclick = () => { stopPlaying(); setFloatIndex(currentFloatIndex - 1); };
$('nextBtn').onclick = () => { stopPlaying(); setFloatIndex(currentFloatIndex + 1); };
$('loopBtn').onclick = () => { loopPlayback = !loopPlayback; $('loopBtn').classList.toggle('on', loopPlayback); };
scrubber.oninput = () => { stopPlaying(); setFloatIndex(parseFloat(scrubber.value)); };
searchBox.oninput = () => renderParamsList(searchBox.value);

window.onkeydown = (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  if (e.code === 'Space') { e.preventDefault(); playing ? stopPlaying() : startPlaying(); }
  if (e.key === 'a' || e.key === 'A' || e.key === 'ф' || e.key === 'Ф') { markerA = currentFloatIndex; updateReadouts(); drawChart(); }
  if (e.key === 'b' || e.key === 'B' || e.key === 'и' || e.key === 'И') { markerB = currentFloatIndex; updateReadouts(); drawChart(); }
  if (e.key === 'ArrowLeft') { stopPlaying(); setFloatIndex(currentFloatIndex - (e.shiftKey ? 10 : 1)); }
  if (e.key === 'ArrowRight') { stopPlaying(); setFloatIndex(currentFloatIndex + (e.shiftKey ? 10 : 1)); }
};

$('exportBtn').onclick = () => {
  if (N === 0) return showToast('Нет данных');
  const link = document.createElement('a');
  link.download = `MLVLG_Export_${Date.now()}.png`;
  link.href = canvas.toDataURL('image/png'); link.click();
};

// Табы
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

/* ===== ЗАГРУЗКА ЧЕРЕЗ ELECTRON / БРАУЗЕР ===== */
async function openLogDialog() {
  if (window.electronAPI && window.electronAPI.isElectron) {
    const path = await window.electronAPI.pickFile();
    if (path) {
      const f = await window.electronAPI.readFile(path);
      handleFileLoad(new File([f.buffer], f.name));
    }
  } else $('fileInput').click();
}
$('loadBtn').onclick = openLogDialog;
$('emptyLoadBtn').onclick = openLogDialog;
$('fileInput').onchange = (e) => { if (e.target.files.length > 0) handleFileLoad(e.target.files[0]); };

/* Drag and Drop */
let dragDepth = 0;
const dropOverlay = document.createElement('div');
Object.assign(dropOverlay.style, { position: 'fixed', inset: '0', display: 'none', zIndex: '9999', alignItems: 'center', justifyContent: 'center', background: 'rgba(10,12,16,0.9)', color: '#ffb020', border: '2px dashed #ffb020', fontSize: '20px' });
dropOverlay.textContent = 'ОТПУСТИТЕ ФАЙЛ';
document.body.appendChild(dropOverlay);
window.ondragenter = (e) => { e.preventDefault(); dragDepth++; dropOverlay.style.display = 'flex'; };
window.ondragover = (e) => e.preventDefault();
window.ondragleave = (e) => { e.preventDefault(); if (--dragDepth <= 0) { dragDepth = 0; dropOverlay.style.display = 'none'; } };
window.ondrop = (e) => {
  e.preventDefault(); dragDepth = 0; dropOverlay.style.display = 'none';
  if (e.dataTransfer.files.length > 0) {
    if (e.dataTransfer.files[0].name.endsWith('.msq')) $('msqInput').files = e.dataTransfer.files, $('msqInput').onchange();
    else handleFileLoad(e.dataTransfer.files[0]);
  }
};

/* Зум */
holder.onwheel = (e) => {
  if (N === 0) return; e.preventDefault();
  const rect = holder.getBoundingClientRect();
  const oldZoom = zoomFactor;
  zoomFactor = Math.max(1, Math.min(30, zoomFactor * (e.deltaY > 0 ? 0.85 : 1.15)));
  const mouseX = e.clientX - rect.left;
  const norm = (mouseX - PAD.left - panOffset) / ((rect.width - PAD.left - PAD.right) * oldZoom);
  panOffset = mouseX - PAD.left - norm * (rect.width - PAD.left - PAD.right) * zoomFactor;
  clampPan(rect.width);
  $('zoomIndicator').textContent = zoomFactor.toFixed(1) + '×';
  drawChart();
};
holder.ondblclick = () => { zoomFactor = 1; panOffset = 0; $('zoomIndicator').textContent = '1.0×'; drawChart(); };

window.onresize = () => requestAnimationFrame(drawChart);
renderParamsList('');
