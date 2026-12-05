/* ===== ПРЕДУСТАНОВКИ ДВИГАТЕЛЕЙ ===== */
const ENGINE_PRESETS = {
  custom: { label: '— Свой —', data: {} },
  vaz21126: { label: 'ВАЗ 21126 (Приора 1.6 16V)', data: { displacement:1.6, cylinders:4, aspiration:'na', throttleSize:52, injectorSize:250, fuelPressure:3.0, fuelType:'95', pistonBore:82, compressionRatio:11.0 } },
  '3sgte-celica': { label: 'Toyota 3S-GTE', data: { displacement:2.0, cylinders:4, aspiration:'turbo', throttleSize:60, injectorSize:540, fuelPressure:3.0, fuelType:'98', pistonBore:86, compressionRatio:9.0 } },
  '4g63t': { label: 'Mitsubishi 4G63T', data: { displacement:2.0, cylinders:4, aspiration:'turbo', throttleSize:60, injectorSize:450, fuelPressure:3.0, fuelType:'98', pistonBore:85, compressionRatio:8.5 } },
  ej205: { label: 'Subaru EJ205', data: { displacement:2.0, cylinders:4, aspiration:'turbo', throttleSize:60, injectorSize:440, fuelPressure:3.0, fuelType:'98', pistonBore:92, compressionRatio:8.0 } },
  '2jz-gte': { label: 'Toyota 2JZ-GTE', data: { displacement:3.0, cylinders:6, aspiration:'turbo', throttleSize:65, injectorSize:440, fuelPressure:3.0, fuelType:'98', pistonBore:86, compressionRatio:8.5 } },
  ls3: { label: 'GM LS3 (6.2 V8)', data: { displacement:6.2, cylinders:8, aspiration:'na', throttleSize:90, injectorSize:440, fuelPressure:4.0, fuelType:'95', pistonBore:103.25, compressionRatio:10.7 } }
};

const CONFIG_KEY = 'mlvlg_engine_config';
const DEFAULT_CONFIG = {
  modelKey:'custom', throttleSize:60, camIntakeLift:10.0, camIntakeDuration:260,
  camExhaustLift:10.0, camExhaustDuration:260, injectorSize:630, fuelPressure:3.0, 
  fuelType:'95', ecuModel:'', pistonBore:82, compressionRatio:9.5, 
  displacement:2.0, aspiration:'turbo', cylinders:4, notes:''
};
let ENGINE_CONFIG = (() => {
  try { return Object.assign({}, DEFAULT_CONFIG, JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}')); }
  catch(e) { return Object.assign({}, DEFAULT_CONFIG); }
})();

/* ===== СОСТОЯНИЕ ===== */
let DATA = { time: [], series: [] };
let N = 0;
let seriesByKey = {};
let active = new Set();
let currentFloatIndex = 0;
let hoverIndex = null, playing = false;
let loopPlayback = false;
let playRAF = null, lastFrameTime = null;
let zoomFactor = 1, panOffset = 0;
let injectorSize = ENGINE_CONFIG.injectorSize;
let cylinderCount = ENGINE_CONFIG.cylinders;
let fuelPressure = ENGINE_CONFIG.fuelPressure;
let markerA = null, markerB = null;
let tableXAxis = 'RPM', tableYAxis = 'MAP', tableCellChannelName = 'AFR';
let tableAggMode = 'avg', tableBinsX = 10, tableBinsY = 10;
let tableAgg = null;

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
function buildOptions(list, sel) {
  return list.map(o => {
    const val = typeof o === 'object' ? o[0] : o;
    const lbl = typeof o === 'object' ? o[1] : (o || '—');
    return `<option value="${val}"${val === sel ? ' selected' : ''}>${lbl}</option>`;
  }).join('');
}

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
  if (N === 0) return { kgPerHour: 0, cfm: 0 };
  const dutyS = DATA.series.find(s => s.name === 'Duty Cycle1');
  const afrS = DATA.series.find(s => s.name === 'AFR');
  if (!dutyS || !afrS) return { kgPerHour: 0, cfm: 0 };
  const mapS = DATA.series.find(s => s.name === 'MAP');
  const matS = DATA.series.find(s => s.name === 'MAT');
  const duty = getInterpolatedValue(dutyS, currentFloatIndex);
  const afr = getInterpolatedValue(afrS, currentFloatIndex);
  const mapV = mapS ? getInterpolatedValue(mapS, currentFloatIndex) : 100;
  const matV = matS ? getInterpolatedValue(matS, currentFloatIndex) : 25;
  const map = (mapV === null) ? 100 : mapV;
  const mat = (matV === null) ? 25 : matV;
  if (duty === null || afr === null || !isFinite(duty) || !isFinite(afr)) return { kgPerHour: 0, cfm: 0 };
  const eff = injectorSize * Math.sqrt(fuelPressure / 3.0);
  const totalFuel = eff * cylinderCount * (duty / 100);
  const fuelG = totalFuel * 0.735;
  const airG = fuelG * afr;
  const airKgH = (airG * 60) / 1000;
  const k = mat + 273.15;
  const density = (map * 1000) / (287 * k);
  return { kgPerHour: airKgH, cfm: (airG / density) * 0.0353147 };
}

