import { interpolateValue, findFloatIndexForTimeIn } from '../charts/viewport.mjs';

export function normalizeName(name) {
  return String(name || '').trim().toLowerCase();
}

export function findMatchingSeriesByName(seriesByKey, name) {
  if (!seriesByKey || !name) return null;
  const target = normalizeName(name);
  for (const key of Object.keys(seriesByKey)) {
    const s = seriesByKey[key];
    if (s && normalizeName(s.name) === target) return s;
  }
  return null;
}

export function interpolateTimeAt(time, N, fIdx) {
  if (!time || N === 0) return 0;
  fIdx = Math.max(0, Math.min(N - 1, fIdx));
  const i0 = Math.floor(fIdx), i1 = Math.min(N - 1, i0 + 1);
  return i0 === i1 ? time[i0] : time[i0] + (time[i1] - time[i0]) * (fIdx - i0);
}

export function valueAtTime(series, timeArr, N, t) {
  if (!series || !series.values || !timeArr || N === 0) return null;
  const fIdx = findFloatIndexForTimeIn(timeArr, N, t);
  return interpolateValue(series.values, fIdx, N);
}
