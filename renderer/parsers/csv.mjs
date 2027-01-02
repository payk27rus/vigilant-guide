import { toFloat32, toFloat64 } from './typed.mjs';

export function parseCSV(text, opts = {}) {
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
  if (typeof text !== 'string') throw new Error('CSV: ожидается строка');
  text = text.replace(/^\uFEFF/, '');

  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) throw new Error('CSV: файл пуст или содержит только заголовок');

  if (onProgress) onProgress(0.03);

  const delim = lines[0].includes('\t') ? '\t' : (lines[0].includes(';') ? ';' : ',');
  const header = splitCsvLine(lines[0], delim);

  const timeIdx = header.findIndex(h => /time/i.test(h));
  if (timeIdx === -1) throw new Error('CSV: нет колонки Time');

  const data = { time: [], series: [] };

  const meta = header.map((h, idx) => {
    if (idx === timeIdx) return null;
    const m = h.match(/^(.+?)\s*\(([^)]*)\)\s*$/);
    return { idx, name: m ? m[1].trim() : h, unit: m ? m[2].trim() : '' };
  }).filter(Boolean);

  meta.forEach((m, i) => {
    data.series[i] = { key: 'p' + i, name: m.name, unit: m.unit, values: [] };
  });

  if (onProgress) onProgress(0.06);

  for (let i = 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i], delim);
    const t = parseFloat(cells[timeIdx]);
    if (isNaN(t)) continue;
    data.time.push(t);
    meta.forEach((m, col) => {
      const v = parseFloat(cells[m.idx]);
      data.series[col].values.push(isNaN(v) ? null : v);
    });
    if (onProgress && (i % 4096) === 0) {
      onProgress(0.06 + 0.88 * (i / lines.length));
    }
  }

  data.time = toFloat64(data.time);
  data.series.forEach(s => {
    s.values = toFloat32(s.values);
  });

  if (onProgress) onProgress(1);
  return data;
}

function splitCsvLine(line, delim) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') inQ = false;
      else cur += ch;
    } else {
      if (ch === '"') inQ = true;
      else if (ch === delim) { out.push(cur); cur = ''; }
      else cur += ch;
    }
  }
  out.push(cur);
  return out.map(s => s.trim());
}
