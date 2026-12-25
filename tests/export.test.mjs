import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChannelsCsv,
  buildEventsCsv,
  buildTableCsv,
} from '../renderer/core/csv-export.mjs';

function makeState() {
  const rpm = {
    key: 'p1', name: 'RPM', unit: 'rpm', category: 'MLG',
    values: new Float32Array([1000, 2000, 3000]),
  };
  const boost = {
    key: 'v_boost', name: 'Boost', unit: 'kPa', category: 'virtual',
    values: new Float32Array([0, 50, 100]),
  };
  const weird = {
    key: 'p2', name: 'A;B "C"', unit: 'u', category: 'MLG',
    values: new Float32Array([1, 2, 3]),
  };
  return {
    N: 3,
    DATA: {
      time: new Float64Array([0, 1, 2]),
      series: [rpm, boost, weird],
    },
    seriesByKey: { p1: rpm, v_boost: boost, p2: weird },
    active: new Set(['p1']),
    events: [
      { index: 1, time: 1, type: 'knock', severity: 'high', value: 3.5, label: 'Knock: 3.5' },
    ],
    tableBinsX: 2,
    tableBinsY: 2,
    tableAgg: {
      cells: [
        [{ sum: 0, count: 0 }, { sum: 10, count: 2 }],
        [{ sum: 20, count: 1 }, { sum: 0, count: 0 }],
      ],
      xS: { min: 0, max: 10 },
      yS: { min: 0, max: 10 },
      zS: { min: 0, max: 100 },
      xSpan: 10,
      ySpan: 10,
    },
  };
}

test('channels CSV: BOM, заголовок, активный канал', () => {
  const csv = buildChannelsCsv(makeState(), { onlyActive: true });
  assert.ok(csv.startsWith('\uFEFF'));
  const lines = csv.split('\r\n');
  assert.equal(lines[0], '\uFEFFTime;RPM (rpm)');
  assert.equal(lines[1], '0;1000');
  assert.equal(lines[2], '1;2000');
});

test('channels CSV: экранирование ; и кавычек', () => {
  const csv = buildChannelsCsv(makeState(), { onlyActive: false, onlyVirtual: false });
  const header = csv.split('\r\n')[0];
  assert.ok(header.includes('"A;B ""C"" (u)"'));
});

test('channels CSV: только виртуальные', () => {
  const csv = buildChannelsCsv(makeState(), { onlyActive: false, onlyVirtual: true });
  assert.ok(csv.includes('Boost (kPa)'));
  assert.ok(!csv.includes('RPM'));
});

test('events CSV', () => {
  const csv = buildEventsCsv(makeState());
  assert.ok(csv.startsWith('\uFEFFTime;Type;Severity;Value;Label'));
  assert.ok(csv.includes('1;knock;high;3.5;Knock: 3.5'));
});

test('table CSV: только непустые ячейки', () => {
  const csv = buildTableCsv(makeState());
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 3);
  assert.ok(lines[0].includes('X_center;Y_center;Z_mean;Count'));
});

test('пустые данные → null', () => {
  assert.equal(buildChannelsCsv({ DATA: { time: [], series: [] }, N: 0 }), null);
  assert.equal(buildEventsCsv({ events: [] }), null);
  assert.equal(buildTableCsv({ tableAgg: null }), null);
});
