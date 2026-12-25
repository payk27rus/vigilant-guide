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

function fmtVal(v, digits) {
  return (v === null || v === undefined || isNaN(v)) ? '—' : v.toFixed(digits);
}

function decideDigits(s) {
  const span = s.max - s.min;
  return span < 3 ? 2 : span < 50 ? 1 : 0;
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
  const totalH = headerH + chartHeight + legendH + footerH;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(totalH * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  ctx.fillStyle = BG_COLOR;
  ctx.fillRect(0, 0, width, totalH);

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
  const metaLine = [
    fileName || 'без имени',
    modeLabel + cmpInfo,
    `${N} точек`,
    `длит. ${duration.toFixed(2)} c`,
    `курсор ${curTime.toFixed(3)} c`,
    cfgInfo,
  ].filter(Boolean).join('  ·  ');
  ctx.fillText(metaLine, 18, 44);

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
