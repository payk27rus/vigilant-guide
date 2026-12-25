import { interpolateValue } from './viewport.mjs';
import { DEFAULT_THRESHOLDS } from '../core/config.mjs';

export function niceStep(span, targetTicks = 5) {
  if (!isFinite(span) || span <= 0) return 1;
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

export function niceScale(rawMin, rawMax, targetTicks = 5) {
  let mn = Number(rawMin), mx = Number(rawMax);
  if (!isFinite(mn)) mn = 0;
  if (!isFinite(mx)) mx = 1;
  if (mx === mn) {
    if (mn === 0) { mx = 1; }
    else { mx = mn + Math.abs(mn) * 0.2; mn = mn - Math.abs(mn) * 0.1; }
  }
  if (mx < mn) { const t = mn; mn = mx; mx = t; }
  if (mn >= 0 && mn < (mx - mn) * 0.25) mn = 0;

  const span = mx - mn;
  const paddedMax = mx + span * 0.04;
  const step = niceStep(paddedMax - mn, targetTicks);

  let niceMin = Math.floor(mn / step) * step;
  if (mn >= 0 && niceMin < 0) niceMin = 0;
  let niceMax = Math.ceil(paddedMax / step) * step;

  if (niceMax <= niceMin) niceMax = niceMin + step;
  return { min: niceMin, max: niceMax, step };
}

export function decideGaugeDigits(step, span) {
  if (!isFinite(span) || span <= 0) return 1;
  if (span < 2) return 2;
  if (span < 20) return 1;
  if (step < 1) return 2;
  if (step < 10) return 1;
  return 0;
}

const ZONE_GREEN = 'rgba(46, 204, 113, 0.38)';
const ZONE_YELLOW = 'rgba(255, 193, 7, 0.42)';
const ZONE_RED = 'rgba(231, 76, 60, 0.52)';
const ATM_KPA = 101.325;

function clampZone(from, to, min, max) {
  const a = Math.max(min, from);
  const b = Math.min(max, to);
  return b > a ? [a, b] : null;
}

export function getGaugeZones(name, unit, min, max, thresholds = {}) {
  const t = { ...DEFAULT_THRESHOLDS, ...thresholds };
  const zones = [];
  const u = (unit || '').toLowerCase();
  const n = name || '';

  const push = (from, to, color) => {
    const z = clampZone(from, to, min, max);
    if (z) zones.push({ from: z[0], to: z[1], color });
  };

  if (/rpm|оборот/i.test(n)) {
    if (max >= 3500) {
      const redline = t.rpmRedline > 0
        ? t.rpmRedline
        : (max >= 7000 ? 6500 : max * 0.9);
      const warnLine = redline * 0.86;
      push(warnLine, redline, ZONE_YELLOW);
      push(redline, max, ZONE_RED);
    }
    return zones;
  }

  if (/coolant/i.test(n) || (/temp/i.test(n) && /coolant|охлажд/i.test(n))) {
    const isF = /°?\s*f\b|fahrenheit/i.test(u);
    const warn = isF ? t.coolantWarn * 9 / 5 + 32 : t.coolantWarn;
    const danger = isF ? t.coolantDanger * 9 / 5 + 32 : t.coolantDanger;
    push(isF ? 140 : 60, warn, ZONE_GREEN);
    push(warn, danger, ZONE_YELLOW);
    push(danger, max, ZONE_RED);
    return zones;
  }

  if (/knock/i.test(n)) {
    push(0, t.knockWarn, ZONE_GREEN);
    push(t.knockWarn, t.knockDanger, ZONE_YELLOW);
    push(t.knockDanger, max, ZONE_RED);
    return zones;
  }

  if (/duty/i.test(n)) {
    push(0, t.dutyWarn, ZONE_GREEN);
    push(t.dutyWarn, t.dutyDanger, ZONE_YELLOW);
    push(t.dutyDanger, max, ZONE_RED);
    return zones;
  }

  if (/afr|wideband|lambda/i.test(n)) {
    if (max <= 2.5) {
      push(0.85, 1.0, ZONE_GREEN);
      push(1.03, 1.15, ZONE_YELLOW);
      push(1.15, max, ZONE_RED);
    } else {
      push(10.5, 14.7, ZONE_GREEN);
      push(15.0, t.afrLean, ZONE_YELLOW);
      push(t.afrLean, max, ZONE_RED);
      if (min < t.afrRich) push(min, t.afrRich, ZONE_YELLOW);
    }
    return zones;
  }

  if (/\bmap\b|boost|наддув|давлен/i.test(n)) {
    const isPsi = /psi/i.test(u) || (max > 5 && max < 45);
    const isBar = /bar|бар/i.test(u) || (max > 0.5 && max < 3.5);
    const isBoost = /boost|наддув/i.test(n);
    const absAdd = isBoost ? 0 : ATM_KPA;

    let warn = t.boostOverWarn + absAdd;
    let danger = t.boostOverDanger + absAdd;

    if (isPsi) {
      warn /= 6.89476;
      danger /= 6.89476;
    } else if (isBar) {
      warn /= 100;
      danger /= 100;
    }

    if (danger > min && warn < max) {
      push(warn, danger, ZONE_YELLOW);
      push(danger, max, ZONE_RED);
    }
    return zones;
  }

  return zones;
}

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

function fmt(v, digits) {
  if (v === null || v === undefined || !isFinite(v)) return '—';
  return v.toFixed(digits);
}

function chooseGrid(count, w, h) {
  if (count <= 1) return { cols: 1, rows: 1 };
  if (w < 520) {
    const cols = 2;
    return { cols, rows: Math.ceil(count / cols) };
  }
  let cols;
  if (count <= 2) cols = 2;
  else if (count <= 4) cols = 2;
  else if (count <= 6) cols = 3;
  else if (count <= 9) cols = 3;
  else cols = 4;
  return { cols, rows: Math.ceil(count / cols) };
}

function drawGauge(ctx, x, y, cw, ch, s, N, currentFloatIndex, thresholds) {
  ctx.fillStyle = '#0e1218';
  roundRectPath(ctx, x + 4, y + 4, cw - 8, ch - 8, 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.lineWidth = 1;
  roundRectPath(ctx, x + 4.5, y + 4.5, cw - 9, ch - 9, 8);
  ctx.stroke();

  const titleY = y + 18;
  const cx = x + cw / 2;
  const cy = y + ch * 0.54;
  const R = Math.max(28, Math.min(cw * 0.37, ch * 0.34, 130));

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${R < 42 ? 10 : 11.5}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;

  const dotX = x + 14;
  ctx.fillStyle = s.color;
  ctx.beginPath();
  ctx.arc(dotX, titleY, 3.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#c9d1d9';
  ctx.fillText(s.name, dotX + 9, titleY, cw - 30);

  const { min, max, step } = niceScale(s.min, s.max, 5);
  const span = max - min || 1;
  const startA = Math.PI * 0.75;
  const endA = Math.PI * 2.25;
  const sweep = endA - startA;
  const angleFor = v => startA + ((Math.max(min, Math.min(max, v)) - min) / span) * sweep;

  const arcR = R * 0.82;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = Math.max(5, R * 0.075);
  ctx.beginPath();
  ctx.arc(cx, cy, arcR, startA, endA);
  ctx.stroke();

  const zones = getGaugeZones(s.name, s.unit, min, max, thresholds);
  for (const z of zones) {
    const a0 = angleFor(z.from);
    const a1 = angleFor(z.to);
    if (a1 <= a0) continue;
    ctx.strokeStyle = z.color;
    ctx.lineWidth = Math.max(5, R * 0.075);
    ctx.beginPath();
    ctx.arc(cx, cy, arcR, a0, a1);
    ctx.stroke();
  }

  const tickCount = Math.round((max - min) / step);
  const minorStep = step / 2;
  const showLabels = R >= 40 && tickCount <= 12;
  const labelSkip = tickCount > 7 ? 2 : 1;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${R < 42 ? 8 : 9}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;

  let ti = 0;
  for (let v = min; v <= max + step * 0.001; v += minorStep) {
    const isMajor = Math.abs(v / step - Math.round(v / step)) < 1e-6;
    const ang = angleFor(v);
    const cos = Math.cos(ang), sin = Math.sin(ang);

    const r0 = arcR - Math.max(3, R * 0.06);
    const r1 = arcR + Math.max(4, R * 0.09);
    ctx.strokeStyle = isMajor ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.18)';
    ctx.lineWidth = isMajor ? 1.3 : 0.8;
    ctx.beginPath();
    ctx.moveTo(cx + cos * r0, cy + sin * r0);
    ctx.lineTo(cx + cos * r1, cy + sin * r1);
    ctx.stroke();

    if (isMajor) {
      if (showLabels && (ti % labelSkip === 0)) {
        const lr = arcR - Math.max(11, R * 0.17);
        const digits = decideGaugeDigits(step, span);
        const label = Math.abs(step) < 1 ? v.toFixed(Math.min(2, Math.max(1, digits))) : Math.round(v).toString();
        ctx.fillStyle = 'rgba(201,209,217,0.72)';
        ctx.fillText(label, cx + cos * lr, cy + sin * lr);
      }
      ti++;
    }
  }

  if (isFinite(s.max) && s.max > min && s.max <= max + span * 0.01) {
    const pa = angleFor(s.max);
    const pr = arcR + Math.max(5, R * 0.1);
    const px = cx + Math.cos(pa) * pr;
    const py = cy + Math.sin(pa) * pr;
    ctx.fillStyle = '#ffb020';
    ctx.beginPath();
    ctx.arc(px, py, Math.max(2, R * 0.03), 0, Math.PI * 2);
    ctx.fill();
  }

  const curVal = interpolateValue(s.values, currentFloatIndex, N);
  const valDigits = decideGaugeDigits(step, span);
  const hasVal = curVal !== null && isFinite(curVal);

  const hasCompare = s.compareValue !== undefined && s.compareValue !== null && isFinite(s.compareValue);

  // Основная стрелка A
  if (hasVal) {
    const ang = angleFor(curVal);
    const cos = Math.cos(ang), sin = Math.sin(ang);
    const tipR = arcR - Math.max(6, R * 0.06);
    const tailR = -R * 0.12;
    const halfBase = Math.max(2.2, R * 0.045);

    ctx.fillStyle = s.color;
    ctx.beginPath();
    ctx.moveTo(cx + cos * tipR, cy + sin * tipR);
    ctx.lineTo(cx + cos * tailR - sin * halfBase, cy + sin * tailR + cos * halfBase);
    ctx.lineTo(cx + cos * tailR + sin * halfBase, cy + sin * tailR - cos * halfBase);
    ctx.closePath();
    ctx.fill();
  }

  // Вторая стрелка B (тонкая голубая)
  if (hasCompare) {
    const angB = angleFor(s.compareValue);
    const cosB = Math.cos(angB), sinB = Math.sin(angB);
    const tipRB = arcR - Math.max(6, R * 0.08);
    const tailRB = -R * 0.06;
    ctx.strokeStyle = 'rgba(78, 201, 255, 0.9)';
    ctx.lineWidth = Math.max(1.5, R * 0.025);
    ctx.beginPath();
    ctx.moveTo(cx + cosB * tailRB, cy + sinB * tailRB);
    ctx.lineTo(cx + cosB * tipRB, cy + sinB * tipRB);
    ctx.stroke();
  }

  // Ступица
  ctx.fillStyle = '#1b222c';
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(6, R * 0.11), 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = s.color;
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(2.2, R * 0.045), 0, Math.PI * 2);
  ctx.fill();

  // Цифровое значение A
  const valY = cy + R * 0.62;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = hasVal ? '#e6edf3' : '#586069';
  ctx.font = `700 ${Math.max(13, R * 0.26)}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  ctx.fillText(hasVal ? fmt(curVal, valDigits) : '—', cx, valY);

  if (hasCompare) {
    ctx.fillStyle = '#4ec9ff';
    ctx.font = `${Math.max(8, R * 0.11)}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    ctx.fillText(`B: ${fmt(s.compareValue, valDigits)}`, cx, valY + Math.max(9, R * 0.17));
  }

  if (s.unit) {
    ctx.fillStyle = '#8b949e';
    ctx.font = `${Math.max(9, R * 0.12)}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    const unitOffset = hasCompare ? Math.max(18, R * 0.32) : Math.max(10, R * 0.2);
    ctx.fillText(s.unit, cx, valY + unitOffset);
  }
}

export function renderGauges(ctx, opts) {
  const { w, h, N, currentFloatIndex, series, thresholds } = opts;
  const pad = 10;

  if (!series || series.length === 0) {
    ctx.fillStyle = '#586069';
    ctx.font = '13px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Выберите каналы слева для отображения приборов', w / 2, h / 2);
    return;
  }

  const MAX_GAUGES = 12;
  const visible = series.slice(0, MAX_GAUGES);
  const { cols, rows } = chooseGrid(visible.length, w, h);

  const cellW = (w - pad * 2) / cols;
  const cellH = (h - pad * 2) / rows;

  visible.forEach((s, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = pad + col * cellW;
    const y = pad + row * cellH;
    drawGauge(ctx, x, y, cellW, cellH, s, N, currentFloatIndex, thresholds);
  });

  if (series.length > MAX_GAUGES) {
    ctx.fillStyle = 'rgba(139,148,158,0.85)';
    ctx.font = '11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`+${series.length - MAX_GAUGES} каналов скрыто`, w - 12, h - 8);
  }
}
