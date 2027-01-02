import { getState, setState, subscribe } from './core/store.mjs';
import { parseFile, parseMsq } from './parsers/client.mjs';
import { decimateIndices } from './charts/decimate.mjs';
import {
  DEFAULT_PAD,
  decimationBuckets, clampPan, zoomAtCursor,
  interpolateValue, findFloatIndexForTimeIn,
} from './charts/viewport.mjs';
import { selectionZoomState } from './charts/selection.mjs';
import { renderChart } from './charts/chart.mjs';
import { renderGauges } from './charts/gauge.mjs';
import { renderLanes } from './charts/lanes.mjs';
import { renderMinimap } from './charts/minimap.mjs';
import {
  loadConfig, saveConfig,
  DEFAULT_THRESHOLDS, DEFAULT_CAMSHAFT, DEFAULT_CAM_PHASE,
} from './core/config.mjs';
import { buildVirtualChannels } from './core/virtual.mjs';
import { detectEvents } from './core/events.mjs';
import {
  findMatchingSeriesByName,
  interpolateTimeAt,
} from './core/compare.mjs';
import {
  buildChannelsCsv,
  buildEventsCsv,
  buildTableCsv,
} from './core/csv-export.mjs';
import {
  loadRecent, addRecent, removeRecent, clearRecent,
} from './core/recent.mjs';
import { loadSession, saveSession, clearSession } from './core/session.mjs';
import { orderKeysFromNames, sortKeysByOrder } from './core/order.mjs';
import { mountParams } from './ui/params.mjs';
import { mountReadouts } from './ui/readouts.mjs';
import { mountTable } from './ui/table.mjs';
import { mountMs3 } from './ui/ms3.mjs';
import { mountPeaks } from './ui/peaks.mjs';
import { mountExport } from './ui/export.mjs';
import { mountCursors } from './ui/cursors.mjs';
import { mountEvents } from './ui/events.mjs';
import { mountMinimap } from './ui/minimap.mjs';
import { mountPresets } from './ui/presets.mjs';

const PAD = DEFAULT_PAD;
const $ = id => document.getElementById(id);

const scrubber = $('scrubber'), curTimeEl = $('curTime'), totalTimeEl = $('totalTime'), playBtn = $('playBtn');
const speedSelect = $('speedSelect'), holder = $('canvasHolder'), canvas = $('chart'), ctx = canvas.getContext('2d');
const emptyState = $('emptyState');
const zoomIndicator = $('zoomIndicator');
const zoomControlsEl = document.querySelector('.zoom-controls');
const viewButtons = document.querySelectorAll('#viewSwitch .view-btn');
const loadCompareBtn = $('loadCompareBtn');
const compareFileInput = $('compareFileInput');
const compareModeBtn = $('compareModeBtn');
const clearCompareBtn = $('clearCompareBtn');
const exportCsvBtn = $('exportCsvBtn');
const exportVirtualBtn = $('exportVirtualBtn');
const exportEventsBtn = $('exportEventsBtn');
const exportTableBtn = $('exportTableBtn');
const recentBtn = $('recentBtn');
const recentPopover = $('recentPopover');
const recentPopoverList = $('recentPopoverList');
const clearRecentBtn = $('clearRecentBtn');
const emptyRecent = $('emptyRecent');
const hotkeysBtn = $('hotkeysBtn');
const hotkeysModal = $('hotkeysModal');
const hkOverlay = $('hkOverlay');
const hkCloseBtn = $('hkCloseBtn');
const tooltipEl = $('tooltip');
const minimapWrap = $('minimapWrap');
const minimapCanvas = $('minimap');
const parseProgressEl = $('parseProgress');
const parseProgressLabel = $('parseProgressLabel');
const parseProgressBar = $('parseProgressBar');
const parseProgressPct = $('parseProgressPct');

const decimateCache = new Map();
let playRAF = null, lastFrameTime = null;
let currentRecentList = loadRecent();
let sessionSaveTimer = null;

let dragState = null;
let selectionBox = null;
let suppressCanvasClick = false;

let parseProgressActive = false;

/* ===== ИНИЦИАЛИЗАЦИЯ ===== */

const initialCfg = loadConfig();
const savedSession = loadSession();
const startCfg = savedSession?.engineConfig || initialCfg;

if (savedSession?.engineConfig) {
  saveConfig(startCfg);
}

setState({
  ENGINE_CONFIG: startCfg,
  injectorSize: startCfg.injectorSize ?? initialCfg.injectorSize,
  fuelPressure: startCfg.fuelPressure ?? initialCfg.fuelPressure,
  fileName: savedSession?.fileName || '',
  filePath: savedSession?.filePath || '',
  viewMode: savedSession?.viewMode || 'gauges',
  zoomFactor: savedSession?.zoomFactor ?? 1,
  panOffset: savedSession?.panOffset ?? 0,
  tableXAxis: savedSession?.tableXAxis ?? 'RPM',
  tableYAxis: savedSession?.tableYAxis ?? 'MAP',
  tableCellChannelName: savedSession?.tableCellChannelName ?? 'AFR',
  tableBinsX: savedSession?.tableBinsX ?? 10,
  tableBinsY: savedSession?.tableBinsY ?? 10,
  ms3TableType: savedSession?.ms3TableType ?? 've',
  loopPlayback: savedSession?.loopPlayback ?? false,
  compareMode: savedSession?.compareMode ?? 'overlay',
  compareFileName: savedSession?.compareFileName || '',
  compareFilePath: savedSession?.compareFilePath || '',
});

function safeMount(name, fn) {
  try { fn(); }
  catch (e) { console.error(`[mount ${name}]`, e); }
}

safeMount('params', mountParams);
safeMount('readouts', mountReadouts);
safeMount('table', mountTable);
safeMount('ms3', mountMs3);
safeMount('peaks', mountPeaks);
safeMount('export', () => mountExport({ showToast }));
safeMount('cursors', mountCursors);
safeMount('events', mountEvents);
safeMount('minimap', mountMinimap);
safeMount('presets', () => mountPresets({ showToast }));

function syncViewButtons(mode) {
  viewButtons.forEach(btn => btn.classList.toggle('active', btn.dataset.mode === mode));
  if (canvas) {
    canvas.style.cursor = mode === 'gauges' ? 'default' : 'crosshair';
  }
  if (mode === 'gauges') {
    dragState = null;
    selectionBox = null;
  }
}
syncViewButtons(getState().viewMode);
viewButtons.forEach(btn => btn.addEventListener('click', () => setState({ viewMode: btn.dataset.mode })));

if ($('loopBtn')) $('loopBtn').classList.toggle('on', getState().loopPlayback);
if ($('ms3TableSelect')) $('ms3TableSelect').value = getState().ms3TableType;
if (zoomIndicator) zoomIndicator.textContent = getState().zoomFactor.toFixed(1) + '×';

function syncCompareUI(state) {
  if (!loadCompareBtn) return;
  if (state.compareEnabled && state.compareFileName) {
    loadCompareBtn.classList.add('on');
    loadCompareBtn.title = `Лог B: ${state.compareFileName} (клик — сменить; Shift+Drop тоже)`;
    if (compareModeBtn) {
      compareModeBtn.style.display = '';
      compareModeBtn.textContent = state.compareMode === 'split' ? 'Разд' : 'Нал';
      compareModeBtn.title = state.compareMode === 'split'
        ? 'Режим сравнения: раздельные поддорожки A/B (клик — наложение)'
        : 'Режим сравнения: наложение A/B (клик — раздельные поддорожки)';
      compareModeBtn.classList.toggle('on', true);
    }
    if (clearCompareBtn) clearCompareBtn.style.display = '';
  } else {
    loadCompareBtn.classList.remove('on');
    loadCompareBtn.title = 'Загрузить лог B для сравнения (или Shift+Drop)';
    if (compareModeBtn) compareModeBtn.style.display = 'none';
    if (clearCompareBtn) clearCompareBtn.style.display = 'none';
  }
}
syncCompareUI(getState());

