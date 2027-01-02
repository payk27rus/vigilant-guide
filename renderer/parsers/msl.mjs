import { toFloat32, toFloat64 } from './typed.mjs';

function splitLine(line) {
  if (line.includes('\t')) return line.split('\t').map(s => s.trim());
  return line.split(/\s{2,}/).map(s => s.trim());
}

function looksLikeUnitsRow(cells) {
  if (!cells || cells.length === 0) return false;
  let nonNumeric = 0;
  for (const c of cells) {
    if (!c) continue;
    if (!/^-?\d+(\.\d+)?$/.test(c)) nonNumeric++;
  }
  return nonNumeric >= Math.max(1, Math.floor(cells.length * 0.5));
}

function parseNumber(s) {
  if (s === '' || s === null || s === undefined) return NaN;
  const cleaned = String(s).replace(',', '.').trim();
  const v = parseFloat(cleaned);
  if (!isNaN(v)) return v;

  const low = cleaned.toLowerCase();
  if (low === 'on' || low === 'true' || low === 'yes') return 1;
  if (low === 'off' || low === 'false' || low === 'no') return 0;
  return NaN;
}

export function parseMSL(text, opts = {}) {
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
  if (typeof text !== 'string') throw new Error('MSL: ожидается строка');

  const rawLines = text.split(/\r?\n/);
  const lines = rawLines
    .map(l => l.replace(/\r$/, ''))
    .filter(l => l.trim() !== '' && !l.startsWith('#'));

  if (lines.length < 2) throw new Error('MSL: файл пуст');

  if (onProgress) onProgress(0.03);

  let headerIdx = -1;
  for (let i = 0; i < Math.min(lines.length, 10); i++) {
    const cells = splitLine(lines[i]);
    if (cells.some(c => /time/i.test(c)) && cells.length >= 2) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) throw new Error('MSL: не найдена строка заголовка');

  const header = splitLine(lines[headerIdx]);
  const timeIdx = header.findIndex(h => /time/i.test(h));
  if (timeIdx === -1) throw new Error('MSL: нет колонки Time');

  let units = null;
  let dataStart = headerIdx + 1;

  if (dataStart < lines.length) {
    const maybeUnits = splitLine(lines[dataStart]);
    if (looksLikeUnitsRow(maybeUnits)) {
      units = maybeUnits;
      dataStart++;
    }
  }

  const meta = [];
  header.forEach((h, idx) => {
    if (idx === timeIdx) return;
    meta.push({
      idx,
      name: h,
      unit: units && units[idx] ? units[idx] : '',
    });
  });

  const time = [];
  const seriesValues = meta.map(() => []);

  for (let i = dataStart; i < lines.length; i++) {
    const cells = splitLine(lines[i]);
    if (cells.length <= timeIdx) continue;

    const t = parseNumber(cells[timeIdx]);
    if (isNaN(t)) continue;

    time.push(t);

    meta.forEach((m, j) => {
      const v = parseNumber(cells[m.idx]);
      seriesValues[j].push(isNaN(v) ? null : v);
    });

    if (onProgress && (i % 4096) === 0) {
      onProgress(0.06 + 0.88 * (i / lines.length));
    }
  }

  if (time.length === 0) throw new Error('MSL: нет данных');

  const series = meta.map((m, i) => ({
    key: 'msl_' + i,
    name: m.name,
    unit: m.unit,
    category: 'MSL',
    values: toFloat32(seriesValues[i]),
  }));

  if (onProgress) onProgress(1);

  return {
    time: toFloat64(time),
    series,
    warnings: [],
  };
}
