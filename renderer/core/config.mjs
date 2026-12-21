// Загрузка/сохранение конфигурации двигателя в localStorage.
// Никогда не бросает — при ошибке возвращает дефолт.

const STORAGE_KEY = 'mlvlg_engine_config';

export const DEFAULT_CONFIG = {
  modelKey: 'custom',
  injectorSize: 440,
  fuelPressure: 3.0,
  cylinders: 4,
  displacement: 2.0,
  aspiration: 'turbo',
  fuelType: '98',
};

export function loadConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_CONFIG, ...parsed };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveConfig(cfg) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    return true;
  } catch {
    return false;
  }
}
