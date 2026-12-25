import { refitEditBars, syncPlanEditBar } from './planEditBar';
import { closePlanSettings } from './planSettings';
import { placingFurniture } from './furniturePlacing';
import { linkingPlate } from './plateLinking';
import { passageToolActive, syncPassageTool } from './passageTool';
import { wallToolLive } from './wallDrawing';
import { endWallBrush } from './roomPaint';
import type { ViewMode } from '../scene/viewer';
import { furnitureViewState } from '../furniture/viewState';
import { canCaptureMouse } from '../scene/mouseLook';
import { desktopHint, modeTitle, touchHint as touchHintText } from '../ui/modeChrome';
import { setHidden } from '../ui/domWrites';
import { number } from '../ui/format';
import { syncRangeProgress } from '../ui/rangeSync';
import { icon } from '../ui/icons';
import { PLAN_COLORS_STORAGE, parsePlanColors, serializePlanColors } from '../ui/planStyleState';
import { parseShowFps, serializeShowFps, SHOW_FPS_STORAGE } from '../ui/frameRate';
import {
  parseSidebarOpen,
  parseSidebarStyle,
  serializeSidebarOpen,
  SIDEBAR_STORAGE,
  SIDEBAR_STYLE_STORAGE,
  type SidebarCollapsedStyle,
} from '../ui/sidebarState';
import { activeButton, el } from './dom';
import { AMBIENCE_STORAGE, parseAmbience, type Ambience } from '../scene/ambience';
import { AMBIENCE_CHOICES } from '../ui/ambienceMenu';
import { popoverMenu } from './popover';
import { app } from './state';
import { closeFurnitureEditor, setFurnitureView } from './furnitureController';
import { saveOnboarding } from './preferences';
import { releaseWalkStick } from './touchWalk';

/*
 * The chrome around the scene, derived from the viewer's accepted state: mode buttons,
 * titles, help, tool availability, sidebar and navigation panel. `syncViewChrome` never
 * requests another transition (docs/ARCHITECTURE.md, "The three modes and their state").
 */

export function setSidebarTab(tab: 'house' | 'furniture', focus = false) {
  if (tab === 'house') closeFurnitureEditor();
  for (const name of ['house', 'furniture'] as const) {
    const button = el<HTMLButtonElement>(`#sidebar-${name}-tab`);
    const selected = name === tab;
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
    if (selected && focus) button.focus();
    const rail = document.querySelector<HTMLButtonElement>(`[data-rail-tab="${name}"]`);
    if (rail) rail.setAttribute('aria-pressed', String(selected));
  }
  setHidden(el('#house-panel'), tab !== 'house');
  setHidden(el('#furniture-workspace-panel'), tab !== 'furniture');
}

export function readSidebarPreferences(): { open: boolean; style: SidebarCollapsedStyle } {
  try {
    return {
      open: parseSidebarOpen(localStorage.getItem(SIDEBAR_STORAGE)),
      style: parseSidebarStyle(localStorage.getItem(SIDEBAR_STYLE_STORAGE)),
    };
  } catch {
    return { open: false, style: 'pill' };
  }
}

export function setSidebarCollapsedStyle(
  style: SidebarCollapsedStyle,
  persist = true,
): SidebarCollapsedStyle {
  el('.workspace').dataset.sidebarStyle = style;
  if (persist) {
    try {
      localStorage.setItem(SIDEBAR_STYLE_STORAGE, style);
    } catch {
      /* optional persistence */
    }
  }
  return style;
}

export function setSidebar(open: boolean, persist = true) {
  if (!open) {
    closeFurnitureEditor();
    closePlanSettings();
  }
  const desktop = matchMedia('(min-width: 761px)').matches;
  const label = open ? 'Masquer le panneau du projet' : 'Afficher le panneau du projet';
  el('.workspace').classList.toggle('sidebar-open', !desktop && open);
  el('.workspace').classList.toggle('sidebar-collapsed', desktop && !open);
  el('#toggle-sidebar').setAttribute('aria-expanded', String(open));
  el('#toggle-sidebar').title = label;
  el('#toggle-sidebar').setAttribute('aria-label', label);
  setHidden(el('.sidebar-backdrop'), desktop || !open);
  const rail = document.querySelector<HTMLElement>('#sidebar-rail');
  if (rail) {
    setHidden(rail, !desktop);
    rail.inert = !desktop || open;
    rail.setAttribute('aria-hidden', String(!desktop || open));
  }
  if (!open && el('#project-sidebar').contains(document.activeElement)) {
    const fallback = desktop && rail && !rail.inert ? el('#rail-house') : el('#toggle-sidebar');
    fallback.focus({ preventScroll: true });
  }
  el('#project-sidebar').inert = !open;
  refitEditBars();
  if (persist && desktop) {
    try {
      localStorage.setItem(SIDEBAR_STORAGE, serializeSidebarOpen(open));
    } catch {
      /* optional persistence */
    }
  }
}

