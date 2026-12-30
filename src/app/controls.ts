import { userMessage } from '../errorMessage';
import { isImmersiveSupported, preloadImmersive } from '../scene/headsetSession';
import type { ViewMode } from '../scene/viewer';
import type { WallDisplay } from '../scene/wallCutaway';
import { isStatsDisabled, setStatsDisabled, trackEvent } from '../stats';
import { aboutHtml } from '../ui/about';
import { fullHelpHtml, shortHelpHtml } from '../ui/firstSteps';
import { sourceDialogHtml } from '../ui/sourcePanel';
import { exportSceneImage } from '../ui/imageExport';
import { setHidden } from '../ui/domWrites';
import { number } from '../ui/format';
import { activeButton, closeDialog, el, openDialog, pauseForDialog, toast } from './dom';
import { passageToolActive, setPassageTool, wirePassageTool } from './passageTool';
import { parseAmbience } from '../scene/ambience';
import { wirePopover } from './popover';
import { app } from './state';
import { clearSelectedFurniture, setFurnitureCirculation } from './furnitureController';
import {
  addToPlan,
  choosePlanTool,
  syncPlanEditBar,
  togglePlanEditBar,
  wirePlanEditBar,
} from './planEditBar';
import { restorePlan, takeClicks } from './planEditing';
import { hostPlanHistory } from './planHistory';
import { wirePlanSettings } from './planSettings';
import { showLevelPanel, wirePlanSelection } from './planSelection';
import { wireTracing } from './planTracing';
import { registerPlanTools } from './planToolSet';
import { setRoofPlace, wireRoofEditing } from './roofEditing';
import type { RoofPlace } from '../ui/planToolOptions';
import {
  chooseBoundaryType,
  chooseSurfaceKind,
  setSiteTool,
  toggleSiteEdit,
  wireSiteEditing,
} from './siteEditing';
import type { BoundaryType } from '../model/siteEdit';
import type { SiteSurfaceKind } from '../model/types';
import {
  render as renderWallDraft,
  setWallType,
  startNewHouse,
  toggleWallGrid,
  wallDoubleClick,
  wallToolKey,
} from './wallDrawing';
import {
  displayedSubprojects,
  downloadProject,
  duplicateProject,
  importProject,
  openProjectBackups,
  openRemoveProject,
  renameProject,
} from './projectLibrary';
import { lastShownProject } from './projectStore';
import { loadProject, openSubproject } from './projectView';
import { duplicateSubproject, openRemoveSubproject, renameSubproject } from './subprojectActions';
import { openWithFeedback } from './projectOpening';
import { setToolSheet, toolSheetOpen } from './toolSheet';
import { touchWalkActive } from './touchWalk';
import { chooseQuality, dismissStartCard, updateNavigationPreferences } from './preferences';
import { adoptReceived, copyShareLink } from './shareLinkSync';
import {
  readSidebarOpen,
  setHeaderMenu,
  setLevelMenu,
  setMode,
  setAmbience,
  setAmbienceMenu,
  setNavigationPanel,
  setPlanColors,
  setProjectMenu,
  setShowFps,
  setSidebar,
  setSidebarTab,
  syncDisplayControls,
} from './viewChrome';

/** The scene's sun bar, with its date and seasons unfolded. */
const unfoldedSolarBar =
  '.solar-timeline:not([hidden]) [data-solar-timeline-more][aria-expanded="true"]';

/*
 * Wiring of the static controls of `ui/appTemplate.ts`: each listener is attached once, at
 * start-up. Furniture controls live in furnitureController.ts.
 */

/** Short help by default; the detailed text stays one click away, nothing removed. */
function openFirstSteps() {
  openDialog('PRENDRE EN MAIN L’ATELIER', shortHelpHtml(), true);
  el('#show-full-help').addEventListener('click', () => {
    const content = el('#dialog-content');
    content.innerHTML = fullHelpHtml();
    content.tabIndex = -1;
    content.focus({ preventScroll: true });
  });
}

