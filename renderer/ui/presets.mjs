import { getState, setState, subscribe } from '../core/store.mjs';
import { orderKeysFromNames } from '../core/order.mjs';
import { loadPresets, upsertPreset, deletePreset } from '../core/presets.mjs';

export function mountPresets({ showToast } = {}) {
  const select = document.getElementById('presetSelect');
  const saveBtn = document.getElementById('presetSaveBtn');
  const deleteBtn = document.getElementById('presetDeleteBtn');
  const overlay = document.getElementById('presetModalOverlay');
  const modal = document.getElementById('presetModal');
  const modalClose = document.getElementById('presetModalClose');
  const modalSave = document.getElementById('presetModalSave');
  const nameInput = document.getElementById('presetNameInput');

  if (!select) return;

  let presets = loadPresets();

  function refreshSelect() {
    const current = select.value;
    select.innerHTML = '<option value="">— Пресеты —</option>';
    for (const p of presets) {
      const opt = document.createElement('option');
      opt.value = p.name;
      opt.textContent = p.name;
      select.appendChild(opt);
    }
    if (current && presets.some(p => p.name === current)) {
      select.value = current;
    } else {
      select.value = '';
    }
    updateButtons();
  }

  function updateButtons() {
    if (deleteBtn) deleteBtn.disabled = !select.value;
  }

  function closeModal() {
    modal?.classList.remove('open');
    overlay?.classList.remove('open');
  }

  function openModal(prefill = '') {
    if (nameInput) nameInput.value = prefill;
    modal?.classList.add('open');
    overlay?.classList.add('open');
    setTimeout(() => nameInput?.focus(), 50);
  }

  function applyPreset(preset) {
    const state = getState();
    if (!preset) return;
    if (!state.DATA?.series?.length || state.N === 0) {
      showToast?.('Сначала загрузите лог');
      return;
    }

    const nameToKey = new Map();
    for (const s of state.DATA.series) {
      if (s?.name && !nameToKey.has(s.name)) nameToKey.set(s.name, s.key);
    }

    const activeNames = Array.isArray(preset.activeChannels) ? preset.activeChannels : [];
    const activeKeys = [];
    const seen = new Set();
    for (const name of activeNames) {
      const k = nameToKey.get(name);
      if (k && !seen.has(k)) {
        seen.add(k);
        activeKeys.push(k);
      }
    }

    if (activeKeys.length === 0) {
      showToast?.(`В логе нет каналов из пресета «${preset.name}»`);
      return;
    }

    const orderNames = Array.isArray(preset.channelOrder) && preset.channelOrder.length
      ? preset.channelOrder
      : activeNames;

    const channelOrder = orderKeysFromNames(state.DATA.series, orderNames);

    setState({
      active: new Set(activeKeys),
      channelOrder,
      channelOrderPreview: [],
    });

    showToast?.(`Пресет применён: ${preset.name}`);
  }

  select.addEventListener('change', () => {
    const name = select.value;
    updateButtons();
    if (!name) return;
    const preset = presets.find(p => p.name === name);
    if (preset) applyPreset(preset);
  });

  saveBtn?.addEventListener('click', () => {
    const state = getState();
    if (state.N === 0) {
      showToast?.('Сначала загрузите лог');
      return;
    }
    openModal(select.value || '');
  });

  deleteBtn?.addEventListener('click', () => {
    const name = select.value;
    if (!name) return;
    if (!confirm(`Удалить пресет «${name}»?`)) return;
    presets = deletePreset(name);
    refreshSelect();
    showToast?.(`Пресет удалён: ${name}`);
  });

  modalClose?.addEventListener('click', closeModal);
  overlay?.addEventListener('click', closeModal);

  modalSave?.addEventListener('click', () => {
    const name = (nameInput?.value || '').trim();
    if (!name) {
      showToast?.('Введите имя пресета');
      return;
    }

    const state = getState();
    if (state.N === 0) {
      showToast?.('Сначала загрузите лог');
      return;
    }

    const activeNames = [];
    for (const key of state.active) {
      const s = state.seriesByKey[key];
      if (s?.name) activeNames.push(s.name);
    }

    const orderNames = [];
    const orderKeys = (state.channelOrder && state.channelOrder.length)
      ? state.channelOrder
      : (state.DATA?.series || []).map(s => s.key);
    for (const key of orderKeys) {
      const s = state.seriesByKey[key];
      if (s?.name) orderNames.push(s.name);
    }

    const { list, existed } = upsertPreset(name, activeNames, orderNames);
    presets = list;
    refreshSelect();
    if (select) select.value = name;
    updateButtons();

    closeModal();
    showToast?.(existed ? `Пресет обновлён: ${name}` : `Пресет сохранён: ${name}`);
  });

  nameInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') modalSave?.click();
    if (e.key === 'Escape') closeModal();
  });

  subscribe((_state, changed) => {
    if (changed.includes('DATA')) {
      if (select) select.value = '';
      updateButtons();
    }
  });

  refreshSelect();
}