subscribe((state, changed) => {
  if (changed.includes('viewMode')) syncViewButtons(state.viewMode);
  if (['compareEnabled', 'compareMode', 'compareFileName'].some(k => changed.includes(k))) {
    syncCompareUI(state);
  }
  if (changed.includes('playing')) playBtn.textContent = state.playing ? '⏸' : '▶';
  if (changed.includes('currentFloatIndex')) {
    const N = state.N;
    if (N > 0) {
      scrubber.value = state.currentFloatIndex;
      scrubber.style.setProperty('--scrub-pct', (state.currentFloatIndex / (N - 1) * 100) + '%');
      curTimeEl.textContent = interpolateTimeAt(state.DATA.time, state.N, state.currentFloatIndex).toFixed(4) + 's';
    }
  }
  if ([
    'currentFloatIndex', 'active', 'DATA', 'zoomFactor', 'panOffset',
    'viewMode', 'cursorA', 'cursorB', 'events', 'ENGINE_CONFIG',
    'compareEnabled', 'compareMode', 'DATA_B', 'N_B', 'seriesByKey_B',
    'channelOrder', 'channelOrderPreview',
  ].some(k => changed.includes(k))) {
    requestAnimationFrame(drawChart);
  }
  if (['zoomFactor', 'panOffset', 'viewMode', 'DATA'].some(k => changed.includes(k))) {
    hideTooltip();
  }
});

/* ===== СОХРАНЕНИЕ СЕССИИ ===== */

const SESSION_KEYS = [
  'active', 'zoomFactor', 'panOffset', 'viewMode',
  'cursorA', 'cursorB', 'currentFloatIndex',
  'ENGINE_CONFIG', 'loopPlayback',
  'compareEnabled', 'compareMode', 'compareFileName', 'compareFilePath',
  'fileName', 'filePath',
  'tableXAxis', 'tableYAxis', 'tableCellChannelName',
  'tableBinsX', 'tableBinsY', 'ms3TableType', 'DATA',
  'channelOrder',
];

function scheduleSaveSession() {
  if (sessionSaveTimer) clearTimeout(sessionSaveTimer);
  sessionSaveTimer = setTimeout(() => {
    sessionSaveTimer = null;
    saveSession(getState());
  }, 500);
}

subscribe((_state, changed) => {
  if (SESSION_KEYS.some(k => changed.includes(k))) scheduleSaveSession();
});

window.addEventListener('beforeunload', () => {
  if (sessionSaveTimer) {
    clearTimeout(sessionSaveTimer);
    sessionSaveTimer = null;
  }
  saveSession(getState());
});

/* ===== ХЕЛПЕРЫ ===== */

function showToast(text) {
  const el = $('toast'); if (!el) return;
  el.textContent = text; el.classList.add('show');
  clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 3000);
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

/* ===== ИНДИКАТОР ПАРСИНГА ===== */

function showParseProgress(label) {
  parseProgressActive = true;
  if (parseProgressEl) {
    parseProgressEl.classList.add('show', 'indeterminate');
  }
  if (parseProgressLabel) parseProgressLabel.textContent = label || 'Разбор лога…';
  if (parseProgressBar) parseProgressBar.style.width = '35%';
  if (parseProgressPct) parseProgressPct.textContent = '';
}

function updateParseProgress(pct) {
  if (!parseProgressActive) return;
  const p = Math.max(0, Math.min(1, Number(pct) || 0));
  if (parseProgressEl) parseProgressEl.classList.remove('indeterminate');
  if (parseProgressBar) parseProgressBar.style.width = Math.round(p * 100) + '%';
  if (parseProgressPct) parseProgressPct.textContent = Math.round(p * 100) + '%';
}

function hideParseProgress() {
  parseProgressActive = false;
  if (parseProgressEl) {
    parseProgressEl.classList.remove('show', 'indeterminate');
  }
}

function findFloatIndexForTime(t) {
  const { DATA, N } = getState();
  if (N === 0) return 0;
  return findFloatIndexForTimeIn(DATA.time, N, t);
}

function setFloatIndex(fIdx) {
  const { N } = getState();
  if (N === 0) return;
  setState({ currentFloatIndex: Math.max(0, Math.min(N - 1, fIdx)) });
}

function getDecimatedIndices(cacheKey, s, N, buckets) {
  const cached = decimateCache.get(cacheKey);
  if (cached && cached.buckets === buckets) return cached.indices;
  const indices = decimateIndices(s.values, N, buckets);
  decimateCache.set(cacheKey, { buckets, indices });
  return indices;
}

function maxOfValues(values) {
  let m = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (Number.isFinite(v) && v > m) m = v;
  }
  return m === -Infinity ? null : m;
}

function prepareSeries(data, prefix) {
  const virtual = buildVirtualChannels(data.series, data.time.length);
  if (virtual.length) data.series = data.series.concat(virtual);

  const seriesByKey = {};
  data.series.forEach((s, i) => {
    if (!s.key) s.key = `${prefix}${i}`;
    s.color = `hsl(${(i * 137.508) % 360}, 78%, 62%)`;
    let mn = Infinity, mx = -Infinity;
    for (let v of s.values) {
      if (!Number.isFinite(v)) continue;
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    s.min = mn !== Infinity ? mn : 0;
    s.max = mx !== -Infinity ? mx : 1;
    seriesByKey[s.key] = s;
  });
  return seriesByKey;
}

/* ===== HOVER / CLICK / ВЫДЕЛЕНИЕ НА ГРАФИКЕ ===== */

function getFloatIndexFromMouseX(mouseX) {
  const state = getState();
  const { N, zoomFactor, panOffset } = state;
  if (N === 0) return 0;
  const rect = holder.getBoundingClientRect();
  const w = rect.width;
  const usableW = w - PAD.left - PAD.right;
  if (usableW <= 0) return 0;
  const denom = usableW * zoomFactor;
  const iNorm = ((mouseX - PAD.left - panOffset) / denom) * (N - 1);
  return Math.max(0, Math.min(N - 1, iNorm));
}

function hideTooltip() {
  if (tooltipEl) tooltipEl.style.display = 'none';
}

function updateTooltipAt(clientX, clientY) {
  const state = getState();
  if (!tooltipEl || state.N === 0 || state.viewMode === 'gauges') {
    hideTooltip();
    return;
  }

  const rect = holder.getBoundingClientRect();
  const mouseX = clientX - rect.left;
  const mouseY = clientY - rect.top;

  if (
    mouseX < PAD.left || mouseX > rect.width - PAD.right ||
    mouseY < PAD.top || mouseY > rect.height - PAD.bottom
  ) {
    hideTooltip();
    return;
  }

  const fIdx = getFloatIndexFromMouseX(mouseX);
  const t = interpolateTimeAt(state.DATA.time, state.N, fIdx);

  const order = (state.channelOrderPreview && state.channelOrderPreview.length)
    ? state.channelOrderPreview
    : (state.channelOrder || []);
  const activeKeys = sortKeysByOrder([...state.active], order);

  const rows = [];
  for (const key of activeKeys) {
    const s = state.seriesByKey[key];
    if (!s) continue;

    const v = interpolateValue(s.values, fIdx, state.N);
    const span = s.max - s.min;
    const digits = span < 3 ? 2 : span < 50 ? 1 : 0;

    let bVal = null;
    if (state.compareEnabled && state.DATA_B?.time?.length && state.N_B > 0) {
      const sb = findMatchingSeriesByName(state.seriesByKey_B, s.name);
      if (sb) {
        const fB = findFloatIndexForTimeIn(state.DATA_B.time, state.N_B, t);
        bVal = interpolateValue(sb.values, fB, state.N_B);
      }
    }

    rows.push({
      name: s.name,
      unit: s.unit || '',
      color: s.color,
      value: v,
      valueB: bVal,
      digits,
    });
  }

  const maxRows = 12;
  let html = `<div class="tt-time">t = ${t.toFixed(3)} с</div>`;
  for (let i = 0; i < Math.min(rows.length, maxRows); i++) {
    const r = rows[i];
    const valStr = (r.value === null || !Number.isFinite(r.value))
      ? '—'
      : r.value.toFixed(r.digits);
    const unitStr = r.unit ? ' ' + r.unit : '';

    let cmpHtml = '';
    if (r.valueB !== null) {
      const bStr = Number.isFinite(r.valueB) ? r.valueB.toFixed(r.digits) : '—';
      cmpHtml = `<span class="tt-cmp">B: ${bStr}</span>`;
    }

    html += `<div class="tt-row">
      <span class="tt-dot" style="background:${r.color}"></span>
      <span class="tt-name">${escapeHtml(r.name)}</span>
      <span class="tt-val">${valStr}${escapeHtml(unitStr)}</span>
      ${cmpHtml}
    </div>`;
  }
  if (rows.length > maxRows) {
    html += `<div class="tt-more">+${rows.length - maxRows} каналов…</div>`;
  }

  tooltipEl.innerHTML = html;
  tooltipEl.style.display = 'block';

  const ttW = tooltipEl.offsetWidth;
  const ttH = tooltipEl.offsetHeight;
  let left = mouseX + 14;
  let top = mouseY + 14;
  if (left + ttW > rect.width - 8) left = mouseX - ttW - 14;
  if (top + ttH > rect.height - 8) top = mouseY - ttH - 14;
  if (left < 8) left = 8;
  if (top < 8) top = 8;
  tooltipEl.style.left = left + 'px';
  tooltipEl.style.top = top + 'px';
}

/* ===== НАВИГАЦИЯ ПО СОБЫТИЯМ ===== */

function jumpToEvent(dir) {
  const state = getState();
  if (state.N === 0) return;

  const events = state.events || [];
  if (!events.length) {
    showToast('События не найдены');
    return;
  }

  const cur = state.currentFloatIndex;
  let evIdx;

  if (dir > 0) {
    evIdx = events.findIndex(e => e.index > cur + 0.5);
    if (evIdx === -1) evIdx = 0;
  } else {
    evIdx = -1;
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i].index < cur - 0.5) {
        evIdx = i;
        break;
      }
    }
    if (evIdx === -1) evIdx = events.length - 1;
  }

  const ev = events[evIdx];
  stopPlaying();

  const rect = holder.getBoundingClientRect();
  const w = rect.width;
  const patch = { currentFloatIndex: ev.index };

  if (state.zoomFactor > 1 && state.N > 1 && w > 0) {
    const usableW = w - PAD.left - PAD.right;
    const x = PAD.left + state.panOffset + (ev.index / (state.N - 1)) * usableW * state.zoomFactor;
    if (x < PAD.left + 12 || x > w - PAD.right - 12) {
      const newPan = (w / 2) - PAD.left - (ev.index / (state.N - 1)) * usableW * state.zoomFactor;
      patch.panOffset = clampPan(newPan, w, PAD, state.zoomFactor);
    }
  }

  setState(patch);
  showToast(`Событие ${evIdx + 1}/${events.length}: ${ev.label}`);
}

