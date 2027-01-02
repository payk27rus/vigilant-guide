import { xForIndex, interpolateValue, findFloatIndexForTimeIn } from './viewport.mjs';
import { interpolateTimeAt } from '../core/compare.mjs';
import { drawTimeGridAndAxis } from './timeaxis.mjs';
import { getThresholdLines } from './thresholds.mjs';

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

function decideDigits(min, max) {
  const span = max - min;
  return span < 3 ? 2 : span < 50 ? 1 : 0;
}

function fmt(v, digits) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return v.toFixed(digits);
}

function drawEvents(ctx, events, w, h, pad, N, panOffset, zoomFactor) {
  if (!events || !events.length) return;
  let lastLabelX = -Infinity;

  for (const ev of events) {
    const x = xForIndex(ev.index, N, w, pad, panOffset, zoomFactor);
    if (x < pad.left - 6 || x > w - pad.right + 6) continue;
    const color = ev.severity === 'high' ? '#ff6b6b' : ev.severity === 'medium' ? '#ffb020' : '#4ec9ff';

    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.18;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 4]);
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

function drawCompareLine(ctx, sB, timeA, timeB, N_A, N_B, w, pad, panOffset, zoomFactor, yForB, clip) {
  if (!sB || !sB.indices || !sB.indices.length || !timeA || !timeB) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(clip.x, clip.y, clip.w, clip.h);
  ctx.clip();

  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = sB.color;
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = 1.3;
  ctx.beginPath();

  let started = false;
  const tStart = timeA[0];
  const tEnd = timeA[N_A - 1];

  for (let j = 0; j < sB.indices.length; j++) {
    const iB = sB.indices[j];
    const vB = sB.values[iB];
    if (!Number.isFinite(vB)) { started = false; continue; }
    const tB = timeB[iB];
    if (!Number.isFinite(tB) || tB < tStart || tB > tEnd) { started = false; continue; }
    const fIdxA = findFloatIndexForTimeIn(timeA, N_A, tB);
    const x = xForIndex(fIdxA, N_A, w, pad, panOffset, zoomFactor);
    const y = yForB(vB);
    if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  ctx.restore();
}

function drawThresholdsForLane(ctx, thresholds, name, unit, min, max, yFor, x0, usableW, laneH, clip, showLabels) {
  if (!thresholds) return;
  const lines = getThresholdLines(name, unit, min, max, thresholds);
  if (!lines.length) return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(clip.x, clip.y, clip.w, clip.h);
  ctx.clip();

  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 1;
  for (const ln of lines) {
    const y = yFor(ln.value);
    ctx.strokeStyle = ln.color;
    ctx.beginPath();
    ctx.moveTo(x0 + 2, y);
    ctx.lineTo(x0 + usableW - 2, y);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  if (showLabels && laneH >= 40) {
    ctx.font = '9px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    for (const ln of lines) {
      const y = yFor(ln.value);
      if (y < clip.y + 12 || y > clip.y + clip.h - 2) continue;
      ctx.fillStyle = ln.color;
      ctx.fillText(ln.label, x0 + usableW - 6, y - 1);
    }
  }

  ctx.restore();
}

export function renderLanes(ctx, opts) {
  const {
    w, h, pad, N,
    currentFloatIndex, panOffset, zoomFactor,
    series,
    time = null,
    cursorA = null, cursorB = null, events = [],
    compare = null,
    thresholds = null,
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
  const curTimeA = interpolateTimeAt(compare?.timeA, N, currentFloatIndex);

  visible.forEach((s, idx) => {
    const y0 = pad.top + idx * (laneH + actualGap);
    const x0 = pad.left;

    const cmp = (compare && s.compareSeries) ? s.compareSeries : null;
    const mode = compare?.mode || 'overlay';

    const combinedMin = cmp ? Math.min(s.min, cmp.min) : s.min;
    const combinedMax = cmp ? Math.max(s.max, cmp.max) : s.max;

    ctx.fillStyle = 'rgba(14, 18, 24, 0.88)';
    roundRectPath(ctx, x0, y0, usableW, laneH, 5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    roundRectPath(ctx, x0 + 0.5, y0 + 0.5, usableW - 1, laneH - 1, 5);
    ctx.stroke();

    const innerTop = y0 + 3;
    const innerH = Math.max(6, laneH - 6);

    const curValA = interpolateValue(s.values, currentFloatIndex, N);
    let curValB = null;
    if (cmp && compare?.timeB && compare?.N_B > 0) {
      const fB = findFloatIndexForTimeIn(compare.timeB, compare.N_B, curTimeA);
      curValB = interpolateValue(cmp.values, fB, compare.N_B);
    }

    const digits = decideDigits(combinedMin, combinedMax);

    if (cmp && mode === 'split') {
      const aH = Math.max(6, Math.floor(innerH * 0.52));
      const bH = Math.max(4, innerH - aH - 2);
      const aTop = innerTop;
      const bTop = innerTop + aH + 2;

      const span = (combinedMax - combinedMin) || 1;
      const yForA = v => aTop + aH * (1 - (v - combinedMin) / span);
      const yForB = v => bTop + bH * (1 - (v - combinedMin) / span);

      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x0 + 2, innerTop + aH + 1);
      ctx.lineTo(x0 + usableW - 2, innerTop + aH + 1);
      ctx.stroke();

      ctx.save();
      ctx.beginPath();
      ctx.rect(x0 + 1, y0 + 1, usableW - 2, laneH - 2);
      ctx.clip();
      ctx.beginPath();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 1.3;
      let startedA = false;
      const indicesA = s.indices || [];
      for (let j = 0; j < indicesA.length; j++) {
        const i = indicesA[j];
        const v = s.values[i];
        if (!Number.isFinite(v)) { startedA = false; continue; }
        const x = xForIndex(i, N, w, pad, panOffset, zoomFactor);
        const y = yForA(v);
        if (!startedA) { ctx.moveTo(x, y); startedA = true; } else ctx.lineTo(x, y);
      }
      ctx.stroke();

      if (curValA !== null) {
        const py = yForA(curValA);
        ctx.beginPath();
        ctx.fillStyle = s.color;
        ctx.arc(cursorPx, py, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      drawCompareLine(
        cmp, compare.timeA, compare.timeB, N, compare.N_B,
        w, pad, panOffset, zoomFactor, yForB,
        { x: x0 + 1, y: y0 + 1, w: usableW - 2, h: laneH - 2 }
      );

      if (curValB !== null && Number.isFinite(curValB)) {
        const pyB = yForB(curValB);
        ctx.beginPath();
        ctx.fillStyle = 'rgba(10,12,16,0.8)';
        ctx.arc(cursorPx, pyB, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#4ec9ff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      drawThresholdsForLane(
        ctx, thresholds, s.name, s.unit, combinedMin, combinedMax, yForA,
        x0, usableW, laneH,
        { x: x0 + 1, y: aTop, w: usableW - 2, h: aH },
        true
      );
      drawThresholdsForLane(
        ctx, thresholds, s.name, s.unit, combinedMin, combinedMax, yForB,
        x0, usableW, laneH,
        { x: x0 + 1, y: bTop, w: usableW - 2, h: bH },
        false
      );
    } else {
      const rawSpan = (combinedMax - combinedMin) || 1;
      const vMin = combinedMin - rawSpan * 0.08;
      const vMax = combinedMax + rawSpan * 0.08;
      const vSpan = (vMax - vMin) || 1;
      const yForVal = v => innerTop + innerH * (1 - (v - vMin) / vSpan);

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
        if (!Number.isFinite(v)) { started = false; continue; }
        const x = xForIndex(i, N, w, pad, panOffset, zoomFactor);
        const y = yForVal(v);
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      }
      ctx.stroke();

      if (curValA !== null) {
        const py = yForVal(curValA);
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

      if (cmp && mode === 'overlay') {
        drawCompareLine(
          cmp, compare.timeA, compare.timeB, N, compare.N_B,
          w, pad, panOffset, zoomFactor, yForVal,
          { x: x0 + 1, y: y0 + 1, w: usableW - 2, h: laneH - 2 }
        );
        if (curValB !== null && Number.isFinite(curValB)) {
          const pyB = yForVal(curValB);
          ctx.beginPath();
          ctx.fillStyle = 'rgba(10,12,16,0.8)';
          ctx.arc(cursorPx, pyB, 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#4ec9ff';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      }

      drawThresholdsForLane(
        ctx, thresholds, s.name, s.unit, combinedMin, combinedMax, yForVal,
        x0, usableW, laneH,
        { x: x0 + 1, y: innerTop, w: usableW - 2, h: innerH },
        true
      );
    }

    const showPill = laneH >= 26;
    const valTextA = curValA !== null ? `${fmt(curValA, digits)}${s.unit ? ' ' + s.unit : ''}` : '—';
    let labelText = `${s.name}: ${valTextA}`;
    if (cmp && laneH >= 32) {
      const valTextB = curValB !== null ? fmt(curValB, digits) : '—';
      labelText = `${s.name}: ${fmt(curValA, digits)} / B:${valTextB}`;
    }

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

    if (laneH >= 40) {
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(139,148,158,0.65)';
      ctx.font = '9.5px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      ctx.fillText(`max ${fmt(combinedMax, digits)}`, x0 + usableW - 6, y0 + 12);
    }
  });

  if (time && N > 0) {
    drawTimeGridAndAxis(ctx, { w, h, pad, N, time, panOffset, zoomFactor });
  }

  drawEvents(ctx, events, w, h, pad, N, panOffset, zoomFactor);
  drawABLines(ctx, w, h, pad, N, panOffset, zoomFactor, cursorA, cursorB, time);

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