/* ===== ОТРИСОВКА ===== */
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
  
  keys.forEach(key => {
    const v = getInterpolatedValue(seriesByKey[key], currentFloatIndex);
    if (v !== null) {
      ctx.beginPath(); ctx.fillStyle = seriesByKey[key].color;
      ctx.arc(px, yForVal(v, seriesByKey[key], h), 3.5, 0, Math.PI*2); ctx.fill();
    }
  });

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
    const viewX = normPan * w;
    octx.strokeStyle = 'rgba(255,176,32,0.8)'; octx.lineWidth = 1;
    octx.strokeRect(viewX, 0, viewW, h);
    octx.fillStyle = 'rgba(255,176,32,0.1)'; octx.fillRect(viewX, 0, viewW, h);
  }
}

function setFloatIndex(fIdx) {
  if (N === 0) return;
  currentFloatIndex = Math.max(0, Math.min(N - 1, fIdx));
  scrubber.value = currentFloatIndex;
  curTimeEl.textContent = interpolateTimeAt(currentFloatIndex).toFixed(4) + 's';
  updateReadouts();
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
    hdr.className = 'cat-label'; hdr.textContent = cat === 'Calculated' ? 'Расчётные' : cat;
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
  const hp = calculateHP(), air = calculateAirVolume();
  
  let html = `<div class="readout-card" style="border-left-color:#ff6b6b;"><div class="rc-top"><span class="rc-dot" style="background:#ff6b6b"></span>Оценка мощности</div><div><span class="rc-val" style="color:#ff6b6b" data-calc="hp">${hp.toFixed(0)}</span><span class="rc-unit">л.с.</span></div></div>`;
  html += `<div class="readout-card" style="border-left-color:#4ec9ff;"><div class="rc-top"><span class="rc-dot" style="background:#4ec9ff"></span>Расход воздуха</div><div><span class="rc-val" style="color:#4ec9ff" data-calc="air">${air.kgPerHour.toFixed(1)}</span><span class="rc-unit">кг/ч</span></div></div>`;

  [...active].forEach(key => {
    const s = seriesByKey[key];
    html += `<div class="readout-card" style="border-left-color:${s.color}"><div class="rc-top"><span class="rc-dot" style="background:${s.color}"></span>${s.name}</div><div><span class="rc-val" style="color:${s.color}" data-readout-key="${key}">${fmtVal(getInterpolatedValue(s, currentFloatIndex), decideDigits(s))}</span><span class="rc-unit">${s.unit || ''}</span></div></div>`;
  });
  readoutsListEl.innerHTML = html;
}

function updateReadouts() {
  const hp = calculateHP(), air = calculateAirVolume();
  const hpEl = readoutsListEl.querySelector('[data-calc="hp"]');
  if(hpEl) hpEl.textContent = hp.toFixed(0);
  const airEl = readoutsListEl.querySelector('[data-calc="air"]');
  if(airEl) airEl.textContent = air.kgPerHour.toFixed(1);
  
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
    const dt = Math.abs(interpolateTimeAt(markerB) - interpolateTimeAt(markerA));
    $('deltaVal').textContent = `Δt = ${dt.toFixed(3)}s`;
  } else {
    abPanel.style.opacity = '0';
  }
}