/* ===== ОТРИСОВКА ===== */

function drawChart() {
  const state = getState();
  const {
    N, active, seriesByKey, currentFloatIndex, zoomFactor, panOffset,
    viewMode = 'gauges', cursorA, cursorB, events = [], ENGINE_CONFIG,
    compareEnabled, compareMode, DATA_B, N_B, seriesByKey_B,
    channelOrder = [], channelOrderPreview = [],
  } = state;

  const rect = holder.getBoundingClientRect();
  const w = rect.width, h = rect.height;
  if (w === 0 || h === 0) return;
  const dpr = window.devicePixelRatio || 1;

  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const buckets = decimationBuckets(w, PAD, zoomFactor);
  const compareCtx = (compareEnabled && N_B > 0 && DATA_B?.time?.length)
    ? { timeA: state.DATA.time, timeB: DATA_B.time, N_B, mode: compareMode }
    : null;

  const effectiveOrder = (channelOrderPreview && channelOrderPreview.length)
    ? channelOrderPreview
    : channelOrder;
  const orderedActive = sortKeysByOrder([...active], effectiveOrder);

  const baseSeries = [];
  for (const key of orderedActive) {
    const s = seriesByKey[key];
    if (!s) continue;
    const item = {
      key, name: s.name, unit: s.unit || '',
      color: s.color, values: s.values, min: s.min, max: s.max,
    };
    if (compareCtx) {
      const sb = findMatchingSeriesByName(seriesByKey_B, s.name);
      if (sb) {
        item.compareSeries = {
          name: sb.name, unit: sb.unit || '', color: sb.color,
          values: sb.values, min: sb.min, max: sb.max,
          indices: getDecimatedIndices('B:' + key + ':' + sb.name, sb, N_B, buckets),
        };
        item.min = Math.min(item.min, sb.min);
        item.max = Math.max(item.max, sb.max);
      }
    }
    baseSeries.push(item);
  }

  if (viewMode === 'gauges') {
    if (zoomControlsEl) zoomControlsEl.style.display = 'none';
    if (minimapWrap) minimapWrap.classList.remove('visible');
    if (N > 0) {
      const tCur = interpolateTimeAt(state.DATA.time, N, currentFloatIndex);
      const gaugeSeries = baseSeries.map(item => {
        if (!item.compareSeries || !compareCtx) return item;
        const fB = findFloatIndexForTimeIn(DATA_B.time, N_B, tCur);
        const bVal = interpolateValue(item.compareSeries.values, fB, N_B);
        return { ...item, compareValue: bVal };
      });
      renderGauges(ctx, {
        w, h, N, currentFloatIndex,
        series: gaugeSeries,
        thresholds: ENGINE_CONFIG?.thresholds || DEFAULT_THRESHOLDS,
      });
    }
    return;
  }

  if (zoomControlsEl) zoomControlsEl.style.display = '';
  if (minimapWrap) minimapWrap.classList.add('visible');

  const clampedPan = clampPan(panOffset, w, PAD, zoomFactor);

  const seriesForRender = baseSeries.map(s => ({
    ...s,
    indices: getDecimatedIndices(s.key, s, N, buckets),
  }));

  if (viewMode === 'lanes') {
    renderLanes(ctx, {
      w, h, pad: PAD, N, currentFloatIndex, panOffset: clampedPan, zoomFactor,
      series: seriesForRender, cursorA, cursorB, events,
      compare: compareCtx,
      time: state.DATA.time,
      thresholds: ENGINE_CONFIG?.thresholds || DEFAULT_THRESHOLDS,
    });
  } else {
    renderChart(ctx, {
      w, h, pad: PAD, N, currentFloatIndex, panOffset: clampedPan, zoomFactor,
      series: seriesForRender, cursorA, cursorB, events,
      compare: compareCtx,
      time: state.DATA.time,
    });
  }

  if (selectionBox && viewMode !== 'gauges') {
    const x1 = Math.max(PAD.left, Math.min(w - PAD.right, selectionBox.x1));
    const x2 = Math.max(PAD.left, Math.min(w - PAD.right, selectionBox.x2));
    const left = Math.min(x1, x2);
    const width = Math.abs(x2 - x1);
    if (width > 0.5) {
      ctx.fillStyle = 'rgba(255, 176, 32, 0.14)';
      ctx.fillRect(left, PAD.top, width, h - PAD.top - PAD.bottom);
      ctx.strokeStyle = 'rgba(255, 176, 32, 0.85)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(
        Math.round(left) + 0.5,
        PAD.top + 0.5,
        Math.max(1, width - 1),
        h - PAD.top - PAD.bottom - 1
      );
      ctx.setLineDash([]);
    }
  }

  if (minimapCanvas) {
    renderMinimap(minimapCanvas, state, { mainW: w, pad: PAD });
  }
}

/* ===== НЕДАВНИЕ ФАЙЛЫ ===== */

function formatRecentTime(ts) {
  try {
    const d = new Date(ts);
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    if (d.toDateString() === now.toDateString()) return time;
    return `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${time}`;
  } catch {
    return '';
  }
}