function openImageExport() {
  const { viewer, display } = app;
  const allowRoomOverlays = viewer.mode !== 'walk' && !viewer.exteriorView;
  // The maison fermée view keeps the exterior dimensions: the house is closed, its
  // boundaries stay the subject of the picture.
  const allowDimensions = viewer.mode !== 'walk';
  openDialog(
    'EXPORTER UNE IMAGE',
    `<h2>Garder cette vue</h2><p>Image PNG de la caméra actuelle, sans les panneaux de l’interface. Le fichier est généré sur cet ordinateur.</p><div class="image-export-options my-3 grid gap-2 min-[600px]:grid-cols-2"><label class="flex items-center gap-2 text-[14px]"><input id="image-labels" class="input" type="checkbox" ${display.labels && allowRoomOverlays ? 'checked' : ''} ${allowRoomOverlays ? '' : 'disabled'}> Noms et surfaces des pièces</label><label class="flex items-center gap-2 text-[14px]"><input id="image-dimensions" class="input" type="checkbox" ${display.dimensions && allowDimensions ? 'checked' : ''} ${allowDimensions ? '' : 'disabled'}> Dimensions extérieures</label><label class="flex items-center gap-2 text-[14px]"><input id="image-transparent" class="input" type="checkbox"> Fond transparent</label><label class="flex items-center gap-2 text-[14px]"><input id="image-header" class="input" type="checkbox" checked> Cartouche projet</label>${viewer.mode === 'walk' && !viewer.immersiveActive ? '<label class="flex items-center gap-2"><input id="image-level" type="checkbox"> Verticales droites</label><div id="image-preview" class="col-span-full empty:hidden"></div>' : ''}</div><p id="image-export-status" role="status"></p><div class="sticky bottom-0 bg-[var(--surface)] py-1"><button id="download-scene-image" class="btn primary-button">Télécharger le PNG</button></div>`,
  );
  const levelPhoto = document.querySelector<HTMLInputElement>('#image-level');
  const background = el<HTMLInputElement>('#image-transparent');
  const refreshPreview = () => {
    if (!levelPhoto) return;
    const preview = el('#image-preview');
    preview.replaceChildren();
    const status = el('#image-export-status');
    status.textContent = '';
    if (!levelPhoto.checked) return;
    try {
      const canvas = viewer.captureCanvas(false, !background.checked, true);
      canvas.style.cssText =
        'display:block;max-width:100%;max-height:min(32dvh,320px);width:auto;height:auto;margin:auto;';
      canvas.dataset.transparent = String(background.checked);
      if (background.checked)
        canvas.style.background =
          'repeating-conic-gradient(#ddd 0 25%,white 0 50%) 0 0 / 16px 16px';
      canvas.setAttribute('aria-label', 'Aperçu avec verticales droites');
      const hint = document.createElement('p');
      hint.className = 'text-xs';
      hint.textContent = 'La vue se redresse sur place. Le cadrage se resserre.';
      preview.append(canvas, hint);
      el('#download-scene-image').scrollIntoView({ block: 'nearest' });
    } catch (error) {
      levelPhoto.checked = false;
      status.textContent = userMessage(error, 'Aperçu indisponible.');
    }
  };
  levelPhoto?.addEventListener('change', refreshPreview);
  if (levelPhoto) background.addEventListener('change', refreshPreview);
  el<HTMLButtonElement>('#download-scene-image').addEventListener('click', async (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    button.disabled = true;
    try {
      await exportSceneImage(viewer, {
        levelPhoto: levelPhoto?.checked,
        labels: el<HTMLInputElement>('#image-labels').checked,
        dimensions: el<HTMLInputElement>('#image-dimensions').checked,
        transparent: el<HTMLInputElement>('#image-transparent').checked,
        header: el<HTMLInputElement>('#image-header').checked,
        projectName: app.current.name,
        levelName: viewer.level.name,
        subprojectName:
          displayedSubprojects().length > 1 ? app.current.subproject?.name : undefined,
      });
      closeDialog();
      toast('Image PNG exportée.');
    } catch (error) {
      el('#image-export-status').textContent = userMessage(error, 'Export image impossible.');
      button.disabled = false;
    }
  });
}

