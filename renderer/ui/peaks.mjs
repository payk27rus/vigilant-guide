import { getState, subscribe } from '../core/store.mjs';

const ATM_KPA = 101.325;
const SD_DIVISOR = 10332; // MAP_kPa * V_L * RPM * VE / 10332 = г/с (при ~300K)

const GPS_PER_HP_NA = 0.93;
const GPS_PER_HP_TURBO = 0.8;
const VE_NA = 0.95;
const VE_TURBO = 0.9;

const REJECT_MAF = /temp|temperature|iat|charge.?temp|\bmat\b|volt|voltage|\bv\b|freq|frequency|hz|гц|raw|count|duty|\bdc\b|pulse|\bpw\b|trim|corr|error|fault|target|desired|want|limit|\bmin\b|\bmax\b|learn|flag|status|switch|state|angle|pos|position|pwm/i;
const REJECT_MAP = /temp|temperature|volt|voltage|\bv\b|raw|count|error|fault|target|desired|want|limit|trim|corr|baro|ambient|atmos|fuel|oil|rail|\bmin\b|\bmax\b|learn|flag|status|switch|state/i;
const REJECT_RPM = /target|desired|want|error|fault|limit|\bmin\b|\bmax\b|idle|launch|limiter/i;

const MAF_PATTERNS = [
  [/\bmaf\b/i, 10],
  [/mass.?air/i, 10],
  [/air.?flow/i, 9],
  [/air.?mass/i, 9],
  [/maf.?flow/i, 10],
  [/maf.?sensor/i, 8],
  [/расход.*возд/i, 9],
  [/воздух/i, 6],
];

const MAP_PATTERNS = [
  [/\bmap\b/i, 10],
  [/manifold.?abs/i, 10],
  [/manifold.*press/i, 9],
  [/\bдад\b/i, 10],
  [/давлен.*впуск/i, 9],
  [/\bboost\b/i, 7],
  [/наддув/i, 7],
];

const RPM_PATTERNS = [
  [/\brpm\b/i, 10],
  [/engine.?speed/i, 10],
  [/оборот/i, 9],
  [/\bn[_\s-]?rpm\b/i, 9],
];

const HP_PATTERNS = [
  [/^hp\b/i, 10],
  [/^power\b/i, 10],
  [/engine.?power/i, 9],
  [/мощност/i, 9],
  [/^л\.?\s?с\.?/i, 9],
];

function findBest(series, patterns, rejectRe) {
  const out = [];
  for (const s of series) {
    if (!s || !s.name) continue;
    if (rejectRe && rejectRe.test(s.name)) continue;
    let score = 0;
    for (const [re, sc] of patterns) {
      if (re.test(s.name)) score = Math.max(score, sc);
    }
    if (score > 0) out.push({ s, score });
  }
  out.sort((a, b) => b.score - a.score);
  return out;
}

function finiteRange(values) {
  let mn = Infinity, mx = -Infinity;
  if (!values) return { mn: null, mx: null };
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v === null || v === undefined || !isFinite(v)) continue;
    if (v < mn) mn = v;
    if (v > mx) mx = v;
  }
  return {
    mn: mn === Infinity ? null : mn,
    mx: mx === -Infinity ? null : mx,
  };
}

function detectMafKind(s, maxV) {
  const u = (s.unit || '').trim().toLowerCase();
  const n = (s.name || '').trim();

  if (/hz|гц/.test(u) || /freq|hz|гц|герц/i.test(n)) {
    return { kind: 'freq', reason: `частота (${s.unit || 'Гц'}) — нужна калибровка датчика, нельзя делить на 0.8` };
  }
  if (/volt|voltage|\bmv\b|^\s*v\s*$/i.test(u)) {
    return { kind: 'volt', reason: `напряжение (${s.unit}) — не расход воздуха` };
  }
  if (/°|temp|deg|\bc\b|\bf\b/i.test(u)) {
    return { kind: 'temp', reason: `температура (${s.unit}) — не расход воздуха` };
  }
  if (/g\/s|gm\/s|gr\/s|gps|г\/с|grams?\/s/i.test(u)) {
    return { kind: 'gps', factor: 1, reason: 'г/с' };
  }
  if (/kg\/h|kg\/hr|кг\/ч|kgh/i.test(u)) {
    return { kind: 'gps', factor: 1 / 3.6, reason: 'кг/ч → г/с' };
  }
  if (/lb\/min|lbs\/min|lbm\/min/i.test(u)) {
    return { kind: 'gps', factor: 7.56, reason: 'lb/min → г/с' };
  }
  if (/lb\/h|lbs\/h|lb\/hr|lbm\/hr/i.test(u)) {
    return { kind: 'gps', factor: 7.56 / 60, reason: 'lb/hr → г/с' };
  }
  if (/mg\/s/i.test(u)) {
    return { kind: 'gps', factor: 0.001, reason: 'mg/s → г/с' };
  }

  if (/g\/s|grams/i.test(n)) return { kind: 'gps', factor: 1, reason: 'г/с (из имени)' };
  if (/kg\/h|kg\/hr|кг\/ч/i.test(n)) return { kind: 'gps', factor: 1 / 3.6, reason: 'кг/ч (из имени) → г/с' };

  if (!u) {
    return { kind: 'unknown', reason: 'единица не указана — нельзя отличить г/с от Гц/В' };
  }
  return { kind: 'unknown', reason: `неизвестная единица «${s.unit}»` };
}

