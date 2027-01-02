import { clampPan } from './viewport.mjs';

export function indexFromCanvasX(x, w, N, pad, panOffset, zoomFactor) {
  if (N <= 0) return 0;
  const usableW = w - pad.left - pad.right;
  if (usableW <= 0 || zoomFactor <= 0) return 0;
  const denom = usableW * zoomFactor;
  const iNorm = ((x - pad.left - panOffset) / denom) * (N - 1);
  return Math.max(0, Math.min(N - 1, iNorm));
}

export function selectionZoomState(x1, x2, w, pad, N, panOffset, zoomFactor) {
  const usableW = w - pad.left - pad.right;
  if (usableW <= 0 || N <= 1) return null;

  const dx = Math.abs(x2 - x1);
  if (dx < 8) return null;

  const leftX = Math.min(x1, x2);
  const rightX = Math.max(x1, x2);
  const selLeft = Math.max(pad.left, Math.min(w - pad.right, leftX));
  const selRight = Math.max(pad.left, Math.min(w - pad.right, rightX));
  if (selRight - selLeft < 6) return null;

  const f0 = indexFromCanvasX(selLeft, w, N, pad, panOffset, zoomFactor);
  const f1 = indexFromCanvasX(selRight, w, N, pad, panOffset, zoomFactor);
  const iMin = Math.min(f0, f1);
  const iMax = Math.max(f0, f1);
  const selectedSpan = iMax - iMin;
  if (selectedSpan < 0.25 || selectedSpan >= (N - 1)) return null;

  let newZoom = (N - 1) / selectedSpan;
  newZoom = Math.max(1, Math.min(50, newZoom));

  const panNew = -(iMin / (N - 1)) * usableW * newZoom;
  const newPan = clampPan(panNew, w, pad, newZoom);

  return { zoomFactor: newZoom, panOffset: newPan };
}
