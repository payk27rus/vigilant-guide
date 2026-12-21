import { xForIndex, interpolateValue } from './viewport.mjs';

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function decideDigits(s) {
  const span = s.max - s.min;
  return span < 3 ? 2 : span < 50 ? 1 : 0;
}

function fmt(v, digits) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return v.toFixed(digits);
}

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

export function renderLanes(ctx, opts) {
  const {
    w, h, pad, N, currentFloatIndex, panOffset, zoomFactor, series,
    cursorA = null, cursorB = null, events = [],
  } = opts;

  const usableW = w - pad.left - pad.right;
  const usableH = h - pad.top - pad.bottom;
  if (usableW <= 0 || usableH <= 0) return;

  if (!series || series.length === 0) {
    ctx.fillStyle = '#586069';
    ctx.font = '13px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Выберите каналы слева для отображения полос', w / 2, h / 2);
    return;
  }

  const MAX_LANES = 16;
  const visible = series.slice(0, MAX_LANES);
  const count = visible.length;
  const gap = count > 8 ? 2 : 4;
  const laneH = Math.max(16, (usableH - gap * (count - 1)) / count);
  const actualGap = count > 1 ? (usableH - laneH * count) / (count - 1
