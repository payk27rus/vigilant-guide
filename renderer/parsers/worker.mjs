import { parseMLG } from './mlg.mjs';
import { parseCSV } from './csv.mjs';
import { parseMSL } from './msl.mjs';
import { parseMSQ } from './msq.mjs';
import { toFloat32, toFloat64 } from './typed.mjs';

self.onmessage = (ev) => {
  const { id, kind, ext, buffer, text } = ev.data;

  try {
    let result;

    if (kind === 'msq') {
      result = parseMSQ(text);
    } else {
      switch (ext) {
        case 'mlg':
          result = parseMLG(buffer);
          break;
        case 'csv':
          result = parseCSV(text);
          break;
        case 'msl':
          result = parseMSL(text);
          break;
        case 'json': {
          const parsed = JSON.parse(text);
          if (
            !parsed ||
            !Array.isArray(parsed.time) ||
            !Array.isArray(parsed.series)
          ) {
            throw new Error('JSON: ожидается { time: [...], series: [...] }');
          }
          parsed.time = toFloat64(parsed.time);
          parsed.series = parsed.series.map((s, idx) => ({
            key: s.key || 'p' + idx,
            name: s.name || 'ch' + idx,
            unit: s.unit || '',
            category: s.category || 'JSON',
            values: toFloat32(Array.isArray(s.values) ? s.values : []),
          }));
          result = parsed;
          break;
        }
        default:
          throw new Error('Формат не поддерживается: .' + ext);
      }
    }

    self.postMessage({ id, ok: true, result });
  } catch (e) {
    self.postMessage({
      id,
      ok: false,
      error: e && e.message ? e.message : String(e),
    });
  }
};
