import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMLG } from '../renderer/parsers/mlg.mjs';
import { buildMLG } from './helpers.mjs';

test('MLG v3: F64 big-endian', () => {
  const buf = buildMLG({
    version: 3,
    fields: [
      { type: 7, name: 'time', units: 's' },
      { type: 13, name: 'F64BE', units: '' },
    ],
    records: [
      { type: 0, values: [0.0, 1.5] },
      { type: 0, values: [0.1, 2.5] },
    ],
  });
  const { series } = parseMLG(buf);
  assert.equal(series[0].name, 'F64BE');
  assert.deepEqual(Array.from(series[0].values), [1.5, 2.5]);
});

test('MLG v3: U16 little-endian', () => {
  const buf = buildMLG({
    version: 3,
    fields: [
      { type: 7, name: 'time', units: 's' },
      { type: 18, name: 'U16LE', units: '' },
    ],
    records: [
      { type: 0, values: [0.0, 0x1234] },
      { type: 0, values: [0.1, 0x5678] },
    ],
  });
  const { series } = parseMLG(buf);
  assert.deepEqual(Array.from(series[0].values), [0x1234, 0x5678]);
});

test('MLG v3: F32 little-endian', () => {
  const buf = buildMLG({
    version: 3,
    fields: [
      { type: 7, name: 'time', units: 's' },
      { type: 23, name: 'F32LE', units: '' },
    ],
    records: [
      { type: 0, values: [0.0, 3.25] },
      { type: 0, values: [0.1, 4.75] },
    ],
  });
  const { series } = parseMLG(buf);
  assert.ok(Math.abs(series[0].values[0] - 3.25) < 0.001);
  assert.ok(Math.abs(series[0].values[1] - 4.75) < 0.001);
});