function buildRecentListHtml(list, limit) {
  if (!list || list.length === 0) {
    return '<div class="recent-empty">Нет недавних файлов</div>';
  }
  return list.slice(0, limit).map((item, idx) => `
    <button class="recent-item" data-idx="${idx}" title="${escapeHtml(item.path)}">
      <span class="recent-name">${escapeHtml(item.name)}</span>
      <span class="recent-path">${escapeHtml(item.path)}</span>
      <span class="recent-time">${formatRecentTime(item.time)}</span>
    </button>
  `).join('');
}

function refreshRecentUI(list = currentRecentList) {
  currentRecentList = Array.isArray(list) ? list : [];
  if (recentPopoverList) {
    recentPopoverList.innerHTML = buildRecentListHtml(currentRecentList, 10);
  }
  if (emptyRecent) {
    if (currentRecentList.length === 0) {
      emptyRecent.innerHTML = '';
    } else {
      emptyRecent.innerHTML =
        '<div class="empty-recent-title">Недавние логи</div>' +
        buildRecentListHtml(currentRecentList, 4);
    }
  }
}

function closeRecentPopover() {
  if (recentPopover) recentPopover.classList.remove('open');
}

function positionRecentPopover() {
  if (!recentPopover || !recentBtn) return;
  const r = recentBtn.getBoundingClientRect();
  const w = 340;
  let left = r.left;
  if (left + w > window.innerWidth - 8) left = window.innerWidth - w - 8;
  if (left < 8) left = 8;
  recentPopover.style.left = left + 'px';
  recentPopover.style.top = (r.bottom + 6) + 'px';
}

async function openRecentItem(item) {
  closeRecentPopover();
  if (!item || !item.path) return;
  if (!window.electronAPI?.isElectron) {
    showToast('Открытие по пути доступно только в приложении');
    return;
  }
  try {
    const f = await window.electronAPI.readFile(item.path);
    if (!f || f.error) {
      const list = removeRecent(item.path);
      refreshRecentUI(list);
      showToast('Не удалось открыть: ' + (f?.error || item.path));
      return;
    }
    await handleFileLoad(new File([f.buffer], f.name || item.name), item.path);
  } catch (e) {
    showToast('Ошибка открытия: ' + e.message);
  }
}

function bindRecentContainer(el) {
  if (!el) return;
  el.addEventListener('click', (e) => {
    const btn = e.target.closest('.recent-item');
    if (!btn) return;
    const idx = Number(btn.dataset.idx);
    const item = currentRecentList[idx];
    if (item) openRecentItem(item);
  });
}

bindRecentContainer(recentPopoverList);
bindRecentContainer(emptyRecent);

if (recentBtn) {
  recentBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!recentPopover) return;
    if (recentPopover.classList.contains('open')) {
      closeRecentPopover();
    } else {
      currentRecentList = loadRecent();
      refreshRecentUI();
      positionRecentPopover();
      recentPopover.classList.add('open');
    }
  });
}

if (clearRecentBtn) {
  clearRecentBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    currentRecentList = clearRecent();
    refreshRecentUI();
    showToast('Список недавних очищен');
  });
}

document.addEventListener('click', (e) => {
  if (!recentPopover || !recentPopover.classList.contains('open')) return;
  if (recentPopover.contains(e.target) || (recentBtn && recentBtn.contains(e.target))) return;
  closeRecentPopover();
});

refreshRecentUI();

/* ===== ГОРЯЧИЕ КЛАВИШИ: ОКНО ===== */

function openHotkeysModal() {
  hotkeysModal?.classList.add('open');
  hkOverlay?.classList.add('open');
}

function closeHotkeysModal() {
  hotkeysModal?.classList.remove('open');
  hkOverlay?.classList.remove('open');
}

function toggleHotkeysModal() {
  if (hotkeysModal?.classList.contains('open')) closeHotkeysModal();
  else openHotkeysModal();
}

function closeAllModals() {
  closeHotkeysModal();
  closeRecentPopover();
  $('engineOverlay')?.classList.remove('open');
  $('engineModal')?.classList.remove('open');
  $('presetModalOverlay')?.classList.remove('open');
  $('presetModal')?.classList.remove('open');
  $('aiModal')?.classList.remove('open');
}

if (hotkeysBtn) hotkeysBtn.addEventListener('click', openHotkeysModal);
if (hkCloseBtn) hkCloseBtn.addEventListener('click', closeHotkeysModal);
if (hkOverlay) hkOverlay.addEventListener('click', closeHotkeysModal);

/* ===== ЗАГРУЗКА ЛОГА ===== */

async function handleFileLoad(file, sourcePath = '', opts = {}) {
  if (!file) return;
  hideTooltip();
  dragState = null;
  selectionBox = null;

  const restoreSession = opts.restoreSession || null;

  showParseProgress('Чтение лога: ' + (file.name || ''));

  try {
    const data = await parseFile(file, { onProgress: updateParseProgress });
    hideParseProgress();

    if (data.warnings && data.warnings.length) {
      data.warnings.forEach(w => console.warn('[parser]', w));
      showToast(data.warnings[0]);
    }

    if (!data.time || data.time.length === 0) throw new Error('Файл не содержит данных');

    const seriesByKey = prepareSeries(data, 'p');

    let channelOrderKeys = data.series.map(s => s.key);
    if (restoreSession && Array.isArray(restoreSession.channelOrder) && restoreSession.channelOrder.length) {
      channelOrderKeys = orderKeysFromNames(data.series, restoreSession.channelOrder);
    }

    const active = new Set();
    if (restoreSession && Array.isArray(restoreSession.activeChannels)) {
      const wanted = new Set(restoreSession.activeChannels);
      data.series.forEach(s => {
        if (wanted.has(s.name)) active.add(s.key);
      });
    } else {
      ['RPM', 'MAP', 'AFR'].forEach(n => {
        const s = data.series.find(x => x.name === n);
        if (s) active.add(s.key);
      });
      if (active.size === 0) {
        for (let i = 0; i < Math.min(3, data.series.length); i++) active.add(data.series[i].key);
      }
    }

    decimateCache.clear();
    const thresholds = getState().ENGINE_CONFIG?.thresholds || DEFAULT_THRESHOLDS;
    const events = detectEvents(data.series, data.time, thresholds);

    let currentFloatIndex = 0;
    let cursorA = null;
    let cursorB = null;

    if (restoreSession) {
      const nData = data.time.length;
      if (Number.isFinite(restoreSession.currentTime)) {
        currentFloatIndex = findFloatIndexForTimeIn(data.time, nData, restoreSession.currentTime);
      }
      if (Number.isFinite(restoreSession.cursorATime)) {
        cursorA = findFloatIndexForTimeIn(data.time, nData, restoreSession.cursorATime);
      }
      if (Number.isFinite(restoreSession.cursorBTime)) {
        cursorB = findFloatIndexForTimeIn(data.time, nData, restoreSession.cursorBTime);
      }
    }

    totalTimeEl.textContent = (data.time.length > 0 ? data.time[data.time.length - 1].toFixed(3) : '0.000') + 's';
    scrubber.max = Math.max(0, data.time.length - 1);
    emptyState.style.display = 'none';

    setState({
      fileName: file.name,
      filePath: sourcePath || '',
      DATA: data,
      N: data.time.length,
      seriesByKey,
      channelOrder: channelOrderKeys,
      channelOrderPreview: [],
      active,
      currentFloatIndex,
      cursorA,
      cursorB,
      events,
    });

    if (sourcePath && window.electronAPI?.isElectron) {
      const list = addRecent(sourcePath, file.name);
      refreshRecentUI(list);
    }

    if (restoreSession && restoreSession.compareEnabled && restoreSession.compareFilePath && window.electronAPI?.isElectron) {
      try {
        const cf = await window.electronAPI.readFile(restoreSession.compareFilePath);
        if (cf && cf.buffer && !cf.error) {
          await handleCompareFileLoad(
            new File([cf.buffer], cf.name || restoreSession.compareFileName || 'compare.log'),
            restoreSession.compareFilePath
          );
        }
      } catch (e) {
        console.warn('[session] compare restore failed', e);
      }
    }

    showToast('Загружено: ' + file.name);
  } catch (e) {
    hideParseProgress();
    console.error(e);
    alert('Ошибка: ' + e.message);
  }
}

