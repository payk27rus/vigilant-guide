const KEY = 'mlvlg_presets_v1';

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && Array.isArray(parsed.presets)) return parsed.presets;
    return [];
  } catch {
    return [];
  }
}

function write(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ version: 1, presets: list }));
  } catch {}
}

export function loadPresets() {
  return read().filter(p => p && typeof p.name === 'string' && p.name.length > 0);
}

export function upsertPreset(name, activeChannels, channelOrder) {
  const list = loadPresets();
  const idx = list.findIndex(p => p.name === name);
  const preset = {
    name,
    activeChannels: Array.isArray(activeChannels) ? [...activeChannels] : [],
    channelOrder: Array.isArray(channelOrder) ? [...channelOrder] : [],
  };
  const existed = idx >= 0;
  if (existed) list[idx] = preset;
  else list.push(preset);
  write(list);
  return { list, existed };
}

export function deletePreset(name) {
  const list = loadPresets().filter(p => p.name !== name);
  write(list);
  return list;
}
