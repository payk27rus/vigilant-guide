// Сборка PNG-снимка текущего вида (приборы / полосы / график).

import { decimateIndices } from './decimate.mjs';
import { renderChart } from './chart.mjs';
import { renderGauges } from './gauge.mjs';
import { renderLanes } from './lanes.mjs';
import {
  decimationBuckets, clampPan,
  sliderFromPan, panFromSlider,
  interpolateValue,
} from './viewport.mjs';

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
  } = state;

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
  const curTime = N > 0 ? interpolateTimeAtLocal(DATA.time, currentFloatIndex) : 0;
  const cfgInfo = ENGINE_CONFIG
    ? `${ENGINE_CONFIG.displacement ?? '?'}L · ${ENGINE_CONFIG.cylinders ?? '?'} цил.`
    : '';
  const modeLabel = viewMode === 'gauges' ? 'Приборы' : viewMode === 'lanes' ? 'Полосы' : 'График';
  const metaLine = [
    fileName || 'без имени',
    modeLabel,
    `${N} точек`,
    `длит. ${duration.toFixed(2)} c`,
    `курсор ${curTime.toFixed(3)} c`,
    cfgInfo,
  ].filter(Boolean).join('  ·  ');
  ctx.fillText(metaLine, 18, 44);

  // Панель основного вида
  const chartPanelY = headerH;
  ctx.fillStyle = PANEL_COLOR;
  roundRect(ctx, 12, chartPanelY, chartW, chartHeight, 6);
  ctx.fill();
  ctx.strokeStyle = BORDER_COLOR;
  ctx.lineWidth = 1;
  roundRect(ctx, 12 + 0.5, chartPanelY + 0.5, chartW - 1, chartHeight - 1, 6);
  ctx.stroke();

  if (N > 0) {
    const baseSeries = [];
    for (const key of active) {
      const s = seriesByKey[key];
      if (!s) continue;
      baseSeries.push({
        key, name: s.name, unit: s.unit || '',
        color: s.color, values: s.values, min: s.min, max: s.max,
      });
    }

    const clampedPan = clampPan(panOffset, sourceWidth, exportPad, zoomFactor);
    const exportPan = normalizePanForWidth(
      clampedPan, sourceWidth, exportPad, chartW, exportPad, zoomFactor
    );

    ctx.save();
    ctx.translate(12, chartPanelY);

    if (viewMode === 'gauges') {
      renderGauges(ctx, {
        w: chartW, h: chartHeight, N,
        currentFloatIndex,
        series: baseSeries,
      });
    } else if (viewMode === 'lanes') {
      const buckets = decimationBuckets(chartW, exportPad, zoomFactor);
      const seriesForRender = baseSeries.map(s => ({
        ...s,
        indices: decimateIndices(s.values, N, buckets),
      }));
      renderLanes(ctx, {
        w: chartW, h: chartHeight, pad: exportPad, N,
        currentFloatIndex,
        panOffset: exportPan, zoomFactor,
        series: seriesForRender,
      });
    } else {
      const buckets = decimationBuckets(chartW, exportPad, zoomFactor);
      const seriesForRender = baseSeries.map(s => ({
        ...s,
        indices: decimateIndices(s.values, N, buckets),
      }));
      renderChart(ctx, {
        w: chartW, h: chartHeight, pad: exportPad, N,
        currentFloatIndex,
        panOffset: exportPan, zoomFactor,
        series: seriesForRender,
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

function interpolateTimeAtLocal(time, fIdx) {
  if (!time.length) return 0;
  const n = time.length;
  fIdx = Math.max(0, Math.min(n - 1, fIdx));
  const i0 = Math.floor(fIdx);
  const i1 = Math.min(n - 1, i0 + 1);
  return i0 === i1 ? time[i0] : time[i0] + (time[i1] - time[i0]) * (fIdx - i0);
}
