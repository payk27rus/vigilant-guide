import { DEFAULT_THRESHOLDS } from './config.mjs';

function findSeries(series, patterns) {
  for (const re of patterns) {
    for (const s of series) {
      if (s && s.name && re.test(s.name) && s.values && s.values.length) return s;
    }
  }
  return null;
}

function maxFinite(values) {
  let mx = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (Number.isFinite(v) && v > mx) mx = v;
  }
  return mx === -Infinity ? null : mx;
}

export function detectEvents(series, time, thresholds = {}) {
  const t = { ...DEFAULT_THRESHOLDS, ...thresholds };
  const N = time ? time.length : 0;
  if (!N || !series || !series.length) return [];
  const out = [];

  const addRun = (type, primaryValues, cond, labelFn, sevFn, minRun = 1) => {
    let inRun = false, bestIdx = -1, bestVal = -Infinity, runLen = 0;
    for (let i = 0; i <= N; i++) {
      const v = i < N ? primaryValues[i] : NaN;
      const ok = i < N && Number.isFinite(v) && cond(i, v);
      if (ok) {
        if (!inRun) { inRun = true; bestIdx = i; bestVal = v; runLen = 0; }
        runLen++;
        if (v > bestVal) { bestVal = v; bestIdx = i; }
      } else if (inRun) {
        if (runLen >= minRun) {
          out.push({
            index: bestIdx,
            time: time[bestIdx],
            type,
            label: labelFn(bestVal, bestIdx),
            value: bestVal,
            severity: sevFn(bestVal),
          });
        }
        inRun = false;
      }
    }
  };

  // Knock
  const knockS = findSeries(series, [/knock/i]);
  if (knockS) {
    addRun('knock', knockS.values,
      (i, v) => v > t.knockWarn,
      v => `Knock: ${v.toFixed(1)} (порог ${t.knockWarn})`,
      v => v >= t.knockDanger ? 'high' : 'medium');
  }

  // Rev limiter
  const rpmS = findSeries(series, [/^rpm$/i, /оборот/i, /engine.?speed/i]);
  if (rpmS) {
    const maxRpm = maxFinite(rpmS.values);
    const thr = t.rpmRedline > 0
      ? t.rpmRedline * 0.98
      : (maxRpm && maxRpm > 4000 ? maxRpm * 0.97 : null);
    if (thr !== null) {
      addRun('rev', rpmS.values,
        (i, v) => v >= thr,
        v => `Отсечка: ${v.toFixed(0)} RPM (лимит ${t.rpmRedline > 0 ? t.rpmRedline : 'авто'})`,
        () => 'medium', 2);
    }
  }

  // Coolant
  const coolS = findSeries(series, [/coolant/i]);
  if (coolS) {
    addRun('coolant', coolS.values,
      (i, v) => v > t.coolantWarn,
      v => `Темп ОЖ: ${v.toFixed(0)}°C (порог ${t.coolantWarn}°C)`,
      v => v > t.coolantDanger ? 'high' : 'medium');
  }

  // Injector duty
  const dutyS = findSeries(series, [/inj.*duty/i, /^duty$/i]);
  if (dutyS) {
    addRun('duty', dutyS.values,
      (i, v) => v > t.dutyWarn,
      v => `Форсунки: ${v.toFixed(0)}% (порог ${t.dutyWarn}%)`,
      v => v > t.dutyDanger ? 'high' : 'medium');
  }

  // Battery
  const batS = findSeries(series, [/battery/i, /напряж/i]);
  if (batS) {
    addRun('battery_low', batS.values,
      (i, v) => v < t.batteryLow,
      v => `Низкое напряжение: ${v.toFixed(1)} V (< ${t.batteryLow} V)`,
      () => 'medium');
    addRun('battery_high', batS.values,
      (i, v) => v > t.batteryHigh,
      v => `Высокое напряжение: ${v.toFixed(1)} V (> ${t.batteryHigh} V)`,
      () => 'medium');
  }

  // Lean / rich under boost
  const mapS = findSeries(series, [/\bmap\b/i, /manifold.*press/i, /дад/i]);
  const afrS = findSeries(series, [/wideband/i, /^afr$/i, /^wb\d*$/i, /air.?fuel/i]);
  if (mapS && afrS) {
    addRun('lean_boost', afrS.values,
      (i, v) => Number.isFinite(mapS.values[i]) && mapS.values[i] > t.boostStart && v > t.afrLean,
      v => `Бедная смесь под наддувом: AFR ${v.toFixed(1)} (> ${t.afrLean})`,
      () => 'high');
    addRun('rich_boost', afrS.values,
      (i, v) => Number.isFinite(mapS.values[i]) && mapS.values[i] > t.boostStart && v < t.afrRich,
      v => `Богатая смесь под наддувом: AFR ${v.toFixed(1)} (< ${t.afrRich})`,
      () => 'medium');
  }

  // Overboost (виртуальный Boost, кПа)
  const boostS = findSeries(series, [/^boost$/i]);
  if (boostS) {
    addRun('overboost', boostS.values,
      (i, v) => v > t.boostOverWarn,
      v => `Передув: ${v.toFixed(0)} kPa (порог ${t.boostOverWarn})`,
      v => v > t.boostOverDanger ? 'high' : 'medium');
  }

  // Дедуп одинаковых типов в пределах 0.5 с
  out.sort((a, b) => a.time - b.time);
  const lastByType = new Map();
  const dedup = [];
  for (const ev of out) {
    const last = lastByType.get(ev.type);
    if (last !== undefined && ev.time - last < 0.5) continue;
    lastByType.set(ev.type, ev.time);
    dedup.push(ev);
  }
  return dedup;
}
