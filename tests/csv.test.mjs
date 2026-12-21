import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV } from '../renderer/parsers/csv.mjs';

test('parseCSV: обычный лог', () => {
  const text = 'Time,RPM (rpm),MAP (kPa)\n0.0,800,50\n0.1,1500,70\n';
  const r = parseCSV(text);
  assert.deepEqual(r.time, [0.0, 0.1]);
  assert.equal(r.series.length, 2);
  assert.equal(r.series[0].name, 'RPM');
  assert.equal(r.series[0].unit, 'rpm');
  assert.deepEqual(r.series[0].values, [800, 1500]);
});

test('parseCSV: кавычки с запятой внутри', () => {
  const text = 'Time,"RPM, x","MAP (kPa)"\n0.0,800,50\n0.1,1500,70\n';
  const r = parseCSV(text);
  assert.equal(r.series[0].name, 'RPM, x');
  assert.deepEqual(r.series[0].values, [800, 1500]);
});

test('parseCSV: экранированные кавычки ("" внутри)', () => {
  const text = 'Time,"A ""B"" C"\n0.0,1\n';
  const r = parseCSV(text);
  assert.equal(r.series[0].name, 'A "B" C');
});

test('parseCSV: точка с запятой как разделитель', () => {
  const text = 'Time;RPM (rpm)\n0.0;800\n0.1;1500\n';
  const r = parseCSV(text);
  assert.equal(r.series[0].name, 'RPM');
  assert.deepEqual(r.time, [0.0, 0.1]);
});

test('parseCSV: нет колонки Time → ошибка', () => {
  assert.throws(() => parseCSV('RPM,MAP\n800,50\n'), /Time/);
});

test('parseCSV: пустой файл → ошибка', () => {
  assert.throws(() => parseCSV(''), /пуст/);
});

test('parseCSV: строки с нечисловым временем пропускаются', () => {
  const text = 'Time,RPM\n0.0,800\nBROKEN,999\n0.2,3000\n';
  const r = parseCSV(text);
  assert.deepEqual(r.time, [0.0, 0.2]);
  assert.deepEqual(r.series[0].values, [800, 3000]);
});
