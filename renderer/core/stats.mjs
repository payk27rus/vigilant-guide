// Статистика канала по диапазону между курсорами A и B.

export function computeRangeStats(series, time, N, cursorA, cursorB) {
  if (!series || !series.values || !time || N === 0) return null;
  if (!Number.isFinite(cursorA) || !Number.isFinite(cursorB)) return null;

  const minIdx = Math.min(cursorA, cursorB);
  const maxIdx = Math.max(cursorA, cursorB);

  let i0 = Math.max(0, Math.round(minIdx));
  let i1 = Math.min(N - 1, Math.round(maxIdx));
  if (i0 > i1) {
    const t = i0;
    i0 = i1;
    i1 = t;
  }

  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let count = 0;

  for (let i = i0; i <= i1; i++) {
    const v = series.values[i];
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
    count++;
  }

  if (count === 0) return null;

  return {
    min,
    max,
    avg: sum / count,
    count,
    i0,
    i1,
    tStart: time[i0],
    tEnd: time[i1],
  };
}
