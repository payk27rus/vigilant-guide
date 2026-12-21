import { xForIndex, yForVal, interpolateValue } from './viewport.mjs';

function drawEvents(ctx, events, w, pad, N, panOffset, zoomFactor) {
  if (!events || !events.length) return;
  for (const ev of events) {
    const x = xForIndex(ev.index, N, w, pad, panOffset, zoomFactor);
    if (x < pad.left - 6 || x > w - pad.right + 6) continue;
    const color = ev.severity === 'high' ? '#ff6b6b' : ev.severity === 'medium' ? '#ffb020' : '#4ec9ff';
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x - 4, pad.top);
    ctx.lineTo(x + 4, pad.top);
    ctx.lineTo(x, pad.top + 7);
    ctx.closePath();
    ctx.fill();
  }
}

function drawABLines(ctx, w, h, pad, N, panOffset, zoomFactor, cursorA, cursorB) {
  const draw = (c, color, label) => {
    if (!Number.isFinite(c)) return;
    const x = xForIndex(c, N, w, pad, panOffset, zoomFactor);
    if (x < pad.left || x > w - pad.right) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 3]);
    ctx.beginPath();
    ctx.moveTo(x, pad.top);
    ctx.lineTo(x, h - pad.bottom);
    ctx.stroke();
    ctx.setLineDash([]);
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
    lineWidth = 1.5,
    cursorColor = 'rgba(255,176,32,0.8)',
    markerRadius = 4,
    markerStrokeColor = '#fff',
    cursorA = null,
    cursorB = null,
    events = [],
  } = opts;

  for (const s of series) {
    if (!s.values || !s.indices || s.indices.length === 0) continue;
    ctx.beginPath();
    ctx.strokeStyle = s.color;
    ctx.lineWidth = lineWidth;
    let started = false;
    for (let j = 0; j < s.indices.length; j++) {
      const i = s.indices[j];
      const v = s.values[i];
      if (!Number.isFinite(v)) { started = false; continue; }
      const x = xForIndex(i, N, w, pad, panOffset, zoomFactor);
      const y = yForVal(v, s.min, s.max, h, pad);
      if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  drawEvents(ctx, events, w, pad, N, panOffset, zoomFactor);
  drawABLines(ctx, w, h, pad, N, panOffset, zoomFactor, cursorA, cursorB);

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
      const y = yForVal(v, s.min, s.max, h, pad);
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