/* ===== ЗАГРУЗКА ===== */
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
    else throw new Error('Неподдерживаемый формат');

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
    ['RPM', 'MAP', 'AFR', 'Duty Cycle1'].forEach(n => { const s = DATA.series.find(x => x.name === n); if (s) active.add(s.key); });
    if (active.size === 0 && DATA.series.length > 0) active.add(DATA.series[0].key);

    totalTimeEl.textContent = (N > 0 ? DATA.time[N-1].toFixed(3) : '0.000') + 's';
    scrubber.max = Math.max(0, N - 1);
    emptyState.style.display = 'none';
    
    renderParamsList('');
    renderReadouts();
    setFloatIndex(0);
    showToast('Загружено: ' + file.name);
    document.title = `MLVLG // ${file.name}`;
  } catch(e) {
    console.error(e);
    alert('Ошибка загрузки файла: ' + e.message);
  }
}

/* ===== ВОСПРОИЗВЕДЕНИЕ ===== */
function stopPlaying() {
  playing = false; playBtn.textContent = '▶';
  if (playRAF) cancelAnimationFrame(playRAF);
  lastFrameTime = null;
}
function startPlaying() {
  if (N === 0) return;
  playing = true; playBtn.textContent = '⏸';
  lastFrameTime = null;
  playRAF = requestAnimationFrame(playTick);
}
function playTick(ts) {
  if (!playing) return;
  if (lastFrameTime === null) lastFrameTime = ts;
  const dt = Math.min(1.0, (ts - lastFrameTime) / 1000);
  lastFrameTime = ts;
  const speed = parseFloat(speedSelect.value) || 1;
  const targetT = interpolateTimeAt(currentFloatIndex) + dt * speed;
  
  if (targetT >= DATA.time[N - 1]) {
    if (loopPlayback) { setFloatIndex(0); playRAF = requestAnimationFrame(playTick); return; }
    setFloatIndex(N - 1); stopPlaying(); return;
  }
  setFloatIndex(findFloatIndexForTime(targetT));
  playRAF = requestAnimationFrame(playTick);
}

/* ===== СОХРАНЕНИЕ СЕССИИ ===== */
function saveSession() {
  localStorage.setItem('mlvlg_session', JSON.stringify({ active: [...active], zoom: zoomFactor, pan: panOffset }));
}