/** Navigation panel, sidebar tabs, walk preferences, destination and section. */
export function wireNavigationControls() {
  const { viewer } = app;
  wirePopover({ menu: '#navigation-panel', button: '#tool-navigation', set: setNavigationPanel });
  el('#close-navigation').addEventListener('click', () => setNavigationPanel(false));
  for (const tab of ['house', 'furniture'] as const) {
    const button = el(`#sidebar-${tab}-tab`);
    button.addEventListener('click', () => setSidebarTab(tab));
    button.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next =
        event.key === 'Home'
          ? 'house'
          : event.key === 'End'
            ? 'furniture'
            : tab === 'house'
              ? 'furniture'
              : 'house';
      setSidebarTab(next, true);
    });
  }
  const responsiveSidebar = matchMedia('(min-width: 761px)');
  responsiveSidebar.addEventListener('change', () =>
    setSidebar(
      el('.workspace').classList.contains('inspecting') ||
        (responsiveSidebar.matches && readSidebarOpen()),
      false,
    ),
  );
  el('#walk-speed').addEventListener('input', () => updateNavigationPreferences());
  el('#look-sensitivity').addEventListener('input', () => updateNavigationPreferences());
  el('#quality').addEventListener('change', () =>
    chooseQuality(el<HTMLSelectElement>('#quality').value),
  );
  el('#go-to').addEventListener('click', () => {
    const enabled = !el('#go-to').classList.contains('active');
    if (enabled) takeClicks('go-to');
    viewer.setGoToMode(enabled);
    activeButton('#go-to', enabled);
    syncDisplayControls();
    if (enabled) {
      setNavigationPanel(false);
      setSidebar(false, false);
      toast(
        `${touchWalkActive() ? 'Touchez' : 'Cliquez sur'} un point libre du sol pour y commencer la visite.`,
      );
    }
  });
  el<HTMLSelectElement>('#eye-height').addEventListener('change', (event) => {
    const height = viewer.setEyeHeight(Number((event.target as HTMLSelectElement).value));
    if (viewer.mode === 'walk')
      el('#view-subtitle').textContent = `Une visite à ${number(height)} m du sol.`;
  });
  el<HTMLSelectElement>('#wall-display').addEventListener('change', (event) =>
    viewer.setWallDisplay((event.target as HTMLSelectElement).value as WallDisplay),
  );
  const updateSection = () => {
    const enabled = el<HTMLInputElement>('#section-enable').checked,
      height = Number(el<HTMLInputElement>('#section-height').value);
    el<HTMLInputElement>('#section-height').disabled = !enabled;
    el('#section-value').textContent = `${number(height)} m`;
    viewer.setSectionHeight(enabled ? height : undefined);
  };
  el('#section-enable').addEventListener('change', updateSection);
  el('#section-height').addEventListener('input', updateSection);
}

