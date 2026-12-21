// MSQ (MegaSquirt / MS3 tune) XML parser.
// Извлекает таблицы VE / AFR / Advance и бины RPM / MAP.

export function extractMSQTable(text, tableName) {
  // Форма 1: <constant name="veTable1Tbl">10 20 30</constant>
  let re = new RegExp(`<constant[^>]*name="${tableName}"[^>]*>([\\s\\S]*?)<\\/constant>`, 'i');
  let match = text.match(re);
  if (match && match[1]) return parseNumList(match[1]);

  // Форма 2: <constant name="veTable1Tbl" value="10 20 30"/>
  re = new RegExp(`<constant[^>]*name="${tableName}"[^>]*value="([^"]+)"`, 'i');
  match = text.match(re);
  if (match && match[1]) return parseNumList(match[1]);

  return null;
}

function parseNumList(s) {
  return s.split(/[\s,]+/).map(Number).filter(n => !isNaN(n));
}

const DEFAULT_RPM_BINS = [500, 800, 1100, 1400, 1700, 2000, 2300, 2600, 3000, 3500, 4000, 4500, 5000, 5500, 6000, 7000];
const DEFAULT_MAP_BINS = [20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 140, 160, 180, 200, 250];

export function parseMSQ(text) {
  const ve = extractMSQTable(text, 'veTable1Tbl') || extractMSQTable(text, 'veTable1');
  if (!ve) throw new Error('MSQ: таблицы VE не найдены');

  const afr = extractMSQTable(text, 'afrTable1Tbl') || extractMSQTable(text, 'afrTable1');
  const adv = extractMSQTable(text, 'advanceTable1Tbl') || extractMSQTable(text, 'advanceTable1');

  const rpmBins = extractMSQTable(text, 'veTable1RpmBins')
    || extractMSQTable(text, 'rpmBins')
    || DEFAULT_RPM_BINS;
  const mapBins = extractMSQTable(text, 'veTable1MapBins')
    || extractMSQTable(text, 'mapBins')
    || DEFAULT_MAP_BINS;

  return { ve, afr, adv, rpmBins, mapBins };
}
