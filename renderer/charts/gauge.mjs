import { interpolateValue } from './viewport.mjs';
import { DEFAULT_THRESHOLDS } from '../core/config.mjs';

const ATM_KPA = 101.325;

const ZONE_WARN = 'rgba(255, 140, 0, 0.9)';
const ZONE_DANGER = 'rgba(255, 42, 42, 0.95)';

const ILLUM_GREEN = 'rgba(70, 255, 130, 0.85)';
const ILLUM_GREEN_SOFT = 'rgba(70, 255, 130, 0.35)';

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

export function getGaugeZones(name, unit, min, max, thresholds = {}) {
  const t = { ...DEFAULT_THRESHOLDS, ...thresholds };
  const zones = [];
  const u = (unit || '').toLowerCase();
  const n = name || '';

  const push = (from, to, color) => {
    const a = Math.max(min, from);
    const b = Math.min(max, to);
    if (b > a) zones.push({ from: a, to: b, color });
  };

  if (/rpm|оборот/i.test(n)) {
    if (max >= 3500) {
      const redline = t.rpmRedline > 0 ? t.rpmRedline : (max >= 7000 ? 6500 : max * 0.9);
      const warnLine = redline * 0.86;
      push(warnLine, redline, ZONE_WARN);
      push(redline, max, ZONE_DANGER);
    }
    return zones;
  }

  if (/coolant/i.test(n) || (/temp/i.test(n) && /coolant|охлажд/i.test(n))) {
    const isF = /°?\s*f\b|fahrenheit/i.test(u);
    const warn = isF ? t.coolantWarn * 9 / 5 + 32 : t.coolantWarn;
    const danger = isF ? t.coolantDanger * 9 / 5 + 32 : t.coolantDanger;
    push(warn, danger, ZONE_WARN);
    push(danger, max, ZONE_DANGER);
    return zones;
  }

  if (/knock/i.test(n)) {
    push(t.knockWarn, t.knockDanger, ZONE_WARN);
    push(t.knockDanger, max, ZONE_DANGER);
    return zones;
  }

  if (/duty/i.test(n)) {
    push(t.dutyWarn, t.dutyDanger, ZONE_WARN);
    push(t.dutyDanger, max, ZONE_DANGER);
    return zones;
  }

  if (/afr|wideband|lambda/i.test(n)) {
    if (max <= 2.5) {
      push(1.03, 1.15, ZONE_WARN);
      push(1.15, max, ZONE_DANGER);
    } else {
      push(15.0, t.afrLean, ZONE_WARN);
      push(t.afrLean, max, ZONE_DANGER);
      if (min < t.afrRich) push(min, t.afrRich, ZONE_WARN);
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
    if (isPsi) { warn /= 6.89476; danger /= 6.89476; }
    else if (isBar) { warn /= 100; danger /= 100; }
    if (danger > min && warn < max) {
      push(warn, danger, ZONE_WARN);
      push(danger, max, ZONE_DANGER);
    }
    return zones;
  }

  return zones;
}

function getSeverity(zones, value) {
  let sev = null;
  for (const z of zones) {
    if (value >= z.from && value <= z.to) {
      if (z.color === ZONE_DANGER) return 'danger';
      if (z.color === ZONE_WARN) sev = 'warn';
    }
  }
  return sev;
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
  const isRpm = /rpm|оборот/i.test(s.name || '');
  const targetTicks = isRpm ? 8 : 5;
  const { min, max, step } = niceScale(s.min, s.max, targetTicks);
  const span = max - min || 1;

  const curVal = interpolateValue(s.values, currentFloatIndex, N);
  const hasVal = curVal !== null && Number.isFinite(curVal);
  const zones = getGaugeZones(s.name, s.unit, min, max, thresholds);
  const severity = hasVal ? getSeverity(zones, curVal) : null;

  const headerH = 18;
  const availH = ch - headerH - 4;
  const cx = x + cw / 2;
  const cy = y + headerH + availH / 2;
  const R = Math.max(26, Math.min(cw * 0.43, availH * 0.46, 140));

  // Заголовок
  const titleY = y + 10;
  const dotR = Math.max(2, R * 0.028);
  ctx.fillStyle = s.color;
  ctx.beginPath();
  ctx.arc(x + 10, titleY, dotR, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = `700 ${Math.max(9, R * 0.10)}px "Arial Narrow", "DIN Alternate", system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#bfe8cb';
  ctx.fillText(s.name, x + 16, titleY, cw - 22);

  // Тень под прибором
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.85)';
  ctx.shadowBlur = R * 0.14;
  ctx.shadowOffsetY = R * 0.05;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fillStyle = '#06080b';
  ctx.fill();
  ctx.restore();

  // Металлический обод
  const bezelGrad = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
  bezelGrad.addColorStop(0, '#5c636c');
  bezelGrad.addColorStop(0.22, '#1b1f24');
  bezelGrad.addColorStop(0.5, '#3c424a');
  bezelGrad.addColorStop(0.78, '#111418');
  bezelGrad.addColorStop(1, '#282d33');
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fillStyle = bezelGrad;
  ctx.fill();

  // Циферблат с зелёной подсветкой
  const faceR = R * 0.86;
  const faceGrad = ctx.createRadialGradient(cx, cy, faceR * 0.10, cx, cy, faceR);
  faceGrad.addColorStop(0, '#0a2113');
  faceGrad.addColorStop(0.55, '#06140b');
  faceGrad.addColorStop(1, '#010302');
  ctx.beginPath();
  ctx.arc(cx, cy, faceR, 0, Math.PI * 2);
  ctx.fillStyle = faceGrad;
  ctx.fill();

  // Внутренняя зелёная подсветка по ободу циферблата
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, faceR * 0.96, 0, Math.PI * 2);
  ctx.strokeStyle = severity === 'danger'
    ? 'rgba(255, 42, 42, 0.45)'
    : (severity === 'warn' ? 'rgba(255, 140, 0, 0.4)' : ILLUM_GREEN_SOFT);
  ctx.lineWidth = Math.max(2, R * 0.035);
  ctx.shadowColor = severity === 'danger'
    ? 'rgba(255, 42, 42, 0.9)'
    : (severity === 'warn' ? 'rgba(255, 140, 0, 0.8)' : 'rgba(70, 255, 130, 0.7)');
  ctx.shadowBlur = R * 0.12;
  ctx.stroke();
  ctx.restore();

  // Тонкая зелёная подсветка-градиент у центра
  ctx.save();
  const innerGlow = ctx.createRadialGradient(cx, cy, 0, cx, cy, faceR);
  innerGlow.addColorStop(0, 'rgba(70, 255, 130, 0.16)');
  innerGlow.addColorStop(0.55, 'rgba(70, 255, 130, 0.05)');
  innerGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.beginPath();
  ctx.arc(cx, cy, faceR, 0, Math.PI * 2);
  ctx.fillStyle = innerGlow;
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(cx, cy, faceR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(120, 255, 170, 0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Красное свечение при опасности
  if (severity === 'danger') {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.015, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 42, 42, 0.55)';
    ctx.lineWidth = Math.max(2, R * 0.035);
    ctx.shadowColor = 'rgba(255, 42, 42, 0.9)';
    ctx.shadowBlur = R * 0.14;
    ctx.stroke();
    ctx.restore();
  }

  const startA = Math.PI * 0.75;
  const endA = Math.PI * 2.25;
  const sweep = endA - startA;
  const angleFor = v => startA + ((Math.max(min, Math.min(max, v)) - min) / span) * sweep;

  const arcR = faceR * 0.82;

  // Фоновая дуга
  ctx.beginPath();
  ctx.arc(cx, cy, arcR, startA, endA);
  ctx.strokeStyle = 'rgba(70, 255, 130, 0.14)';
  ctx.lineWidth = Math.max(3, R * 0.045);
  ctx.stroke();

  // Цветные зоны
  for (const z of zones) {
    const a0 = angleFor(z.from);
    const a1 = angleFor(z.to);
    if (a1 <= a0) continue;
    ctx.save();
    if (z.color === ZONE_DANGER) {
      ctx.shadowColor = 'rgba(255, 42, 42, 0.85)';
      ctx.shadowBlur = R * 0.07;
    }
    ctx.beginPath();
    ctx.arc(cx, cy, arcR, a0, a1);
    ctx.strokeStyle = z.color;
    ctx.lineWidth = Math.max(4, R * 0.06);
    ctx.lineCap = 'butt';
    ctx.stroke();
    ctx.restore();
  }

  // Деления и подписи
  const tickCount = Math.round((max - min) / step);
  const minorStep = step / 2;
  const majorLen = Math.max(5, R * 0.10);
  const minorLen = Math.max(2.5, R * 0.05);
  const labelR = arcR - Math.max(10, R * 0.18);
  const showLabels = R >= 34 && tickCount <= 12;
  const labelSkip = tickCount > 8 ? 2 : 1;

  let majorIdx = 0;
  for (let v = min; v <= max + step * 0.001; v += minorStep) {
    const isMajor = Math.abs(v / step - Math.round(v / step)) < 1e-6;
    const ang = angleFor(v);
    const cos = Math.cos(ang), sin = Math.sin(ang);

    const r0 = arcR - Math.max(2, R * 0.035);
    const r1 = arcR + (isMajor ? majorLen : minorLen);

    ctx.beginPath();
    ctx.moveTo(cx + cos * r0, cy + sin * r0);
    ctx.lineTo(cx + cos * r1, cy + sin * r1);
    if (isMajor) {
      ctx.strokeStyle = '#d8ffe4';
      ctx.lineWidth = Math.max(1.6, R * 0.022);
    } else {
      ctx.strokeStyle = 'rgba(170, 255, 195, 0.45)';
      ctx.lineWidth = Math.max(0.8, R * 0.011);
    }
    ctx.stroke();

    if (isMajor) {
      if (showLabels && (majorIdx % labelSkip === 0)) {
        const digits = decideGaugeDigits(step, span);
        const label = Math.abs(step) < 1
          ? v.toFixed(Math.min(2, Math.max(1, digits)))
          : Math.round(v).toString();
        ctx.save();
        ctx.font = `700 ${Math.max(8, R * 0.10)}px "Arial Narrow", "DIN Alternate", system-ui, sans-serif`;
        ctx.fillStyle = '#b9ffcb';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(70, 255, 130, 0.55)';
        ctx.shadowBlur = 3;
        ctx.fillText(label, cx + cos * labelR, cy + sin * labelR);
        ctx.restore();
      }
      majorIdx++;
    }
  }

  // Peak hold
  if (Number.isFinite(s.max) && s.max >= min && s.max <= max && s.max > min) {
    const pa = angleFor(s.max);
    const pr = arcR + Math.max(4, R * 0.09);
    const px = cx + Math.cos(pa) * pr;
    const py = cy + Math.sin(pa) * pr;
    ctx.save();
    ctx.fillStyle = '#ff9a1f';
    ctx.shadowColor = 'rgba(255, 154, 31, 0.8)';
    ctx.shadowBlur = 4;
    ctx.beginPath();
    ctx.arc(px, py, Math.max(2, R * 0.025), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Стрелка B (сравнение)
  const hasCompare = s.compareValue !== undefined && s.compareValue !== null && Number.isFinite(s.compareValue);
  if (hasCompare) {
    const angB = angleFor(s.compareValue);
    const cosB = Math.cos(angB), sinB = Math.sin(angB);
    const tipRB = arcR - Math.max(4, R * 0.06);
    const tailRB = -R * 0.06;
    ctx.save();
    ctx.strokeStyle = 'rgba(78, 201, 255, 0.9)';
    ctx.lineWidth = Math.max(1.5, R * 0.022);
    ctx.shadowColor = 'rgba(78, 201, 255, 0.7)';
    ctx.shadowBlur = 4;
    ctx.beginPath();
    ctx.moveTo(cx + cosB * tailRB, cy + sinB * tailRB);
    ctx.lineTo(cx + cosB * tipRB, cy + sinB * tipRB);
    ctx.stroke();
    ctx.restore();
  }

  // Основная стрелка
  if (hasVal) {
    const ang = angleFor(curVal);
    const cos = Math.cos(ang), sin = Math.sin(ang);
    const tipR = arcR - Math.max(4, R * 0.05);
    const tailR = -R * 0.14;
    const halfBase = Math.max(2, R * 0.042);

    ctx.save();
    ctx.shadowColor = severity === 'danger'
      ? 'rgba(255,42,42,0.9)'
      : (severity === 'warn' ? 'rgba(255,140,0,0.8)' : 'rgba(255,80,30,0.65)');
    ctx.shadowBlur = R * 0.08;
    ctx.fillStyle = severity === 'danger'
      ? '#ff2a2a'
      : (severity === 'warn' ? '#ff8c00' : '#ff4d1a');
    ctx.beginPath();
    ctx.moveTo(cx + cos * tipR, cy + sin * tipR);
    ctx.lineTo(cx + cos * tailR - sin * halfBase, cy + sin * tailR + cos * halfBase);
    ctx.lineTo(cx + cos * tailR + sin * halfBase, cy + sin * tailR - cos * halfBase);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = Math.max(0.7, R * 0.008);
    ctx.beginPath();
    ctx.moveTo(cx + cos * tipR, cy + sin * tipR);
    ctx.lineTo(cx + cos * tailR, cy + sin * tailR);
    ctx.stroke();
    ctx.restore();
  }

  // Ступица
  const hubR = R * 0.125;
  const hubGrad = ctx.createRadialGradient(cx - hubR * 0.3, cy - hubR * 0.3, hubR * 0.1, cx, cy, hubR);
  hubGrad.addColorStop(0, '#737a84');
  hubGrad.addColorStop(0.55, '#2b3036');
  hubGrad.addColorStop(1, '#0b0d10');
  ctx.beginPath();
  ctx.arc(cx, cy, hubR, 0, Math.PI * 2);
  ctx.fillStyle = hubGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, hubR * 0.36, 0, Math.PI * 2);
  ctx.fillStyle = '#080a0d';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.stroke();

  // Цифровое значение
  const valDigits = decideGaugeDigits(step, span);
  const valColor = severity === 'danger'
    ? '#ff3b1f'
    : (severity === 'warn' ? '#ffb020' : '#b9ffcb');

  const valY = cy + R * 0.42;
  ctx.save();
  ctx.font = `700 ${Math.max(13, R * 0.28)}px "DIN Alternate", "Arial Narrow", "Roboto Condensed", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = valColor;
  ctx.shadowColor = severity === 'danger'
    ? 'rgba(255,42,42,0.8)'
    : (severity === 'warn' ? 'rgba(255,176,32,0.7)' : 'rgba(70,255,130,0.7)');
  ctx.shadowBlur = 7;
  ctx.fillText(hasVal ? fmt(curVal, valDigits) : '—', cx, valY);
  ctx.restore();

  if (hasCompare) {
    ctx.save();
    ctx.font = `600 ${Math.max(8, R * 0.115)}px "Arial Narrow", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#4ec9ff';
    ctx.fillText(`B ${fmt(s.compareValue, valDigits)}`, cx, cy + R * 0.57);
    ctx.restore();
  }

  // Единицы
  if (s.unit) {
    ctx.save();
    ctx.font = `${Math.max(8, R * 0.11)}px "Arial Narrow", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(170, 255, 200, 0.65)';
    const unitY = hasCompare ? cy + R * 0.69 : cy + R * 0.57;
    ctx.fillText(s.unit, cx, unitY);
    ctx.restore();
  }

  // Небольшая надпись в стиле серии
  ctx.save();
  ctx.font = `600 ${Math.max(6, R * 0.075)}px "Arial Narrow", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(120, 255, 170, 0.35)';
  ctx.fillText('SPORT', cx, cy + R * 0.82);
  ctx.restore();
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
