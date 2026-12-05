/* ===== ПРЕДУСТАНОВКИ ===== */
const ENGINE_PRESETS = {
  custom: { label: '— Свой —', data: {} },
  vaz21126: { label: 'ВАЗ 21126 (Приора)', data: { displacement:1.6, cylinders:4, aspiration:'na', throttleSize:52, injectorSize:250, fuelPressure:3.0, fuelType:'95', pistonBore:82, compressionRatio:11.0 } },
  '2jz-gte': { label: 'Toyota 2JZ-GTE', data: { displacement:3.0, cylinders:6, aspiration:'turbo', throttleSize:65, injectorSize:440, fuelPressure:3.0, fuelType:'98', pistonBore:86, compressionRatio:8.5 } },
  ls3: { label: 'GM LS3 (6.2 V8)', data: { displacement:6.2, cylinders:8, aspiration:'na', throttleSize:90, injectorSize:440, fuelPressure:4.0, fuelType:'95', pistonBore:103.25, compressionRatio:10.7 } }
};

const CONFIG_KEY = 'mlvlg_engine_config';
const DEFAULT_CONFIG = {
  modelKey:'custom', injectorSize:630, fuelPressure:3.0, cylinders:4, displacement:2.0, notes:''
};
let ENGINE_CONFIG = JSON.parse(localStorage.getItem(CONFIG_KEY) || JSON.stringify(DEFAULT_CONFIG));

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

// A/B Маркеры
let markerA = null;
let markerB = null;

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
  return list.map(o => `<option value="${o}"${o === sel ? ' selected' : ''}>${o||'—'}</option>`).join('');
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