function detectMapKind(s, maxV) {
  const u = (s.unit || '').trim().toLowerCase();

  if (/volt|voltage|\bmv\b|^\s*v\s*$/i.test(u)) {
    return { kind: 'volt', reason: `напряжение (${s.unit}) — не давление` };
  }
  if (/°|temp|deg|\bc\b|\bf\b/i.test(u)) {
    return { kind: 'temp', reason: `температура (${s.unit}) — не давление` };
  }
  if (/kpa|кпа/i.test(u)) return { kind: 'kpa', factor: 1, reason: 'кПа' };
  if (/psi/i.test(u)) return { kind: 'kpa', factor: 6.89476, reason: 'psi → кПа' };
  if (/inhg|in\.?hg/i.test(u)) return { kind: 'kpa', factor: 3.38639, reason: 'inHg → кПа' };
  if (/mmhg|мм.?рт/i.test(u)) return { kind: 'kpa', factor: 0.133322, reason: 'mmHg → кПа' };
  if (/mbar|hpa/i.test(u)) return { kind: 'kpa', factor: 0.1, reason: 'mbar/hPa → кПа' };
  if (/bar|бар/i.test(u)) return { kind: 'kpa', factor: 100, reason: 'bar → кПа' };
  if (/^\s*pa\s*$/i.test(u)) return { kind: 'kpa', factor: 0.001, reason: 'Pa → кПа' };

  if (!u) {
    if (maxV != null) {
      if (maxV < 3) return { kind: 'kpa', factor: 100, reason: 'авто: bar → кПа', uncertain: true };
      if (maxV < 25) return { kind: 'kpa', factor: 6.895, reason: 'авто: psi → кПа', uncertain: true };
      if (maxV > 500 && maxV < 2000) return { kind: 'kpa', factor: 0.1, reason: 'авто: hPa/mbar → кПа', uncertain: true };
      if (maxV > 2000) return { kind: 'kpa', factor: 0.001, reason: 'авто: Pa → кПа', uncertain: true };
    }
    return { kind: 'kpa', factor: 1, reason: 'единица не указана — предполагаем кПа', uncertain: true };
  }

  return { kind: 'kpa', factor: 1, reason: `неизвестная единица «${s.unit}» — предполагаем кПа`, uncertain: true };
}

function calcFromMaf(state) {
  const { DATA, ENGINE_CONFIG } = state;
  const series = DATA.series || [];
  const cands = findBest(series, MAF_PATTERNS, REJECT_MAF);
  if (!cands.length) return { ok: false, reason: 'MAF-канал не найден' };

  const asp = String(ENGINE_CONFIG?.aspiration || '').toLowerCase();
  const turbo = /turbo|super|twin|турбо|компрессор/.test(asp);
  const gpsPerHp = turbo ? GPS_PER_HP_TURBO : GPS_PER_HP_NA;

  const notes = [];
  for (const { s } of cands) {
    const { mx } = finiteRange(s.values);
    if (mx === null || mx <= 0) { notes.push(`${s.name}: пуст/0`); continue; }

    const kind = detectMafKind(s, mx);
    if (kind.kind === 'gps') {
      const gps = mx * kind.factor;
      return {
        ok: true,
        airGps: gps,
        hp: gps / gpsPerHp,
        source: s.name,
        method: 'MAF',
        detail: `${s.name} max=${mx.toFixed(1)} (${kind.reason}) → ${gps.toFixed(1)} г/с / ${gpsPerHp} г/с/HP = ${(gps / gpsPerHp).toFixed(0)} HP`,
      };
    }
    notes.push(`${s.name}: ${kind.reason}`);
  }

  return { ok: false, reason: 'MAF не подходит', notes };
}

