import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decimateIndices } from '../renderer/charts/decimate.mjs';

test('decimateIndices: маленький массив → все индексы', () => {
  const idx = decimateIndices([1, 2, 3, 4, 5], 5, 10);
  assert.deepEqual(idx, [0, 1, 2, 3, 4]);
});

test('decimateIndices: пустой массив → пусто', () => {
  assert.deepEqual(decimateIndices([], 0, 100), []);
});

test('decimateIndices: сохраняет пик', () => {
  const N = 1000;
  const v = new Array(N).fill(0);
  v[500] = 999;
  const idx = decimateIndices(v, N, 10);
  assert.ok(idx.includes(500), 'пик должен быть в индексах');
});

test('decimateIndices: сохраняет минимум', () => {
  const N = 1000;
  const v = new Array(N).fill(100);
  v[250] = -50;
  const idx = decimateIndices(v, N, 10);
  assert.ok(idx.includes(250));
});

test('decimateIndices: только null → маркер разрыва', () => {
  const N = 100;
  const v = new Array(N).fill(null);
  for (let i = 0; i < 10; i++) v[i] = i;
  const idx = decimateIndices(v, N, 10);
  // Должен быть маркер для пустых бакетов (i0=10, 20, ..., 90)
  assert.ok(idx.some(i => i >= 10 && i < 100), 'нужен маркер разрыва');
});

test('decimateIndices: разрыв в середине', () => {
  const N = 100;
  const v = [];
  for (let i = 0; i < N; i++) {
    if (i >= 40 && i < 60) v.push(null);
    else v.push(Math.sin(i / 5) * 50);
  }
  const idx = decimateIndices(v, N, 10);
  assert.ok(idx.some(i => i >= 40 && i < 60), 'нужен маркер разрыва в середине');
});

test('decimateIndices: индексы строго возрастают', () => {
  const N = 1000;
  const v = [];
  for (let i = 0; i < N; i++) v.push(Math.sin(i / 10) * 100);
  const idx = decimateIndices(v, N, 50);
  for (let i = 1; i < idx.length; i++) {
    assert.ok(idx[i] > idx[i - 1], `индекс ${i}: ${idx[i - 1]} → ${idx[i]}`);
  }
});

test('decimateIndices: не превышает 2*buckets', () => {
  const N = 10000;
  const v = [];
  for (let i = 0; i < N; i++) v.push(Math.sin(i / 7) * 100);
  const buckets = 100;
  const idx = decimateIndices(v, N, buckets);
  assert.ok(idx.length <= buckets * 2);
});

test('decimateIndices: buckets=1 → min и max', () => {
  const v = [10, 20, 5, 30, 15, 25];
  const idx = decimateIndices(v, 6, 1);
  // В одном бакете — min (индекс 2, значение 5) и max (индекс 3, значение 30)
  assert.ok(idx.includes(2));
  assert.ok(idx.includes(3));
  assert.equal(idx.length, 2);
});
