// Отрисовка графика. Не знает о DOM, canvas-dpr, сериях в глобалах.
// Всё принимает через opts.

import { xForIndex, yForVal, interpolateValue } from './viewport.mjs';

export function renderChart(ctx, opts) {
  const {
    w, h,
    pad,
    N,
    currentFloatIndex,
    panOffset,
    zoomFactor,
    series, // [{ color, values, min, max, indices }]
    lineWidth = 1.5,
    cursorColor = 'rgba(255,176,32,0.8)',
    markerRadius = 4,
    markerStrokeColor = '#fff',
  } = opts;

  // 1. Линии серий
  for (const s of series) {
    if (!s.values || !s.indices || s.indices.length === 0) continue;
    ctx.beginPath();
    ctx.strokeStyle = s.color;
    ctx.lineWidth = lineWidth;
    let started = false;
    for (let j = 0; j < s.indices.length; j++) {
      const i = s.indices[j];
      const v = s.values[i];
      if (v === null || !isFinite(v)) { started = false; continue; }
      const x = xForIndex(i, N, w, pad, panOffset, zoomFactor);
      const y = yForVal(v, s.min, s.max, h, pad);
      if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // 2. Вертикальный курсор + 3. маркеры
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