function calcSpeedDensity(state) {
  const { DATA, ENGINE_CONFIG } = state;
  const series = DATA.series || [];
  const mapCands = findBest(series, MAP_PATTERNS, REJECT_MAP);
  const rpmCands = findBest(series, RPM_PATTERNS, REJECT_RPM);

  if (!mapCands.length) return { ok: false, reason: 'MAP-канал не найден' };
  if (!rpmCands.length) return { ok: false, reason: 'RPM-канал не найден' };

  const dispL = Number(ENGINE_CONFIG?.displacement) || 0;
  if (dispL <= 0) return { ok: false, reason: 'в настройках двигателя не указан объём' };

  const asp = String(ENGINE_CONFIG?.aspiration || '').toLowerCase();
  const turbo = /turbo|super|twin|турбо|компрессор/.test(asp);
  const VE = turbo ? VE_TURBO : VE_NA;
  const gpsPerHp = turbo ? GPS_PER_HP_TURBO : GPS_PER_HP_NA;

  const notes = [];

  for (const { s: mapS } of mapCands) {
    const { mn, mx } = finiteRange(mapS.values);
    if (mx === null || mx <= 0) { notes.push(`${mapS.name}: пуст/0`); continue; }

    const kind = detectMapKind(mapS, mx);
    if (kind.kind !== 'kpa') { notes.push(`${mapS.name}: ${kind.reason}`); continue; }

    const factor = kind.factor;
    const minKpa = mn != null ? mn * factor : null;
    const maxKpa = mx * factor;
    const nameBoost = /(boost|наддув)/i.test(mapS.name);
    const gauge = (minKpa != null && minKpa < -20) || (nameBoost && maxKpa < 250 && minKpa != null && minKpa < 50);
    const absMaxKpa = maxKpa + (gauge ? ATM_KPA : 0);

    if (absMaxKpa <= 20) {
      notes.push(`${mapS.name}: max ${absMaxKpa.toFixed(1)} кПа невалиден`);
      continue;
    }

    for (const { s: rpmS } of rpmCands) {
      const N = Math.min(mapS.values.length, rpmS.values.length);
      let best = null, bestIdx = -1;

      for (let i = 0; i < N; i++) {
        const mRaw = mapS.values[i];
        const rpm = rpmS.values[i];
        if (mRaw == null || rpm == null || !isFinite(mRaw) || !isFinite(rpm)) continue;
        if (rpm <= 0) continue;

        let mapKpa = mRaw * factor;
        if (gauge) mapKpa += ATM_KPA;
        if (mapKpa <= 20) continue;

        const airGps = mapKpa * dispL * rpm * VE / SD_DIVISOR;
        const hp = airGps / gpsPerHp;
        if (best === null || hp > best) { best = hp; bestIdx = i; }
      }

      if (best !== null && bestIdx >= 0) {
        let mapBestKpa = mapS.values[bestIdx] * factor;
        if (gauge) mapBestKpa += ATM_KPA;
        const rpmBest = rpmS.values[bestIdx];
        const airBest = mapBestKpa * dispL * rpmBest * VE / SD_DIVISOR;

        return {
          ok: true,
          hp: best,
          airGps: airBest,
          source: `${mapS.name} × ${rpmS.name}`,
          method: 'MAP×RPM',
          detail:
            `${mapS.name} (${kind.reason}${gauge ? ', gauge + atm' : ''}) ` +
            `@ ${mapBestKpa.toFixed(0)} кПа × ${rpmBest.toFixed(0)} RPM; ` +
            `V=${dispL}L, VE=${VE}, ${gpsPerHp} г/с/HP`,
          warnings: notes,
          uncertain: !!kind.uncertain,
        };
      }
      notes.push(`${mapS.name}×${rpmS.name}: нет валидных точек`);
    }
  }

  return { ok: false, reason: notes.join('; ') || 'нет валидных MAP×RPM' };
}

