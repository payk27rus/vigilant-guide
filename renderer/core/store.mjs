// Централизованное состояние. Подписки вызываются при изменении ключей.

const state = {
  fileName: '',
  viewMode: 'gauges', // 'gauges' | 'lanes'
  DATA: { time: [], series: [] },
  N: 0,
  seriesByKey: {},
  active: new Set(),
  currentFloatIndex: 0,
  playing: false,
  loopPlayback: false,
  zoomFactor: 1,
  panOffset: 0,
  MS3_DATA: null,
  ms3TableType: 've',
  tableXAxis: 'RPM',
  tableYAxis: 'MAP',
  tableCellChannelName: 'AFR',
  tableBinsX: 10,
  tableBinsY: 10,
  tableAgg: null,
  ENGINE_CONFIG: null,
  injectorSize: 440,
  fuelPressure: 3.0,
};

const listeners = new Set();

export function getState() { return state; }

export function setState(patch) {
  const changed = [];
  for (const k of Object.keys(patch)) {
    const newVal = patch[k];
    const oldVal = state[k];
    const isObj = newVal !== null && typeof newVal === 'object';
    if (isObj || oldVal !== newVal) {
      state[k] = newVal;
      changed.push(k);
    }
  }
  if (changed.length === 0) return;
  for (const fn of listeners) fn(state, changed);
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
