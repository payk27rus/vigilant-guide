import { toFloat32, toFloat64 } from './typed.mjs';

const TYPE_MAP_V2 = {
  0:  { size: 1, kind: 'u8' },
  1:  { size: 1, kind: 'i8' },
  2:  { size: 2, kind: 'u16', endian: 'be' },
  3:  { size: 2, kind: 'i16', endian: 'be' },
  4:  { size: 4, kind: 'u32', endian: 'be' },
  5:  { size: 4, kind: 'i32', endian: 'be' },
  6:  { size: 8, kind: 'i64', endian: 'be' },
  7:  { size: 4, kind: 'f32', endian: 'be' },
  10: { size: 1, kind: 'u8' },
  11: { size: 2, kind: 'u16', endian: 'be' },
  12: { size: 4, kind: 'u32', endian: 'be' },
};

const TYPE_MAP_V3_EXTRA = {
  13: { size: 8, kind: 'f64', endian: 'be' },
  16: { size: 1, kind: 'u8' },
  17: { size: 1, kind: 'i8' },
  18: { size: 2, kind: 'u16', endian: 'le' },
  19: { size: 2, kind: 'i16', endian: 'le' },
  20: { size: 4, kind: 'u32', endian: 'le' },
  21: { size: 4, kind: 'i32', endian: 'le' },
  22: { size: 8, kind: 'i64', endian: 'le' },
  23: { size: 4, kind: 'f32', endian: 'le' },
  24: { size: 1, kind: 'u8' },
  25: { size: 2, kind: 'u16', endian: 'le' },
  26: { size: 4, kind: 'u32', endian: 'le' },
  29: { size: 8, kind: 'f64', endian: 'le' },
};

function getFieldType(type, version) {
  if (version >= 3 && TYPE_MAP_V3_EXTRA[type]) return TYPE_MAP_V3_EXTRA[type];
  if (TYPE_MAP_V2[type]) return TYPE_MAP_V2[type];

  if (version >= 3 && type >= 16) {
    const base = TYPE_MAP_V2[type - 16];
    if (base) {
      return {
        ...base,
        endian: base.size > 1 ? 'le' : base.endian,
      };
    }
  }
  return null;
}

export function parseMLG(buffer, opts = {}) {
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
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
  if (version !== 1 && version !== 2 && version !== 3) {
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
    const info = getFieldType(type, version);
    if (!info) {
      throw new Error(`MLG: неизвестный тип поля ${type} (версия ${version})`);
    }

    const name = readStr(base + 1, NAME_LEN);
    const units = readStr(base + 1 + NAME_LEN, UNITS_LEN);

    let scale = 1, transform = 0;
    if (type < 10) {
      const q = base + 1 + NAME_LEN + UNITS_LEN + 1;
      scale = dv.getFloat32(q);
      transform = dv.getFloat32(q + 4);
    }

    fields.push({ type, name, units, scale, transform, ...info });
    payloadSize += info.size;
  }

  if (onProgress) onProgress(0.05);

  let bigIntWarned = false;

  const readVal = (o, info) => {
    const le = info.endian === 'le';

    switch (info.kind) {
      case 'u8': return dv.getUint8(o);
      case 'i8': return dv.getInt8(o);
      case 'u16': return le ? dv.getUint16(o, true) : dv.getUint16(o);
      case 'i16': return le ? dv.getInt16(o, true) : dv.getInt16(o);
      case 'u32': return le ? dv.getUint32(o, true) : dv.getUint32(o);
      case 'i32': return le ? dv.getInt32(o, true) : dv.getInt32(o);
      case 'f32': return le ? dv.getFloat32(o, true) : dv.getFloat32(o);
      case 'f64': return le ? dv.getFloat64(o, true) : dv.getFloat64(o);
      case 'i64': {
        const bi = le ? dv.getBigInt64(o, true) : dv.getBigInt64(o);
        if (!bigIntWarned && (bi > BigInt(Number.MAX_SAFE_INTEGER) || bi < BigInt(Number.MIN_SAFE_INTEGER))) {
          bigIntWarned = true;
          warnings.push('MLG: значение BigInt64 вне safe-integer — возможна потеря точности');
        }
        return Number(bi);
      }
      default: return 0;
    }
  };

  const cols = fields.map(() => []);
  const dataStride = 4 + payloadSize + 1;
  const markerStride = 4 + 50;
  let o = dataBegin;
  let recCount = 0;

  while (o < buffer.byteLength) {
    const bt = u8[o];
    if (bt === 0) {
      if (o + dataStride > buffer.byteLength) break;
      let fo = o + 4;
      for (let i = 0; i < numFields; i++) {
        const f = fields[i];
        cols[i].push(readVal(fo, f) * f.scale + f.transform);
        fo += f.size;
      }
      o += dataStride;
      recCount++;
      if (onProgress && (recCount & 2047) === 0) {
        const pct = 0.05 + 0.9 * Math.min(1, o / Math.max(1, buffer.byteLength));
        onProgress(pct);
      }
    } else if (bt === 1) {
      if (o + markerStride > buffer.byteLength) break;
      o += markerStride;
    } else {
      break;
    }
  }

  const timeIdx = fields.findIndex(f => f.name.toLowerCase() === 'time');
  const time = timeIdx >= 0 ? cols[timeIdx] : (cols.length > 0 ? cols[0].map((_, i) => i) : []);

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

  if (onProgress) onProgress(1);

  return { time: timeArr, series, warnings };
}