function estimatePeakHP(state) {
  const { DATA } = state;
  const series = DATA.series || [];
  if (!series.length) return { value: null, detail: 'нет данных', warnings: [] };

  // 1) Явный канал HP / Power
  const hpCands = findBest(series, HP_PATTERNS, /target|desired|limit|error|fault|min|max/i);
  if (hpCands.length) {
    const { mx } = finiteRange(hpCands[0].s.values);
    if (mx !== null && mx > 0) {
      return {
        value: mx,
        method: 'channel',
        source: hpCands[0].s.name,
        detail: `канал ${hpCands[0].s.name}: max=${mx.toFixed(1)} HP`,
        warnings: [],
      };
    }
  }

  const warnings = [];

  const maf = calcFromMaf(state);
  if (maf.ok) {
    return {
      value: maf.hp,
      method: maf.method,
      source: maf.source,
      detail: maf.detail,
      airGps: maf.airGps,
      warnings,
    };
  }
  if (maf.notes && maf.notes.length) warnings.push(...maf.notes.map(n => `MAF: ${n}`));
  else if (maf.reason) warnings.push(maf.reason);

  const sd = calcSpeedDensity(state);
  if (sd.ok) {
    return {
      value: sd.hp,
      method: sd.method,
      source: sd.source,
      detail: sd.detail,
      airGps: sd.airGps,
      warnings: [...warnings, ...(sd.warnings || [])],
    };
  }
  warnings.push(sd.reason);

  return { value: null, detail: warnings.join('; '), warnings };
}

function estimatePeakAir(state) {
  const { DATA } = state;
  const series = DATA.series || [];
  if (!series.length) return { value: null, unit: '', source: '', kind: null, reason: 'нет данных', warnings: [] };

  const warnings = [];

  // MAF (только если реально в г/с и не температура/Гц/В)
  const mafCands = findBest(series, MAF_PATTERNS, REJECT_MAF);
  for (const { s } of mafCands) {
    const { mx } = finiteRange(s.values);
    if (mx === null || mx <= 0) continue;

    const kind = detectMafKind(s, mx);
    if (kind.kind === 'gps') {
      return {
        value: mx * kind.factor,
        unit: 'г/с',
        source: s.name,
        kind: 'MAF',
        reason: kind.reason,
        warnings,
      };
    }
    warnings.push(`${s.name}: ${kind.reason}`);
  }

  // MAP (только валидный в кПа)
  const mapCands = findBest(series, MAP_PATTERNS, REJECT_MAP);
  for (const { s } of mapCands) {
    const { mn, mx } = finiteRange(s.values);
    if (mx === null || mx <= 0) continue;

    const kind = detectMapKind(s, mx);
    if (kind.kind !== 'kpa') {
      warnings.push(`${s.name}: ${kind.reason}`);
      continue;
    }

    const factor = kind.factor;
    const minKpa = mn != null ? mn * factor : null;
    const maxKpa = mx * factor;
    const nameBoost = /(boost|наддув)/i.test(s.name);
    const gauge = (minKpa != null && minKpa < -20) || (nameBoost && maxKpa < 250 && minKpa != null && minKpa < 50);
    const absMax = maxKpa + (gauge ? ATM_KPA : 0);

    if (absMax <= 20) {
      warnings.push(`${s.name}: max ${absMax.toFixed(1)} кПа невалиден`);
      continue;
    }

    return {
      value: absMax,
      unit: 'кПа',
      source: s.name,
      kind: 'MAP',
      reason: kind.reason + (gauge ? ' + atm' : ''),
      warnings,
    };
  }

  return {
    value: null,
    unit: '',
    source: '',
    kind: null,
    reason: warnings.join('; ') || 'нет валидного MAF/MAP',
    warnings,
  };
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
      if (hp && hp.value != null) {
        hpValEl.textContent = `${Math.round(hp.value)} HP`;
        hpValEl.title = hp.detail + (hp.warnings?.length ? '\n⚠ ' + hp.warnings.join('\n⚠ ') : '');
      } else {
        hpValEl.textContent = '—';
        hpValEl.title = hp?.detail || 'Нет данных для расчёта HP';
      }
    }

    if (airValEl) {
      if (air && air.value != null) {
        airValEl.textContent = `${air.value.toFixed(1)} ${air.unit}`;
        airValEl.title = `${air.source} (${air.kind}, ${air.reason})` +
          (air.warnings?.length ? '\n⚠ ' + air.warnings.join('\n⚠ ') : '');
      } else {
        airValEl.textContent = '—';
        airValEl.title = air?.reason || 'Нет данных';
      }
    }

    if (metaEl) {
      const dur = DATA.time.length ? DATA.time[DATA.time.length - 1] : 0;
      metaEl.textContent = `${DATA.series.length} каналов · ${N} точек · ${dur.toFixed(1)} c`;
    }

    console.debug('[peaks] HP:', hp?.method, hp?.detail, hp?.warnings);
    console.debug('[peaks] air:', air?.kind, air?.reason, air?.value, air?.unit, air?.warnings);
  }

  subscribe((state, changed) => {
    if (changed.includes('DATA') || changed.includes('N') || changed.includes('ENGINE_CONFIG')) {
      update();
    }
  });

  update();
}