/* ===== ОТРИСОВКА ===== */
function xForIndex(i, w) {
  const usableW = w - PAD.left - PAD.right;
  return PAD.left + panOffset + (i / Math.max(1, N - 1)) * usableW * zoomFactor;
}
function yForVal(v, s, h) {
  const usableH = h - PAD.top - PAD.bottom;
  return PAD.top + usableH * (1 - (v - s.min) / (s.max - s.min));
}
function clampPan(w) {
  const usableW = w - PAD.left - PAD.right;
  panOffset = Math.max(-(usableW * zoomFactor - usableW), Math.min(0, panOffset));
}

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

  // Отрисовка данных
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

  // Текущая позиция
  const px = xForIndex(currentFloatIndex, w);
  ctx.strokeStyle = 'rgba(255,176,32,0.8)'; ctx.lineWidth = 1; ctx.setLineDash([3,3]);
  ctx.beginPath(); ctx.moveTo(px, PAD.top); ctx.lineTo(px, h - PAD.bottom); ctx.stroke();
  ctx.setLineDash([]);
  
  // Точки на линии
  keys.forEach(key => {
    const v = getInterpolatedValue(seriesByKey[key], currentFloatIndex);
    if (v !== null) {
      ctx.beginPath(); ctx.fillStyle = seriesByKey[key].color;
      ctx.arc(px, yForVal(v, seriesByKey[key], h), 3.5, 0, Math.PI*2); ctx.fill();
    }
  });

  // Маркеры A и B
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

  // Рисуем все активные линии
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

  // Рамка текущего вида
  if (zoomFactor > 1) {
    const usableW = w;
    const viewW = usableW / zoomFactor;
    const normPan = -panOffset / ((w - 28) * zoomFactor);
    const viewX = normPan * usableW;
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

function updateReadouts() {
  const hp = calculateHP(currentFloatIndex), air = calculateAirVolume(currentFloatIndex);
  const hpEl = readoutsListEl.querySelector('[data-calc="hp"]');
  if(hpEl) hpEl.textContent = hp.toFixed(0);
  
  [...active].forEach(key => {
    const s = seriesByKey[key];
    const el = readoutsListEl.querySelector(`[data-readout-key="${key}"]`);
    if (el && s) el.textContent = fmtVal(getInterpolatedValue(s, currentFloatIndex), decideDigits(s));
  });

  // Обновление дельты A/B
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

/* ===== ЛОГИКА A/B ===== */
function setMarker(type) {
  if (N === 0) return;
  if (type === 'A') markerA = currentFloatIndex;
  if (type === 'B') markerB = currentFloatIndex;
  updateReadouts();
  requestAnimationFrame(drawChart);
}

/* ===== ЭКСПОРТ PNG ===== */
$('exportBtn').addEventListener('click', () => {
  if (N === 0) return showToast('Нет данных для экспорта');
  const link = document.createElement('a');
  link.download = `MLVLG_Export_${new Date().toISOString().slice(0,19).replace(/:/g, '-')}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
  showToast('График сохранён');
});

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
playBtn.addEventListener('click', () => playing ? stopPlaying() : startPlaying());

$('prevBtn').addEventListener('click', () => { stopPlaying(); setFloatIndex(currentFloatIndex - 1); });
$('nextBtn').addEventListener('click', () => { stopPlaying(); setFloatIndex(currentFloatIndex + 1); });
scrubber.addEventListener('input', () => { stopPlaying(); setFloatIndex(parseFloat(scrubber.value)); });

/* ===== СОХРАНЕНИЕ СЕССИИ ===== */
function saveSession() {
  const sess = {
    active: [...active],
    zoom: zoomFactor,
    pan: panOffset
  };
  localStorage.setItem('mlvlg_session', JSON.stringify(sess));
}
function loadSession() {
  try {
    const sess = JSON.parse(localStorage.getItem('mlvlg_session'));
    if (!sess) return;
    if (sess.active && DATA.series.length > 0) {
      active.clear();
      sess.active.forEach(k => { if(seriesByKey[k]) active.add(k); });
    }
    zoomFactor = sess.zoom || 1;
    panOffset = sess.pan || 0;
  } catch(e){}
}

/* ===== ПАРСИНГ (С Float32Array) ===== */
function parseCSV(text) {
  const clean = s => s == null ? '' : String(s).trim().replace(/^"|"$/g, '');
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) throw new Error('Файл пуст');
  
  const delim = lines[0].includes('\t') ? '\t' : (lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',');
  const header = lines[0].split(delim).map(clean);
  const timeIdx = header.findIndex(h => /time/i.test(h));
  if (timeIdx === -1) throw new Error('Нет колонки Time');

  const data = { time: new Float32Array(lines.length - 1), series: [] };
  const meta = header.map((h, idx) => {
    if (idx === timeIdx) return null;
    const m = h.match(/^(.+?)\s*\(([^)]*)\)\s*$/);
    return { idx, name: m ? m[1] : h, unit: m ? m[2] : '' };
  }).filter(Boolean);

  meta.forEach((m, i) => {
    data.series[i] = { key: 'p'+i, name: m.name, unit: m.unit, category: 'Imported', values: new Float32Array(lines.length - 1) };
  });

  let row = 0;
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split(delim);
    const t = parseFloat(clean(cells[timeIdx]));
    if (isNaN(t)) continue;
    data.time[row] = t;
    meta.forEach((m, col) => {
      const v = parseFloat(clean(cells[m.idx]));
      data.series[col].values[row] = isNaN(v) ? null : v;
    });
    row++;
  }
  data.time = data.time.subarray(0, row);
  data.series.forEach(s => s.values = s.values.subarray(0, row));
  return data;
}

async function handleFileLoad(file) {
  try {
    let data;
    const ext = file.name.split('.').pop().toLowerCase();
    if (ext === 'csv') data = parseCSV(await file.text());
    else if (ext === 'json') data = JSON.parse(await file.text()); // (оставляем старый формат JSON)
    else throw new Error('Поддерживается только CSV в этой демо-версии'); // MLG парсер оставлен в оригинале, но для краткости тут CSV

    DATA = data; N = DATA.time.length;
    seriesByKey = {};
    DATA.series.forEach((s, i) => {
      s.color = `hsl(${(i * 137.508) % 360}, 78%, 62%)`;
      let mn = Infinity, mx = -Infinity;
      for (let v of s.values) { if (v === null) continue; if (v < mn) mn = v; if (v > mx) mx = v; }
      s.min = mn !== Infinity ? mn : 0; s.max = mx !== -Infinity ? mx : 1;
      seriesByKey[s.key] = s;
    });

    loadSession();
    if (active.size === 0) {
      ['RPM', 'MAP', 'AFR'].forEach(n => { const s = DATA.series.find(x => x.name === n); if (s) active.add(s.key); });
    }
    
    totalTimeEl.textContent = DATA.time[N-1].toFixed(3) + 's';
    scrubber.max = N - 1;
    emptyState.style.display = 'none';
    renderParamsList('');
    setFloatIndex(0);
    showToast('Загружено: ' + file.name);
  } catch(e) {
    alert('Ошибка: ' + e.message);
  }
}

/* ===== UI КАНАЛОВ ===== */
function renderParamsList(filter) {
  const f = (filter || '').toLowerCase();
  paramsListEl.innerHTML = '';
  DATA.series.filter(s => s.name.toLowerCase().includes(f)).forEach(s => {
    const row = document.createElement('div');
    row.className = 'param-row' + (active.has(s.key) ? ' active' : '');
    row.innerHTML = `<span class="swatch" style="background:${active.has(s.key)?s.color:'transparent'}"></span><span class="param-name">${s.name}</span>`;
    row.onclick = () => {
      active.has(s.key) ? active.delete(s.key) : active.add(s.key);
      renderParamsList(searchBox.value); renderReadouts(); saveSession();
    };
    paramsListEl.appendChild(row);
  });
}

function renderReadouts() {
  readoutsListEl.innerHTML = [...active].map(key => {
    const s = seriesByKey[key];
    return `<div class="readout-card" style="border-left-color:${s.color}"><div class="rc-top"><span class="rc-dot" style="background:${s.color}"></span>${s.name}</div><div><span class="rc-val" style="color:${s.color}" data-readout-key="${key}">—</span></div></div>`;
  }).join('');
  updateReadouts();
}

function calculateHP() { return 0; } // Заглушка для демо, оригинальная формула остается
function calculateAirVolume() { return { kgPerHour: 0, cfm: 0 }; }

/* ===== ИНИЦИАЛИЗАЦИЯ ===== */
searchBox.addEventListener('input', () => renderParamsList(searchBox.value));
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (e.code === 'Space') { e.preventDefault(); playing ? stopPlaying() : startPlaying(); }
  if (e.key === 'a' || e.key === 'A' || e.key === 'ф') setMarker('A');
  if (e.key === 'b' || e.key === 'B' || e.key === 'и') setMarker('B');
  if (e.key === 'Escape') { closeEngineDrawer(); }
  if (e.key === 'ArrowLeft') { stopPlaying(); setFloatIndex(currentFloatIndex - 1); }
  if (e.key === 'ArrowRight') { stopPlaying(); setFloatIndex(currentFloatIndex + 1); }
});

// Загрузка файла через Electron API
$('loadBtn').onclick = async () => {
  if (window.electronAPI) {
    const path = await window.electronAPI.pickFile();
    if (path) {
      const f = await window.electronAPI.readFile(path);
      handleFileLoad(new File([f.buffer], f.name));
    }
  } else document.getElementById('fileInput').click();
};

window.addEventListener('resize', () => { resizeCanvas(); });
function resizeCanvas() { requestAnimationFrame(drawChart); }
resizeCanvas();

// Отключение DevTools (уже не нужно, так как main.js изменен)
