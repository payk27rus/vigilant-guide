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

export const DEFAULT_CAMSHAFT = {
  intakeLift: 9.0,
  exhaustLift: 9.0,
  intakeDuration: 240,
  exhaustDuration: 240,
  intakePhase: 0,
  exhaustPhase: 0,
  lsa: 110,
};

export const DEFAULT_CAM_PHASE = {
  mode: 'fixed',
  intakeBase: 0,
  intakeMax: 20,
  exhaustBase: 0,
  exhaustMax: 10,
  rpmStart: 1500,
  rpmFull: 4500,
  loadThreshold: 80,
};

export const DEFAULT_CONFIG = {
  modelKey: 'custom',
  injectorSize: 440,
  fuelPressure: 3.0,
  cylinders: 4,
  displacement: 2.0,
  aspiration: 'turbo',
  fuelType: '98',
  throttleSize: 60,
  camshaft: { ...DEFAULT_CAMSHAFT },
  camPhase: { ...DEFAULT_CAM_PHASE },
  thresholds: { ...DEFAULT_THRESHOLDS },
};

function cloneDefault() {
  return {
    ...DEFAULT_CONFIG,
    camshaft: { ...DEFAULT_CAMSHAFT },
    camPhase: { ...DEFAULT_CAM_PHASE },
    thresholds: { ...DEFAULT_THRESHOLDS },
  };
}

function mergeWithDefaults(parsed) {
  const p = parsed || {};
  return {
    ...DEFAULT_CONFIG,
    ...p,
    camshaft: { ...DEFAULT_CAMSHAFT, ...(p.camshaft || {}) },
    camPhase: { ...DEFAULT_CAM_PHASE, ...(p.camPhase || {}) },
    thresholds: { ...DEFAULT_THRESHOLDS, ...(p.thresholds || {}) },
  };
}

export function loadConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return cloneDefault();
    const parsed = JSON.parse(raw);
    return mergeWithDefaults(parsed);
  } catch {
    return cloneDefault();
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
