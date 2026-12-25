import { parseMLG } from './mlg.mjs';
import { parseCSV } from './csv.mjs';
import { parseMSL } from './msl.mjs';
import { toFloat32, toFloat64 } from './typed.mjs';

export { parseMLG, parseCSV, parseMSL };

export async function parseFile(file) {
  const ext = file.name.split('.').pop().toLowerCase();

  switch (ext) {
    case 'mlg':
      return parseMLG(await file.arrayBuffer());

    case 'csv':
      return parseCSV(await file.text());

    case 'msl':
      return parseMSL(await file.text());

    case 'json': {
      const parsed = JSON.parse(await file.text());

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

      return parsed;
    }

    default:
      throw new Error('Формат не поддерживается: .' + ext);
  }
}
