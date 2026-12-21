import { getState, subscribe } from '../core/store.mjs';

// Ищем канал по возможным именам (MAF, MAP, HP и т.д.)
function findSeriesByName(series, patterns) {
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
    if (v !== null && isFinite(v) && v > mx) mx = v;
  }
  return mx === -Infinity ? null : mx;
}

// Оценка мощности по воздуху (MAF) или speed-density (MAP + RPM + объём)
function estimateHP(state) {
  const { DATA, ENGINE_CONFIG } = state;
  const series = DATA.series || [];

  // 1) Если в логе есть готовый канал мощности/HP
  const hpS = findSeriesByName(series, [/^hp$/i, /power/i, /мощност/i]);
  if (hpS) {
    const m = maxFinite(hpS.values);
    if (m !== null) return m;
  }

  // 2) Если есть MAF (г/с) — грубая оценка: ~0.8 г/с на 1 л.с.
  const mafS = findSeriesByName(series, [/maf/i, /air.*flow/i, /масс.*возд/i, /воздух/i]);
  if (mafS) {
    const m = maxFinite(mafS.values);
    if (m !== null && m > 0) return m / 0.8;
  }

  // 3) Speed-density оценка: MAP (кПа), RPM, объём (л), VE ~ 0.85
  const mapS = findSeriesByName(series, [/^map$/i, /boost/i, /наддув/i, /давлен/i]);
  const rpmS = findSeriesByName(series, [/^rpm$/i, /оборот/i]);
  if (mapS && rpmS) {
    const N = DATA.time.length;
    let best = null;
    const disp = ENGINE_CONFIG?.displacement || 2.0;
    for (let i = 0; i < N; i++) {
      const map = mapS.values[i];
      const rpm = rpmS.values[i];
      if (map === null || rpm === null || !isFinite(map) || !isFinite(rpm)) continue;
      // Очень грубая оценка л.с. для 4-тактного ДВС
      const hp = (rpm * map * disp * 0.85) / 12000;
      if (best === null || hp > best) best = hp;
    }
    if (best !== null) return best;
  }

  return null;
}

function peakAir(state) {
  const { DATA } = state;
  const series = DATA.series || [];

  const mafS = findSeriesByName(series, [/maf/i, /air/i, /возд/i]);
  if (mafS) {
    const m = maxFinite(mafS.values);
    if (m !== null) return { value: m, unit: mafS.unit || 'g/s' };
  }

  const mapS = findSeriesByName(series, [/^map$/i, /boost/i, /наддув/i]);
  if (mapS) {
    const m = maxFinite(mapS.values);
    if (m !== null) return { value: m, unit: mapS.unit || 'kPa' };
  }

  return null;
}

function setBar(el, pct, color) {
  if (!el) return;
  el.style.width = Math.max(0, Math.min(100, pct)) + '%';
  if (color) el.style.background = color;
}

export function mountPeaks() {
  // Ищем элементы по id или по data-атрибутам.
  // Если у тебя в index.html другие id — поправь эти селекторы.
  const hpValEl = document.getElementById('peakHpValue');
  const airValEl = document.getElementById('peakAirValue');
  const hpBarEl = document.getElementById('peakHpBar');
  const airBarEl = document.getElementById('peakAirBar');

  function update() {
    const state = getState();
    if (state.N === 0) {
      if (hpValEl) hpValEl.textContent = '—';
      if (airValEl) airValEl.textContent = '—';
      setBar(hpBarEl, 0, '#ff4d4d');
      setBar(airBarEl, 0, '#29b6f6');
      return;
    }

    const hp = estimateHP(state);
    const air = peakAir(state);

    if (hpValEl) hpValEl.textContent = hp !== null ? hp.toFixed(0) + ' HP' : '—';
    if (airValEl) airValEl.textContent = air !== null ? air.value.toFixed(1) + ' ' + air.unit : '—';

    // Полоски: шкала условная (для визуализации относительно 500 HP / 300 г/с)
    const hpMax = 500;
    const airMax = 300;
    setBar(hpBarEl, hp !== null ? (hp / hpMax) * 100 : 0, '#ff4d4d');
    setBar(airBarEl, air !== null ? (air.value / airMax) * 100 : 0, '#29b6f6');
  }

  subscribe((state, changed) => {
    if (changed.includes('DATA') || changed.includes('N') || changed.includes('ENGINE_CONFIG')) {
      update();
    }
  });

  update();
}
