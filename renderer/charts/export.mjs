import { decimateIndices } from './decimate.mjs';
import { renderChart } from './chart.mjs';
import { renderGauges } from './gauge.mjs';
import { renderLanes } from './lanes.mjs';
import {
  decimationBuckets, clampPan,
  sliderFromPan, panFromSlider,
  interpolateValue, findFloatIndexForTimeIn,
} from './viewport.mjs';
import { findMatchingSeriesByName, interpolateTimeAt } from '../core/compare.mjs';

const BG_COLOR = '#0a0c10';
const PANEL_COLOR = '#0e1218';
const BORDER_COLOR = 'rgba(255,255,255,0.08)';
const TEXT_COLOR = '#e6edf3';
const TEXT_DIM = '#8b949e';
const ACCENT_COLOR = '#ffb020';

export function buildExportFilename(fileName) {
  const base = (fileName || 'log')
    .replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .trim() || 'log';

  const now = new Date();
  const pad2 = n => String(n).padStart(2, '0');
  const ts = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}`
           + `-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;

  return `${base}_${ts}.png`;
}

export function normalizePanForWidth(panOffset, srcW, srcPad, dstW, dstPad, zoomFactor) {
  const pct = sliderFromPan(panOffset, srcW, srcPad, zoomFactor);
  return panFromSlider(pct, dstW, dstPad, zoomFactor);
}

export function buildABSummary(state) {
  const { cursorA, cursorB, DATA, N, active, seriesByKey } = state;
  if (!DATA?.time?.length || !N) return null;
  if (!Number.isFinite(cursorA) || !Number.isFinite(cursorB)) return null;

  const tA = interpolateTimeAt(DATA.time, N, cursorA);
  const tB = interpolateTimeAt(DATA.time, N, cursorB);
  const dt = tB - tA;
  const rows = [];

  for (const key of (active || [])) {
    const s = seriesByKey?.[key];
    if (!s) continue;
    const a = interpolateValue(s.values, cursorA, N);
    const b = interpolateValue(s.values, cursorB, N);
    const delta = (Number.isFinite(a) && Number.isFinite(b)) ? (b - a) : null;
    const span = (s.max - s.min) || 1;
    const digits = span < 3 ? 2 : span < 50 ? 1 : 0;
    rows.push({
      name: s.name,
      unit: s.unit || '',
      color: s.color,
      a, b, delta, digits,
    });
  }

  return { tA, tB, dt, rows };
}

export function buildEventsSummary(events, maxItems = 6) {
  const list = Array.isArray(events) ? events : [];
  if (list.length === 0) return null;
  const shown = list.slice(0, maxItems);
  return {
    total: list.length,
    shown,
    hiddenCount: Math.max(0, list.length - shown.length),
  };
}

function fmtVal(v, digits) {
  return (v === null || v === undefined || isNaN(v)) ? '—' : v.toFixed(digits);
}

function decideDigits(s) {
  const span = s.max - s.min;
  return span < 3 ? 2 : span < 50 ? 1 : 0;
}

