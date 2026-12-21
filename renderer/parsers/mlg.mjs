// MLVLG log format parser.
// Возвращает { time: number[], series: [{ key, name, unit, values }], warnings: string[] }.

const SIZE = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 8, 7: 4, 10: 1, 11: 2, 12: 4 };

export function parseMLG(buffer) {
  const dv = new DataView(buffer);
  const u8 = new Uint8Array(buffer);
  const warnings = [];

  const readStr = (off, len) => {
    let s = '';
    for (let i = 0; i < len; i++) {
      const c = u8[off + i];
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s.trim();
  };

  if (readStr(0, 6).indexOf('MLVLG') !== 0) {
    throw new Error('Не MLVLG-файл');
  }

  const version = dv.getUint16(6);
  if (version !== 1 && version !== 2) {
    throw new Error(`MLVLG: неподдерживаемая версия ${version}`);
  }

  let p, dataBegin, numFields;
  if (version === 1) {
    dataBegin = dv.getUint32(14);
    numFields = dv.getUint16(20);
    p = 22;
  } else {
    dataBegin = dv.getUint32(16);
    numFields = dv.getUint16(22);
    p = 24;
  }

  const FIELD_LEN = version === 1 ? 55 : 89;
  const NAME_LEN = 34;
  const UNITS_LEN = 10;

  const fields = [];
  let payloadSize = 0;

  for (let i = 0; i < numFields; i++) {
    const base = p + i * FIELD_LEN;
    if (base + FIELD_LEN > buffer.byteLength) {
      throw new Error(`MLVLG: обрезанный заголовок на поле ${i}`);
    }
    const type = u8[base];
    const size = SIZE[type];
    const name = readStr(base + 1, NAME_LEN);
    if (size == null) {
      throw new Error(`MLG: неизвестный тип поля ${type} (${name || '?'})`);
    }
    const units = readStr(base + 1 + NAME_LEN, UNITS_LEN);
    let scale = 1, transform = 0;
    if (type < 10) {
      const q = base + 1 + NAME_LEN + UNITS_LEN + 1;
      scale = dv.getFloat32(q);
      transform = dv.getFloat32(q + 4);
    }
    fields.push({ type, name, units, scale, transform, size });
    payloadSize += size;
  }

  let bigIntWarned = false;
  const readVal = (o, type) => {
    switch (type) {
      case 0: case 10: return dv.getUint8(o);
      case 1: return dv.getInt8(o);
      case 2: case 11: return dv.getUint16(o);
      case 3: return dv.getInt16(o);
      case 4: case 12: return dv.getUint32(o);
      case 5: return dv.getInt32(o);
      case 6: {
        const bi = dv.getBigInt64(o);
        if (!bigIntWarned && (bi > BigInt(Number.MAX_SAFE_INTEGER) || bi < BigInt(Number.MIN_SAFE_INTEGER))) {
          bigIntWarned = true;
          warnings.push('MLG: значение BigInt64 вне safe-integer — возможна потеря точности');
        }
        return Number(bi);
      }
      case 7: return dv.getFloat32(o);
      default: return 0;
    }
  };

  const cols = fields.map(() => []);
  const dataStride = 4 + payloadSize + 1;
  const markerStride = 4 + 50;
  let o = dataBegin;

  while (o < buffer.byteLength) {
    const bt = u8[o];
    if (bt === 0) {
      if (o + dataStride > buffer.byteLength) break;
      let fo = o + 4;
      for (let i = 0; i < numFields; i++) {
        const f = fields[i];
        cols[i].push(readVal(fo, f.type) * f.scale + f.transform);
        fo += f.size;
      }
      o += dataStride;
    } else if (bt === 1) {
      if (o + markerStride > buffer.byteLength) break;
      o += markerStride;
    } else {
      break;
    }
  }

  const timeIdx = fields.findIndex(f => f.name.toLowerCase() === 'time');
  const time = timeIdx >= 0 ? cols[timeIdx] : (cols.length > 0 ? cols[0].map((_, i) => i) : []);
   fields.forEach((f, i) => {
    if (i === timeIdx) return;
    series.push({ key: 'p' + i, name: f.name, unit: f.units, category: 'MLG', values: cols[i] });
  });

  const timeArr = toFloat64(time);
  const series = [];
  fields.forEach((f, i) => {
    if (i === timeIdx) return;
    series.push({
      key: 'p' + i,
      name: f.name,
      unit: f.units,
      category: 'MLG',
      values: toFloat32(cols[i]),
    });
  });
  return { time: timeArr, series, warnings };
}
