// Сборщик минимальных MLG-буферов для тестов.
// Использует big-endian, как и парсер.

const SIZE = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 8, 7: 4, 10: 1, 11: 2, 12: 4 };

export function buildMLG({ version = 1, fields, records = [] }) {
  const FIELD_LEN = version === 1 ? 55 : 89;
  const headerSize = version === 1 ? 22 : 24;
  const dataBegin = headerSize + fields.length * FIELD_LEN;

  const payloadSize = fields.reduce((sum, f) => sum + (SIZE[f.type] || 1), 0);
  const dataStride = 4 + payloadSize + 1;
  const markerStride = 4 + 50;

  let totalSize = dataBegin;
  for (const rec of records) totalSize += rec.type === 1 ? markerStride : dataStride;

  const buffer = new ArrayBuffer(totalSize);
  const dv = new DataView(buffer);
  const u8 = new Uint8Array(buffer);

  // "MLVLG\0"
  const magic = 'MLVLG';
  for (let i = 0; i < 6; i++) u8[i] = i < magic.length ? magic.charCodeAt(i) : 0;

  dv.setUint16(6, version);

  if (version === 1) {
    dv.setUint32(14, dataBegin);
    dv.setUint16(20, fields.length);
  } else {
    dv.setUint32(16, dataBegin);
    dv.setUint16(22, fields.length);
  }

  fields.forEach((f, i) => {
    const base = headerSize + i * FIELD_LEN;
    u8[base] = f.type;
    writeStr(u8, base + 1, f.name || '', 34);
    writeStr(u8, base + 35, f.units || '', 10);
    if (f.type < 10) {
      dv.setFloat32(base + 46, f.scale ?? 1);
      dv.setFloat32(base + 50, f.transform ?? 0);
    }
  });

  let o = dataBegin;
  for (const rec of records) {
    if (rec.type === 1) {
      u8[o] = 1;
      o += markerStride;
      continue;
    }
    u8[o] = 0;
    let fo = o + 4;
    fields.forEach((f, i) => {
      const v = rec.values[i];
      switch (f.type) {
        case 0: case 10: u8[fo] = v; fo += 1; break;
        case 1: dv.setInt8(fo, v); fo += 1; break;
        case 2: case 11: dv.setUint16(fo, v); fo += 2; break;
        case 3: dv.setInt16(fo, v); fo += 2; break;
        case 4: case 12: dv.setUint32(fo, v); fo += 4; break;
        case 5: dv.setInt32(fo, v); fo += 4; break;
        case 6: dv.setBigInt64(fo, BigInt(v)); fo += 8; break;
        case 7: dv.setFloat32(fo, v); fo += 4; break;
        default: fo += 1;
      }
    });
    o += dataStride;
  }

  return buffer;
}

function writeStr(u8, off, str, maxLen) {
  for (let i = 0; i < str.length && i < maxLen; i++) u8[off + i] = str.charCodeAt(i);
}