/* ===== ЭКСПОРТ ===== */
$('exportBtn').onclick = () => {
  if (N === 0) return showToast('Нет данных');
  const link = document.createElement('a');
  link.download = `MLVLG_Export_${Date.now()}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
  showToast('График сохранён');
};

/* ===== НАСТРОЙКИ ДВИГАТЕЛЯ (Drawer) ===== */
const emBody = $('emBody'), engineOverlay = $('engineOverlay'), engineModal = $('engineModal');
function openEngineDrawer() {
  emBody.innerHTML = `
    <div class="em-section">
      <div class="em-section-title">Предустановка</div>
      <select id="cfgPreset" style="width:100%;padding:8px;background:var(--void);color:var(--text);border:1px solid var(--border);">
        ${Object.keys(ENGINE_PRESETS).map(k => `<option value="${k}"${k === ENGINE_CONFIG.modelKey ? ' selected' : ''}>${ENGINE_PRESETS[k].label}</option>`).join('')}
      </select>
    </div>
    <div class="em-section">
      <div class="em-section-title">Параметры</div>
      <div class="em-grid">
        <label>Объём, л <input type="number" id="cfgDisplacement" step="0.1" value="${ENGINE_CONFIG.displacement}"></label>
        <label>Цилиндров <input type="number" id="cfgCylinders" value="${ENGINE_CONFIG.cylinders}"></label>
        <label>Форсунки (cc) <input type="number" id="cfgInjectorSize" value="${ENGINE_CONFIG.injectorSize}"></label>
        <label>Давление (бар) <input type="number" id="cfgFuelPressure" step="0.1" value="${ENGINE_CONFIG.fuelPressure}"></label>
      </div>
    </div>
  `;
  $('cfgPreset').onchange = (e) => {
    const p = ENGINE_PRESETS[e.target.value];
    if (p && e.target.value !== 'custom') {
      Object.assign(ENGINE_CONFIG, DEFAULT_CONFIG, p.data, { modelKey: e.target.value });
      injectorSize = ENGINE_CONFIG.injectorSize; cylinderCount = ENGINE_CONFIG.cylinders; fuelPressure = ENGINE_CONFIG.fuelPressure;
      openEngineDrawer(); // Перерисовать
    }
  };
  engineOverlay.classList.add('open'); engineModal.classList.add('open');
}
function closeEngineDrawer() { engineModal.classList.remove('open'); engineOverlay.classList.remove('open'); }

$('configIndicator').onclick = openEngineDrawer;
$('emCloseBtn').onclick = closeEngineDrawer;
engineOverlay.onclick = closeEngineDrawer;
$('emSaveBtn').onclick = () => {
  ENGINE_CONFIG.displacement = parseFloat($('cfgDisplacement').value) || 2.0;
  ENGINE_CONFIG.cylinders = parseInt($('cfgCylinders').value) || 4;
  ENGINE_CONFIG.injectorSize = parseFloat($('cfgInjectorSize').value) || 630;
  ENGINE_CONFIG.fuelPressure = parseFloat($('cfgFuelPressure').value) || 3.0;
  injectorSize = ENGINE_CONFIG.injectorSize; cylinderCount = ENGINE_CONFIG.cylinders; fuelPressure = ENGINE_CONFIG.fuelPressure;
  localStorage.setItem(CONFIG_KEY, JSON.stringify(ENGINE_CONFIG));
  renderReadouts(); closeEngineDrawer(); showToast('Сохранено');
};

/* ===== СОБЫТИЯ UI ===== */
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
  if (e.key === 'Escape') closeEngineDrawer();
  if (e.key === 'ArrowLeft') { stopPlaying(); setFloatIndex(currentFloatIndex - (e.shiftKey ? 10 : 1)); }
  if (e.key === 'ArrowRight') { stopPlaying(); setFloatIndex(currentFloatIndex + (e.shiftKey ? 10 : 1)); }
};

/* ===== ИНТЕГРАЦИЯ С ELECTRON И БРАУЗЕРОМ ===== */
async function openLogDialog() {
  if (window.electronAPI && window.electronAPI.isElectron) {
    const path = await window.electronAPI.pickFile();
    if (path) {
      const f = await window.electronAPI.readFile(path);
      handleFileLoad(new File([f.buffer], f.name));
    }
  } else {
    $('fileInput').click();
  }
}
$('loadBtn').onclick = openLogDialog;
$('emptyLoadBtn').onclick = openLogDialog;

$('fileInput').onchange = (e) => {
  if (e.target.files.length > 0) handleFileLoad(e.target.files[0]);
};

if (window.electronAPI && window.electronAPI.isElectron) {
  window.electronAPI.onOpenFile((payload) => handleFileLoad(new File([payload.buffer], payload.name)));
}

/* Drag and Drop */
let dragDepth = 0;
const dropOverlay = document.createElement('div');
Object.assign(dropOverlay.style, { position: 'fixed', inset: '0', display: 'none', zIndex: '9999', alignItems: 'center', justifyContent: 'center', background: 'rgba(10,12,16,0.9)', color: '#ffb020', border: '2px dashed #ffb020', fontSize: '20px' });
dropOverlay.textContent = 'ОТПУСТИТЕ ФАЙЛ ДЛЯ ЗАГРУЗКИ';
document.body.appendChild(dropOverlay);

window.ondragenter = (e) => { e.preventDefault(); dragDepth++; dropOverlay.style.display = 'flex'; };
window.ondragover = (e) => e.preventDefault();
window.ondragleave = (e) => { e.preventDefault(); if (--dragDepth <= 0) { dragDepth = 0; dropOverlay.style.display = 'none'; } };
window.ondrop = (e) => {
  e.preventDefault(); dragDepth = 0; dropOverlay.style.display = 'none';
  if (e.dataTransfer.files.length > 0) handleFileLoad(e.dataTransfer.files[0]);
};

/* Зум */
holder.onwheel = (e) => {
  if (N === 0) return;
  e.preventDefault();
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

/* Инициализация */
renderParamsList('');
window.onresize = () => requestAnimationFrame(drawChart);