const setHeaderMenuState = popoverMenu({
  menu: '#header-more-menu',
  button: '#header-more',
  firstItem: 'button:not(:disabled), select:not(:disabled)',
  beforeOpen: () => setLevelMenuState(false, false),
});

const setLevelMenuState = popoverMenu({
  menu: '#header-level-menu',
  button: '#header-level',
  firstItem: 'button.active:not(:disabled), button:not(:disabled)',
  beforeOpen: () => setHeaderMenuState(false, false),
});

export const setNavigationPanel = popoverMenu({
  menu: '#navigation-panel',
  button: '#tool-navigation',
});

export const setAmbienceMenu = popoverMenu({
  menu: '#ambience-menu',
  button: '#tool-ambience',
  firstItem: '[aria-checked=true]',
});

export const setHeaderMenu = setHeaderMenuState;

export function setLevelMenu(open: boolean, restoreFocus = true) {
  if (open && app.current.levels.length < 2) return;
  setLevelMenuState(open, restoreFocus);
}

export function setPlanColors(colors: boolean, persist = true) {
  app.viewer.setPlanColors(colors);
  if (persist) {
    try {
      localStorage.setItem(PLAN_COLORS_STORAGE, serializePlanColors(colors));
    } catch {
      /* optional persistence */
    }
  }
}

export function readPlanColorsPreference(): boolean {
  try {
    return parsePlanColors(localStorage.getItem(PLAN_COLORS_STORAGE));
  } catch {
    return false;
  }
}

export function setAmbience(ambience: Ambience, persist = true) {
  app.viewer.setLightAmbience(ambience);
  syncDarkSky();
  const { label, icon: name } = AMBIENCE_CHOICES[ambience];
  const button = el('#tool-ambience');
  button.title = `Ambiance : ${label}`;
  button.querySelector('svg')!.outerHTML = icon(name);
  for (const choice of document.querySelectorAll<HTMLElement>('[data-ambience]'))
    choice.setAttribute('aria-checked', String(choice.dataset.ambience === ambience));
  if (!persist) return;
  try {
    localStorage.setItem(AMBIENCE_STORAGE, ambience);
  } catch {
    /* optional persistence */
  }
}

export function readAmbiencePreference(): Ambience {
  try {
    return parseAmbience(localStorage.getItem(AMBIENCE_STORAGE));
  } catch {
    return 'day';
  }
}

export function setShowFps(enabled: boolean, persist = true) {
  el('#frame-rate').classList.toggle('pinned', enabled);
  el<HTMLInputElement>('#show-fps').checked = enabled;
  if (persist) {
    try {
      localStorage.setItem(SHOW_FPS_STORAGE, serializeShowFps(enabled));
    } catch {
      /* optional persistence */
    }
  }
}

export function readShowFpsPreference(): boolean {
  try {
    return parseShowFps(localStorage.getItem(SHOW_FPS_STORAGE));
  } catch {
    return false;
  }
}

