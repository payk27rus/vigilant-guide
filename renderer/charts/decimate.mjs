// Децимация с сохранением пиков.
// Для каждого пиксельного бакета возвращает индексы минимума и максимума.
// Если в бакете только null/NaN — возвращает маркер (первый индекс),
// чтобы линия в графике разорвалась в этом месте.
//
// Возвращает индексы в хронологическом порядке (строго возрастающие).

export function decimateIndices(values, N, buckets) {
  if (N <= 0) return [];
  if (buckets <= 0) buckets = 1;

  // Мелкий лог или сильный зум — рисуем всё
  if (N <= buckets * 2) {
    const idx = new Array(N);
    for (let i = 0; i < N; i++) idx[i] = i;
    return idx;
  }

  const perBucket = N / buckets;
  const out = [];

  for (let b = 0; b < buckets; b++) {
    const i0 = Math.floor(b * perBucket);
    const i1 = Math.min(N, Math.ceil((b + 1) * perBucket));

    let mnI = -1, mxI = -1;
    let mnV = Infinity, mxV = -Infinity;

    for (let i = i0; i < i1; i++) {
      const v = values[i];
      if (v === null || !isFinite(v)) continue;
      if (v < mnV) { mnV = v; mnI = i; }
      if (v > mxV) { mxV = v; mxI = i; }
    }

    if (mnI === -1) {
      // только nulls в бакете — маркер разрыва
      out.push(i0);
      continue;
    }

    // Порядок внутри бакета — по индексу, чтобы линия шла слева направо
    const [a, b2] = mnI <= mxI ? [mnI, mxI] : [mxI, mnI];
    out.push(a);
    if (b2 !== a) out.push(b2);
  }

  return out;
}
