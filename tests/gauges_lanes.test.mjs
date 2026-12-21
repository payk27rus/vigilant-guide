import { test } from 'node:test';
import assert from 'node:assert/strict';
import { niceScale, niceStep, getGaugeZones, renderGauges } from '../renderer/charts/gauge.mjs';
import { renderLanes } from '../renderer/charts/lanes.mjs';
import { DEFAULT_PAD } from '../renderer/charts/viewport.mjs';

function makeMockCtx() {
  const calls = [];
  const ctx = {
    calls,
    strokeStyle: null, fillStyle: null, lineWidth: 1,
    font: '', textAlign: 'left', textBaseline: 'alphabetic',
    save() { calls.push(['save']); },
    restore() { calls.push(['restore']); },
    beginPath() { calls.push(['beginPath']); },
    closePath() { calls.push(['closePath']); },
    moveTo(x, y) { calls.push(['moveTo', x, y]); },
    lineTo(x, y) { calls.push(['lineTo', x, y]); },
    arcTo(x1, y1, x2, y2, r) { calls.push(['arcTo', x1, y1, x2, y2, r]); },
    arc(x, y, r, a0, a1) { calls.push(['arc', x, y, r]); },
    rect(x, y, w, h) { calls.push(['rect', x, y, w, h]); },
    clip() { calls.push(['clip']); },
    stroke() { calls.push(['stroke', this.strokeStyle, this.lineWidth]); },
    fill() { calls.push(['fill', this.fillStyle]); },
    fillRect(x, y, w, h) { calls.push(['fillRect', x, y, w, h]); },
    fillText(text, x, y, maxW) { calls.push(['fillText', text, x, y]); },
    measureText(text) { return { width: String(text).length * 6 }; },
    setLineDash(arr) { calls.push(['setLineDash', arr]); },
    translate(x, y) { calls.push(['translate', x, y]); },
    scale(sx, sy) { calls.push(['scale', sx, sy]); },
  };
  return ctx;
}

test('niceStep: разумные шаги', () => {
  assert.equal(niceStep(100, 5), 20);
  assert.equal(niceStep(7000, 5), 1000);
  assert.equal(niceStep(0, 5), 1);
});

test('niceScale: 0..7000', () => {
  const s = niceScale(0, 7000);
  assert.equal(s.min, 0);
  assert.ok(s.max >= 7000);
  assert.ok(s.step > 0);
});

test('niceScale: равные значения не ломают шкалу', () => {
  const s = niceScale(5, 5);
  assert.ok(s.max > s.min);
});

test('getGaugeZones: RPM имеет красную зону > 6500', () => {
  const z = getGaugeZones('RPM', 'rpm', 0, 7500);
  assert.ok(z.some(x => x.color.includes('231') && x.to >= 7000));
});

test('getGaugeZones: CoolantTemp в °C', () => {
  const z = getGaugeZones('CoolantTemp', '°C', 0, 120);
  assert.ok(z.some(x => x.from === 105));
});

test('renderGauges: пустой список — рисует подсказку', () => {
  const ctx = makeMockCtx();
  renderGauges(ctx, { w: 800, h: 400, N: 0, currentFloatIndex: 0, series: [] });
  assert.ok(ctx.calls.some(c => c[0] === 'fillText' && /Выберите каналы/.test(c[1])));
});

test('renderGauges: рисует приборы для серий', () => {
  const ctx = makeMockCtx();
  const series = [
    { key: 'p1', name: 'RPM', unit: 'rpm', color: '#ff0000', values: [0, 3000, 6000], min: 0, max: 6000 },
    { key: 'p2', name: 'MAP', unit: 'kPa', color: '#00ff00', values: [100, 150, 200], min: 100, max: 200 },
  ];
  renderGauges(ctx, { w: 800, h: 400, N: 3, currentFloatIndex: 1, series });
  assert.ok(ctx.calls.some(c => c[0] === 'arc'));
  assert.ok(ctx.calls.some(c => c[0] === 'fillText' && /RPM/.test(c[1])));
  assert.ok(ctx.calls.some(c => c[0] === 'fillText' && /3000/.test(c[1])));
});

test('renderLanes: рисует полосы и курсор', () => {
  const ctx = makeMockCtx();
  const series = [
    { key: 'p1', name: 'RPM', unit: 'rpm', color: '#ff0000', values: [1000, 2000, 3000], min: 1000, max: 3000, indices: [0, 1, 2] },
    { key: 'p2', name: 'MAP', unit: 'kPa', color: '#00ff00', values: [100, null, 150], min: 100, max: 150, indices: [0, 1, 2] },
  ];
  renderLanes(ctx, {
    w: 800, h: 400, pad: DEFAULT_PAD, N: 3,
    currentFloatIndex: 1, panOffset: 0, zoomFactor: 1, series,
  });
  assert.ok(ctx.calls.some(c => c[0] === 'clip'));
  assert.ok(ctx.calls.some(c => c[0] === 'setLineDash'));
  assert.ok(ctx.calls.some(c => c[0] === 'fillText' && /RPM/.test(c[1])));
});

test('renderLanes: пустой список — подсказка', () => {
  const ctx = makeMockCtx();
  renderLanes(ctx, {
    w: 800, h: 400, pad: DEFAULT_PAD, N: 0,
    currentFloatIndex: 0, panOffset: 0, zoomFactor: 1, series: [],
  });
  assert.ok(ctx.calls.some(c => c[0] === 'fillText' && /Выберите каналы/.test(c[1])));
});
