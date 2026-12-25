const KEY = 'mlvlg_recent_files';
const MAX = 10;

export function loadRecent() {
  try {
    const raw = localStorage.getItem(KEY);
    const arr = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(arr)) return [];
    return arr
      .filter(x => x && typeof x.path === 'string' && x.path.length > 0)
      .slice(0, MAX);
  } catch {
    return [];
  }
}

export function saveRecent(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify((list || []).slice(0, MAX)));
  } catch {}
}

export function addRecent(path, name) {
  if (!path) return loadRecent();
  const list = loadRecent().filter(x => x.path !== path);
  const fallbackName = String(path).split(/[\\/]/).pop() || path;
  list.unshift({
    path,
    name: name || fallbackName,
    time: Date.now(),
  });
  saveRecent(list);
  return list.slice(0, MAX);
}

export function removeRecent(path) {
  const list = loadRecent().filter(x => x.path !== path);
  saveRecent(list);
  return list;
}

export function clearRecent() {
  saveRecent([]);
  return [];
}
