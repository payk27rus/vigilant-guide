import { parseFile as parseFileSync } from './index.mjs';

let worker = null;
let workerBroken = false;
let nextId = 1;
const pending = new Map();
const WORKER_TIMEOUT_MS = 20000;
let sourcePromise = null;
let blobUrl = null;

async function getWorkerSource() {
  if (sourcePromise) return sourcePromise;

  sourcePromise = (async () => {
    if (window.electronAPI?.readWorkerSource) {
      try {
        const src = await window.electronAPI.readWorkerSource();
        if (src) return src;
      } catch {}
    }
    try {
      const url = new URL('./worker.bundle.mjs', import.meta.url);
      const res = await fetch(url);
      if (res.ok) return await res.text();
    } catch {}
    return null;
  })();

  return sourcePromise;
}

async function ensureWorker() {
  if (workerBroken) throw new Error('worker broken');
  if (worker) return worker;

  const src = await getWorkerSource();
  if (!src) throw new Error('worker source unavailable');

  if (!blobUrl) {
    blobUrl = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
  }

  worker = new Worker(blobUrl, { type: 'module' });

  worker.onmessage = (ev) => {
    const data = ev.data || {};

    if (typeof data.progress === 'number') {
      const p = pending.get(data.id);
      if (p && p.onProgress) {
        try { p.onProgress(data.progress); } catch {}
      }
      return;
    }

    const { id, ok, result, error } = data;
    const p = pending.get(id);
    if (!p) return;
    clearTimeout(p.timer);
    pending.delete(id);
    if (ok) p.resolve(result);
    else p.reject(new Error(error || 'Parse error'));
  };

  worker.onerror = (err) => {
    console.error('[worker]', err);
    workerBroken = true;
    for (const [, p] of pending) {
      clearTimeout(p.timer);
      p.reject(new Error('Worker error: ' + (err.message || 'unknown')));
    }
    pending.clear();
    try { worker.terminate(); } catch {}
    worker = null;
  };

  return worker;
}

async function send(msg, transfer, onProgress) {
  const w = await ensureWorker();
  const id = nextId++;

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        reject(new Error('Worker timeout'));
      }
    }, WORKER_TIMEOUT_MS);

    pending.set(id, { resolve, reject, timer, onProgress });
    w.postMessage({ id, ...msg }, transfer || []);
  });
}

async function parseFileAsync(file, opts = {}) {
  const { onProgress } = opts;
  const ext = file.name.split('.').pop().toLowerCase();

  if (ext === 'mlg') {
    if (onProgress) onProgress(0.02);
    const buf = await file.arrayBuffer();
    if (onProgress) onProgress(0.05);
    return send({ kind: 'parse', ext, buffer: buf }, [buf], onProgress);
  }

  if (ext === 'csv' || ext === 'msl' || ext === 'json') {
    if (onProgress) onProgress(0.02);
    const text = await file.text();
    if (onProgress) onProgress(0.05);
    return send({ kind: 'parse', ext, text }, [], onProgress);
  }

  throw new Error('Формат не поддерживается: .' + ext);
}

async function parseMsqAsync(text, opts = {}) {
  return send({ kind: 'msq', text }, [], opts.onProgress);
}

export async function parseFile(file, opts = {}) {
  try {
    return await parseFileAsync(file, opts);
  } catch (e) {
    console.warn('[client] worker failed, fallback to main thread:', e.message);
    return parseFileSync(file, opts);
  }
}

export async function parseMsq(text, opts = {}) {
  try {
    return await parseMsqAsync(text, opts);
  } catch (e) {
    console.warn('[client] worker failed for MSQ, fallback:', e.message);
    const { parseMSQ } = await import('./msq.mjs');
    return parseMSQ(text);
  }
}
