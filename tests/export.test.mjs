import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExportFilename,
  normalizePanForWidth,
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

  // panOffset для середины прокрутки на srcW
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
