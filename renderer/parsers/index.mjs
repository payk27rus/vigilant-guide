import { parseMLG } from './mlg.mjs';
import { parseCSV } from './csv.mjs';

export { parseMLG, parseCSV };

// Единая точка входа: определяет формат по расширению и парсит.
export async function parseFile(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  switch (ext) {
    case 'mlg':
      return parseMLG(await file.arrayBuffer());
    case 'csv':
      return parseCSV(await file.text());
    case 'json': {
      const parsed = JSON.parse(await file.text());
      if (!parsed || !Array.isArray(parsed.time) || !Array.isArray(parsed.series)) {
        throw new Error('JSON: ожидается { time: [...], series: [...] }');
      }
      return parsed;
    }
    default:
      throw new Error('Формат не поддерживается: .' + ext);
  }
}
