import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectEvents } from '../renderer/core/events.mjs';
import { getGaugeZones } from '../renderer/charts/gauge.mjs';

test('events: кастомный порог Knock', () => {
  const time = new Float64Array([0, 1, 2, 3]);
  const knock = { name: 'KnockSum', values: new Float32Array([0, 1.5, 3, 0]) };
  const ev = detectEvents([knock], time, { knockWarn: 1, knockDanger: 2.5 });
  assert.equal(ev.length, 1);
  assert.equal(ev[0].severity, 'high');
  assert.equal(ev[0].value, 3);
});

test('events: кастомная отсечка RPM', () => {
  const time = new Float64Array([0, 1, 2, 3]);
  const rpm = { name: 'RPM', values: new Float32Array([4000, 5000, 5100, 3000]) };
  const ev = detectEvents([rpm], time, { rpmRedline: 5000 });
  assert.ok(ev.some(e => e.type === 'rev'));
});

test('gauge zones: кастомная красная зона RPM', () => {
  const z = getGaugeZones('RPM', 'rpm', 0, 7000, { rpmRedline: 5000 });
  const red = z.find(x => x.color.includes('231'));
  assert.ok(red);
  assert.equal(red.from, 5000);
});

test('gauge zones: передув в psi пересчитывается из кПа', () => {
  const z = getGaugeZones('Boost', 'psi', -14, 30, { boostOverWarn: 137.9, boostOverDanger: 206.8 });
  // 137.9 кПа ≈ 20 psi, 206.8 кПа ≈ 30 psi
  const yellow = z.find(x => x.color.includes('255'));
  assert.ok(yellow);
  assert.ok(Math.abs(yellow.from - 20) < 0.1);
});
