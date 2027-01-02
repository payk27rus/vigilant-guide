import { decimateIndices } from './decimate.mjs';

let baseCanvas = null;
let baseKey = '';

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function getBaseKey(state, w, h, dpr) {
  const activeKeys = [...state.active].sort().join(',');
  const order = (state.channelOrder || []).join(',');
  const eventsSig = state.events
    ? state.events.length + ':' + state.events.reduce((a, e) => a + (e.index || 0), 0)
    : '0';
  const firstTime = state.N > 0 ? state.DATA.time[0] : '';
  const lastTime = state.N > 0 ? state.DATA.time[state.N - 1] : '';
  return `${state.N}|${w}|${h}|${dpr}|${activeKeys}|${order}|${eventsSig}|${firstTime}|${lastTime}`;
}

function ensureBase(state, w, h, dpr) {
  const key = getBaseKey(state, w, h, dpr);
  if (baseCanvas && baseKey === key) return baseCanvas;

  if (!baseCanvas) baseCanvas = document.createElement('canvas');
  baseCanvas.width = Math.max(1, Math.round(w * dpr));
  baseCanvas.height = Math.max(1, Math.round(h * dpr));
  const bctx = baseCanvas.getContext('2d');
  bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  bctx.clearRect(0, 0, w, h);

  bctx.fillStyle = '#0b0f14';
  bctx.fillRect(0, 0, w, h);

  const { N, active, seriesByKey, channelOrder, events } = state;
  if (N > 0) {
    const order = channelOrder || [];
    const keys = [...active];
    const idxMap = new Map(order.map((k, i) => [k, i]));
    keys.sort((a, b) => {
      const ia = idxMap.has(a) ? idxMap.get(a) : 1e9;
      const ib = idxMap.has(b) ? idxMap.get(b) : 1e9;
      return ia - ib;
    });

    const buckets = Math.max(1, w);
    for (const key of keys) {
      const s = seriesByKey[key];
      if (!s) continue;
      const indices = decimateIndices(s.values, N, buckets);
      if (!indices.length) continue;

      bctx.beginPath();
      bctx.strokeStyle = s.color;
      bctx.globalAlpha = 0.5;
      bctx.lineWidth = 1;

      let started = false;
      for (let j = 0; j < indices.length; j++) {
        const i = indices[j];
        const v = s.values[i];
        if (!Number.isFinite(v)) { started = false; continue; }
        const x = N === 1 ? w / 2 : (i / (N - 1)) * (w - 1);
        const span = (s.max - s.min) || 1;
        const y = h - 3 - ((v - s.min) / span) * (h - 6);
        if (!started) { bctx.moveTo(x, y); started = true; } else bctx.lineTo(x, y);
      }
      bctx.stroke();
    }
    bctx.globalAlpha = 1;

    if (events && events.length) {
      for (const ev of events) {
        const x = N === 1 ? w / 2 : (ev.index / (N - 1)) * (w - 1);
        const color = ev.severity === 'high' ? '#ff6b6b' : ev.severity === 'medium' ? '#ffb020' : '#4ec9ff';
        bctx.fillStyle = color;
        bctx.beginPath();
        bctx.arc(x, 3, 2.5, 0, Math.PI * 2);
        bctx.fill();
      }
    }
  }

  baseKey = key;
  return baseCanvas;
}

export function renderMinimap(canvas, state, opts = {}) {
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const w = Math.round(rect.width);
  const h = Math.round(rect.height);
  if (w <= 0 || h <= 0) return;

  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const base = ensureBase(state, w, h, dpr);
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(base, 0, 0, w, h);

  const { N, zoomFactor, panOffset, currentFloatIndex, cursorA, cursorB } = state;
  if (N === 0) return;

  const mainW = opts.mainW || 0;
  const pad = opts.pad || { left: 0, right: 0 };
  let vpLeft = 0, vpRight = 1;

  if (mainW > 0 && N > 1) {
    const usableW = mainW - pad.left - pad.right;
    if (usableW > 0 && zoomFactor > 0) {
      const nidxLeft = -panOffset / (usableW * zoomFactor);
      const nidxRight = (usableW - panOffset) / (usableW * zoomFactor);
      vpLeft = clamp01(nidxLeft);
      vpRight = clamp01(nidxRight);
      if (vpRight <= vpLeft) { vpLeft = 0; vpRight = 1; }
    }
  } else if (zoomFactor <= 1) {
    vpLeft = 0; vpRight = 1;
  }

  const xL = vpLeft * w;
  const xR = vpRight * w;
  ctx.fillStyle = 'rgba(255, 176, 32, 0.10)';
  ctx.fillRect(xL, 0, xR - xL, h);
  ctx.strokeStyle = 'rgba(255, 176, 32, 0.75)';
  ctx.lineWidth = 1;
  ctx.strokeRect(xL + 0.5, 0.5, Math.max(1, xR - xL - 1), h - 1);

  const xFromIdx = (fIdx) => {
    if (N <= 1) return w / 2;
    return (Math.max(0, Math.min(N - 1, fIdx)) / (N - 1)) * (w - 1);
  };

  if (Number.isFinite(cursorA)) {
    const x = xFromIdx(cursorA);
    ctx.strokeStyle = '#4ec9ff';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (Number.isFinite(cursorB)) {
    const x = xFromIdx(cursorB);
    ctx.strokeStyle = '#7ee787';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (Number.isFinite(currentFloatIndex)) {
    const x = xFromIdx(currentFloatIndex);
    ctx.strokeStyle = 'rgba(255, 176, 32, 0.95)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
}
