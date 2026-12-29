export function moveKeyInOrder(order, draggedKey, targetKey, after) {
  if (!Array.isArray(order) || !draggedKey) return Array.isArray(order) ? order.slice() : [];
  if (draggedKey === targetKey) return order.slice();

  const without = order.filter(k => k !== draggedKey);
  if (targetKey == null) return [...without, draggedKey];

  const idx = without.indexOf(targetKey);
  if (idx === -1) return [...without, draggedKey];

  const insertIdx = after ? idx + 1 : idx;
  without.splice(insertIdx, 0, draggedKey);
  return without;
}

export function orderKeysFromNames(series, savedNames) {
  const keys = (series || []).map(s => s.key);
  if (!Array.isArray(savedNames) || savedNames.length === 0) return keys;

  const byName = new Map();
  for (const s of series || []) {
    if (s && s.name && !byName.has(s.name)) byName.set(s.name, s.key);
  }

  const result = [];
  const seen = new Set();

  for (const name of savedNames) {
    const k = byName.get(name);
    if (k && !seen.has(k)) {
      seen.add(k);
      result.push(k);
    }
  }

  for (const k of keys) {
    if (!seen.has(k)) {
      seen.add(k);
      result.push(k);
    }
  }

  return result;
}

export function sortKeysByOrder(keys, order) {
  const arr = [...(keys || [])];
  if (!Array.isArray(order) || order.length === 0) return arr;

  const idx = new Map(order.map((k, i) => [k, i]));
  return arr.sort((a, b) => {
    const ia = idx.has(a) ? idx.get(a) : 1e9;
    const ib = idx.has(b) ? idx.get(b) : 1e9;
    return ia - ib;
  });
}
