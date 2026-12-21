// Автопоиск событий по логу: Knock, отсечка, перегрев, передув, бедная/богатая смесь под наддувом.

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

export function detectEvents(series, time) {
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
    addRun('knock', knockS.values, (i, v) => v > 2,
      v => `Knock: ${v.toFixed(1)}`,
      v => v > 5 ? 'high' : 'medium');
  }

  // Rev limiter (если максимум RPM > 4000)
  const rpmS = findSeries(series, [/^rpm$/i, /оборот/i, /engine.?speed/i]);
  if (rpmS) {
    const maxRpm = maxFinite(rpmS.values);
    if (maxRpm && maxRpm > 4000) {
      const thr = maxRpm * 0.97;
      addRun('rev', rpmS.values, (i, v) => v >= thr,
        v => `Отсечка: ${v.toFixed(0)} RPM`,
        () => 'medium', 2);
    }
  }

  // Coolant
  const coolS = findSeries(series, [/coolant/i]);
  if (coolS) {
    addRun('coolant', coolS.values, (i, v) => v > 105,
      v => `Темп ОЖ: ${v.toFixed(0)}°C`,
      v => v > 110 ? 'high' : 'medium');
  }

  // Injector duty
  const dutyS = findSeries(series, [/inj.*duty/i, /^duty$/i]);
  if (dutyS) {
    addRun('duty', dutyS.values, (i, v) => v > 90,
      v => `Форсунки: ${v.toFixed(0)}%`,
      v => v > 95 ? 'high' : 'medium');
  }

  // Battery
  const batS = findSeries(series, [/battery/i, /напряж/i]);
  if (batS) {
    addRun('battery_low', batS.values, (i, v) => v < 11.5,
      v => `Низкое напряжение: ${v.toFixed(1)} V`, () => 'medium');
    addRun('battery_high', batS.values, (i, v) => v > 15.5,
      v => `Высокое напряжение: ${v.toFixed(1)} V`, () => 'medium');
  }

  // Lean / rich under boost
  const mapS = findSeries(series, [/\bmap\b/i, /manifold.*press/i, /дад/i]);
  const afrS = findSeries(series, [/wideband/i, /^afr$/i, /^wb\d*$/i, /air.?fuel/i]);
  if (mapS && afrS) {
    addRun('lean_boost', afrS.values,
      (i, v) => Number.isFinite(mapS.values[i]) && mapS.values[i] > 130 && v > 16.0,
      v => `Бедная смесь под наддувом: AFR ${v.toFixed(1)}`, () => 'high');
    addRun('rich_boost', afrS.values,
      (i, v) => Number.isFinite(mapS.values[i]) && mapS.values[i] > 130 && v < 9.5,
      v => `Богатая смесь под наддувом: AFR ${v.toFixed(1)}`, () => 'medium');
  }

  // Overboost
  const boostS = findSeries(series, [/^boost$/i]);
  if (boostS) {
    addRun('overboost', boostS.values, (i, v) => v > 180,
      v => `Передув: ${v.toFixed(0)} kPa`,
      v => v > 220 ? 'high' : 'medium');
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
