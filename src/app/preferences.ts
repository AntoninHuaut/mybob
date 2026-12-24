import {
  ONBOARDING_STORAGE,
  parseOnboarding,
  serializeOnboarding,
  shouldShowStartCard,
  type OnboardingState,
} from '../ui/onboarding';
import {
  forDevice,
  parseQuality,
  QUALITY_STORAGE,
  qualityNote,
  type QualitySettings,
} from '../ui/quality';
import {
  QUALITIES,
  qualitySeed,
  SCALE_FLOOR,
  screenCap,
  TABLET_FLOOR,
  type Quality,
} from '../scene/adaptiveResolution';
import { engineInfo, gpuName, type DiagnosticEngine } from '../scene/diagnostics';
import { gpuClass, isTablet } from '../scene/deviceProfile';
import { setHidden } from '../ui/domWrites';
import { number } from '../ui/format';
import { syncRangeProgress } from '../ui/rangeSync';
import { el } from './dom';
import { app } from './state';

/* ---------------------------------------------------------------------------------------------- */
/* Welcome card                                                                                   */
/* ---------------------------------------------------------------------------------------------- */

export function readOnboarding(): OnboardingState {
  try {
    return parseOnboarding(localStorage.getItem(ONBOARDING_STORAGE));
  } catch {
    return parseOnboarding(null);
  }
}

export function saveOnboarding(next: OnboardingState) {
  try {
    localStorage.setItem(ONBOARDING_STORAGE, serializeOnboarding(next));
  } catch {
    /* optional persistence */
  }
}

/**
 * The card blocks nothing and only disappears with its close button: a click in the scene is
 * exploration, not an answer. The three actions leave it open so they can be tried in a row.
 */
export function dismissStartCard() {
  const card = el('#start-card');
  if (card.hidden) return;
  setHidden(card, true);
  app.onboarding = { ...app.onboarding, cardSeen: true };
  saveOnboarding(app.onboarding);
}

export function showStartCard() {
  if (!shouldShowStartCard(app.onboarding)) return;
  setHidden(el('#start-card'), false);
}

/* « Qualité »                                                                                   */
/* ---------------------------------------------------------------------------------------------- */

/** Walk speed and look sensitivity. */
const NAVIGATION_STORAGE = 'maison-atelier:navigation:v1';

let qualitySettings: QualitySettings = { quality: 'auto', detected: {} };

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function saveQuality() {
  try {
    localStorage.setItem(QUALITY_STORAGE, JSON.stringify(qualitySettings));
  } catch {
    /* optional persistence */
  }
  el('#quality').title = qualityNote(qualitySettings, screenCap(), qualityFloor());
}

const viewerEngine = () => app.viewer.engine as unknown as DiagnosticEngine;

/** The scale automatic never goes under: a tablet's, or the ladder's own. */
const qualityFloor = () =>
  isTablet(engineInfo(viewerEngine()).renderer, {
    width: window.screen.width,
    height: window.screen.height,
    pixelRatio: window.devicePixelRatio,
    touchPoints: navigator.maxTouchPoints,
  })
    ? TABLET_FLOOR
    : SCALE_FLOOR;

/** Hands the viewer the chosen quality, seeded by this GPU's class for a never-measured view. */
function configureQuality() {
  const engine = viewerEngine();
  const seed = qualitySeed(gpuClass(engineInfo(engine).renderer, navigator.userAgent));
  app.viewer.setQuality(qualitySettings.quality, qualitySettings.detected, seed, qualityFloor());
}

/** « Qualité »: the saved choice, on this GPU. */
export function applyQuality() {
  const raw = stored(QUALITY_STORAGE);
  const read = parseQuality(raw);
  qualitySettings = forDevice(read, gpuName(viewerEngine()));
  // Written only on first run or when switching GPUs, not on every project load.
  if (raw === null || read.device !== qualitySettings.device) saveQuality();
  else el('#quality').title = qualityNote(qualitySettings, screenCap(), qualityFloor());
  el<HTMLSelectElement>('#quality').value = qualitySettings.quality;
  configureQuality();
  watchScreenCap();
  app.viewer.onQualityChange = (view, start) => {
    if (qualitySettings.quality !== 'auto') return;
    qualitySettings.detected[view] = start;
    saveQuality();
  };
}

/** The « Qualité » select changed. */
export function chooseQuality(value: string) {
  if (!QUALITIES.includes(value as Quality)) return;
  qualitySettings.quality = value as Quality;
  saveQuality();
  configureQuality();
}

/**
 * Several screens: the window may move from a 4K screen to a 1080p one. The cap is read
 * again when the screen changes (Chromium's `change` on `screen`), on resize and focus,
 * and every two seconds, since moving between two screens of the same scale fires nothing.
 */
let watchedCap: number | undefined;
function watchScreenCap() {
  if (watchedCap !== undefined) return;
  watchedCap = screenCap();
  const check = () => {
    const cap = screenCap();
    if (cap === watchedCap) return;
    watchedCap = cap;
    app.viewer.setScreenCap(cap);
    el('#quality').title = qualityNote(qualitySettings, cap, qualityFloor());
  };
  (window.screen as Screen & EventTarget).addEventListener?.('change', check);
  window.addEventListener('resize', check);
  window.addEventListener('focus', check);
  window.setInterval(check, 2000);
}

/* ---------------------------------------------------------------------------------------------- */
/* Walk speed, look sensitivity                                                                   */
/* ---------------------------------------------------------------------------------------------- */

export function applyNavigationPreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(NAVIGATION_STORAGE) ?? '{}');
    if (typeof saved?.speed === 'number' && Number.isFinite(saved.speed))
      el<HTMLInputElement>('#walk-speed').value = String(Math.max(1, Math.min(5, saved.speed)));
    if (typeof saved?.sensitivity === 'number' && Number.isFinite(saved.sensitivity))
      el<HTMLInputElement>('#look-sensitivity').value = String(
        Math.max(50, Math.min(200, saved.sensitivity)),
      );
  } catch {
    /* Use the defaults if preferences are unavailable. */
  }
  updateNavigationPreferences(false);
}

export function updateNavigationPreferences(save = true) {
  const speedInput = el<HTMLInputElement>('#walk-speed');
  const sensitivityInput = el<HTMLInputElement>('#look-sensitivity');
  const speed = Number(speedInput.value);
  const sensitivity = Number(sensitivityInput.value);
  syncRangeProgress(speedInput);
  syncRangeProgress(sensitivityInput);
  app.viewer.setWalkSpeed(speed);
  app.viewer.setLookSensitivity(sensitivity / 100);
  el('#walk-speed-value').textContent = `${number(speed)} m/s`;
  el('#look-sensitivity-value').textContent = `${sensitivity} %`;
  if (save) {
    try {
      localStorage.setItem(NAVIGATION_STORAGE, JSON.stringify({ speed, sensitivity }));
    } catch {
      /* Preferences are optional; scene and project still work. */
    }
  }
}
