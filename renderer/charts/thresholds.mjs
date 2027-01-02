const ATM_KPA = 101.325;

const COLOR_WARN = 'rgba(255, 176, 32, 0.8)';
const COLOR_DANGER = 'rgba(255, 107, 107, 0.85)';
const COLOR_INFO = 'rgba(78, 201, 255, 0.75)';

const EXCLUDE_PRESSURE = /fuel|топлив|oil|масл/i;

function inRange(v, min, max) {
  return Number.isFinite(v) && v >= min && v <= max;
}

export function getThresholdLines(name, unit, min, max, thresholds) {
  if (!thresholds || !name) return [];

  const n = String(name);
  const u = String(unit || '').toLowerCase();
  const out = [];

  const push = (value, color, label) => {
    if (!inRange(value, min, max)) return;
    out.push({ value, color, label });
  };

  if (/rpm|оборот/i.test(n)) {
    const redline = Number(thresholds.rpmRedline);
    if (Number.isFinite(redline) && redline > 0) {
      push(redline, COLOR_DANGER, `отсечка ${Math.round(redline)}`);
    }
    return out;
  }

  if (/coolant|охлажд/i.test(n)) {
    const warn = Number(thresholds.coolantWarn);
    const danger = Number(thresholds.coolantDanger);
    if (Number.isFinite(warn)) push(warn, COLOR_WARN, `ОЖ ${Math.round(warn)}`);
    if (Number.isFinite(danger)) push(danger, COLOR_DANGER, `ОЖ ${Math.round(danger)}`);
    return out;
  }

  if (/knock/i.test(n)) {
    const warn = Number(thresholds.knockWarn);
    const danger = Number(thresholds.knockDanger);
    if (Number.isFinite(warn)) push(warn, COLOR_WARN, `knock ${warn}`);
    if (Number.isFinite(danger)) push(danger, COLOR_DANGER, `knock ${danger}`);
    return out;
  }

  if (/duty/i.test(n)) {
    const warn = Number(thresholds.dutyWarn);
    const danger = Number(thresholds.dutyDanger);
    if (Number.isFinite(warn)) push(warn, COLOR_WARN, `${warn}%`);
    if (Number.isFinite(danger)) push(danger, COLOR_DANGER, `${danger}%`);
    return out;
  }

  if (/afr|wideband|lambda/i.test(n) && max > 2.5) {
    const lean = Number(thresholds.afrLean);
    const rich = Number(thresholds.afrRich);
    if (Number.isFinite(rich)) push(rich, COLOR_WARN, `богат ${rich}`);
    if (Number.isFinite(lean)) push(lean, COLOR_DANGER, `бедн ${lean}`);
    return out;
  }

  if (/\bmap\b|boost|наддув|давлен/i.test(n) && !EXCLUDE_PRESSURE.test(n)) {
    const isBoost = /boost|наддув/i.test(n);
    const isPsi = /psi/i.test(u) || (max > 5 && max < 45);
    const isBar = /bar|бар/i.test(u) || (max > 0.5 && max < 3.5);
    const absAdd = isBoost ? 0 : ATM_KPA;

    let warn = Number(thresholds.boostOverWarn) + absAdd;
    let danger = Number(thresholds.boostOverDanger) + absAdd;

    if (isPsi) { warn /= 6.89476; danger /= 6.89476; }
    else if (isBar) { warn /= 100; danger /= 100; }

    if (Number.isFinite(warn)) push(warn, COLOR_WARN, `передув ${Math.round(warn)}`);
    if (Number.isFinite(danger)) push(danger, COLOR_DANGER, `передув ${Math.round(danger)}`);
    return out;
  }

  if (/battery|напряж/i.test(n)) {
    const low = Number(thresholds.batteryLow);
    const high = Number(thresholds.batteryHigh);
    if (Number.isFinite(low)) push(low, COLOR_INFO, `${low} V`);
    if (Number.isFinite(high)) push(high, COLOR_INFO, `${high} V`);
    return out;
  }

  return out;
}
