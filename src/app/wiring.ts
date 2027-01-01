import { SolarPanel } from '../ui/solarPanel';
import { solarPosition } from '../model/solar';
import type { HouseViewer } from '../scene/viewer';
import { FrameRateMeter } from '../ui/frameRate';
import { ViewportProjection } from '../ui/viewportProjection';
import { StairNavigation } from '../ui/stairNavigation';
import { setAttribute } from '../ui/domWrites';
import { pointInPolygon } from '../model/geometry';
import { app } from './state';
import { activeButton, el, pauseForDialog, toast } from './dom';
import {
  clearProjectHistories,
  clearSelectedFurniture,
  closeFurnitureEditor,
  committedFurniture,
  furnitureLabelObstacles,
  mountFurniture,
  openCatalogue,
  openFurnitureEditor,
  restFurniture,
  setFurnitureView,
  setLayoutStatus,
  syncCatalogue,
  unmountFurniture,
  updateFurnitureContext,
  wireFurnitureShortcuts,
  wireFurnitureToolbar,
} from './furnitureController';
import { placingFurniture } from './furniturePlacing';
import { wireAppHooks } from './hooks';
import { refitEditBars, syncPlanEditBar } from './planEditBar';
import { syncPlanEditing } from './planEditing';
import { clearPlanSelection } from './planSelection';
import { closePlanSettings } from './planSettings';
import { linkingPlate } from './plateLinking';
import { wireProjectStorageWatch } from './projectLibrary';
import { handleLevelChange, loadLevel, loadProject, selectRoom } from './projectView';
import { wallToolLive } from './wallDrawing';
import { saveOnboarding } from './preferences';
import { scheduleLinkHashUpdate, wireLinkHashFlush, wireLinkNavigation } from './shareLinkSync';
import {
  readPlanColorsPreference,
  readShowFpsPreference,
  setShowFps,
  syncDisplayControls,
  readAmbiencePreference,
  setAmbience,
  syncDarkSky,
  syncViewChrome,
  syncWalkStartOverlay,
} from './viewChrome';
import { planTools } from './planTools';
import { wireNavigationControls, wireProjectControls, wireViewportControls } from './controls';
import { wireImmersive } from './immersive';
import { wireToolSheet } from './toolSheet';
import { touchWalkActive, wireTouchWalk } from './touchWalk';
import { wireViewHint } from './viewHint';

/**
 * Gives the page its viewer: the sun panel, the saved display choices and the viewer's callbacks
 * into the chrome. Call it before the first project loads.
 */
