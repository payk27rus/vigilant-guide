import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExportFilename,
  normalizePanForWidth,
  buildABSummary,
  buildEventsSummary,
} from '../renderer/charts/export.mjs';
import { DEFAULT_PAD, sliderFromPan } from '../renderer/charts/viewport.mjs';

test('buildExportFilename: расширение заменяется на .png + timestamp', () => {
  const name = buildExportFilename('run_2026.mlg');
  assert.match(name, /^run_2026_\d{8}-\d{6}\.png$/);
});

test('buildExportFilename: пустое имя → log_...png', () => {
  const name = buildExportFilename('');
  assert.match(name, /^log_\d{8}-\d{6}\.png$/);
});

test('buildExportFilename: недопустимые символы заменяются на _', () => {
  const name = buildExportFilename('a/b:c*d?e"f<g>h|i.log');
  assert.ok(!/[\\/:*?"<>|]/.test(name), `недопустимые символы остались: ${name}`);
  assert.match(name, /\.png$/);
});

test('normalizePanForWidth: сохраняет долю прокрутки при смене ширины', () => {
  const srcW = 1000, dstW = 1600;
  const zoom = 3;
  const srcPad = DEFAULT_PAD;
  const dstPad = DEFAULT_PAD;

  const usableSrc = srcW - srcPad.left - srcPad.right;
  const maxPanSrc = usableSrc * zoom - usableSrc;
  const panSrc = -maxPanSrc / 2;

  const panDst = normalizePanForWidth(panSrc, srcW, srcPad, dstW, dstPad, zoom);
  const pctDst = sliderFromPan(panDst, dstW, dstPad, zoom);

  assert.ok(Math.abs(pctDst - 50) < 0.01, `ожидали 50%, получили ${pctDst}`);
});

test('normalizePanForWidth: zoom<=1 → 0 на любой ширине', () => {
  const p = normalizePanForWidth(-200, 1000, DEFAULT_PAD, 1600, DEFAULT_PAD, 1);
  assert.equal(p, 0);
});

test('buildABSummary: считает Δt и дельты по активным каналам', () => {
  const rpm = {
    key: 'p1', name: 'RPM', unit: 'rpm',
    values: new Float32Array([1000, 2000, 3000]),
    min: 1000, max: 3000,
  };
  const state = {
    DATA: { time: new Float64Array([0, 1, 2]), series: [rpm] },
    N: 3,
    active: new Set(['p1']),
    seriesByKey: { p1: rpm },
    cursorA: 0,
    cursorB: 2,
  };
  const ab = buildABSummary(state);
  assert.ok(ab);
  assert.equal(ab.tA, 0);
  assert.equal(ab.tB, 2);
  assert.equal(ab.dt, 2);
  assert.equal(ab.rows.length, 1);
  assert.equal(ab.rows[0].a, 1000);
  assert.equal(ab.rows[0].b, 3000);
  assert.equal(ab.rows[0].delta, 2000);
});

test('buildABSummary: без одного из курсоров → null', () => {
  const state = {
    DATA: { time: new Float64Array([0, 1]), series: [] },
    N: 2,
    active: new Set(),
    seriesByKey: {},
    cursorA: 0,
    cursorB: null,
  };
  assert.equal(buildABSummary(state), null);
});

test('buildEventsSummary: ограничивает выдачу и считает скрытые', () => {
  const events = Array.from({ length: 8 }, (_, i) => ({
    index: i, time: i, type: 'knock', severity: 'high', label: `Ev ${i}`,
  }));
  const ev = buildEventsSummary(events, 6);
  assert.equal(ev.total, 8);
  assert.equal(ev.shown.length, 6);
  assert.equal(ev.hiddenCount, 2);
});

test('buildEventsSummary: пустой список → null', () => {
  assert.equal(buildEventsSummary([], 6), null);
  assert.equal(buildEventsSummary(null, 6), null);
});