function severityColor(sev) {
  if (sev === 'high') return '#ff6b6b';
  if (sev === 'medium') return '#ffb020';
  return '#4ec9ff';
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawSummaryPanel(ctx, opts) {
  const {
    x, y, w, h,
    ab, ev,
    DATA, N, events,
  } = opts;

  ctx.fillStyle = PANEL_COLOR;
  roundRect(ctx, x, y, w, h, 6);
  ctx.fill();
  ctx.strokeStyle = BORDER_COLOR;
  ctx.lineWidth = 1;
  roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 6);
  ctx.stroke();

  const padX = 14;
  const timelineY = y + 14;
  const timelineX = x + padX;
  const timelineW = w - padX * 2;

  // Мини-таймлайн всего лога
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(timelineX, timelineY, timelineW, 4);

  const dur = (DATA?.time?.length ? DATA.time[DATA.time.length - 1] : 0) || 1;

  if (Array.isArray(events) && events.length > 0) {
    for (const item of events) {
      const tx = timelineX + Math.max(0, Math.min(1, (item.time || 0) / dur)) * timelineW;
      ctx.fillStyle = severityColor(item.severity);
      ctx.beginPath();
      ctx.moveTo(tx - 3, timelineY - 1);
      ctx.lineTo(tx + 3, timelineY - 1);
      ctx.lineTo(tx, timelineY + 5);
      ctx.closePath();
      ctx.fill();
    }
  }

  const drawMarker = (timeVal, color, label) => {
    const tx = timelineX + Math.max(0, Math.min(1, (timeVal || 0) / dur)) * timelineW;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(tx, timelineY - 4);
    ctx.lineTo(tx, timelineY + 8);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.font = '700 9px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(label, tx, timelineY - 13);
  };

  if (ab) {
    drawMarker(ab.tA, '#4ec9ff', 'A');
    drawMarker(ab.tB, '#7ee787', 'B');
  }

  const contentY = y + 34;
  const hasBoth = !!(ab && ev);
  const colW = hasBoth ? (w - padX * 2 - 16) / 2 : (w - padX * 2);
  const col1X = x + padX;
  const col2X = hasBoth ? col1X + colW + 16 : col1X;

  ctx.textBaseline = 'middle';

  if (ab) {
    ctx.textAlign = 'left';
    ctx.fillStyle = ACCENT_COLOR;
    ctx.font = '700 11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillText(
      `A/B Δ: Δt = ${ab.dt.toFixed(3)} с  (A: ${ab.tA.toFixed(3)} с → B: ${ab.tB.toFixed(3)} с)`,
      col1X, contentY
    );

    ctx.font = '11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    let ry = contentY + 18;
    const maxRows = Math.min(ab.rows.length, 6);
    for (let i = 0; i < maxRows; i++) {
      const r = ab.rows[i];
      ctx.fillStyle = r.color;
      ctx.beginPath();
      ctx.arc(col1X + 4, ry, 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = TEXT_COLOR;
      const deltaStr = r.delta === null
        ? '—'
        : `${r.delta >= 0 ? '+' : ''}${r.delta.toFixed(r.digits)}`;
      const text = `${r.name}: ${fmtVal(r.a, r.digits)} → ${fmtVal(r.b, r.digits)} (${deltaStr})`;
      ctx.fillText(text, col1X + 13, ry, colW - 16);
      ry += 17;
    }
    if (ab.rows.length > maxRows) {
      ctx.fillStyle = TEXT_DIM;
      ctx.font = '10px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      ctx.fillText(`+${ab.rows.length - maxRows} каналов...`, col1X + 13, ry);
    }
  }

  if (ev) {
    ctx.textAlign = 'left';
    ctx.fillStyle = ACCENT_COLOR;
    ctx.font = '700 11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillText(`События (${ev.total})`, col2X, contentY);

    ctx.font = '11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    let ry = contentY + 18;
    for (const item of ev.shown) {
      ctx.fillStyle = severityColor(item.severity);
      ctx.beginPath();
      ctx.arc(col2X + 4, ry, 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = TEXT_COLOR;
      const text = `${Number(item.time).toFixed(2)} с — ${item.label}`;
      ctx.fillText(text, col2X + 13, ry, colW - 16);
      ry += 17;
    }
    if (ev.hiddenCount > 0) {
      ctx.fillStyle = TEXT_DIM;
      ctx.font = '10px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      ctx.fillText(`+ ещё ${ev.hiddenCount}...`, col2X + 13, ry);
    }
  }
}

export async function buildChartPng(state, opts = {}) {
  const {
    width = 1600,
    chartHeight = 480,
    scale = 2,
    sourceWidth = width - 24,
  } = opts;

  const {
    N, DATA, active, seriesByKey,
    currentFloatIndex, zoomFactor, panOffset,
    fileName, ENGINE_CONFIG, viewMode = 'gauges',
    cursorA = null, cursorB = null, events = [],
    compareEnabled = false, compareMode = 'overlay',
    compareFileName = '', DATA_B, N_B = 0, seriesByKey_B = {},
  } = state;

  const thresholds = ENGINE_CONFIG?.thresholds || {};
  const exportPad = { top: 12, right: 16, bottom: 12, left: 16 };
  const chartW = width - 24;

  const ab = buildABSummary(state);
  const ev = buildEventsSummary(events, 6);

  const summaryRows = Math.max(
    ab ? Math.min(ab.rows.length, 6) + 1 : 0,
    ev ? Math.min(ev.shown.length + (ev.hiddenCount > 0 ? 1 : 0), 7) : 0
  );
  const hasSummary = !!(ab || ev);
  const summaryH = hasSummary ? (34 + Math.max(1, summaryRows) * 17 + 14) : 0;

  const isChart = viewMode === 'chart';
  const legendItems = [];
  if (isChart) {
    for (const key of active) {
      const s = seriesByKey[key];
      if (!s) continue;
      const v = interpolateValue(s.values, currentFloatIndex, N);
      legendItems.push({
        name: s.name, unit: s.unit || '', color: s.color,
        value: fmtVal(v, decideDigits(s)),
      });
    }
  }

  const perRow = Math.max(1, Math.floor((width - 32) / 200));
  const rows = Math.max(1, Math.ceil(Math.max(1, legendItems.length) / perRow));
  const legendH = isChart ? rows * 22 + 14 : 0;

  const headerH = 62;
  const footerH = 26;
  const totalH = headerH + chartHeight + legendH + summaryH + footerH;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(totalH * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  ctx.fillStyle = BG_COLOR;
  ctx.fillRect(0, 0, width, totalH);

  // Header
  ctx.textBaseline = 'middle';
  ctx.font = '700 17px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  let hx = 18;
  ctx.fillStyle = TEXT_COLOR;
  ctx.fillText('LogEX', hx, 22); hx += ctx.measureText('LogEX').width + 6;
  ctx.fillStyle = ACCENT_COLOR;
  ctx.fillText('//', hx, 22); hx += ctx.measureText('//').width + 6;
  ctx.fillStyle = TEXT_COLOR;
  ctx.fillText('ПРОСМОТР ЛОГОВ', hx, 22);

  ctx.font = '12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = TEXT_DIM;
  const duration = N > 0 ? DATA.time[N - 1] : 0;
  const curTime = N > 0 ? interpolateTimeAt(DATA.time, N, currentFloatIndex) : 0;
  const cfgInfo = ENGINE_CONFIG
    ? `${ENGINE_CONFIG.displacement ?? '?'}L · ${ENGINE_CONFIG.cylinders ?? '?'} цил.`
    : '';
  const modeLabel = viewMode === 'gauges' ? 'Приборы' : viewMode === 'lanes' ? 'Полосы' : 'График';
  const cmpInfo = compareEnabled && compareFileName
    ? ` · Сравнение: ${compareFileName} (${compareMode === 'split' ? 'раздельно' : 'наложение'})`
    : '';
  const abInfo = ab ? ` · A/B Δ ${ab.dt.toFixed(3)} с` : '';
  const evInfo = (events && events.length > 0) ? ` · событий: ${events.length}` : '';

  const metaLine = [
    fileName || 'без имени',
    modeLabel + cmpInfo,
    `${N} точек`,
    `длит. ${duration.toFixed(2)} c`,
    `курсор ${curTime.toFixed(3)} c`,
    abInfo,
    evInfo,
    cfgInfo,
  ].filter(Boolean).join('  ·  ');
  ctx.fillText(metaLine, 18, 44, width - 36);

  // Панель графика/приборов
  const chartPanelY = headerH;
  ctx.fillStyle = PANEL_COLOR;
  roundRect(ctx, 12, chartPanelY, chartW, chartHeight, 6);
  ctx.fill();
  ctx.strokeStyle = BORDER_COLOR;
  ctx.lineWidth = 1;
  roundRect(ctx, 12 + 0.5, chartPanelY + 0.5, chartW - 1, chartHeight - 1, 6);
  ctx.stroke();

  if (N > 0) {
    const buckets = decimationBuckets(chartW, exportPad, zoomFactor);
    const compareCtx = (compareEnabled && N_B > 0) ? {
      timeA: DATA.time,
      timeB: DATA_B.time,
      N_B,
      mode: compareMode,
    } : null;

    const baseSeries = [];
    for (const key of active) {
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
            indices: decimateIndices(sb.values, N_B, buckets),
          };
          item.min = Math.min(item.min, sb.min);
          item.max = Math.max(item.max, sb.max);
        }
      }
      baseSeries.push(item);
    }

    const clampedPan = clampPan(panOffset, sourceWidth, exportPad, zoomFactor);
    const exportPan = normalizePanForWidth(
      clampedPan, sourceWidth, exportPad, chartW, exportPad, zoomFactor
    );

    ctx.save();
    ctx.translate(12, chartPanelY);

    if (viewMode === 'gauges') {
      const tCur = interpolateTimeAt(DATA.time, N, currentFloatIndex);
      const gaugeSeries = baseSeries.map(item => {
        if (!item.compareSeries || !compareCtx) return item;
        const fB = findFloatIndexForTimeIn(DATA_B.time, N_B, tCur);
        const bVal = interpolateValue(item.compareSeries.values, fB, N_B);
        return { ...item, compareValue: bVal };
      });
      renderGauges(ctx, {
        w: chartW, h: chartHeight, N,
        currentFloatIndex,
        series: gaugeSeries,
        thresholds,
      });
    } else if (viewMode === 'lanes') {
      const seriesForRender = baseSeries.map(s => ({
        ...s,
        indices: decimateIndices(s.values, N, buckets),
      }));
      renderLanes(ctx, {
        w: chartW, h: chartHeight, pad: exportPad, N,
        currentFloatIndex,
        panOffset: exportPan, zoomFactor,
        series: seriesForRender,
        cursorA, cursorB, events,
        compare: compareCtx,
      });
    } else {
      const seriesForRender = baseSeries.map(s => ({
        ...s,
        indices: decimateIndices(s.values, N, buckets),
      }));
      renderChart(ctx, {
        w: chartW, h: chartHeight, pad: exportPad, N,
        currentFloatIndex,
        panOffset: exportPan, zoomFactor,
        series: seriesForRender,
        cursorA, cursorB, events,
        compare: compareCtx,
      });
    }

    ctx.restore();
  } else {
    ctx.fillStyle = TEXT_DIM;
    ctx.font = '14px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Нет данных для отображения', 12 + chartW / 2, chartPanelY + chartHeight / 2);
    ctx.textAlign = 'left';
  }

  // Легенда (только для обычного графика)
  if (isChart) {
    const legendY = chartPanelY + chartHeight + 8;
    ctx.font = '12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    if (legendItems.length === 0) {
      ctx.fillStyle = TEXT_DIM;
      ctx.fillText('Активные каналы не выбраны', 18, legendY + 10);
    } else {
      let idx = 0;
      for (const item of legendItems) {
        const row = Math.floor(idx / perRow);
        const col = idx % perRow;
        const colW = (width - 36) / perRow;
        const x = 18 + col * colW;
        const y = legendY + row * 22 + 10;

        ctx.fillStyle = item.color;
        ctx.beginPath();
        ctx.arc(x + 5, y, 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = TEXT_COLOR;
        ctx.fillText(item.name, x + 14, y);
        const nameW = ctx.measureText(item.name).width;

        ctx.fillStyle = TEXT_DIM;
        ctx.fillText(`: ${item.value}${item.unit ? ' ' + item.unit : ''}`, x + 14 + nameW, y);
        idx++;
      }
    }
  }

  // Панель A/B Δ и событий
  if (hasSummary) {
    const summaryY = chartPanelY + chartHeight + legendH + 8;
    drawSummaryPanel(ctx, {
      x: 12,
      y: summaryY,
      w: chartW,
      h: summaryH - 8,
      ab, ev,
      DATA, N, events,
    });
  }

  // Footer
  const footerY = totalH - footerH + 13;
  ctx.fillStyle = TEXT_DIM;
  ctx.font = '11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  ctx.fillText(`Сгенерировано LogEX · ${new Date().toLocaleString('ru-RU')}`, 18, footerY);
  ctx.textAlign = 'right';
  ctx.fillText(
    viewMode === 'gauges' ? 'Приборы' : `Zoom ${zoomFactor.toFixed(1)}×`,
    width - 18, footerY
  );
  ctx.textAlign = 'left';

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(b => b ? resolve(b) : reject(new Error('canvas.toBlob вернул null')), 'image/png');
  });
  const buf = await blob.arrayBuffer();

  return {
    bytes: new Uint8Array(buf),
    filename: buildExportFilename(fileName),
    width: canvas.width,
    height: canvas.height,
  };
}
