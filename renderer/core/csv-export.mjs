const BOM = '\uFEFF';

function esc(v) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (/[;"\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function fmtNum(v, digits = 4) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '';
  let s = v.toFixed(digits);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s;
}

function seriesTitle(s) {
  return s.unit ? `${s.name} (${s.unit})` : s.name;
}

export function buildChannelsCsv(state, { onlyActive = true, onlyVirtual = false } = {}) {
  const { DATA, N, seriesByKey, active } = state;
  if (!DATA || !N || !DATA.time || DATA.time.length === 0) return null;

  let list;
  if (onlyVirtual) {
    list = DATA.series.filter(s => s.category === 'virtual');
  } else if (onlyActive && active && active.size > 0) {
    list = [];
    for (const key of active) {
      const s = seriesByKey[key];
      if (s) list.push(s);
    }
  } else {
    list = DATA.series;
  }
  if (!list.length) return null;

  const header = ['Time', ...list.map(seriesTitle)].map(esc).join(';');
  const lines = [BOM + header];

  for (let i = 0; i < N; i++) {
    const row = [fmtNum(DATA.time[i], 6)];
    for (const s of list) {
      row.push(fmtNum(s.values[i], 4));
    }
    lines.push(row.join(';'));
  }
  return lines.join('\r\n');
}

export function buildEventsCsv(state) {
  const events = state.events || [];
  if (!events.length) return null;
  const header = ['Time', 'Type', 'Severity', 'Value', 'Label'].join(';');
  const lines = [BOM + header];
  for (const ev of events) {
    lines.push([
      fmtNum(ev.time, 6),
      esc(ev.type),
      esc(ev.severity),
      fmtNum(ev.value, 4),
      esc(ev.label),
    ].join(';'));
  }
  return lines.join('\r\n');
}

export function buildTableCsv(state) {
  const agg = state.tableAgg;
  if (!agg) return null;
  const { cells, xS, yS, zS, xSpan, ySpan } = agg;
  const binsX = state.tableBinsX;
  const binsY = state.tableBinsY;
  const header = ['X_center', 'Y_center', 'Z_mean', 'Count'].join(';');
  const lines = [BOM + header];
  for (let r = 0; r < binsY; r++) {
    for (let c = 0; c < binsX; c++) {
      const d = cells[r][c];
      if (!d || d.count === 0) continue;
      const xVal = xS.min + (xSpan / binsX) * (c + 0.5);
      const yVal = yS.min + (ySpan / binsY) * (r + 0.5);
      const zVal = d.sum / d.count;
      lines.push([
        fmtNum(xVal, 4),
        fmtNum(yVal, 4),
        fmtNum(zVal, 4),
        d.count,
      ].join(';'));
    }
  }
  if (lines.length === 1) return null;
  return lines.join('\r\n');
}