/** Header, mode buttons, headset, project and level selection, export, import, removal. */
export function wireProjectControls() {
  const { viewer } = app;
  el('#toggle-sidebar').addEventListener('click', () =>
    setSidebar(el('#toggle-sidebar').getAttribute('aria-expanded') !== 'true'),
  );
  el('#collapse-sidebar').addEventListener('click', () => setSidebar(false));
  el('.sidebar-backdrop').addEventListener('click', () => {
    setSidebar(false, false);
    el('#toggle-sidebar').focus();
  });
  el('.brand').addEventListener('click', (event) => {
    event.preventDefault();
    const needsOverview = viewer.mode !== 'overview' || viewer.exteriorView;
    setMode('overview');
    if (!needsOverview) viewer.reset();
  });
  document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) =>
    b.addEventListener('click', () => {
      setMode(b.dataset.view as ViewMode);
    }),
  );
  el('#enter-immersive').addEventListener('click', async () => {
    if (viewer.immersiveActive) {
      void viewer.exitImmersive();
      return;
    }
    if (viewer.mode !== 'walk' && !setMode('walk')) return;
    setHidden(el('#walk-start'), true);
    try {
      await viewer.enterImmersive();
    } catch (error) {
      console.info(
        `[casque] session refusée : ${error instanceof Error ? error.message : String(error)}`,
      );
      toast('Le casque n’a pas pu ouvrir la visite. Vérifiez qu’il est allumé et autorisé.');
    }
  });
  // Only a browser that can open a headset session shows the button. Asked again when a
  // headset connects or leaves: on a PC, Quest Link often starts after the page is open.
  const checkImmersive = () =>
    void isImmersiveSupported().then((supported) => {
      setHidden(el('#enter-immersive'), !supported);
      if (supported) void preloadImmersive().catch(() => undefined);
    });
  checkImmersive();
  navigator.xr?.addEventListener?.('devicechange', checkImmersive);
  el('#house-open').addEventListener('click', () => {
    viewer.setExteriorView(false);
    viewer.canvas.focus({ preventScroll: true });
  });
  el('#house-closed').addEventListener('click', () => {
    viewer.setExteriorView(!viewer.exteriorView);
    viewer.canvas.focus({ preventScroll: true });
  });
  el('#plan-style-blueprint').addEventListener('click', () => {
    setPlanColors(false);
    viewer.canvas.focus({ preventScroll: true });
  });
  el('#plan-style-colors').addEventListener('click', () => {
    setPlanColors(!viewer.planColors);
    viewer.canvas.focus({ preventScroll: true });
  });
  wirePopover({ menu: '#project-menu', button: '#project-button', set: setProjectMenu });
  el('#project-menu').addEventListener('click', (event) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>('[role=menuitemradio]');
    if (!item) return;
    setProjectMenu(false);
    if (item.getAttribute('aria-checked') === 'true') return;
    const { house, subproject } = item.dataset;
    if (house) void openWithFeedback(() => loadProject(lastShownProject(house)?.id ?? house));
    else if (subproject) void openSubproject(subproject);
  });
  // Before the actions themselves: a dialog one opens gives the focus back to « ⋯ ».
  el('#header-more-menu').addEventListener(
    'click',
    (event) => {
      if ((event.target as HTMLElement).closest('button')) setHeaderMenu(false);
    },
    true,
  );
  for (const [id, action] of [
    ['#duplicate-subproject', () => void duplicateSubproject()],
    ['#rename-subproject', () => void renameSubproject()],
    ['#remove-subproject', openRemoveSubproject],
  ] as const)
    el(id).addEventListener('click', action);
  wirePopover({ menu: '#header-level-menu', button: '#header-level', set: setLevelMenu });
  wirePopover({ menu: '#header-more-menu', button: '#header-more', set: setHeaderMenu });
  el('#export-project').addEventListener('click', () => downloadProject());
  el('#copy-link').addEventListener('click', () => void copyShareLink(openImageExport));
  el('#adopt-received-project').addEventListener('click', () => {
    if (app.receivedShare) void adoptReceived(app.receivedShare.document);
  });
  el('#export-image').addEventListener('click', openImageExport);
  el('#select-tool').addEventListener('click', () => choosePlanTool('select'));
  el('#wall-tool').addEventListener('click', () => choosePlanTool('wall'));
  el('#plan-add').addEventListener('click', () => addToPlan());
  el('#level-panel').addEventListener('click', showLevelPanel);
  el('#flue-tool').addEventListener('click', () => choosePlanTool('flue'));
  el('#roof-tool').addEventListener('click', () => choosePlanTool('roof'));
  // The active tool's choices, in the row under the bar.
  el('#plan-tool-options').addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>(
      '[data-roof-place], [data-surface], [data-boundary]',
    );
    if (button?.dataset.roofPlace) setRoofPlace(button.dataset.roofPlace as RoofPlace);
    else if (button?.dataset.surface) chooseSurfaceKind(button.dataset.surface as SiteSurfaceKind);
    else if (button?.dataset.boundary) chooseBoundaryType(button.dataset.boundary as BoundaryType);
  });
  registerPlanTools();
  wireTracing();
  wirePlanEditBar();
  wirePlanSelection({ choose: choosePlanTool, add: addToPlan });
  wireRoofEditing();
  hostPlanHistory({
    show: (id, levelId, keep) => loadProject(id, levelId, undefined, keep),
    changed: syncPlanEditBar,
  });
  el('#tool-plan-edit').addEventListener('click', togglePlanEditBar);
  wireSiteEditing();
  wirePlanSettings();
  el('#tool-site-edit').addEventListener('click', toggleSiteEdit);
  for (const tool of ['select', 'plot', 'surface', 'boundary'] as const)
    el(`#site-${tool}`).addEventListener('click', () => setSiteTool(tool));
  el('#undo-site').addEventListener('click', () => restorePlan('undo'));
  el('#redo-site').addEventListener('click', () => restorePlan('redo'));
  el('#undo-plan').addEventListener('click', () => restorePlan('undo'));
  el('#redo-plan').addEventListener('click', () => restorePlan('redo'));
  el('#new-house').addEventListener('click', () => void startNewHouse());
  el('#wall-grid').addEventListener('click', toggleWallGrid);
  el('#wall-exterior').addEventListener('click', () => setWallType('exterior'));
  el('#wall-partition').addEventListener('click', () => setWallType('partition'));
  el('#wall-boundary').addEventListener('click', () => setWallType('boundary'));
  el('#wall-thickness').addEventListener('input', renderWallDraft);
  el('#import-project').addEventListener('click', () =>
    el<HTMLInputElement>('#import-file').click(),
  );
  el<HTMLInputElement>('#import-file').addEventListener('change', (event) => {
    const input = event.target as HTMLInputElement;
    if (input.files?.[0]) void importProject(input.files[0]);
    input.value = '';
  });
  el('#backup-projects').addEventListener('click', openProjectBackups);
  el('#duplicate-project').addEventListener('click', () => void duplicateProject());
  el('#remove-project').addEventListener('click', openRemoveProject);
  el('#rename-project').addEventListener('click', () => void renameProject());
  // The first project is loaded before the Plan tools exist: bring their buttons up to date.
  syncPlanEditBar();
}

