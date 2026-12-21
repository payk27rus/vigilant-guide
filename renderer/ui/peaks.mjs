import { getState, subscribe } from '../core/store.mjs';

const MAF_PATTERNS = [/^maf$/i, /mass.?air/i, /air.?flow/i, /возд/i, /расход/i];
const MAP_PATTERNS = [/^map$/i, /boost/i, /наддув/i, /давлен/i];
const RPM_PATTERNS = [/^rpm$/i, /оборот/i, /n[_,\s]?rpm/i];
const HP_PATTERNS  = [/^hp$/i, /power/i, /мощност/i, /л\.?с\.?/i];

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

function fmt(n, digits = 0) {
  return Number.isFinite(n) ? n.toFixed(digits) : '—';
}

function estimatePeakHP(state) {
  const { DATA, ENGINE_CONFIG } = state;
  const series = DATA.series || [];

  // 1) Явный канал HP / Power
  const hpS = findSeries(series, HP_PATTERNS);
  if (hpS) {
    const m = maxFinite(hpS.values);
    if (m !== null) return { value: m, unit: 'HP', source: 'channel' };
  }

  // 2) MAF (г/с) → HP ≈ MAF / 0.8
  const mafS = findSeries(series, MAF_PATTERNS);
  if (mafS) {
    const m = maxFinite(mafS.values);
    if (m !== null && m > 0) {
      return { value: m / 0.8, unit: 'HP', source: 'MAF' };
    }
  }

  // 3) Speed-density: MAP + RPM + объём
  const mapS = findSeries(series, MAP_PATTERNS);
  const rpmS = findSeries(series, RPM_PATTERNS);
  if (mapS && rpmS) {
    const dispL = Number(ENGINE_CONFIG?.displacement) || 2.0;
    const VE = 0.85;
    const N = Math.min(mapS.values.length, rpmS.values.length);
    let best = null;
    for (let i = 0; i < N; i++) {
      const map = mapS.values[i];
      const rpm = rpmS.values[i];
      if (map == null || rpm == null || !isFinite(map) || !isFinite(rpm)) continue;
      if (map <= 0 || rpm <= 0) continue;
      // air g/s ≈ MAP_kPa × disp_L × RPM × 0.01188 × VE / 120
      const airGps = map * dispL * rpm * 0.01188 * VE / 120;
      const hp = airGps / 0.8;
      if (best === null || hp > best) best = hp;
    }
    if (best !== null) return { value: best, unit: 'HP', source: 'MAP×RPM' };
  }

  return null;
}

function estimatePeakAir(state) {
  const series = state.DATA.series || [];

  const mafS = findSeries(series, MAF_PATTERNS);
  if (mafS) {
    const m = maxFinite(mafS.values);
    if (m !== null) return { value: m, unit: mafS.unit || 'г/с', source: 'MAF' };
  }

  const mapS = findSeries(series, MAP_PATTERNS);
  if (mapS) {
    const m = maxFinite(mapS.values);
    if (m !== null) return { value: m, unit: mapS.unit || 'кПа', source: 'MAP' };
  }

  return null;
}

export function mountPeaks() {
  const hpValEl  = document.querySelector('#maxHP .max-val');
  const airValEl = document.querySelector('#maxAir .max-val');
  const metaEl   = document.getElementById('metaInfo');

  function update() {
    const state = getState();
    const { N, DATA } = state;

    if (N === 0) {
      if (hpValEl)  hpValEl.textContent  = '—';
      if (airValEl) airValEl.textContent = '—';
      if (metaEl)   metaEl.textContent   = '—';
      return;
    }

    const hp  = estimatePeakHP(state);
    const air = estimatePeakAir(state);

    if (hpValEl)  hpValEl.textContent  = hp ? `${fmt(hp.value)} HP` : '—';
    if (airValEl) {
      if (!air) airValEl.textContent = '—';
      else airValEl.textContent = air.source === 'MAF'
        ? `${fmt(air.value, 1)} ${air.unit}`
        : `${fmt(air.value, 0)} ${air.unit}`;
    }

    if (metaEl) {
      const dur = DATA.time.length ? DATA.time[DATA.time.length - 1] : 0;
      metaEl.textContent = `${DATA.series.length} каналов · ${N} точек · ${dur.toFixed(1)} c`;
    }
  }

  subscribe((state, changed) => {
    if (changed.includes('DATA') || changed.includes('N') || changed.includes('ENGINE_CONFIG')) {
      update();
    }
  });

  update();
}
