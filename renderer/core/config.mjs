const STORAGE_KEY = 'mlvlg_engine_config';

export const DEFAULT_THRESHOLDS = {
  rpmRedline: 6500,
  coolantWarn: 95,
  coolantDanger: 105,
  boostStart: 130,
  boostOverWarn: 180,
  boostOverDanger: 220,
  afrLean: 16.0,
  afrRich: 9.5,
  knockWarn: 0.5,
  knockDanger: 2.0,
  dutyWarn: 80,
  dutyDanger: 90,
  batteryLow: 11.5,
  batteryHigh: 15.5,
};

export const DEFAULT_CONFIG = {
  modelKey: 'custom',
  injectorSize: 440,
  fuelPressure: 3.0,
  cylinders: 4,
  displacement: 2.0,
  aspiration: 'turbo',
  fuelType: '98',
  thresholds: { ...DEFAULT_THRESHOLDS },
};

export function loadConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG, thresholds: { ...DEFAULT_THRESHOLDS } };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_CONFIG,
      ...parsed,
      thresholds: {
        ...DEFAULT_THRESHOLDS,
        ...(parsed && parsed.thresholds ? parsed.thresholds : {}),
      },
    };
  } catch {
    return { ...DEFAULT_CONFIG, thresholds: { ...DEFAULT_THRESHOLDS } };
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
