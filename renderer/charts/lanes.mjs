// Отрисовка горизонтальных полос (subplots/lanes): один канал — одна полоса.
// Общий X, общий курсор, поддержка zoom/pan (как у обычного графика).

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
  if (v === null || v === undefined || !isFinite(v)) return '—';
  return v.toFixed(digits);
}

export function renderLanes(ctx, opts) {
  const {
    w, h, pad, N,
    currentFloatIndex, panOffset, zoomFactor,
    series,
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
  const actualGap = count > 1 ? (usableH - laneH * count) / (count - 1) : 0;

  const cursorPx = xForIndex(currentFloatIndex, N, w, pad, panOffset, zoomFactor);

  const laneGeom = [];

  visible.forEach((s, idx) => {
    const y0 = pad.top + idx * (laneH + actualGap);
    const x0 = pad.left;

    // Фон полосы
    ctx.fillStyle = 'rgba(14, 18, 24, 0.88)';
    roundRectPath(ctx, x0, y0, usableW, laneH, 5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    roundRectPath(ctx, x0 + 0.5, y0 + 0.5, usableW - 1, laneH - 1, 5);
    ctx.stroke();

    // Диапазон Y с запасом
    const rawSpan = (s.max - s.min) || 1;
    const vMin = s.min - rawSpan * 0.08;
    const vMax = s.max + rawSpan * 0.08;
    const vSpan = (vMax - vMin) || 1;
    const innerTop = y0 + 3;
    const innerH = Math.max(6, laneH - 6);
    const yForVal = v => innerTop + innerH * (1 - (v - vMin) / vSpan);

    laneGeom.push({ s, y0, yForVal, innerTop, innerH });

    // Линия серии (с обрезкой по полосе, чтобы зум не вылезал за края)
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0 + 1, y0 + 1, usableW - 2, laneH - 2);
    ctx.clip();

    ctx.beginPath();
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 1.4;
    let started = false;
    const indices = s.indices || [];
    for (let j = 0; j < indices.length; j++) {
      const i = indices[j];
      const v = s.values[i];
      if (v === null || !isFinite(v)) { started = false; continue; }
      const x = xForIndex(i, N, w, pad, panOffset, zoomFactor);
      const y = yForVal(v);
      if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Текущая точка на полосе
    const curVal = interpolateValue(s.values, currentFloatIndex, N);
    if (curVal !== null) {
      const py = yForVal(curVal);
      ctx.beginPath();
      ctx.fillStyle = s.color;
      ctx.arc(cursorPx, py, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1;
      ctx.arc(cursorPx, py, 3.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Подпись канала (поверх линии, с полупрозрачной плашкой)
    const showPill = laneH >= 26;
    const digits = decideDigits(s);
    const curVal = interpolateValue(s.values, currentFloatIndex, N);
    const valueText = curVal !== null ? `${fmt(curVal, digits)}${s.unit ? ' ' + s.unit : ''}` : '—';
    const labelText = `${s.name}: ${valueText}`;

    ctx.font = `${laneH < 30 ? 10 : 11}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    const textW = ctx.measureText(labelText).width;
    const pillH = Math.min(laneH - 4, 17);
    const pillW = textW + 22;
    const pillX = x0 + 5;
    const pillY = y0 + (showPill ? 3 : Math.max(1, (laneH - pillH) / 2));

    if (showPill) {
      ctx.fillStyle = 'rgba(10, 12, 16, 0.72)';
      roundRectPath(ctx, pillX, pillY, pillW, pillH, 4);
      ctx.fill();
    }

    ctx.fillStyle = s.color;
    ctx.beginPath();
    ctx.arc(pillX + 7, pillY + pillH / 2, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#d8e1ea';
    ctx.fillText(labelText, pillX + 14, pillY + pillH / 2, usableW - 20);

    // Мини-подпись max справа, если полоса достаточно высокая
    if (laneH >= 40) {
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(139,148,158,0.65)';
      ctx.font = '9.5px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      const maxText = `max ${fmt(s.max, digits)}`;
      ctx.fillText(maxText, x0 + usableW - 6, y0 + 12);
    }
  });

  // Общий вертикальный курсор через все полосы
  ctx.strokeStyle = 'rgba(255,176,32,0.8)';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(cursorPx, pad.top);
  ctx.lineTo(cursorPx, h - pad.bottom);
  ctx.stroke();
  ctx.setLineDash([]);

  if (series.length > MAX_LANES) {
    ctx.fillStyle = 'rgba(139,148,158,0.85)';
    ctx.font = '11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`+${series.length - MAX_LANES} каналов скрыто`, w - 12, h - 6);
  }
}
