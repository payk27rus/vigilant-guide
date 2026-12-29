const KEY = 'mlvlg_session_v1';
const MAX_AGE_MS = 1000 * 60 * 60 * 24 * 30;

export function loadSession() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (!s || s.version !== 1) return null;
    if (s.savedAt && Date.now() - s.savedAt > MAX_AGE_MS) return null;
    return s;
  } catch {
    return null;
  }
}

export function saveSession(state) {
  try {
    const payload = {
      version: 1,
      savedAt: Date.now(),
      fileName: state.fileName || '',
      filePath: state.filePath || '',
      viewMode: state.viewMode || 'gauges',
      zoomFactor: state.zoomFactor ?? 1,
      panOffset: state.panOffset ?? 0,
      currentTime: computeCurrentTime(state),
      cursorATime: computeCursorTime(state, state.cursorA),
      cursorBTime: computeCursorTime(state, state.cursorB),
      activeChannels: [...(state.active || [])]
        .map(key => {
          const s = state.seriesByKey?.[key];
          return s ? s.name : null;
        })
        .filter(Boolean),
      channelOrder: computeChannelOrderNames(state),
      engineConfig: state.ENGINE_CONFIG || null,
      tableXAxis: state.tableXAxis,
      tableYAxis: state.tableYAxis,
      tableCellChannelName: state.tableCellChannelName,
      tableBinsX: state.tableBinsX,
      tableBinsY: state.tableBinsY,
      ms3TableType: state.ms3TableType,
      loopPlayback: !!state.loopPlayback,
      compareEnabled: !!state.compareEnabled,
      compareMode: state.compareMode || 'overlay',
      compareFileName: state.compareFileName || '',
      compareFilePath: state.compareFilePath || '',
    };
    localStorage.setItem(KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function clearSession() {
  try { localStorage.removeItem(KEY); } catch {}
}

function computeCurrentTime(state) {
  const { DATA, N, currentFloatIndex } = state;
  if (!DATA?.time?.length || !N) return null;
  const idx = Math.max(0, Math.min(N - 1, currentFloatIndex));
  const i0 = Math.floor(idx);
  const i1 = Math.min(N - 1, i0 + 1);
  return i0 === i1
    ? DATA.time[i0]
    : DATA.time[i0] + (DATA.time[i1] - DATA.time[i0]) * (idx - i0);
}

function computeCursorTime(state, cursor) {
  if (cursor === null || cursor === undefined || !Number.isFinite(cursor)) return null;
  return computeCurrentTime({ ...state, currentFloatIndex: cursor });
}

function computeChannelOrderNames(state) {
  const orderKeys = (state.channelOrder && state.channelOrder.length)
    ? state.channelOrder
    : (state.DATA?.series || []).map(s => s.key);

  const names = [];
  const seen = new Set();

  for (const key of orderKeys) {
    const s = state.seriesByKey?.[key];
    if (s && s.name && !seen.has(s.name)) {
      seen.add(s.name);
      names.push(s.name);
    }
  }

  for (const s of (state.DATA?.series || [])) {
    if (s && s.name && !seen.has(s.name)) {
      seen.add(s.name);
      names.push(s.name);
    }
  }

  return names;
}