export function attachViewer(viewer: HouseViewer, onHeadsetReport?: (report: string) => void) {
  wireAppHooks({
    syncPlanEditing,
    refitEditBars,
    syncPlanEditBar,
    closePlanSettings,
    placingFurniture,
    linkingPlate,
    wallToolLive,
    closeFurnitureEditor,
    setFurnitureView,
    clearProjectHistories,
    setLayoutStatus,
    mountFurniture,
    restFurniture,
    unmountFurniture,
    clearSelectedFurniture,
    committedFurniture,
    openCatalogue,
    syncCatalogue,
    loadProject,
    scheduleLinkHashUpdate,
    clearPlanSelection,
  });
  app.viewer = viewer;
  app.solarPanel = new SolarPanel({
    onApply: (settings, instant) => {
      viewer.setSolar(settings ? solarPosition(settings, instant) : undefined);
      syncDarkSky();
      el('.orientation span').textContent = settings ? 'Nord' : 'Haut du plan';
      // The link carries the sun: the address follows it, as it does any other change.
      if (app.current) scheduleLinkHashUpdate();
      el('.orientation').title = settings
        ? 'Nord géographique renseigné pour ce projet'
        : 'Direction du haut du document de référence';
    },
    onDialogState: pauseForDialog,
    onChosen: () => setAmbience('day'),
    onTimeline: (open) => el('#tool-solar').setAttribute('aria-expanded', String(open)),
  });
  app.solarPanel.mountTimeline(el('#bottom-center'));
  const frameRate = new FrameRateMeter(el('#frame-rate'));
  viewer.onViewChange = syncViewChrome;
  viewer.onViewSettled = syncWalkStartOverlay;
  viewer.onAmbienceChange = () => syncDisplayControls();
  viewer.onDestination = () => {
    activeButton('#go-to', false);
    el('#walk-start').hidden = true;
    if (!app.onboarding.walkGuideSeen) {
      app.onboarding = { ...app.onboarding, walkGuideSeen: true };
      saveOnboarding(app.onboarding);
    }
    el<HTMLCanvasElement>('#scene').focus();
    toast(
      touchWalkActive()
        ? 'Vous êtes à cet endroit. Glissez pour regarder, joystick pour marcher.'
        : 'Vous êtes à cet endroit. Glissez pour regarder ou cliquez sur Reprendre la visite.',
    );
  };
  viewer.onDestinationRejected = () =>
    toast('Choisissez un point libre, à distance des murs et des meubles.');
  viewer.onLevelChange = handleLevelChange;
  viewer.onImmersiveChange = (active, report) => {
    el('#viewport').classList.toggle('immersive', active);
    el('#enter-immersive').setAttribute('aria-pressed', String(active));
    if (!active) toast('Retour à la visite à l’écran.');
    if (!active && report) onHeadsetReport?.(report);
  };
  viewer.onSelectRoom = (id) => selectRoom(id, false);
  viewer.onEditFurniture = openFurnitureEditor;
  viewer.onPointerLockError = () => {
    toast('Souris libre. Glissez dans la vue pour regarder autour de vous.');
    el<HTMLCanvasElement>('#scene').focus();
  };
  viewer.onMeasure = (measurement, pinned) => app.measureBar.sync(measurement, pinned);
  const viewportProjection = new ViewportProjection(
    el('#viewport'),
    app.measureBar,
    furnitureLabelObstacles,
  );
  const stairNavigation = new StairNavigation(el('#stair-navigation'), loadLevel);
  const viewport = el('#viewport');
  viewer.onFrame = () => {
    if (!app.current) return;
    frameRate.update(performance.now(), viewer.engine.getFps());
    updateFurnitureContext();
    // Test hook only: lets e2e prove the visitor crossed into another room.
    const room =
      viewer.mode === 'walk'
        ? viewer.level.rooms.find((r) =>
            pointInPolygon([viewer.walk.position.x, viewer.walk.position.z], r.polygon),
          )
        : undefined;
    setAttribute(viewport, 'data-walk-room', room?.id ?? '');
  };
  // After the image is drawn: the camera matrices are then the ones the rooms were drawn with.
  viewer.onRendered = (frame) => {
    if (!app.current) return;
    viewportProjection.update(viewer, frame, {
      showLabels: app.display.labels,
      showDimensions: app.display.dimensions,
      selectedRoomId: app.selectedRoom?.id,
      northAngleDeg: app.solarPanel.settings?.northAngleDeg ?? 0,
    });
    stairNavigation.update(app.current, viewer, frame.cameraMoved !== false);
    if (frame.cameraMoved !== false) planTools.render();
  };
  viewer.setPlanColors(readPlanColorsPreference());
  setAmbience(readAmbiencePreference(), false);
  setShowFps(readShowFpsPreference(), false);
}

/** Listens to the page and the keyboard; call it once the first project is shown. */
export function attachControls() {
  wireFurnitureToolbar();
  wireProjectStorageWatch();
  wireNavigationControls();
  wireFurnitureShortcuts();
  wireProjectControls();
  wireTouchWalk();
  wireToolSheet();
  wireViewHint();
  wireImmersive();
  wireViewportControls();
  wireLinkHashFlush();
  wireLinkNavigation();
}
