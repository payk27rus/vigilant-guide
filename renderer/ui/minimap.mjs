import { getState, setState } from '../core/store.mjs';
import { clampPan, DEFAULT_PAD, zoomAtCursor } from '../charts/viewport.mjs';

export function mountMinimap() {
  const canvas = document.getElementById('minimap');
  if (!canvas) return;

  const getMainMetrics = () => {
    const holder = document.getElementById('canvasHolder');
    const mainW = holder ? holder.getBoundingClientRect().width : 0;
    const usableW = mainW - DEFAULT_PAD.left - DEFAULT_PAD.right;
    return { mainW, usableW };
  };

  let dragging = false;
  let startMouseX = 0;
  let startPan = 0;

  canvas.addEventListener('pointerdown', (e) => {
    const state = getState();
    if (state.N === 0 || state.viewMode === 'gauges') return;

    canvas.setPointerCapture(e.pointerId);

    const rect = canvas.getBoundingClientRect();
    const w = rect.width;
    if (w <= 0) return;
    const x = e.clientX - rect.left;
    const nidx = Math.max(0, Math.min(1, x / w));
    const fIdx = nidx * (state.N - 1);

    setState({ currentFloatIndex: fIdx, playing: false });

    if (state.zoomFactor > 1) {
      const { mainW, usableW } = getMainMetrics();
      if (usableW <= 0) return;

      const nidxLeft = -state.panOffset / (usableW * state.zoomFactor);
      const nidxRight = (usableW - state.panOffset) / (usableW * state.zoomFactor);

      if (nidx >= nidxLeft && nidx <= nidxRight) {
        dragging = true;
        startMouseX = x;
        startPan = state.panOffset;
      } else {
        const newLeft = nidx - 0.5 / state.zoomFactor;
        const newPan = -newLeft * usableW * state.zoomFactor;
        const clamped = clampPan(newPan, mainW, DEFAULT_PAD, state.zoomFactor);
        setState({ panOffset: clamped });
        dragging = true;
        startMouseX = x;
        startPan = clamped;
      }
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const state = getState();
    if (state.N === 0) return;

    const rect = canvas.getBoundingClientRect();
    const w = rect.width;
    if (w <= 0) return;
    const x = e.clientX - rect.left;
    const dx = x - startMouseX;
    const dNidx = dx / w;

    const { mainW, usableW } = getMainMetrics();
    if (usableW <= 0) return;

    const newPan = startPan - dNidx * usableW * state.zoomFactor;
    const clamped = clampPan(newPan, mainW, DEFAULT_PAD, state.zoomFactor);
    setState({ panOffset: clamped });
  });

  const endDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    try { canvas.releasePointerCapture(e.pointerId); } catch {}
  };

  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  canvas.addEventListener('wheel', (e) => {
    const state = getState();
    if (state.N === 0 || state.viewMode === 'gauges') return;
    e.preventDefault();

    const rect = canvas.getBoundingClientRect();
    const w = rect.width;
    if (w <= 0) return;
    const x = e.clientX - rect.left;
    const nidx = Math.max(0, Math.min(1, x / w));

    const { mainW, usableW } = getMainMetrics();
    if (usableW <= 0) return;

    const mainX = DEFAULT_PAD.left + state.panOffset + nidx * usableW * state.zoomFactor;
    const result = zoomAtCursor(state.zoomFactor, state.panOffset, mainX, mainW, DEFAULT_PAD, e.deltaY);
    setState({ zoomFactor: result.zoomFactor, panOffset: result.panOffset });

    const zoomIndicator = document.getElementById('zoomIndicator');
    if (zoomIndicator) zoomIndicator.textContent = result.zoomFactor.toFixed(1) + '×';
  }, { passive: false });
}
