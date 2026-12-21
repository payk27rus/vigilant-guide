import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getState, setState, subscribe } from '../renderer/core/store.mjs';

test('store: setState обновляет и уведомляет', () => {
  let notified = 0;
  const unsub = subscribe(() => notified++);
  setState({ currentFloatIndex: 42 });
  assert.equal(getState().currentFloatIndex, 42);
  assert.equal(notified, 1);
  unsub();
});

test('store: setState с тем же примитивом не уведомляет', () => {
  setState({ currentFloatIndex: 42 });
  let notified = 0;
  const unsub = subscribe(() => notified++);
  setState({ currentFloatIndex: 42 });
  assert.equal(notified, 0);
  unsub();
});

test('store: setState с объектом всегда уведомляет', () => {
  let notified = 0;
  const unsub = subscribe(() => notified++);
  const obj = { a: 1 };
  setState({ tableAgg: obj });
  setState({ tableAgg: obj });
  assert.equal(notified, 2);
  unsub();
});

test('store: подписчик получает changed', () => {
  let changed;
  const unsub = subscribe((_s, c) => changed = c);
  setState({ currentFloatIndex: 100, zoomFactor: 2 });
  assert.ok(changed.includes('currentFloatIndex'));
  assert.ok(changed.includes('zoomFactor'));
  unsub();
});

test('store: unsubscribe работает', () => {
  let notified = 0;
  const unsub = subscribe(() => notified++);
  unsub();
  setState({ currentFloatIndex: 999 });
  assert.equal(notified, 0);
});
