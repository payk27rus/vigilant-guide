import { parseFile as parseFileSync } from './index.mjs';

let worker = null;
let workerBroken = false;
let nextId = 1;
const pending = new Map();

const WORKER_TIMEOUT_MS = 15000;

function isAsarRuntime() {
  try {
    return typeof location !== 'undefined' && /\.asar(\/|\\|$)/i.test(location.href);
  } catch {
    return false;
  }
}

function ensureWorker() {
  if (workerBroken) throw new Error('worker is broken');
  if (isAsarRuntime()) {
    // В app.asar module-worker по file:// не загружается — сразу идём в fallback.
    workerBroken = true;
    throw new Error('worker disabled in asar');
  }
  if (worker) return worker;

  try {
    const url = new URL('./worker.mjs', import.meta.url);
    worker = new Worker(url, { type: 'module' });
  } catch (e) {
    workerBroken = true;
    throw e;
  }

  worker.onmessage = (ev) => {
    const { id, ok, result, error } = ev.data;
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

function send(msg, transfer) {
  const w = ensureWorker();
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const p = pending.get(id);
      if (p) {
        pending.delete(id);
        reject(new Error('Worker timeout'));
      }
    }, WORKER_TIMEOUT_MS);

    pending.set(id, { resolve, reject, timer });
    w.postMessage({ id, ...msg }, transfer || []);
  });
}

async function parseFileAsync(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (ext === 'mlg') {
    const buf = await file.arrayBuffer();
    return send({ kind: 'parse', ext, buffer: buf }, [buf]);
  }
  if (ext === 'csv' || ext === 'json') {
    const text = await file.text();
    return send({ kind: 'parse', ext, text });
  }
  throw new Error('Формат не поддерживается: .' + ext);
}

async function parseMsqAsync(text) {
  return send({ kind: 'msq', text });
}

export async function parseFile(file) {
  if (!isAsarRuntime()) {
    try {
      return await parseFileAsync(file);
    } catch (e) {
      console.warn('[client] worker failed, fallback to main thread:', e.message);
    }
  }
  return parseFileSync(file);
}

export async function parseMsq(text) {
  if (!isAsarRuntime()) {
    try {
      return await parseMsqAsync(text);
    } catch (e) {
      console.warn('[client] worker failed for MSQ, fallback:', e.message);
    }
  }
  const { parseMSQ } = await import('./msq.mjs');
  return parseMSQ(text);
}