async function handleCompareFileLoad(file, sourcePath = '') {
  if (!file) return;
  showParseProgress('Лог B: ' + (file.name || ''));
  try {
    const dataB = await parseFile(file, { onProgress: updateParseProgress });
    hideParseProgress();

    if (!dataB.time || dataB.time.length === 0) throw new Error('Файл B не содержит данных');

    const seriesByKey_B = prepareSeries(dataB, 'b');
    decimateCache.clear();

    setState({
      DATA_B: dataB,
      N_B: dataB.time.length,
      seriesByKey_B,
      compareFileName: file.name,
      compareFilePath: sourcePath || '',
      compareEnabled: true,
    });
    showToast('Лог B загружен: ' + file.name);
  } catch (e) {
    hideParseProgress();
    console.error(e);
    alert('Ошибка загрузки лога B: ' + e.message);
  }
}

function clearCompare() {
  decimateCache.clear();
  setState({
    compareEnabled: false,
    compareMode: 'overlay',
    compareFileName: '',
    compareFilePath: '',
    DATA_B: { time: [], series: [] },
    N_B: 0,
    seriesByKey_B: {},
  });
  showToast('Сравнение выключено');
}

async function openCompareDialog() {
  if (window.electronAPI && window.electronAPI.isElectron) {
    try {
      const filePath = await window.electronAPI.pickFile();
      if (!filePath) return;
      const f = await window.electronAPI.readFile(filePath);
      if (f && f.error) { alert('Ошибка чтения: ' + f.error); return; }
      if (f && f.buffer) handleCompareFileLoad(new File([f.buffer], f.name), filePath);
    } catch (e) { alert('Ошибка диалога: ' + e.message); }
  } else if (compareFileInput) {
    compareFileInput.click();
  }
}

if (loadCompareBtn) loadCompareBtn.onclick = openCompareDialog;
if (compareFileInput) compareFileInput.onchange = (e) => {
  if (e.target.files.length > 0) handleCompareFileLoad(e.target.files[0]);
  e.target.value = '';
};
if (compareModeBtn) compareModeBtn.onclick = () => {
  const next = getState().compareMode === 'split' ? 'overlay' : 'split';
  setState({ compareMode: next });
};
if (clearCompareBtn) clearCompareBtn.onclick = clearCompare;

async function loadMsqFromText(text) {
  try {
    const ms3Data = await parseMsq(text);
    setState({ MS3_DATA: ms3Data });
    showToast('Прошивка MS3 загружена!');
  } catch (err) {
    alert('Ошибка MSQ: ' + err.message);
  }
}

$('loadMsqBtn').onclick = () => $('msqInput').click();
$('msqInput').onchange = async (e) => {
  if (!e.target.files.length) return;
  await loadMsqFromText(await e.target.files[0].text());
};
$('ms3TableSelect').onchange = (e) => setState({ ms3TableType: e.target.value });

