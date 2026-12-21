// Виртуальные каналы: Boost (kPa/psi), AFRError, InjDutyCalc.
// Возвращает массив новых серий, исходные не мутирует.

const ATM = 101.325;
const PSI = 0.1450377377;

function findSeries(series, patterns) {
  for (const re of patterns) {
    for (const s of series) {
      if (s && s.name && re.test(s.name) && s.values && s.values.length) return s;
    }
  }
  return null;
}

function minFinite(values) {
  let mn = Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (Number.isFinite(v) && v < mn) mn = v;
  }
  return mn === Infinity ? null : mn;
}

export function buildVirtualChannels(series, N) {
  const out = [];
  if (!series || !N) return out;

  const has = (re) => series.some(s => s.name && re.test(s.name));

  // Boost
  const mapS = findSeries(series, [/\bmap\b/i, /manifold.*press/i, /дад/i]);
  if (mapS && !has(/^boost\b/i)) {
    const minMap = minFinite(mapS.values);
    const gauge = minMap !== null && minMap < -20;
    const values = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const v = mapS.values[i];
      values[i] = Number.isFinite(v) ? (gauge ? v : v - ATM) : NaN;
    }
    out.push({ key: 'v_boost', name: 'Boost', unit: 'kPa', category: 'virtual', values });

    if (!has(/^boost.?psi/i)) {
      const psi = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        const v = values[i];
        psi[i] = Number.isFinite(v) ? v * PSI : NaN;
      }
      out.push({ key: 'v_boost_psi', name: 'BoostPsi', unit: 'psi', category: 'virtual', values: psi });
    }
  }

  // AFRError
  const afrS = findSeries(series, [/wideband/i, /^afr$/i, /^wb\d*$/i, /air.?fuel/i]);
  const targetS = findSeries(series, [/target.*afr/i, /afr.*target/i, /^afr.?target/i]);
  if (afrS && !has(/^afr.*error/i)) {
    const values = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = afrS.values[i];
      const t = targetS ? targetS.values[i] : 14.7;
      values[i] = Number.isFinite(a) && Number.isFinite(t) ? a - t : NaN;
    }
    out.push({ key: 'v_afr_err', name: 'AFRError', unit: 'AFR', category: 'virtual', values });
  }

  // InjDutyCalc = PW_ms * RPM / 1200
  const pwS = findSeries(series, [/inj.*pulse/i, /^pw$/i, /pulse.?width/i, /впр/i]);
  const rpmS = findSeries(series, [/^rpm$/i, /оборот/i, /engine.?speed/i]);
  if (pwS && rpmS && !has(/^inj.*duty.*calc/i)) {
    const values = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const pw = pwS.values[i];
      const rpm = rpmS.values[i];
      values[i] = Number.isFinite(pw) && Number.isFinite(rpm) ? pw * rpm / 1200 : NaN;
    }
    out.push({ key: 'v_inj_duty', name: 'InjDutyCalc', unit: '%', category: 'virtual', values });
  }

  return out;
}
