import { getState, subscribe } from '../core/store.mjs';

const PATTERNS = {
  hp: [
    /^hp$/i, /^hp[\s_(\-]/i,
    /^power$/i, /^power[\s_(\-]/i,
    /engine.*power/i,
    /мощност/i,
    /^л\.?\s?с\.?$/i,
  ],
  maf: [
    /^maf$/i, /^maf[\d\s_(\-]/i,
    /mass.?air/i, /air.?flow/i,
    /воздух/i, /расход.*возд/i,
  ],
  map: [
    /^map$/i, /^map[\s_(\-]/i, /\bmap\s*\(/i,
    /manifold/i, /\bboost\b/i,
    /наддув/i,
    /абс\.?\s*давлен/i,
    /\bдад\b/i,
  ],
  rpm: [
    /^rpm$/i, /^rpm[\s_(\-]/i,
    /оборот/i,
    /\bn[_ ]?rpm\b/i,
  ],
};

function findSeries(series, patterns) {
  for (const p of patterns) {
    const s = series.find(x => x.name && p.test(x.name));
    if (s) return s;
  }
  return null;
}

function maxFinite(values) {
  let mx = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v !== null && v !== undefined && isFinite(v) && v > mx) mx = v;
  }
  return mx === -Infinity ? null : mx;
}

// Если в канале MAP есть сильно отрицательные значения — это gauge-давление
// (например -70 кПа на ХХ у NA), нужно прибавлять атмосферу.
function hasStrongNegative(values) {
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v !== null && v < -20) return true;
  }
  return false;
}

/* ===== НОРМАЛИЗАЦИЯ ЕДИНИЦ ===== */

function mafToGps(series, maxVal) {
  const u = (series.unit || '').toLowerCase().trim();
  if (u.includes('kg/h') || u.includes('кг/ч') || u.includes('kg/hr')) {
    return { value: maxVal / 3.6, reason: 'kg/h → г/с' };
  }
  if (u.includes('lb/min') || (u.includes('lb') && u.includes('min'))) {
    return { value: maxVal * 7.56, reason: 'lb/min → г/с' };
  }
  if (u.includes('g/s') || u.includes('г/с') || u.includes('gm/s')) {
    return { value: maxVal, reason: 'г/с' };
  }
  // эвристика по величине, если единица пустая
  if (maxVal > 500 && maxVal < 10000) {
    return { value: maxVal / 3.6, reason: 'auto kg/h → г/с' };
  }
  return { value: maxVal, reason: 'assume г/с' };
}

function mapFactor(series, maxVal) {
  const u = (series.unit || '').toLowerCase().trim();
  if (u.includes('psi')) return { factor: 6.895, reason: 'psi → кПа' };
  if (u.includes('inhg') || u.includes('in.hg')) return { factor: 3.386, reason: 'inHg → кПа' };
  if (u.includes('kpa') || u.includes('кпа')) return { factor: 1, reason: 'кПа' };
  if (u.includes('hpa') || u.includes('mbar')) return { factor: 0.1, reason: 'hPa → кПа' };
  if (u.includes('bar') || u.includes('бар')) return { factor: 100, reason: 'bar → кПа' };
  if (u === 'pa' || u.endsWith(' pa')) return { factor: 0.001, reason: 'Pa → кПа' };
  if (maxVal !== null) {
    if (maxVal < 5) return { factor: 100, reason: 'auto bar → кПа' };
    if (maxVal > 500 && maxVal < 5000) return { factor: 0.1, reason: 'auto hPa → кПа' };
    if (maxVal > 5000) return { factor: 0.001, reason: 'auto Pa → кПа' };
  }
  return { factor: 1, reason: 'assume кПа' };
}

/* ===== ОЦЕНКА HP / ВОЗДУХА ===== */

const GPS_PER_HP = 0.8;            // ~0.8 г/с воздуха на 1 л.с. на пике
const AIR_DENSITY_DIVISOR = 10332; // MAP_кПа×V_L×RPM×VE / 10332 = г/с при T=300K, R=287
const DEFAULT_VE = 0.9;            // VE на пике мощности, чуть выше 0.85
const ATM_KPA = 101.3;

function estimatePeakHP(state) {
  const { DATA, ENGINE_CONFIG } = state;
  const series = DATA.series || [];
  if (series.length === 0) return null;

  // 1) Явный канал HP / Power
  const hpS = findSeries(series, PATTERNS.hp);
  if (hpS) {
    const m = maxFinite(hpS.values);
    if (m !== null && m > 0) {
      return { value: m, source: hpS.name, method: 'channel',
               detail: `канал ${hpS.name}: max=${m.toFixed(1)} HP` };
    }
  }

  // 2) MAF → HP
  const mafS = findSeries(series, PATTERNS.maf);
  if (mafS) {
    const maxMaf = maxFinite(mafS.values);
    if (maxMaf !== null && maxMaf > 0) {
      const norm = mafToGps(mafS, maxMaf);
      const hp = norm.value / GPS_PER_HP;
      return {
        value: hp,
        source: mafS.name,
        method: 'MAF',
        detail: `${mafS.name} max=${maxMaf.toFixed(1)} (${norm.reason}) → ` +
                `${norm.value.toFixed(1)} г/с / ${GPS_PER_HP} г/с/HP = ${hp.toFixed(0)} HP`,
      };
    }
  }

  // 3) MAP × RPM (speed-density)
  const mapS = findSeries(series, PATTERNS.map);
  const rpmS = findSeries(series, PATTERNS.rpm);
  if (mapS && rpmS) {
    const maxMap = maxFinite(mapS.values);
    if (maxMap !== null && maxMap > 0) {
      const { factor, reason } = mapFactor(mapS, maxMap);
      const gauge = hasStrongNegative(mapS.values);
      const dispL = Number(ENGINE_CONFIG?.displacement) || 2.0;

      const N = Math.min(mapS.values.length, rpmS.values.length);
      let best = null;
      let bestIdx = -1;
      for (let i = 0; i < N; i++) {
        const mapRaw = mapS.values[i];
        const rpm = rpmS.values[i];
        if (mapRaw == null || rpm == null || !isFinite(mapRaw) || !isFinite(rpm)) continue;
        if (rpm <= 0) continue;
        let mapKpa = mapRaw * factor;
        if (gauge) mapKpa += ATM_KPA;
        if (mapKpa <= 0) continue;
        const airGps = (mapKpa * dispL * rpm * DEFAULT_VE) / AIR_DENSITY_DIVISOR;
        const hp = airGps / GPS_PER_HP;
        if (best === null || hp > best) { best = hp; bestIdx = i; }
      }
      if (best !== null && bestIdx >= 0) {
        let mapKpaAtBest = mapS.values[bestIdx] * factor;
        if (gauge) mapKpaAtBest += ATM_KPA;
        const rpmAtBest = rpmS.values[bestIdx];
        return {
          value: best,
          source: `${mapS.name} × ${rpmS.name}`,
          method: 'MAP×RPM',
          detail: `${mapS.name} (${reason}${gauge ? ', +atm' : ''}) @ ` +
                  `${mapKpaAtBest.toFixed(0)} кПа × ${rpmAtBest.toFixed(0)} RPM, ` +
                  `Disp=${dispL}L, VE=${DEFAULT_VE} → ${best.toFixed(0)} HP`,
        };
      }
    }
  }

  return null;
}

function estimatePeakAir(state) {
  const series = state.DATA.series || [];

  const mafS = findSeries(series, PATTERNS.maf);
  if (mafS) {
    const maxMaf = maxFinite(mafS.values);
    if (maxMaf !== null && maxMaf > 0) {
      const norm = mafToGps(mafS, maxMaf);
      return { value: norm.value, unit: 'г/с', source: mafS.name, kind: 'MAF', reason: norm.reason };
    }
  }

  const mapS = findSeries(series, PATTERNS.map);
  if (mapS) {
    const maxMap = maxFinite(mapS.values);
    if (maxMap !== null) {
      const { factor, reason } = mapFactor(mapS, maxMap);
      const gauge = hasStrongNegative(mapS.values);
      let maxKpa = maxMap * factor;
      if (gauge) maxKpa += ATM_KPA;
      return { value: maxKpa, unit: 'кПа', source: mapS.name, kind: 'MAP',
               reason: reason + (gauge ? ' + atm' : '') };
    }
  }

  return null;
}

function fmt(n, digits = 0) {
  return Number.isFinite(n) ? n.toFixed(digits) : '—';
}

export function mountPeaks() {
  const hpValEl  = document.querySelector('#maxHP .max-val');
  const airValEl = document.querySelector('#maxAir .max-val');
  const metaEl   = document.getElementById('metaInfo');

  function update() {
    const state = getState();
    const { N, DATA } = state;

    if (N === 0) {
      if (hpValEl)  { hpValEl.textContent  = '—'; hpValEl.title  = ''; }
      if (airValEl) { airValEl.textContent = '—'; airValEl.title = ''; }
      if (metaEl)   metaEl.textContent = '—';
      return;
    }

    const hp  = estimatePeakHP(state);
    const air = estimatePeakAir(state);

    if (hpValEl) {
      hpValEl.textContent = hp ? `${fmt(hp.value)} HP` : '—';
      hpValEl.title = hp
        ? `${hp.detail}\nИсточник: ${hp.source} (${hp.method})`
        : 'Нет подходящих каналов (нужен HP/Power, MAF или MAP+RPM)';
    }
    if (airValEl) {
      airValEl.textContent = air ? `${fmt(air.value, 1)} ${air.unit}` : '—';
      airValEl.title = air
        ? `${air.source} (${air.kind}, ${air.reason})`
        : 'Нет подходящих каналов (MAF или MAP)';
    }

    if (metaEl) {
      const dur = DATA.time.length ? DATA.time[DATA.time.length - 1] : 0;
      metaEl.textContent = `${DATA.series.length} каналов · ${N} точек · ${dur.toFixed(1)} c`;
    }

    if (hp)  console.debug('[peaks] HP:',  hp.method, hp.detail);
    if (air) console.debug('[peaks] air:', air.kind, air.reason, air.value.toFixed(1), air.unit);
  }

  subscribe((state, changed) => {
    if (changed.includes('DATA') || changed.includes('N') || changed.includes('ENGINE_CONFIG')) {
      update();
    }
  });

  update();
}