$('aiBtn').onclick = () => {
  const state = getState();
  if (state.N === 0) return showToast('Сначала загрузите лог!');
  const { DATA, ENGINE_CONFIG, injectorSize, fuelPressure, N } = state;
  const rpmS = DATA.series.find(s => s.name === 'RPM');
  const mapS = DATA.series.find(s => s.name === 'MAP');
  const maxRpm = rpmS ? (maxOfValues(rpmS.values) ?? 0) : 0;
  const maxMap = mapS ? (maxOfValues(mapS.values) ?? 0) : 0;

  const cam = { ...DEFAULT_CAMSHAFT, ...(ENGINE_CONFIG?.camshaft || {}) };
  const cp = { ...DEFAULT_CAM_PHASE, ...(ENGINE_CONFIG?.camPhase || {}) };

  const prompt = `Ты — профессиональный инженер-калибровщик ЭБУ. Проанализируй данные лога и настройки двигателя. Найди потенциальные проблемы.

### КОНФИГУРАЦИЯ ДВИГАТЕЛЯ:
- Объём: ${ENGINE_CONFIG.displacement}L
- Цилиндры: ${ENGINE_CONFIG.cylinders}
- Форсунки: ${injectorSize} cc/min
- Давление топлива: ${fuelPressure} бар
- Дроссель: ${ENGINE_CONFIG.throttleSize ?? '?'} мм
- Распредвалы: впуск подъём ${cam.intakeLift} мм, фаза ${cam.intakePhase}°, длит. ${cam.intakeDuration}°; выпуск подъём ${cam.exhaustLift} мм, фаза ${cam.exhaustPhase}°, длит. ${cam.exhaustDuration}°; LSA ${cam.lsa}°
- Фаза распредвалов: режим ${cp.mode}, впуск ${cp.intakeBase}°→${cp.intakeMax}°, выпуск ${cp.exhaustBase}°→${cp.exhaustMax}°, VVT ${cp.rpmStart}–${cp.rpmFull} RPM, порог MAP ${cp.loadThreshold} кПа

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

function stopPlaying() {
  setState({ playing: false });
  playBtn.textContent = '▶';
  if (playRAF) cancelAnimationFrame(playRAF);
  lastFrameTime = null;
}

function startPlaying() {
  if (getState().N === 0) return;
  setState({ playing: true });
  playBtn.textContent = '⏸';
  lastFrameTime = null;
  playRAF = requestAnimationFrame(playTick);
}

function playTick(ts) {
  const state = getState();
  if (!state.playing) return;
  if (lastFrameTime === null) lastFrameTime = ts;
  const dt = Math.min(1.0, (ts - lastFrameTime) / 1000); lastFrameTime = ts;
  const speed = parseFloat(speedSelect.value) || 1;
  const targetT = interpolateTimeAt(state.DATA.time, state.N, state.currentFloatIndex) + dt * speed;
  if (targetT >= state.DATA.time[state.N - 1]) {
    if (state.loopPlayback) { setFloatIndex(0); playRAF = requestAnimationFrame(playTick); return; }
    setFloatIndex(state.N - 1); stopPlaying(); return;
  }
  setFloatIndex(findFloatIndexForTime(targetT));
  playRAF = requestAnimationFrame(playTick);
}

playBtn.onclick = () => {
  const state = getState();
  if (state.playing) stopPlaying();
  else { if (state.currentFloatIndex >= state.N - 1) setFloatIndex(0); startPlaying(); }
};
$('prevBtn').onclick = () => { stopPlaying(); setFloatIndex(getState().currentFloatIndex - 1); };
$('nextBtn').onclick = () => { stopPlaying(); setFloatIndex(getState().currentFloatIndex + 1); };
$('loopBtn').onclick = () => {
  const next = !getState().loopPlayback;
  setState({ loopPlayback: next });
  $('loopBtn').classList.toggle('on', next);
};
scrubber.oninput = () => { stopPlaying(); setFloatIndex(parseFloat(scrubber.value)); };

/* ===== КЛАВИАТУРА ===== */

window.addEventListener('keydown', (e) => {
  const tag = e.target.tagName;
  const isFormEl = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || e.target.isContentEditable;
  const mod = e.ctrlKey || e.metaKey;

  if (e.key === 'Escape') {
    closeAllModals();
    return;
  }
  if (e.key === 'F1') {
    e.preventDefault();
    toggleHotkeysModal();
    return;
  }

  if (mod) {
    if (e.code === 'KeyO') {
      e.preventDefault();
      if (e.shiftKey) openCompareDialog();
      else openLogDialog();
      return;
    }
    if (e.code === 'KeyS') {
      e.preventDefault();
      $('exportBtn')?.click();
      return;
    }
    if (e.code === 'KeyE') {
      e.preventDefault();
      exportCsvBtn?.click();
      return;
    }
    return;
  }

  if (isFormEl) return;
  if (e.altKey) return;

  if (e.code === 'KeyA') { setState({ cursorA: getState().currentFloatIndex }); showToast('Курсор A установлен'); return; }
  if (e.code === 'KeyB') { setState({ cursorB: getState().currentFloatIndex }); showToast('Курсор B установлен'); return; }
  if (e.code === 'KeyC') { setState({ cursorA: null, cursorB: null }); showToast('Курсоры A/B сброшены'); return; }
  if (e.code === 'KeyG') {
    if (getState().compareEnabled) {
      const next = getState().compareMode === 'split' ? 'overlay' : 'split';
      setState({ compareMode: next });
      showToast(next === 'split' ? 'Сравнение: раздельно' : 'Сравнение: наложение');
    }
    return;
  }
  if (e.code === 'KeyM') { openEngineDrawer(); return; }
  if (e.code === 'Digit1') { setState({ viewMode: 'gauges' }); return; }
  if (e.code === 'Digit2') { setState({ viewMode: 'lanes' }); return; }
  if (e.code === 'Home') { e.preventDefault(); stopPlaying(); setFloatIndex(0); return; }
  if (e.code === 'End') { e.preventDefault(); stopPlaying(); setFloatIndex(getState().N - 1); return; }

  if (e.code === 'BracketRight' || (e.code === 'KeyE' && !e.shiftKey)) {
    e.preventDefault();
    jumpToEvent(1);
    return;
  }
  if (e.code === 'BracketLeft' || (e.code === 'KeyE' && e.shiftKey)) {
    e.preventDefault();
    jumpToEvent(-1);
    return;
  }

  const state = getState();
  if (state.viewMode !== 'gauges') {
    if (e.code === 'Equal' || e.code === 'NumpadAdd') { e.preventDefault(); $('zoomInBtn')?.click(); return; }
    if (e.code === 'Minus' || e.code === 'NumpadSubtract') { e.preventDefault(); $('zoomOutBtn')?.click(); return; }
    if (e.code === 'Digit0' || e.code === 'Numpad0') { e.preventDefault(); $('zoomResetBtn')?.click(); return; }
  }

  if (e.code === 'Space') { e.preventDefault(); playBtn.click(); return; }
  if (e.code === 'ArrowLeft') { stopPlaying(); setFloatIndex(getState().currentFloatIndex - (e.shiftKey ? 10 : 1)); return; }
  if (e.code === 'ArrowRight') { stopPlaying(); setFloatIndex(getState().currentFloatIndex + (e.shiftKey ? 10 : 1)); return; }

  if (e.key === '?' || (e.code === 'Slash' && e.shiftKey)) { toggleHotkeysModal(); return; }
});

/* ===== ТАБЫ ПРАВОЙ ПАНЕЛИ ===== */

document.querySelectorAll('.ro-tab').forEach(tab => {
  tab.onclick = () => {
    document.querySelectorAll('.ro-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.ro-pane').forEach(p => p.classList.remove('active'));
    tab.classList.add('active');
    document.querySelector(`.ro-pane[data-pane="${tab.dataset.tab}"]`).classList.add('active');
  };
});

/* ===== ДИАЛОГИ ===== */

async function openLogDialog() {
  if (window.electronAPI && window.electronAPI.isElectron) {
    try {
      const filePath = await window.electronAPI.pickFile();
      if (!filePath) return;
      const f = await window.electronAPI.readFile(filePath);
      if (f && f.error) { alert('Ошибка чтения: ' + f.error); return; }
      if (f && f.buffer) handleFileLoad(new File([f.buffer], f.name), filePath);
    } catch (e) { alert('Ошибка диалога: ' + e.message); }
  } else $('fileInput').click();
}
$('loadBtn').onclick = openLogDialog;
$('emptyLoadBtn').onclick = openLogDialog;
$('fileInput').onchange = (e) => { if (e.target.files.length > 0) handleFileLoad(e.target.files[0]); };

window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  if (!f) return;
  if (f.name.endsWith('.msq')) f.text().then(loadMsqFromText);
  else if (e.shiftKey) {
    const path = window.electronAPI?.getPathForFile ? window.electronAPI.getPathForFile(f) : '';
    handleCompareFileLoad(f, path);
  } else {
    const path = window.electronAPI?.getPathForFile ? window.electronAPI.getPathForFile(f) : '';
    handleFileLoad(f, path);
  }
});

/* ===== СОБЫТИЯ МЫШИ / POINTER НА ГРАФИКЕ ===== */

holder.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  const state = getState();
  if (state.N === 0 || state.viewMode === 'gauges') return;
  if (e.target instanceof Element && e.target.closest('#deltaPanel')) return;

  const rect = holder.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  if (x < PAD.left || x > rect.width - PAD.right) return;
  if (y < PAD.top || y > rect.height - PAD.bottom) return;

  dragState = {
    pointerId: e.pointerId,
    startX: x,
    lastX: x,
    moved: false,
  };
  selectionBox = null;
  try { holder.setPointerCapture(e.pointerId); } catch {}
});

holder.addEventListener('pointermove', (e) => {
  const state = getState();
  if (state.N === 0 || state.viewMode === 'gauges') {
    hideTooltip();
    return;
  }
  if (e.target instanceof Element && e.target.closest('#deltaPanel')) {
    hideTooltip();
    return;
  }

  const rect = holder.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;

  if (dragState && dragState.pointerId === e.pointerId) {
    dragState.lastX = x;
    const dx = Math.abs(x - dragState.startX);
    const dy = Math.abs(y - dragState.startY);
    if (!dragState.moved && dx > 6 && dx > dy) {
      dragState.moved = true;
    }
    if (dragState.moved) {
      hideTooltip();
      selectionBox = { x1: dragState.startX, x2: x };
      requestAnimationFrame(drawChart);
      return;
    }
  }

  updateTooltipAt(e.clientX, e.clientY);
});

const finishPointerDrag = (e) => {
  if (!dragState) return;
  if (e && e.pointerId !== dragState.pointerId) return;

  const ds = dragState;
  dragState = null;
  try {
    if (e) holder.releasePointerCapture(e.pointerId);
  } catch {}

  const state = getState();
  const rect = holder.getBoundingClientRect();
  const w = rect.width;

  if (ds.moved && selectionBox) {
    selectionBox = null;
    if (state.N > 0 && state.viewMode !== 'gauges') {
      const res = selectionZoomState(ds.startX, ds.lastX, w, PAD, state.N, state.panOffset, state.zoomFactor);
      if (res) {
        suppressCanvasClick = true;
        setTimeout(() => { suppressCanvasClick = false; }, 250);
        setState({ zoomFactor: res.zoomFactor, panOffset: res.panOffset });
        if (zoomIndicator) zoomIndicator.textContent = res.zoomFactor.toFixed(1) + '×';
      }
    }
    requestAnimationFrame(drawChart);
  } else {
    selectionBox = null;
    requestAnimationFrame(drawChart);
  }
};

holder.addEventListener('pointerup', finishPointerDrag);
holder.addEventListener('pointercancel', finishPointerDrag);

holder.addEventListener('pointerleave', () => {
  if (!dragState) hideTooltip();
});

holder.addEventListener('click', (e) => {
  if (suppressCanvasClick) return;
  const state = getState();
  if (state.N === 0 || state.viewMode === 'gauges') return;
  if (e.target instanceof Element && e.target.closest('#deltaPanel')) return;

  const rect = holder.getBoundingClientRect();
  const mouseX = e.clientX - rect.left;
  const mouseY = e.clientY - rect.top;
  if (mouseX < PAD.left || mouseX > rect.width - PAD.right) return;
  if (mouseY < PAD.top || mouseY > rect.height - PAD.bottom) return;

  const fIdx = getFloatIndexFromMouseX(mouseX);
  stopPlaying();
  setFloatIndex(fIdx);
});

holder.addEventListener('wheel', (e) => {
  const state = getState();
  if (state.N === 0 || state.viewMode === 'gauges') return;
  e.preventDefault();
  hideTooltip();
  selectionBox = null;
  const rect = holder.getBoundingClientRect();
  const mouseX = e.clientX - rect.left;
  const result = zoomAtCursor(state.zoomFactor, state.panOffset, mouseX, rect.width, PAD, e.deltaY);
  setState({ zoomFactor: result.zoomFactor, panOffset: result.panOffset });
  zoomIndicator.textContent = result.zoomFactor.toFixed(1) + '×';
}, { passive: false });

holder.ondblclick = () => {
  if (getState().viewMode === 'gauges') return;
  hideTooltip();
  selectionBox = null;
  setState({ zoomFactor: 1, panOffset: 0 });
  zoomIndicator.textContent = '1.0×';
};

$('zoomInBtn').onclick = () => {
  hideTooltip();
  selectionBox = null;
  const state = getState();
  const z = Math.min(50, state.zoomFactor * 1.4);
  const rect = holder.getBoundingClientRect();
  const newPan = clampPan(state.panOffset, rect.width, PAD, z);
  setState({ zoomFactor: z, panOffset: newPan });
  zoomIndicator.textContent = z.toFixed(1) + '×';
};
$('zoomOutBtn').onclick = () => {
  hideTooltip();
  selectionBox = null;
  const state = getState();
  const z = Math.max(0.1, state.zoomFactor / 1.4);
  const rect = holder.getBoundingClientRect();
  const newPan = z <= 1 ? 0 : clampPan(state.panOffset, rect.width, PAD, z);
  setState({ zoomFactor: z, panOffset: newPan });
  zoomIndicator.textContent = z.toFixed(1) + '×';
};
$('zoomResetBtn').onclick = () => {
  hideTooltip();
  selectionBox = null;
  setState({ zoomFactor: 1, panOffset: 0 });
  zoomIndicator.textContent = '1.0×';
};

/* ===== МЕНЮ НАСТРОЕК ===== */

function openEngineDrawer() {
  const { ENGINE_CONFIG, injectorSize, fuelPressure } = getState();
  const th = { ...DEFAULT_THRESHOLDS, ...(ENGINE_CONFIG?.thresholds || {}) };
  const cam = { ...DEFAULT_CAMSHAFT, ...(ENGINE_CONFIG?.camshaft || {}) };
  const cp = { ...DEFAULT_CAM_PHASE, ...(ENGINE_CONFIG?.camPhase || {}) };

  const emBody = $('emBody');
  emBody.innerHTML = `
    <div class="em-tabs">
      <button class="em-tab active" data-tab="engine">Двигатель</button>
      <button class="em-tab" data-tab="thresholds">Пороги</button>
      <button class="em-tab" data-tab="camshaft">Распредвалы</button>
      <button class="em-tab" data-tab="camphase">Фаза</button>
      <button class="em-tab" data-tab="session">Сессия</button>
    </div>

    <div class="em-tab-pane active" data-pane="engine">
      <div class="em-section">
        <div class="em-section-title">Настройки двигателя</div>
        <div class="em-grid">
          <label>Объём, л <input type="number" id="cfgDisp" step="0.1" value="${ENGINE_CONFIG.displacement}"></label>
          <label>Цилиндров <input type="number" id="cfgCyl" value="${ENGINE_CONFIG.cylinders}"></label>
          <label>Форсунки (cc) <input type="number" id="cfgInj" value="${injectorSize}"></label>
          <label>Давление (бар) <input type="number" id="cfgPress" step="0.1" value="${fuelPressure}"></label>
          <label>Дроссель, мм <input type="number" id="cfgThrottle" step="1" value="${ENGINE_CONFIG.throttleSize ?? 60}"></label>
        </div>
      </div>
    </div>

    <div class="em-tab-pane" data-pane="thresholds">
      <div class="em-section">
        <div class="em-section-title">Пороги событий и зон</div>
        <div class="em-grid">
          <label>Отсечка, RPM <input type="number" id="thRpm" value="${th.rpmRedline}"></label>
          <label>ОЖ предупр., °C <input type="number" id="thCoolW" value="${th.coolantWarn}"></label>
          <label>ОЖ опасн., °C <input type="number" id="thCoolD" value="${th.coolantDanger}"></label>
          <label>Наддув старт, кПа <input type="number" id="thBoostStart" value="${th.boostStart}"></label>
          <label>Передув предупр., кПа <input type="number" id="thBoostW" value="${th.boostOverWarn}"></label>
          <label>Передув опасн., кПа <input type="number" id="thBoostD" value="${th.boostOverDanger}"></label>
          <label>AFR бедная <input type="number" step="0.1" id="thAfrLean" value="${th.afrLean}"></label>
          <label>AFR богатая <input type="number" step="0.1" id="thAfrRich" value="${th.afrRich}"></label>
          <label>Knock предупр. <input type="number" step="0.1" id="thKnockW" value="${th.knockWarn}"></label>
          <label>Knock опасн. <input type="number" step="0.1" id="thKnockD" value="${th.knockDanger}"></label>
          <label>Форсунки предупр., % <input type="number" id="thDutyW" value="${th.dutyWarn}"></label>
          <label>Форсунки опасн., % <input type="number" id="thDutyD" value="${th.dutyDanger}"></label>
          <label>АКБ мин, V <input type="number" step="0.1" id="thBatL" value="${th.batteryLow}"></label>
          <label>АКБ макс, V <input type="number" step="0.1" id="thBatH" value="${th.batteryHigh}"></label>
        </div>
      </div>
    </div>

    <div class="em-tab-pane" data-pane="camshaft">
      <div class="em-section">
        <div class="em-section-title">Распредвалы</div>
        <div class="em-grid">
          <label>Подъём впуск, мм <input type="number" step="0.1" id="camIntLift" value="${cam.intakeLift}"></label>
          <label>Подъём выпуск, мм <input type="number" step="0.1" id="camExhLift" value="${cam.exhaustLift}"></label>
          <label>Фаза впуск (база), ° <input type="number" step="1" id="camIntPhase" value="${cam.intakePhase}"></label>
          <label>Фаза выпуск (база), ° <input type="number" step="1" id="camExhPhase" value="${cam.exhaustPhase}"></label>
          <label>Длительность впуск, ° <input type="number" step="1" id="camIntDur" value="${cam.intakeDuration}"></label>
          <label>Длительность выпуск, ° <input type="number" step="1" id="camExhDur" value="${cam.exhaustDuration}"></label>
          <label>LSA, ° <input type="number" step="1" id="camLsa" value="${cam.lsa}"></label>
        </div>
      </div>
    </div>

    <div class="em-tab-pane" data-pane="camphase">
      <div class="em-section">
        <div class="em-section-title">Фаза распредвалов</div>
        <div class="em-grid">
          <label class="tp-full">Режим
            <select id="cpMode">
              <option value="fixed"${cp.mode === 'fixed' ? ' selected' : ''}>Фиксированная</option>
              <option value="vvt"${cp.mode === 'vvt' ? ' selected' : ''}>VVT (по RPM)</option>
            </select>
          </label>
          <label>Впуск база, ° <input type="number" step="1" id="cpIntBase" value="${cp.intakeBase}"></label>
          <label>Впуск макс, ° <input type="number" step="1" id="cpIntMax" value="${cp.intakeMax}"></label>
          <label>Выпуск база, ° <input type="number" step="1" id="cpExhBase" value="${cp.exhaustBase}"></label>
          <label>Выпуск макс, ° <input type="number" step="1" id="cpExhMax" value="${cp.exhaustMax}"></label>
          <label>RPM начала VVT <input type="number" step="50" id="cpRpmStart" value="${cp.rpmStart}"></label>
          <label>RPM полной фазы <input type="number" step="50" id="cpRpmFull" value="${cp.rpmFull}"></label>
          <label>Порог MAP, кПа <input type="number" step="5" id="cpLoad" value="${cp.loadThreshold}"></label>
        </div>
        <div class="em-hint" style="margin-top:8px;">
          Фаза в ° относительно ВМТ. В режиме VVT плавный переход от базы к макс. по RPM.
        </div>
      </div>
    </div>

    <div class="em-tab-pane" data-pane="session">
      <div class="em-section">
        <div class="em-section-title">Сессия</div>
        <button class="em-save" id="resetSessionBtn" style="background:rgba(255,107,107,0.15); border-color:#ff6b6b; color:#ff6b6b; width:100%;">Сбросить сохранённую сессию</button>
      </div>
    </div>
  `;

  emBody.querySelectorAll('.em-tab').forEach(tab => {
    tab.onclick = () => {
      emBody.querySelectorAll('.em-tab').forEach(t => t.classList.remove('active'));
      emBody.querySelectorAll('.em-tab-pane').forEach(p => p.classList.remove('active'));
      tab.classList.add('active');
      emBody.querySelector(`.em-tab-pane[data-pane="${tab.dataset.tab}"]`)?.classList.add('active');
    };
  });

  const resetBtn = $('resetSessionBtn');
  if (resetBtn) {
    resetBtn.onclick = () => {
      clearSession();
      showToast('Сохранённая сессия сброшена');
    };
  }

  $('engineOverlay').classList.add('open');
  $('engineModal').classList.add('open');
}

$('menuBtn').onclick = openEngineDrawer;
$('emCloseBtn').onclick = () => {
  $('engineOverlay').classList.remove('open');
  $('engineModal').classList.remove('open');
};
$('engineOverlay').onclick = $('emCloseBtn').onclick;

$('emSaveBtn').onclick = () => {
  const state = getState();
  const oldTh = { ...DEFAULT_THRESHOLDS, ...(state.ENGINE_CONFIG?.thresholds || {}) };
  const oldCam = { ...DEFAULT_CAMSHAFT, ...(state.ENGINE_CONFIG?.camshaft || {}) };
  const oldCp = { ...DEFAULT_CAM_PHASE, ...(state.ENGINE_CONFIG?.camPhase || {}) };

  const getVal = (id, fallback) => {
    const el = $(id);
    if (!el) return fallback;
    const v = parseFloat(el.value);
    return Number.isFinite(v) ? v : fallback;
  };

  const cfg = {
    ...state.ENGINE_CONFIG,
    displacement: getVal('cfgDisp', 2.0),
    cylinders: Math.round(getVal('cfgCyl', 4)),
    injectorSize: getVal('cfgInj', 440),
    fuelPressure: getVal('cfgPress', 3.0),
    throttleSize: getVal('cfgThrottle', state.ENGINE_CONFIG?.throttleSize ?? 60),
    thresholds: {
      rpmRedline: getVal('thRpm', oldTh.rpmRedline),
      coolantWarn: getVal('thCoolW', oldTh.coolantWarn),
      coolantDanger: getVal('thCoolD', oldTh.coolantDanger),
      boostStart: getVal('thBoostStart', oldTh.boostStart),
      boostOverWarn: getVal('thBoostW', oldTh.boostOverWarn),
      boostOverDanger: getVal('thBoostD', oldTh.boostOverDanger),
      afrLean: getVal('thAfrLean', oldTh.afrLean),
      afrRich: getVal('thAfrRich', oldTh.afrRich),
      knockWarn: getVal('thKnockW', oldTh.knockWarn),
      knockDanger: getVal('thKnockD', oldTh.knockDanger),
      dutyWarn: getVal('thDutyW', oldTh.dutyWarn),
      dutyDanger: getVal('thDutyD', oldTh.dutyDanger),
      batteryLow: getVal('thBatL', oldTh.batteryLow),
      batteryHigh: getVal('thBatH', oldTh.batteryHigh),
    },
    camshaft: {
      ...oldCam,
      intakeLift: getVal('camIntLift', oldCam.intakeLift),
      exhaustLift: getVal('camExhLift', oldCam.exhaustLift),
      intakePhase: getVal('camIntPhase', oldCam.intakePhase),
      exhaustPhase: getVal('camExhPhase', oldCam.exhaustPhase),
      intakeDuration: getVal('camIntDur', oldCam.intakeDuration),
      exhaustDuration: getVal('camExhDur', oldCam.exhaustDuration),
      lsa: getVal('camLsa', oldCam.lsa),
    },
    camPhase: {
      ...oldCp,
      mode: $('cpMode')?.value || 'fixed',
      intakeBase: getVal('cpIntBase', oldCp.intakeBase),
      intakeMax: getVal('cpIntMax', oldCp.intakeMax),
      exhaustBase: getVal('cpExhBase', oldCp.exhaustBase),
      exhaustMax: getVal('cpExhMax', oldCp.exhaustMax),
      rpmStart: getVal('cpRpmStart', oldCp.rpmStart),
      rpmFull: getVal('cpRpmFull', oldCp.rpmFull),
      loadThreshold: getVal('cpLoad', oldCp.loadThreshold),
    },
  };

  saveConfig(cfg);
  const events = detectEvents(state.DATA.series, state.DATA.time, cfg.thresholds);
  setState({
    ENGINE_CONFIG: cfg,
    injectorSize: cfg.injectorSize,
    fuelPressure: cfg.fuelPressure,
    events,
  });
  showToast('Настройки и пороги сохранены');
  $('emCloseBtn').click();
};

/* ===== CSV ЭКСПОРТ ===== */

function csvBaseName(state, suffix) {
  const base = (state.fileName || 'log')
    .replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .trim() || 'log';
  return `${base}_${suffix}.csv`;
}

async function saveTextFile(text, filename) {
  if (window.electronAPI?.isElectron && window.electronAPI.saveCsv) {
    try {
      const res = await window.electronAPI.saveCsv(text, filename);
      if (res?.canceled) return null;
      if (res?.error) { showToast('Ошибка сохранения: ' + res.error); return null; }
      showToast('CSV сохранён: ' + res.path);
      return res.path;
    } catch (e) {
      showToast('Ошибка сохранения: ' + e.message);
      return null;
    }
  } else {
    const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('CSV сохранён');
    return filename;
  }
}

if (exportCsvBtn) {
  exportCsvBtn.addEventListener('click', async () => {
    const state = getState();
    if (state.N === 0) return showToast('Сначала загрузите лог!');
    const onlyActive = state.active.size > 0;
    const csv = buildChannelsCsv(state, { onlyActive, onlyVirtual: false });
    if (!csv) return showToast('Нет данных для экспорта');
    await saveTextFile(csv, csvBaseName(state, onlyActive ? 'active' : 'all'));
  });
}

if (exportVirtualBtn) {
  exportVirtualBtn.addEventListener('click', async () => {
    const state = getState();
    if (state.N === 0) return showToast('Сначала загрузите лог!');
    const csv = buildChannelsCsv(state, { onlyActive: false, onlyVirtual: true });
    if (!csv) return showToast('Виртуальные каналы не найдены');
    await saveTextFile(csv, csvBaseName(state, 'virtual'));
  });
}

if (exportEventsBtn) {
  exportEventsBtn.addEventListener('click', async () => {
    const state = getState();
    if (state.N === 0) return showToast('Сначала загрузите лог!');
    if (!state.events || state.events.length === 0) return showToast('События не найдены');
    const csv = buildEventsCsv(state);
    if (!csv) return showToast('Нет событий');
    await saveTextFile(csv, csvBaseName(state, 'events'));
  });
}

if (exportTableBtn) {
  exportTableBtn.addEventListener('click', async () => {
    const state = getState();
    if (state.N === 0) return showToast('Сначала загрузите лог!');
    const csv = buildTableCsv(state);
    if (!csv) return showToast('Нет данных таблицы');
    await saveTextFile(csv, csvBaseName(state, 'table'));
  });
}

window.addEventListener('resize', () => {
  hideTooltip();
  requestAnimationFrame(drawChart);
});

if (window.electronAPI && window.electronAPI.isElectron) {
  window.electronAPI.onTriggerOpen(openLogDialog);
}

window.__appReady = true;

/* ===== АВТОВОССТАНОВЛЕНИЕ СЕССИИ ===== */

(async () => {
  const s = loadSession();
  if (!s) return;

  if (window.electronAPI?.isElectron && s.filePath) {
    try {
      const f = await window.electronAPI.readFile(s.filePath);
      if (f && f.buffer && !f.error) {
        await handleFileLoad(
          new File([f.buffer], f.name || s.fileName || 'log'),
          s.filePath,
          { restoreSession: s }
        );
      } else {
        showToast('Последний лог не найден — откройте файл заново');
      }
    } catch (e) {
      console.warn('[session] restore failed', e);
    }
  }
})();
