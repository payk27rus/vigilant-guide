import { xForIndex, yForVal, interpolateValue, findFloatIndexForTimeIn } from './viewport.mjs';
import { drawTimeGridAndAxis } from './timeaxis.mjs';
import { interpolateTimeAt } from '../core/compare.mjs';

function drawEvents(ctx, events, w, h, pad, N, panOffset, zoomFactor) {
  if (!events || !events.length) return;
  let lastLabelX = -Infinity;

  for (const ev of events) {
    const x = xForIndex(ev.index, N, w, pad, panOffset, zoomFactor);
    if (x < pad.left - 6 || x > w - pad.right + 6) continue;
    const color = ev.severity === 'high' ? '#ff6b6b' : ev.severity === 'medium' ? '#ffb020' : '#4ec9ff';

    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(x, pad.top);
    ctx.lineTo(x, h - pad.bottom);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x - 4, pad.top);
    ctx.lineTo(x + 4, pad.top);
    ctx.lineTo(x, pad.top + 7);
    ctx.closePath();
    ctx.fill();

    if (Number.isFinite(ev.time) && Math.abs(x - lastLabelX) >= 44) {
      lastLabelX = x;
      ctx.save();
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.75;
      ctx.font = '9px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(ev.time.toFixed(2) + 's', x, 1);
      ctx.restore();
    }
  }
}

function drawABLines(ctx, w, h, pad, N, panOffset, zoomFactor, cursorA, cursorB, time) {
  const draw = (c, color, letter) => {
    if (!Number.isFinite(c)) return;
    const x = xForIndex(c, N, w, pad, panOffset, zoomFactor);
    if (x < pad.left || x > w - pad.right) return;

    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([6, 3]);
    ctx.beginPath();
    ctx.moveTo(x, pad.top);
    ctx.lineTo(x, h - pad.bottom);
    ctx.stroke();
    ctx.setLineDash([]);

    let label = letter;
    if (time && time.length) {
      const t = interpolateTimeAt(time, N, c);
      if (Number.isFinite(t)) label = `${letter} ${t.toFixed(2)}s`;
    }

    ctx.fillStyle = color;
    ctx.font = '700 10px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(label, x + 3, pad.top + 2);
  };
  draw(cursorA, '#4ec9ff', 'A');
  draw(cursorB, '#7ee787', 'B');
}

export function renderChart(ctx, opts) {
  const {
    w, h, pad, N, currentFloatIndex, panOffset, zoomFactor, series,
    time = null,
    lineWidth = 1.5,
    cursorColor = 'rgba(255,176,32,0.8)',
    markerRadius = 4,
    markerStrokeColor = '#fff',
    cursorA = null,
    cursorB = null,
    events = [],
    compare = null,
  } = opts;

  if (time && N > 0) {
    drawTimeGridAndAxis(ctx, { w, h, pad, N, time, panOffset, zoomFactor });
  }

  for (const s of series) {
    if (!s.values || !s.indices || s.indices.length === 0) continue;
    const sMin = (compare && s.compareSeries) ? Math.min(s.min, s.compareSeries.min) : s.min;
    const sMax = (compare && s.compareSeries) ? Math.max(s.max, s.compareSeries.max) : s.max;

    ctx.beginPath();
    ctx.strokeStyle = s.color;
    ctx.lineWidth = lineWidth;
    let started = false;
    for (let j = 0; j < s.indices.length; j++) {
      const i = s.indices[j];
      const v = s.values[i];
      if (!Number.isFinite(v)) { started = false; continue; }
      const x = xForIndex(i, N, w, pad, panOffset, zoomFactor);
      const y = yForVal(v, sMin, sMax, h, pad);
      if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
    }
    ctx.stroke();

    if (compare && s.compareSeries && s.compareSeries.indices) {
      const sB = s.compareSeries;
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = sB.color;
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      let startedB = false;
      const tStart = compare.timeA[0], tEnd = compare.timeA[N - 1];
      for (let j = 0; j < sB.indices.length; j++) {
        const iB = sB.indices[j];
        const vB = sB.values[iB];
        if (!Number.isFinite(vB)) { startedB = false; continue; }
        const tB = compare.timeB[iB];
        if (!Number.isFinite(tB) || tB < tStart || tB > tEnd) { startedB = false; continue; }
        const fIdxA = findFloatIndexForTimeIn(compare.timeA, N, tB);
        const x = xForIndex(fIdxA, N, w, pad, panOffset, zoomFactor);
        const y = yForVal(vB, sMin, sMax, h, pad);
        if (!startedB) { ctx.moveTo(x, y); startedB = true; } else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      ctx.restore();
    }
  }

  drawEvents(ctx, events, w, h, pad, N, panOffset, zoomFactor);
  drawABLines(ctx, w, h, pad, N, panOffset, zoomFactor, cursorA, cursorB, time);

  if (N > 0) {
    const px = xForIndex(currentFloatIndex, N, w, pad, panOffset, zoomFactor);
    ctx.strokeStyle = cursorColor;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(px, pad.top);
    ctx.lineTo(px, h - pad.bottom);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const s of series) {
      const v = interpolateValue(s.values, currentFloatIndex, N);
      if (v === null) continue;
      const sMin = (compare && s.compareSeries) ? Math.min(s.min, s.compareSeries.min) : s.min;
      const sMax = (compare && s.compareSeries) ? Math.max(s.max, s.compareSeries.max) : s.max;
      const y = yForVal(v, sMin, sMax, h, pad);
      ctx.beginPath();
      ctx.fillStyle = s.color;
      ctx.arc(px, y, markerRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.strokeStyle = markerStrokeColor;
      ctx.lineWidth = 1;
      ctx.arc(px, y, markerRadius, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}
