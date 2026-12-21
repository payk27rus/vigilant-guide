import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractMSQTable, parseMSQ } from '../renderer/parsers/msq.mjs';

test('extractMSQTable: value-атрибут', () => {
  const xml = '<constant name="veTable1Tbl" value="10 20 30 40"/>';
  assert.deepEqual(extractMSQTable(xml, 'veTable1Tbl'), [10, 20, 30, 40]);
});

test('extractMSQTable: inner text', () => {
  const xml = '<constant name="veTable1Tbl">10 20 30 40</constant>';
  assert.deepEqual(extractMSQTable(xml, 'veTable1Tbl'), [10, 20, 30, 40]);
});

test('extractMSQTable: нет таблицы → null', () => {
  assert.equal(extractMSQTable('<other/>', 'veTable1Tbl'), null);
});

test('parseMSQ: нет VE → ошибка', () => {
  assert.throws(() => parseMSQ('<nothing/>'), /VE/);
});

test('parseMSQ: извлекает VE + бины', () => {
  const xml = `
    <constant name="veTable1Tbl" value="10 20 30"/>
    <constant name="veTable1RpmBins" value="1000 2000 3000"/>
    <constant name="veTable1MapBins" value="50 100 150"/>
  `;
  const r = parseMSQ(xml);
  assert.deepEqual(r.ve, [10, 20, 30]);
  assert.deepEqual(r.rpmBins, [1000, 2000, 3000]);
  assert.deepEqual(r.mapBins, [50, 100, 150]);
});

test('parseMSQ: бины по умолчанию, если их нет', () => {
  const xml = '<constant name="veTable1Tbl" value="1 2 3"/>';
  const r = parseMSQ(xml);
  assert.equal(r.rpmBins.length, 16);
  assert.equal(r.mapBins.length, 16);
});