export function syncDisplayControls() {
  syncPlanEditBar();
  const { viewer, display } = app;
  const measuring = viewer.measureMode;
  const names = {
    overview: viewer.exteriorView ? 'Vue 3D fermée' : 'Vue 3D ouverte',
    plan: 'Plan',
    walk: 'Visite',
  };
  el('#scene').setAttribute('aria-label', names[viewer.mode]);
  activeButton('#go-to', viewer.goToMode);
  activeButton('#house-open', !viewer.exteriorView);
  activeButton('#house-closed', viewer.exteriorView);
  activeButton('#plan-style-blueprint', !viewer.planColors);
  activeButton('#plan-style-colors', viewer.planColors);
  const overviewButton = document.querySelector<HTMLButtonElement>('[data-view=overview]')!;
  overviewButton.classList.toggle('active', viewer.mode === 'overview');
  overviewButton.setAttribute('aria-pressed', String(viewer.mode === 'overview'));
  setHidden(
    el('#scene-labels'),
    viewer.mode === 'walk' ||
      viewer.exteriorView ||
      !display.labels ||
      measuring ||
      viewer.goToMode ||
      placingFurniture() ||
      linkingPlate(),
  );
  const overviewInterior = viewer.mode === 'overview' && !viewer.exteriorView;
  const walkOrExterior = viewer.mode === 'walk' || viewer.exteriorView;
  el<HTMLButtonElement>('#go-to').disabled = walkOrExterior;
  el('#go-to').title = walkOrExterior
    ? 'Disponible en Vue 3D ou en Plan'
    : 'Choisir un point libre du sol pour entrer en visite';
  const wallDisplay = el<HTMLSelectElement>('#wall-display');
  wallDisplay.disabled = !overviewInterior;
  wallDisplay.title = overviewInterior
    ? 'Affichage des murs en Vue 3D'
    : 'Réglage actif en Vue 3D intérieure uniquement';
  const sectionEnable = el<HTMLInputElement>('#section-enable');
  sectionEnable.disabled = walkOrExterior;
  sectionEnable.title = walkOrExterior
    ? 'Indisponible en Visite ou quand la maison est fermée'
    : 'Couper les murs à la hauteur choisie';
  el<HTMLInputElement>('#section-height').disabled = walkOrExterior || !sectionEnable.checked;
  const lockBtn = el<HTMLButtonElement>('#tool-lock');
  setHidden(lockBtn, !overviewInterior || app.readOnlyLink);
  activeButton('#tool-lock', display.furnitureLocked);
  lockBtn.title = display.furnitureLocked
    ? 'Déverrouiller les meubles'
    : 'Verrouiller les meubles : les clics dans la vue ne les sélectionnent plus';
  const measureBtn = el<HTMLButtonElement>('#tool-measure');
  setHidden(measureBtn, viewer.mode === 'walk' || viewer.exteriorView);
  setHidden(el<HTMLButtonElement>('#tool-passage'), viewer.mode !== 'plan');
  syncPassageTool();
  activeButton('#tool-passage', passageToolActive());
  for (const id of ['#tool-solar', '#tool-ambience']) setHidden(el(id), viewer.mode === 'plan');
  app.solarPanel?.offerTimeline(viewer.mode !== 'plan');
  const lightsBtn = el<HTMLButtonElement>('#tool-lights');
  lightsBtn.disabled = viewer.mode === 'plan';
  lightsBtn.title =
    viewer.mode === 'plan'
      ? 'Le mode Plan utilise un éclairage neutre'
      : 'Allumer les éclairages intérieurs';
  setFurnitureView(
    furnitureViewState({
      mode: viewer.mode,
      exterior: viewer.exteriorView,
      readOnly: app.readOnlyLink,
      measuring:
        measuring || passageToolActive() || wallToolLive() || placingFurniture() || linkingPlate(),
      pickingDestination: viewer.goToMode,
      pointerLocked: display.furnitureLocked,
      occlusionActive: viewer.ambience.occlusion === 'active',
      planColors: viewer.planColors,
    }),
  );
  app.measureBar.setActive(measuring);
  activeButton('#tool-measure', measuring);
  activeButton('#tool-labels', display.labels);
  activeButton('#tool-circulation', display.circulation);
  const toolTitles: Record<string, string> = {
    'tool-measure': 'Mesurer une distance au sol',
    'tool-labels': 'Afficher les noms des pièces',
    'tool-dimensions': 'Afficher les dimensions extérieures',
    'tool-circulation': 'Repérer l’espace de circulation autour des meubles clés',
  };
  for (const id of ['tool-measure', 'tool-labels', 'tool-dimensions', 'tool-circulation']) {
    const button = el<HTMLButtonElement>(`#${id}`);
    // The maison fermée state keeps the exterior dimensions: the house is closed but
    // its boundaries stay the subject of the view.
    const disabled =
      viewer.mode === 'walk' ||
      (viewer.exteriorView && id !== 'tool-dimensions') ||
      (measuring && id === 'tool-labels');
    button.disabled = disabled;
    button.title = disabled
      ? viewer.mode === 'walk'
        ? `${toolTitles[id]} (indisponible en Visite)`
        : viewer.exteriorView
          ? `${toolTitles[id]} (indisponible quand la maison est fermée)`
          : `${toolTitles[id]} (masqué pendant une mesure)`
      : toolTitles[id];
  }
}

