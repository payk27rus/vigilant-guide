import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMLG } from '../renderer/parsers/mlg.mjs';
import { buildMLG } from './helpers.mjs';

test('parseMLG: отклоняет не-MLVLG буфер', () => {
  const buf = new ArrayBuffer(22);
  assert.throws(() => parseMLG(buf), /MLVLG/);
});

test('parseMLG: читает time + один канал', () => {
  const buf = buildMLG({
    fields: [
      { type: 7, name: 'time', units: 's' },
      { type: 7, name: 'RPM', units: 'rpm' },
    ],
    records: [
      { type: 0, values: [0.0, 800] },
      { type: 0, values: [0.1, 1500] },
      { type: 0, values: [0.2, 3000] },
    ],
  });
  const { time, series, warnings } = parseMLG(buf);
  assert.deepEqual(time, [0.0, 0.1, 0.2]);
  assert.equal(series.length, 1);
  assert.equal(series[0].name, 'RPM');
  assert.equal(series[0].unit, 'rpm');
  assert.deepEqual(series[0].values, [800, 1500, 3000]);
  assert.deepEqual(warnings, []);
});

test('parseMLG: применяет scale и transform', () => {
  const buf = buildMLG({
    fields: [
      { type: 7, name: 'time', units: 's' },
      { type: 2, name: 'MAP', units: 'kPa', scale: 0.1, transform: 100 },
    ],
    records: [
      { type: 0, values: [0.0, 500] },
      { type: 0, values: [0.1, 700] },
    ],
  });
  const { series } = parseMLG(buf);
  // 500 * 0.1 + 100 = 150; 700 * 0.1 + 100 = 170
  assert.deepEqual(series[0].values.map(v => Math.round(v)), [150, 170]);
});

test('parseMLG: неизвестный тип поля → ошибка', () => {
  const buf = buildMLG({
    fields: [{ type: 99, name: 'BOGUS', units: '' }],
    records: [],
  });
  assert.throws(() => parseMLG(buf), /неизвестный тип/);
});

test('parseMLG: BigInt64 вне safe-integer → warning', () => {
  const bigVal = 9007199254740993n; // MAX_SAFE_INTEGER + 2
  const buf = buildMLG({
    fields: [
      { type: 7, name: 'time', units: 's' },
      { type: 6, name: 'BIG', units: '' },
    ],
    records: [
      { type: 0, values: [0.0, bigVal] },
    ],
  });
  const { warnings } = parseMLG(buf);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /BigInt64/);
});
