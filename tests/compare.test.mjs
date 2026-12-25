import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  findMatchingSeriesByName,
  interpolateTimeAt,
  valueAtTime,
} from '../renderer/core/compare.mjs';
import { findFloatIndexForTimeIn } from '../renderer/charts/viewport.mjs';
import { renderLanes } from '../renderer/charts/lanes.mjs';
import { DEFAULT_PAD } from '../renderer/charts/viewport.mjs';

function makeMockCtx() {
  const calls = [];
  return {
    calls,
    strokeStyle: null, fillStyle: null, lineWidth: 1, globalAlpha: 1,
    font: '', textAlign: 'left', textBaseline: 'alphabetic',
    save() { calls.push(['save']); },
    restore() { calls.push(['restore']); },
    beginPath() { calls.push(['beginPath']); },
    closePath() { calls.push(['closePath']); },
    moveTo(x, y) { calls.push(['moveTo', x, y]); },
    lineTo(x, y) { calls.push(['lineTo', x, y]); },
    arcTo(x1, y1, x2, y2, r) { calls.push(['arcTo', x1, y1, x2, y2, r]); },
    arc(x, y, r) { calls.push(['arc', x, y, r]); },
    rect(x, y, w, h) { calls.push(['rect', x, y, w, h]); },
    clip() { calls.push(['clip']); },
    stroke() { calls.push(['stroke', this.strokeStyle, this.lineWidth]); },
    fill() { calls.push(['fill', this.fillStyle]); },
    fillText(text) { calls.push(['fillText', text]); },
    measureText(text) { return { width: String(text).length * 6 }; },
    setLineDash(arr) { calls.push(['setLineDash', arr]); },
  };
}

test('findMatchingSeriesByName: регистронезависимый поиск', () => {
  const map = { p1: { name: 'RPM' }, p2: { name: 'MAP' } };
  assert.equal(findMatchingSeriesByName(map, 'rpm').name, 'RPM');
  assert.equal(findMatchingSeriesByName(map, 'Boost'), null);
});

test('findFloatIndexForTimeIn: середина и границы', () => {
  const time = new Float64Array([0, 10, 20]);
  assert.equal(findFloatIndexForTimeIn(time, 3, -5), 0);
  assert.equal(findFloatIndexForTimeIn(time, 3, 25), 2);
  assert.equal(findFloatIndexForTimeIn(time, 3, 10), 1);
  assert.ok(Math.abs(findFloatIndexForTimeIn(time, 3, 5) - 0.5) < 1e-6);
});

test('valueAtTime: интерполяция значения по времени', () => {
  const time = new Float64Array([0, 10, 20]);
  const series = { values: new Float32Array([0, 100, 200]) };
  const v = valueAtTime(series, time, 3, 5);
  assert.ok(Math.abs(v - 50) < 1e-4);
});

test('interpolateTimeAt: корректно считает время', () => {
  const time = new Float64Array([0, 2, 4]);
  assert.equal(interpolateTimeAt(time, 3, 1.5), 3);
});

test('renderLanes: overlay compare рисует dashed линию B', () => {
  const ctx = makeMockCtx();
  const timeA = new Float64Array([0, 1, 2]);
  const timeB = new Float64Array([0, 1, 2]);
  const series = [{
    key: 'p1', name: 'RPM', unit: 'rpm', color: '#ff0000',
    values: new Float32Array([1000, 2000, 3000]), min: 1000, max: 3000, indices: [0, 1, 2],
    compareSeries: {
      name: 'RPM', color: '#00ff00',
      values: new Float32Array([1200, 2200, 3200]), min: 1200, max: 3200, indices: [0, 1, 2],
    },
  }];
  renderLanes(ctx, {
    w: 800, h: 300, pad: DEFAULT_PAD, N: 3,
    currentFloatIndex: 1, panOffset: 0, zoomFactor: 1,
    series,
    compare: { timeA, timeB, N_B: 3, mode: 'overlay' },
  });
  assert.ok(ctx.calls.some(c => c[0] === 'setLineDash' && c[1].length === 2 && c[1][0] === 4));
});

test('renderLanes: split compare не падает и рисует разделитель', () => {
  const ctx = makeMockCtx();
  const timeA = new Float64Array([0, 1, 2]);
  const timeB = new Float64Array([0, 1, 2]);
  const series = [{
    key: 'p1', name: 'RPM', unit: 'rpm', color: '#ff0000',
    values: new Float32Array([1000, 2000, 3000]), min: 1000, max: 3000, indices: [0, 1, 2],
    compareSeries: {
      name: 'RPM', color: '#00ff00',
      values: new Float32Array([1200, 2200, 3200]), min: 1200, max: 3200, indices: [0, 1, 2],
    },
  }];
  renderLanes(ctx, {
    w: 800, h: 300, pad: DEFAULT_PAD, N: 3,
    currentFloatIndex: 1, panOffset: 0, zoomFactor: 1,
    series,
    compare: { timeA, timeB, N_B: 3, mode: 'split' },
  });
  assert.ok(ctx.calls.some(c => c[0] === 'setLineDash' && c[1].length === 2));
  assert.ok(ctx.calls.some(c => c[0] === 'stroke'));
});
