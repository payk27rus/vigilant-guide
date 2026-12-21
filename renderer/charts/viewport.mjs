// Чистые функции для работы с viewport графика.
// Никаких обращений к DOM — всё принимают аргументами.
// xForIndex / yForVal — координаты точки в CSS-пикселях.
// zoomAtCursor / clampPan / sliderFromPan / panFromSlider — состояние zoom/pan.

export const DEFAULT_PAD = { top: 16, right: 16, bottom: 22, left: 16 };

// Координата X индекса i в диапазоне [pad.left, w - pad.right].
export function xForIndex(i, N, w, pad, panOffset, zoomFactor) {
  const usableW = w - pad.left - pad.right;
  return pad.left + panOffset + (i / Math.max(1, N - 1)) * usableW * zoomFactor;
}

// Координата Y значения v в диапазоне [pad.top, h - pad.bottom].
// ВАЖНО: y растёт вниз, поэтому max наверху.
export function yForVal(v, min, max, h, pad) {
  const span = max - min || 1;
  return pad.top + (h - pad.top - pad.bottom) * (1 - (v - min) / span);
}

// Сколько пиксельных бакетов децимации при данном zoom.
export function decimationBuckets(w, pad, zoomFactor) {
  const usableW = w - pad.left - pad.right;
  return Math.max(1, Math.round(usableW * zoomFactor));
}

// Ограничивает panOffset, чтобы график не уезжал за пределы.
// Если zoom <= 1 — центрирует график.
export function clampPan(panOffset, w, pad, zoomFactor) {
  const usableW = w - pad.left - pad.right;
  const zoomedW = usableW * zoomFactor;
  if (zoomedW <= usableW) {
    return (usableW - zoomedW) / 2;
  }
  const maxPan = zoomedW - usableW;
  return Math.max(-maxPan, Math.min(0, panOffset));
}

// Зум относительно курсора мыши.
// deltaY > 0 (колесо от себя) — отдалить, deltaY < 0 — приблизить.
// Возвращает новое состояние { zoomFactor, panOffset }.
export function zoomAtCursor(zoomFactor, panOffset, mouseX, w, pad, deltaY, opts = {}) {
  const minZ = opts.minZoom ?? 0.1;
  const maxZ = opts.maxZoom ?? 50;
  const step = opts.factor ?? 1.15;

  const oldZoom = zoomFactor;
  const newZoom = Math.max(minZ, Math.min(maxZ, zoomFactor * (deltaY > 0 ? 1 / step : step)));

  const usableW = w - pad.left - pad.right;
  const norm = (mouseX - pad.left - panOffset) / (usableW * oldZoom);
  const newPanOffset = mouseX - pad.left - norm * usableW * newZoom;

  return {
    zoomFactor: newZoom,
    panOffset: clampPan(newPanOffset, w, pad, newZoom),
  };
}

// Значение ползунка (0..100) по текущему panOffset.
// 0 — левый край лога, 100 — правый.
export function sliderFromPan(panOffset, w, pad, zoomFactor) {
  const usableW = w - pad.left - pad.right;
  const zoomedW = usableW * zoomFactor;
  const maxPan = zoomedW - usableW;
  if (maxPan <= 0) return 0;
  return (-panOffset / maxPan) * 100;
}

// Обратная операция: panOffset по значению ползунка.
export function panFromSlider(value, w, pad, zoomFactor) {
  const usableW = w - pad.left - pad.right;
  const zoomedW = usableW * zoomFactor;
  const maxPan = zoomedW - usableW;
  if (maxPan <= 0) return 0;
  return -(value / 100) * maxPan;
}

// Линейная интерполяция значения серии в дробный индекс.
// Возвращает null, если оба соседних значения — null/NaN.
export function interpolateValue(values, fIdx, N) {
  if (!values || N === 0) return null;
  fIdx = Math.max(0, Math.min(N - 1, fIdx));
  const i0 = Math.floor(fIdx);
  const i1 = Math.min(N - 1, i0 + 1);
  const frac = fIdx - i0;
  const v0 = values[i0];
  const v1 = values[i1];
  const ok0 = Number.isFinite(v0);
  const ok1 = Number.isFinite(v1);
  if (!ok0 && !ok1) return null;
  if (!ok0) return v1;
  if (!ok1) return v0;
  return v0 + (v1 - v0) * frac;
}