/** Viewport toolbar, measurement, walk capture, help, welcome card and the info dialog. */
export function wireViewportControls() {
  const { viewer, display, measureBar } = app;
  el('#tool-reset').addEventListener('click', () => {
    viewer.reset();
    toast('Vue recentrée.');
  });
  el('#tool-labels').addEventListener('click', () => {
    display.labels = !display.labels;
    syncDisplayControls();
  });
  el('#tool-lock').addEventListener('click', () => {
    display.furnitureLocked = !display.furnitureLocked;
    if (display.furnitureLocked) clearSelectedFurniture();
    syncDisplayControls();
    toast(
      display.furnitureLocked
        ? 'Meubles verrouillés dans la vue. La liste permet toujours de les modifier.'
        : 'Meubles déverrouillés.',
    );
  });
  el('#tool-dimensions').addEventListener('click', () => {
    display.dimensions = !display.dimensions;
    activeButton('#tool-dimensions', display.dimensions);
    viewer.setDimensions(display.dimensions);
    setHidden(el('#width-label'), !display.dimensions);
    setHidden(el('#depth-label'), !display.dimensions);
  });
  el('#tool-circulation').addEventListener('click', () => {
    display.circulation = !display.circulation;
    activeButton('#tool-circulation', display.circulation);
    setFurnitureCirculation(display.circulation);
  });
  el('#tool-solar').addEventListener('click', () => app.solarPanel.toggleTimeline());
  wirePopover({ menu: '#ambience-menu', button: '#tool-ambience', set: setAmbienceMenu });
  el('#ambience-menu').addEventListener('click', (event) => {
    const choice = (event.target as HTMLElement).closest<HTMLElement>('[data-ambience]');
    if (!choice) return;
    // The day's animation would set the sun, hence the day, again at its next step.
    app.solarPanel.stopAnimation();
    setAmbience(parseAmbience(choice.dataset.ambience!));
    setAmbienceMenu(false);
  });
  el('#tool-lights').addEventListener('click', () => {
    display.lights = !display.lights;
    activeButton('#tool-lights', display.lights);
    viewer.setLights(display.lights);
  });
  el<HTMLInputElement>('#show-fps').addEventListener('change', (event) => {
    setShowFps((event.currentTarget as HTMLInputElement).checked);
  });
  const endMeasure = () => {
    viewer.setMeasureMode(false);
    syncDisplayControls();
  };
  measureBar.wire({
    onEnd: endMeasure,
    onClear: () => {
      if (viewer.clearPinnedMeasurements()) {
        toast('Mesures épinglées effacées.');
        return true;
      }
      return false;
    },
  });
  el('#tool-measure').addEventListener('click', () => {
    takeClicks('measure');
    viewer.setMeasureMode(!viewer.measureMode);
    syncDisplayControls();
    measureBar.resetPrompt();
  });
  wirePassageTool(() => syncDisplayControls());
  el('#tool-passage').addEventListener('click', () => {
    takeClicks('passage');
    setPassageTool(!passageToolActive());
    syncDisplayControls();
  });
  el('#mini-plan').addEventListener('click', () => setMode('plan'));
  el('#capture-mouse').addEventListener('click', () => {
    setHidden(el('#walk-start'), true);
    if (!touchWalkActive()) viewer.captureMouse();
  });
  el('#resume-walk').addEventListener('click', () => {
    viewer.captureMouse();
  });
  el('#help').addEventListener('click', openFirstSteps);
  el('#first-steps').addEventListener('click', openFirstSteps);
  el('#start-card').addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-start-action]');
    if (!button) return;
    if (button.dataset.startAction === 'orbit') viewer.tourOrbit();
    else if (button.dataset.startAction === 'plan') setMode('plan');
    else if (button.dataset.startAction === 'walk') setMode('walk');
  });
  el('#close-start-card').addEventListener('click', dismissStartCard);
  const openSourceInfo = () =>
    openDialog('PLANS ET PRÉCISION', sourceDialogHtml(app.current, viewer.level));
  el('#source-info').addEventListener('click', openSourceInfo);
  el('#menu-source-info').addEventListener('click', openSourceInfo);
  el('#about').addEventListener('click', () => {
    openDialog('À PROPOS', aboutHtml(isStatsDisabled()));
    el<HTMLInputElement>('#stats-opt-out').addEventListener('change', (event) => {
      setStatsDisabled((event.currentTarget as HTMLInputElement).checked);
    });
    el('#dialog-content')
      .querySelector('a[href^="mailto:"]')
      ?.addEventListener('click', () => trackEvent('pro-contact'));
  });
  const dialog = el<HTMLDialogElement>('#info-dialog');
  el('#close-dialog').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => pauseForDialog(false));
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) {
      const r = dialog.getBoundingClientRect();
      if (
        event.clientX < r.left ||
        event.clientX > r.right ||
        event.clientY < r.top ||
        event.clientY > r.bottom
      )
        dialog.close();
    }
  });
  viewer.canvas.addEventListener('dblclick', wallDoubleClick);
  document.addEventListener(
    'keydown',
    (event) => {
      const target = event.target as HTMLElement;
      if (document.querySelector('dialog[open]') || target.closest('input, select, textarea'))
        return;
      if (wallToolKey(event)) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    true,
  );
  // One Escape keypress closes at most the top-most non-modal layer.
  document.addEventListener('keydown', (event) => {
    if (event.code !== 'Escape' || document.querySelector('dialog[open]')) return;
    if (!el('#project-menu').hidden) {
      setProjectMenu(false);
    } else if (!el('#header-more-menu').hidden) {
      setHeaderMenu(false);
    } else if (!el('#header-level-menu').hidden) {
      setLevelMenu(false);
    } else if (toolSheetOpen()) {
      setToolSheet(false);
    } else if (!el('#navigation-panel').hidden) {
      setNavigationPanel(false);
    } else if (!el('#ambience-menu').hidden) {
      setAmbienceMenu(false);
    } else if (takeClicks()) {
      return;
    } else if (document.querySelector(unfoldedSolarBar)) {
      const chevron = document.querySelector<HTMLButtonElement>(unfoldedSolarBar)!;
      chevron.click();
      chevron.focus();
    } else if (clearSelectedFurniture()) {
      return;
    } else if (app.solarPanel.timelineOpen) {
      app.solarPanel.toggleTimeline();
      el('#tool-solar').focus();
    } else if (el('.workspace').classList.contains('sidebar-open')) {
      setSidebar(false, false);
      el('#toggle-sidebar').focus();
    }
  });
}
