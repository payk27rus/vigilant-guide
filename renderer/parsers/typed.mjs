export function toFloat32(arr) {
  const out = new Float32Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    out[i] = (v === null || v === undefined || !Number.isFinite(v)) ? NaN : v;
  }
  return out;
}

export function toFloat64(arr) {
  const out = new Float64Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    out[i] = (v === null || v === undefined || !Number.isFinite(v)) ? NaN : v;
  }
  return out;
}
