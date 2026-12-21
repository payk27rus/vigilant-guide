// Web Worker: парсинг MLG / CSV / JSON / MSQ вне главного потока.
// Протокол: { id, kind: 'parse'|'msq', ext?, buffer?, text? }
// Ответ:     { id, ok: true, result } | { id, ok: false, error }

import { parseMLG } from './mlg.mjs';
import { parseCSV } from './csv.mjs';
import { parseMSQ } from './msq.mjs';

self.onmessage = (ev) => {
  const { id, kind, ext, buffer, text } = ev.data;
  try {
    let result;
    if (kind === 'msq') {
      result = parseMSQ(text);
    } else {
      switch (ext) {
        case 'mlg': result = parseMLG(buffer); break;
        case 'csv': result = parseCSV(text); break;
        case 'json': {
          const parsed = JSON.parse(text);
          if (!parsed || !Array.isArray(parsed.time) || !Array.isArray(parsed.series)) {
            throw new Error('JSON: ожидается { time: [...], series: [...] }');
          }
          result = parsed;
          break;
        }
        default: throw new Error('Формат не поддерживается: .' + ext);
      }
    }
    self.postMessage({ id, ok: true, result });
  } catch (e) {
    self.postMessage({ id, ok: false, error: e && e.message ? e.message : String(e) });
  }
};
