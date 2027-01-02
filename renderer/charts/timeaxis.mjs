import { xForIndex, findFloatIndexForTimeIn } from './viewport.mjs';

export function niceTimeStep(span, targetTicks = 8) {
  if (!Number.isFinite(span) || span <= 0) return 1;
  const raw = span / targetTicks;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  let step;
  if (norm <= 1) step = 1;
  else if (norm <= 2) step = 2;
  else if (norm <= 5) step = 5;
  else step = 10;
  return step * mag;
}

export function formatTimeLabel(t, step) {
  if (!Number.isFinite(t)) return '';
  if (step < 0.01) return t.toFixed(3);
  if (step < 0.1) return t.toFixed(2);
  if (step < 1) return t.toFixed(1);
  if (step < 10) {
    return Math.abs(t - Math.round(t)) < 1e-6 ? Math.round(t).toFixed(0) : t.toFixed(1);
  }
  return Math.round(t).toFixed(0);
}

export function computeTimeTicks(time, N, w, pad, panOffset, zoomFactor, targetTicks = 8) {
  if (!time || N === 0) return { ticks: [], step: 1 };

  const usableW = w - pad.left - pad.right;
  if (usableW <= 0) return { ticks: [], step: 1 };

  const denom = usableW * zoomFactor;
  const iNormLeft = (-panOffset / denom) * (N - 1);
  const iNormRight = ((usableW - panOffset) / denom) * (N - 1);

  const iLeft = Math.max(0, Math.min(N - 1, iNormLeft));
  const iRight = Math.max(0, Math.min(N - 1, iNormRight));

  const interpolateTime = (fIdx) => {
    const i0 = Math.floor(fIdx);
    const i1 = Math.min(N - 1, i0 + 1);
    return i0 === i1 ? time[i0] : time[i0] + (time[i1] - time[i0]) * (fIdx - i0);
  };

  let tStart = interpolateTime(Math.min(iLeft, iRight));
  let tEnd = interpolateTime(Math.max(iLeft, iRight));

  if (!Number.isFinite(tStart) || !Number.isFinite(tEnd)) return { ticks: [], step: 1 };
  if (tEnd < tStart) { const tmp = tStart; tStart = tEnd; tEnd = tmp; }

  const span = tEnd - tStart;
  if (span <= 0) return { ticks: [], step: 1 };

  const step = niceTimeStep(span, targetTicks);
  const firstTick = Math.ceil((tStart - 1e-9) / step) * step;
  const ticks = [];

  for (let t = firstTick; t <= tEnd + step * 1e-6; t += step) {
    const fIdx = findFloatIndexForTimeIn(time, N, t);
    const x = xForIndex(fIdx, N, w, pad, panOffset, zoomFactor);
    if (x < pad.left - 0.5 || x > w - pad.right + 0.5) continue;
    ticks.push({
      time: t,
      x,
      label: formatTimeLabel(t, step),
    });
  }

  return { ticks, step };
}

export function drawTimeGridAndAxis(ctx, opts) {
  const { w, h, pad, N, time, panOffset, zoomFactor } = opts;
  if (!time || N === 0) return;

  const { ticks } = computeTimeTicks(time, N, w, pad, panOffset, zoomFactor);
  if (!ticks.length) return;

  const topY = pad.top;
  const bottomY = h - pad.bottom;
  const axisY = bottomY;

  ctx.save();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.055)';
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  for (const tick of ticks) {
    const x = Math.round(tick.x) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, topY);
    ctx.lineTo(x, bottomY);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad.left, axisY + 0.5);
  ctx.lineTo(w - pad.right, axisY + 0.5);
  ctx.stroke();

  ctx.fillStyle = '#6e7681';
  ctx.font = '10px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  for (const tick of ticks) {
    const x = Math.round(tick.x) + 0.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.beginPath();
    ctx.moveTo(x, axisY);
    ctx.lineTo(x, axisY + 4);
    ctx.stroke();

    ctx.fillText(tick.label, x, axisY + 6);
  }

  ctx.restore();
}