/** A transition requested by the UI; adds focus conveniences once the viewer accepted it. */
export function setMode(next: ViewMode): boolean {
  if (!app.viewer.setMode(next)) return false;
  if (app.selectedRoom) app.viewer.focusRoom(app.selectedRoom.id);
  if (next !== 'walk') app.viewer.canvas.focus({ preventScroll: true });
  return true;
}

/**
 * The walk welcome shows on the first visit only, once the mode transition/crossfade has
 * settled cleanly so the popup never covers the transition itself.
 */
export function syncWalkStartOverlay() {
  const { viewer } = app;
  const show =
    viewer.mode === 'walk' &&
    viewer.viewSettled &&
    !app.onboarding.walkGuideSeen &&
    !viewer.mouseCaptured;
  setHidden(el('#walk-start'), !show);
  if (show) {
    setHidden(el('#resume-walk'), true);
    app.onboarding = { ...app.onboarding, walkGuideSeen: true };
    saveOnboarding(app.onboarding);
  }
}

/** A dark sky turns the interface dark with it (`:root.night`). */
export const syncDarkSky = () =>
  document.documentElement.classList.toggle('night', app.viewer.darkSky);

/** Called only after the viewer has accepted and applied a transition. */
export function syncViewChrome() {
  endWallBrush();
  const { viewer, display } = app;
  const next = viewer.mode;
  document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === next);
    b.setAttribute('aria-pressed', String(b.dataset.view === next));
  });
  // Companion mode options sit beside the view switcher, hidden in Visite.
  setHidden(el('#overview-style-switch'), next !== 'overview');
  setHidden(el('#plan-style-switch'), next !== 'plan');
  el('#viewport').classList.toggle('walking', next === 'walk');
  syncDarkSky();
  if (next !== 'walk') releaseWalkStick();
  const title = modeTitle(next, number(Number(el<HTMLSelectElement>('#eye-height').value)));
  el('#view-eyebrow').textContent = title[0];
  el('#view-title').textContent = title[1];
  el('#view-subtitle').textContent = title[2];
  syncWalkStartOverlay();
  setHidden(el('#resume-walk'), true);
  setHidden(el('#crosshair'), next !== 'walk');
  setHidden(el('#scene-labels'), next === 'walk' || !display.labels);
  const releaseKey = canCaptureMouse(viewer.canvas) ? 'Échap' : 'Espace';
  el('#walk-release-key').textContent = releaseKey;
  el('#control-hint').innerHTML = desktopHint(
    next,
    {
      mouseLeft: icon('mouse-left', 17),
      mouseRight: icon('mouse-right', 17),
      mouseWheel: icon('mouse-wheel', 17),
    },
    releaseKey,
  );
  const touchHint = document.createElement('span');
  touchHint.className = 'touch-hint';
  touchHint.textContent = touchHintText(next);
  el('#control-hint').append(touchHint);
  if (viewer.exteriorView) {
    el('#view-eyebrow').textContent = 'LA MAISON SUR SON TERRAIN';
    el('#view-subtitle').textContent =
      'Maison fermée : toiture, façades et jardin. Les approximations figurent dans Plans et précision.';
  }
  syncDisplayControls();
  app.measureBar.hide();
  const showDims = display.dimensions && next !== 'walk';
  setHidden(el('#width-label'), !showDims);
  setHidden(el('#depth-label'), !showDims);
  setHidden(el('#door-prompt'), true);
  setHidden(el('#stair-prompt'), true);
  setHidden(el('#furniture-edit-prompt'), true);
}

/** The section slider spans the displayed level's height; its value is the viewer's own. */
export function renderSectionRange(ceilingHeight: number) {
  const input = el<HTMLInputElement>('#section-height');
  input.max = String(ceilingHeight);
  syncRangeProgress(input);
  el('#section-value').textContent = `${number(Number(input.value))} m`;
}
