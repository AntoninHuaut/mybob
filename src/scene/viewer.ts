import { createScreenLines } from './screenLines';
import { OVERALL_DIMENSION_COLOR, overallDimensionPolylines } from './dimensions';
import {
  CameraTransition,
  DEFAULT_TRANSITION_MS,
  EXTERIOR_TOGGLE_MS,
  MODE_TRANSITION_MS,
  OVERVIEW_FOV,
  PLAN_MODE_TRANSITION_MS,
  PLAN_TRANSITION_MS,
  SLOW_PREPARE_OVERLAY_MS,
  WALK_CROSSFADE_MS,
  WALK_EXIT_TRANSITION_MS,
  applyOrbitPose,
  captureOrbitPose,
  planOverheadPose,
  posesClose,
  prefersReducedMotion,
  shortestAngleDelta,
  type OrbitPose,
} from './cameraTransition';
import { refreshFixtureLights } from './fixtureLights';
import { createSkyLayer, createWalkHorizon, WALK_SKY_GAIN } from './sky';
import type { Layer } from '@babylonjs/core/Layers/layer';
import { installCanonicalDefineOrder } from './canonicalDefines';
import { installSunShadowSkip } from './sunShadowSkip';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Camera } from '@babylonjs/core/Cameras/camera';
import { HouseOrbitPointersInput } from './orbitPointerInput';
import { MeasureTool, type Measurement } from './measureTool';
import type { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { Scene } from '@babylonjs/core/scene';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import { PointerEventTypes } from '@babylonjs/core/Events/pointerEvents';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { GreasedLineMesh } from '@babylonjs/core/Meshes/GreasedLine/greasedLineMesh';
// Side effects required for picking, shadows, and collision coordination.
import '@babylonjs/core/Culling/ray';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import '@babylonjs/core/Collisions/collisionCoordinator';
import { hatchIndices } from '../model/stairEdit';
import type { HouseProject, Level, Point2, ProjectSite, Stair } from '../model/types';
import {
  levelAbove,
  levelBelow,
  stairPassage,
  stairsDown,
  stairTrigger,
  type StairDirection,
} from '../model/stairs';
import { bounds, floorElevationAt, groundElevationAt, pointInPolygon } from '../model/geometry';
import { buildHouse, type HouseScene } from './buildHouse';
import { createMaterials, type Materials } from './materials';
import { buildExterior, type ExteriorScene } from './buildExterior';
import {
  applyLookSensitivity,
  createWalkCamera,
  DEFAULT_WALK_SPEED,
  EYE_HEIGHT,
  walkEyeHeight,
} from './walkCamera';
import {
  builtOutline,
  exteriorOverview,
  fitOverview,
  fitPlan,
  planFraming,
  siteOverviewLevel,
  type PlanReserve,
} from './framing';
import { panOrbitWithKeys } from './orbitNavigation';
import {
  anySwinging,
  editableFurnitureId,
  HeldKeys,
  outsideVisit,
  stepSwings,
  stepWalk,
  WALK_REACH,
  WalkAim,
} from './frameMotion';
import { buildPlanOpenings, type PlanOpenings } from './planOpenings';
import { HeldFrame } from './heldFrame';
import { ShadowRefresh } from './shadowRefresh';
import { furnitureRevision, furnitureObstaclesRevision } from '../furniture/layer';
import {
  RENDER_SETTLE_FRAMES,
  RenderScheduler,
  STATIC_SETTLE_FRAMES,
  WAKE_EVENTS,
  wakesScene,
} from './renderScheduler';
import {
  isSoftwareRenderer,
  nextPaint,
  PreparationProgress,
  viewKey,
  ViewWarmth,
  warmFrames,
} from './shaderWarmup';
import { RefreshRateEstimator } from './deviceProfile';
import { pluginSummary, shaderLog } from './shaderLog';
import {
  MAX_PIXEL_RATIO,
  upscaleCap,
  ViewResolutions,
  type Quality,
  type QualityStart,
} from './adaptiveResolution';
import {
  AUTO_CUT_HEIGHT,
  buildWallCutaway,
  type WallCutaway,
  type WallDisplay,
} from './wallCutaway';
import type { SolarPosition } from './solar';
import {
  applyEyeHeight,
  findVisitDestination,
  isParcelDestination,
  isSceneVisitDestination,
  sectionPlane,
} from './navigation';
import {
  cameraYaw,
  planHeading,
  setPlanView,
  stopOrbit,
  usePlanCoordinates,
  yawFromDirection,
} from './coordinates';
import {
  applyFixtureLights,
  applyShadowTier,
  createSceneLighting,
  type SceneLighting,
} from './sceneLighting';
import { ViewEffects } from './viewEffects';
import { buildWallPaint, pickSurfaceColor, pickWallFace } from './wallPaint';
import type { OcclusionState } from './diagnostics';
import type { ImmersiveWalk } from './xrWalk';
import { HeadsetSession } from './headsetSession';
import { roofWindowWells } from '../model/ceiling';

export type ViewMode = 'overview' | 'plan' | 'walk';
/** Plan pointer events offered to an edit tool before the camera and the default click. */
export type PlanPointerKind = 'down' | 'move' | 'up' | 'tap';
export interface PlanView {
  target: [number, number, number];
  halfHeight: number;
}

export interface FrameInfo {
  cameraMoved?: boolean;
  furnitureObstaclesRevision?: number;
  position: Point2;
  headingDegrees: number;
  planUpDegrees: number;
  roomId?: string;
  nearDoor: boolean;
  /** A stair tread within reach ahead, and the way it leads. */
  nearStair?: StairDirection;
  nearFurnitureId?: string;
  locked: boolean;
}
export type { Measurement } from './measureTool';

/** Babylon scales pan deltas by the inverse of this value, in world metres. */
export function configureOrbitInteractions(
  camera: ArcRotateCamera,
  zoomPlan?: (factor: number) => void,
) {
  camera.inputs.removeByType('ArcRotateCameraKeyboardMoveInput');
  camera.inputs.removeByType('ArcRotateCameraPointersInput');
  camera.inputs.add(
    new HouseOrbitPointersInput(
      zoomPlan ??
        ((factor) => {
          for (const key of ['orthoLeft', 'orthoRight', 'orthoTop', 'orthoBottom'] as const)
            if (camera[key] !== null) camera[key] *= factor;
        }),
    ),
  );
  camera.panningSensibility = 1000;
}

/** Keep the first hit, so walls and closed doors occlude furniture editing. */
export function findEditableFurniture(camera: UniversalCamera, scene: Scene, distance = 3) {
  return editableFurnitureId(scene.pickWithRay(camera.getForwardRay(distance)));
}

export class HouseViewer {
  readonly engine: AbstractEngine;
  scene!: Scene;
  orbit!: ArcRotateCamera;
  walk!: UniversalCamera;
  house!: HouseScene;
  /**
   * The project's other levels, built without lights nor furniture, never picked nor
   * collided: Vue 3D stacks the levels under the displayed one, the maison fermée state shows them
   * all behind their windows.
   */
  private otherLevels: { level: Level; house: HouseScene }[] = [];
  /** Levels the view shows stacked but not built yet: built on the next image. */
  private levelsPending = false;
  exterior?: ExteriorScene;
  private currentExteriorView = false;
  /** Last value of `exteriorView` seen by `updateOrbitBloom`, to detect a view switch. */
  private lastSeenExteriorView?: boolean;
  get exteriorView(): boolean {
    return this.currentExteriorView;
  }
  private currentPlanColors = false;
  get planColors(): boolean {
    return this.currentPlanColors;
  }
  private exteriorFrame?: Level;
  /** Parcel corners the exterior framing must keep on screen, in world coordinates. */
  private parcelInView: Vector3[] | undefined;
  /** Built silhouette corners, ground to roof apex, to grade the exterior azimuth. */
  private exteriorSubject: Vector3[] = [];
  /** Parcel of the loaded project: the visit may walk on it, outside the house. */
  private site?: ProjectSite;
  level!: Level;
  private currentMode: ViewMode = 'overview';
  get mode(): ViewMode {
    return this.currentMode;
  }
  measureMode = false;
  /** « Mesurer »; optional because scene tests build a viewer from its prototype. */
  private measureTool?: MeasureTool = new MeasureTool({
    scene: () => this.scene,
    level: () => this.level,
    markerMaterial: () => this.house.highlights.values().next().value?.material ?? null,
    changed: (measurement) => this.onMeasure?.(measurement),
  });
  get measurement(): Measurement | undefined {
    return this.measureTool?.measurement;
  }
  onSelectRoom?: (id: string) => void;
  onFrame?: (frame: FrameInfo) => void;
  /**
   * The same frame, once the image has been drawn. Screen overlays are projected here: before
   * the render the camera still holds last frame's matrices, so a label trails its room by one
   * frame while the camera moves, and settles when it stops.
   */
  onRendered?: (frame: FrameInfo) => void;
  private lastFrame?: FrameInfo;
  onMeasure?: (measurement?: Measurement) => void;
  /**
   * A Plan tool (wall drawing) offered moves and clicks in plan coordinates; returns whether it
   * took them, so that room selection does not also run.
   */
  planPointer?: (type: PlanPointerKind, point: Point2, event: PointerEvent) => boolean;
  onPointerLockError?: () => void;
  /** Optional host policy, checked before any transition side effects. */
  canChangeMode?: (mode: ViewMode) => boolean;
  onViewChange?: (mode: ViewMode) => void;
  onDestination?: (point: Point2) => void;
  onDestinationRejected?: () => void;
  onEditFurniture?: (id: string) => void;
  /**
   * The visit took a stair: the displayed level changed inside the same scene, so a headset
   * session survives it. The host re-mounts what belongs to a level (furniture, room list).
   */
  onLevelChange?: (levelId: string) => void;
  private loadedProject?: HouseProject;
  /** A stair reached on foot waits for the end of the image to be taken. */
  private stairPending = false;
  /** Flights of the level below climbing into the displayed one: walked down in the visit. */
  private flightsBelow: Stair[] = [];
  private materials?: Materials;
  private shadow?: ShadowGenerator;
  /** The headset session started (true) or ended (false, with its frame report). */
  onImmersiveChange?: (active: boolean, report?: string) => void;
  goToMode = false;
  /** The visit in a headset, a state of the walk: `mode` stays `walk` meanwhile. */
  private readonly headset = new HeadsetSession();
  /** The headset visit while one runs. */
  private get immersive() {
    // Optional: scene tests build a viewer from its prototype, without the constructor.
    return this.headset?.walk;
  }
  /** Share of the visible meshes ready at the last headset readiness check. */
  private eyeHeight = EYE_HEIGHT;
  private walkSpeed = DEFAULT_WALK_SPEED;
  private lookSensitivity = 1;
  private wallDisplay: WallDisplay = 'auto';
  private wallCutaway?: WallCutaway;
  private cutawaySelection = '';
  private shadowRefresh?: ShadowRefresh;
  private furnitureRevision = -1;
  private readonly aim = new WalkAim();
  private readonly renderScheduler = new RenderScheduler();
  private readonly signatureValues = new Float64Array(24);
  private planUp?: number;
  private planUpLevel?: Level;
  private readonly refresh = new RefreshRateEstimator();
  private readonly warmth = new ViewWarmth();
  private preparing = false;
  private heldFrame?: HeldFrame;
  /** How long the last `load` spent on each part of the scene, for the start-up report. */
  loadTimings?: { materialsMs: number; levelsMs: number; exteriorMs: number; totalMs: number };
  /**
   * A GPU rather than a software rasteriser (`isSoftwareRenderer`): only then are views
   * prepared behind the overlay and does Vue 3D get its occlusion. CI's SwiftShader
   * gets neither, which keeps its e2e scenarios within their timeouts.
   */
  private readonly hardwareRenderer: boolean;
  /** The browser draws with a CPU rasteriser: graphics acceleration is off or unavailable. */
  get softwareRendering(): boolean {
    return !this.hardwareRenderer;
  }
  /** The host shows its overlay while shaders are linked; `first` is the start-up, not a switch. */
  onPreparing?: (active: boolean, first: boolean) => void;
  /** Share of the current preparation done, 0 to 1, for the overlay's bar. */
  onPreparingProgress?: (fraction: number) => void;
  /** Fires once an animated or prepared view switch has settled cleanly on screen. */
  onViewSettled?: () => void;
  private readonly resolutions = new ViewResolutions(
    upscaleCap(window.screen?.width ?? 0, window.screen?.height ?? 0, window.devicePixelRatio || 1),
  );
  /** The current view's dynamic resolution (`ViewResolutions`). */
  private get adaptiveResolution() {
    return this.resolutions.for(this.currentViewKey());
  }
  /** Hardware scaling at full resolution: the screen's pixel ratio, capped (`MAX_PIXEL_RATIO`). */
  private readonly baseScaling = 1 / Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
  private renderScale = 1;
  private reportedTier = 0;
  /** The tier and view `applyEffectTier` last applied: a lower tier gives effects back. */
  private appliedTier = 0;
  private appliedView = '';
  private lastRenderAt?: number;
  /** Open `holdRendering` calls: every image is drawn while one is held. */
  private renderingHolds = 0;
  /** Open `freezeQuality` calls: the resolution and effect tier stay as they are. */
  private qualityFreezes = 0;
  /** Any input anywhere in the page may change what the scene shows. */
  private wake = (event?: Event) => {
    // A locked pointer turns the walk camera, which Babylon applies only while rendering:
    // its signature cannot change before an image is drawn, so the move itself must wake.
    const hover = this.measureMode || document.pointerLockElement === this.canvas;
    if (!event || wakesScene(event, this.canvas, hover))
      this.renderScheduler.request(this.settleFrames());
  };
  private sectionHeight?: number;
  private planOpenings?: PlanOpenings;
  private dimensions: GreasedLineMesh[] = [];
  private readonly keys = new HeldKeys();
  private lighting!: SceneLighting;
  private viewEffects?: ViewEffects;
  private sky?: Layer;
  private walkHorizon?: Mesh;
  private solarPosition?: SolarPosition;
  private lightOn = true;
  private dimensionOn = false;
  private paused = false;
  private capturing = false;
  private planZoom = 1;
  /** What an open edit bar covers; the default Plan framing avoids it. */
  private planReserve?: PlanReserve;
  /** The target of the last default Plan framing, to tell it from a view the visitor moved. */
  private planDefaultTarget?: Vector3;
  private resizeObserver: ResizeObserver;
  private pointerLockError = () => this.onPointerLockError?.();
  private captureRetry: number | undefined;
  private orbitTour: { from: number; to: number; start: number; duration: number } | undefined;
  private cameraTransition = new CameraTransition();
  private hasRenderedFrame = false;
  private modeSwitchHold?: (fadeMs?: number, onFaded?: () => void) => void;
  private pendingModeTransition?: () => number;
  private modeDissolveActive = false;
  private modeSwitchToken = 0;
  private prepareOverlayTimer?: ReturnType<typeof setTimeout>;

  get viewSettled(): boolean {
    return (
      !this.preparing &&
      !this.cameraTransition?.active &&
      !this.modeSwitchHold &&
      !this.modeDissolveActive
    );
  }

  private dismissModeDissolve(notify = true) {
    this.heldFrame?.clearFading();
    if (!this.modeDissolveActive) return;
    this.modeDissolveActive = false;
    if (notify) this.onViewSettled?.();
  }
  /** The press under way began with the mouse already captured: its click may take a stair. */
  private pressCaptured = false;
  private orbitPointerDown = (event: PointerEvent) => {
    const hadWalkDissolve = this.mode === 'walk' && this.modeDissolveActive;
    this.cancelOrbitTour();
    this.dismissModeDissolve();
    this.cancelCameraTransition();
    // Clicking during the first-visit walk dissolve settles onto the welcome card instead of pointer-locking behind it.
    if (hadWalkDissolve) return;
    // Read at the press: the capture it may ask for arrives before the click is delivered.
    this.pressCaptured = document.pointerLockElement === this.canvas;
    // In walk mode without a locked pointer, a click in the view must take the
    // capture back: the toast after a failed capture sends the user here.
    if (
      this.mode === 'walk' &&
      !this.paused &&
      event.button === 0 &&
      document.pointerLockElement !== this.canvas
    ) {
      this.captureMouse();
      return;
    }
    this.recoverOrbitControls(event);
  };

  constructor(
    readonly canvas: HTMLCanvasElement,
    engine: AbstractEngine,
  ) {
    installCanonicalDefineOrder();
    installSunShadowSkip();
    this.engine = engine;
    this.engine.setHardwareScalingLevel(this.baseScaling);
    shaderLog.attach(engine);
    this.hardwareRenderer = !isSoftwareRenderer(
      (engine as { getGlInfo?(): { renderer?: string } }).getGlInfo?.().renderer,
    );
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement!);
    window.addEventListener('keydown', this.keydown);
    window.addEventListener('keyup', this.keyup);
    window.addEventListener('blur', this.clearKeys);
    window.addEventListener('blur', this.pauseMeasure);
    window.addEventListener('focus', this.pauseMeasure);
    document.addEventListener('visibilitychange', this.pauseMeasure);
    document.addEventListener('pointerlockchange', this.clearKeys);
    document.addEventListener('pointerlockerror', this.pointerLockError);
    canvas.addEventListener('blur', this.clearKeys);
    canvas.addEventListener('wheel', this.planWheel, { passive: false });
    canvas.addEventListener('pointerdown', this.orbitPointerDown, true);
    for (const type of WAKE_EVENTS)
      window.addEventListener(type, this.wake, { capture: true, passive: true });
    // A tab that comes back may have lost its drawing buffer, and the idle redraw that
    // used to heal that does not run while a temporal effect is on screen.
    document.addEventListener('visibilitychange', this.wake);
    this.engine.runRenderLoop(() => {
      this.stepOrbitTour();
      this.stepCameraTransition();
      if (!this.scene) return;
      // A view whose shaders are not linked yet is prepared behind the host's overlay
      // instead of freezing the page for seconds while it draws.
      if (
        this.preparing ||
        (this.hardwareRenderer && !this.immersive && this.warmth.isCold(this.currentViewKey()))
      ) {
        if (!this.preparing) void this.prepareView();
        this.lastRenderAt = undefined;
        return;
      }
      const now = performance.now();
      // A headset shows the last image again on a skipped frame, which judders:
      // in a session every frame is drawn, at the resolution the headset chose.
      const render =
        !!this.immersive ||
        this.renderingHolds > 0 ||
        !!this.heldFrame?.active ||
        this.renderScheduler.shouldRender(
          now,
          this.cameraSignature(),
          () => this.busy(),
          !this.viewEffects?.temporalActive,
          this.settleFrames(),
        );
      // A profile forces images the user did not ask for: they are not the machine's
      // cadence, and a scale taken for them would be kept for the session.
      if (!this.immersive) this.applyRenderScale(now, render && this.renderingHolds === 0);
      if (render) {
        this.scene.render();
        this.hasRenderedFrame = true;
        this.updateOrbitBloom();
        // Same task as the image: the held picture goes in the paint that shows this one.
        if (this.heldFrame?.active) this.heldFrame.drawn(this.engine.areAllEffectsReady());
      }
      this.refresh.tick(now, render);
      this.lastRenderAt = render ? now : undefined;
    });
  }

  private clearModeSwitchTransitionState() {
    if (this.prepareOverlayTimer !== undefined) {
      clearTimeout(this.prepareOverlayTimer);
      this.prepareOverlayTimer = undefined;
    }
    this.pendingModeTransition = undefined;
    this.modeDissolveActive = false;
    const releaseHold = this.modeSwitchHold;
    this.modeSwitchHold = undefined;
    releaseHold?.(0);
    this.heldFrame?.clearFading();
  }

  /** Release scene-owned resources before replacing the scene or disposing the viewer. */
  private releaseScene() {
    this.hasRenderedFrame = false;
    this.cameraTransition?.cancel(false);
    this.clearModeSwitchTransitionState();
    // The session belongs to the scene about to be disposed.
    this.headset?.dispose();
    this.wallCutaway?.dispose();
    this.wallCutaway = undefined;
    this.planOpenings?.dispose();
    this.planOpenings = undefined;
    this.viewEffects?.dispose();
    this.viewEffects = undefined;
    this.lastOcclusionActive = undefined;
    if (this.scene) {
      this.scene.dispose();
      this.engine.releaseEffects();
    }
    this.exterior = undefined;
    this.walkHorizon = undefined;
    this.exteriorFrame = undefined;
    this.parcelInView = undefined;
    this.exteriorSubject = [];
    this.currentExteriorView = false;
    this.keys.clear();
    this.measureMode = false;
    this.measureTool?.forget();
    this.dimensions = [];
  }

  load(project: HouseProject, levelId?: string) {
    const loadStarted = performance.now();
    // Optional: scene tests build a viewer from its prototype, without the constructor.
    this.warmth?.reset();
    this.requestRender();
    this.cancelOrbitTour();
    this.clearModeSwitchTransitionState();
    this.cameraTransition?.cancel(false);
    this.releaseScene();
    this.level = project.levels.find((l) => l.id === levelId) ?? project.levels[0];
    this.site = project.site;
    const level = this.level;
    const scene = (this.scene = new Scene(this.engine));
    usePlanCoordinates(scene);
    scene.clearColor = new Color4(0.918, 0.925, 0.906, 0);
    scene.ambientColor = Color3.Black();
    scene.collisionsEnabled = true;
    scene.gravity = new Vector3(0, -0.25, 0);
    scene.imageProcessingConfiguration.toneMappingEnabled = true;
    scene.imageProcessingConfiguration.toneMappingType =
      ImageProcessingConfiguration.TONEMAPPING_ACES;
    scene.imageProcessingConfiguration.exposure = 1.0;
    scene.imageProcessingConfiguration.contrast = 1.08;
    const extent = bounds(level.outline);
    const center = new Vector3(extent.center[0], level.elevation + 0.35, extent.center[1]);
    this.orbit = new ArcRotateCamera(
      'overview',
      Math.PI * 0.66,
      0.66,
      Math.max(extent.width, extent.depth) * 1.9,
      center,
      scene,
    );
    this.orbit.lowerRadiusLimit = 2;
    this.orbit.upperRadiusLimit = Math.max(extent.width, extent.depth) * 6;
    this.orbit.lowerBetaLimit = 0.03;
    this.orbit.upperBetaLimit = Math.PI * 0.48;
    this.orbit.wheelPrecision = 12;
    configureOrbitInteractions(this.orbit, (factor) => this.zoomPlan(factor));
    this.orbit.minZ = 0.03;
    this.orbit.maxZ = 1000;
    this.orbit.fov = 0.66;
    this.orbit.inertia = 0.7;
    this.orbit.attachControl(this.canvas, true);

    this.walk = createWalkCamera(scene, level);
    applyLookSensitivity(this.walk, this.lookSensitivity);
    this.eyeHeight = applyEyeHeight(this.walk, level, this.eyeHeight);
    const { lighting, shadow } = createSceneLighting(scene, level);
    this.lighting = lighting;
    this.shadowRefresh = new ShadowRefresh(shadow);
    this.cutawaySelection = '';
    this.loadedProject = project;
    const startedAt = performance.now();
    this.materials = createMaterials(scene, project.finishes);
    const materialsAt = performance.now();
    this.shadow = shadow;
    this.buildLevels(project, level);
    const levelsAt = performance.now();
    // The exterior is the building's, not the displayed level's: the façades
    // are those of the lowest level, the roof covers the rest, and the upper
    // levels' openings are cut through it. Building from the attic only showed
    // the roof, and put the lawn at its altitude.
    const ground = project.levels.reduce((low, candidate) =>
      candidate.elevation < low.elevation ? candidate : low,
    );
    this.exterior = buildExterior(project, ground, scene);
    const exteriorAt = performance.now();
    this.sky = createSkyLayer(scene);
    const lowestGroundFloor =
      ground.elevation + Math.min(0, ...ground.rooms.map((room) => room.floorOffset ?? 0));
    const horizonY =
      Math.min(
        ground.elevation,
        ground.elevation + (project.site?.elevation ?? 0),
        lowestGroundFloor,
      ) - 0.08;
    this.walkHorizon = createWalkHorizon(
      scene,
      bounds(ground.outline).center,
      horizonY,
      ground.outline,
    );
    refreshFixtureLights(scene);
    const exteriorScene = this.exterior;
    if (project.site && exteriorScene) {
      const site = project.site;
      this.exteriorFrame = siteOverviewLevel(ground, site, exteriorScene.height);
      // The plot stays a visible background: framing does not follow it, it
      // fits it in the whole image without making it the frame.
      const yard = ground.elevation + site.elevation;
      this.parcelInView = site.boundary.map(([x, z]) => new Vector3(x, yard, z));
      this.exteriorSubject = builtOutline(ground, site).flatMap(([x, z]) => [
        new Vector3(x, yard, z),
        new Vector3(x, ground.elevation + exteriorScene.height, z),
      ]);
      for (const mesh of this.exterior.meshes) {
        mesh.receiveShadows = true;
        if (this.exterior.roofMeshes.includes(mesh) || this.exterior.boundaryMeshes.includes(mesh))
          shadow.addShadowCaster(mesh);
      }
    }
    this.buildLevelOverlays();
    refreshFixtureLights(scene);
    this.setMode('overview');
    this.attachSceneInput(scene);
    this.resize(false);
    this.loadTimings = {
      materialsMs: materialsAt - startedAt,
      levelsMs: levelsAt - materialsAt,
      exteriorMs: exteriorAt - levelsAt,
      totalMs: performance.now() - loadStarted,
    };
  }

  /**
   * The displayed level only, with its lights, collisions and picking. The other levels are
   * built the first time a view shows them stacked (`buildPendingLevels`): Plan and Visite
   * never do, so a multi-level house starts as fast as a single level.
   */
  private buildLevels(project: HouseProject, level: Level) {
    const scene = this.scene;
    const materials = this.materials!;
    this.otherLevels = [];
    this.levelsPending = false;
    this.flightsBelow = stairsDown(project, level).map(({ stair }) => stair);
    // The level above owns the stairwell opening: it also pierces this ceiling.
    this.house = buildHouse(
      level,
      scene,
      materials,
      this.shadow,
      levelAbove(project, level)?.floorVoids ?? [],
      roofWindowWells(project, level),
      stairsDown(project, level),
      true,
      project,
    );
  }

  /** The displayed level's plan openings, façade cutaway and overall dimensions. */
  private buildLevelOverlays() {
    const below = this.loadedProject && levelBelow(this.loadedProject, this.level);
    this.planOpenings = buildPlanOpenings(this.scene, this.level, hatchIndices(this.level, below));
    this.wallCutaway = buildWallCutaway(this.scene, this.level);
    this.buildDimensions();
  }

  /** Disposes what `buildLevels` and `buildLevelOverlays` made; the shared materials stay. */
  private releaseLevels() {
    for (const { house } of this.otherLevels) house.root.dispose(false, false);
    this.otherLevels = [];
    this.house.pointLights.forEach((light) => light.dispose());
    this.house.root.dispose(false, false);
    this.wallCutaway?.dispose();
    this.wallCutaway = undefined;
    this.planOpenings?.dispose();
    this.planOpenings = undefined;
    this.dimensions.forEach((mesh) => mesh.dispose());
    this.dimensions = [];
  }

  /** Babylon clears both observers when this scene is disposed. */
  private attachSceneInput(scene: Scene) {
    scene.onPointerObservable.add((event) => {
      const move = event.type === PointerEventTypes.POINTERMOVE;
      // A quick second click may come as a double tap, as with « Mesurer ».
      const tap =
        (event.type === PointerEventTypes.POINTERTAP ||
          event.type === PointerEventTypes.POINTERDOUBLETAP) &&
        event.event.button === 0;
      const down = event.type === PointerEventTypes.POINTERDOWN && event.event.button === 0;
      const up = event.type === PointerEventTypes.POINTERUP;
      if (this.planPointer && this.mode === 'plan' && (move || tap || down || up)) {
        const point = this.groundPoint(scene.pointerX, scene.pointerY);
        const kind = move ? 'move' : tap ? 'tap' : down ? 'down' : 'up';
        if (point && this.planPointer(kind, point, event.event as PointerEvent)) return;
      }
      if (
        this.measureMode &&
        event.type === PointerEventTypes.POINTERMOVE &&
        this.measurement?.preview
      ) {
        const hit = scene.pick(
          scene.pointerX,
          scene.pointerY,
          (mesh) => mesh.metadata?.kind === 'floor',
        );
        if (hit?.pickedPoint)
          this.measureTool?.preview(
            [hit.pickedPoint.x, hit.pickedPoint.z],
            event.event.shiftKey,
            event.event.altKey,
          );
        return;
      }
      // A fast second measurement click may be classified as a double tap by Babylon.
      if (
        (event.type !== PointerEventTypes.POINTERTAP &&
          !(this.measureMode && event.type === PointerEventTypes.POINTERDOUBLETAP)) ||
        event.event.button !== 0
      )
        return;
      if (this.mode === 'walk') {
        this.useAhead(this.pressCaptured);
        return;
      }
      if (this.measureMode) {
        const hit = scene.pick(
          scene.pointerX,
          scene.pointerY,
          (mesh) => mesh.metadata?.kind === 'floor',
        );
        if (hit?.pickedPoint)
          this.measureTool?.add(
            [hit.pickedPoint.x, hit.pickedPoint.z],
            event.event.shiftKey,
            event.event.altKey,
          );
        return;
      }
      if (this.goToMode) {
        const hit = scene.pick(
          scene.pointerX,
          scene.pointerY,
          (mesh) => mesh.metadata?.kind === 'floor',
        );
        if (hit?.pickedPoint) {
          if (!this.goTo([hit.pickedPoint.x, hit.pickedPoint.z])) this.onDestinationRejected?.();
        }
        return;
      }
      const hit = event.pickInfo;
      if (hit?.pickedMesh?.metadata?.kind === 'furniture') return;
      if (hit?.pickedMesh?.metadata?.kind === 'door') {
        this.toggleDoor(hit.pickedMesh.metadata.id);
        return;
      }
      if (hit?.pickedPoint) {
        const p: Point2 = [hit.pickedPoint.x, hit.pickedPoint.z];
        const room = this.level.rooms.find((r) => pointInPolygon(p, r.polygon));
        if (room) this.onSelectRoom?.(room.id);
      }
    });
    this.watchFrames(scene);
  }

  /** Input is prepared before Babylon updates its active camera; overlays follow the drawn image. */
  private watchFrames(scene: Scene) {
    scene.onBeforeAnimationsObservable.add(() => this.beforeFrame());
    // Update the cutaway after Babylon's camera.update() advances orbit position without pre-syncing _cache.
    scene.onBeforeRenderObservable.add(() => {
      if (this.cameraTransition?.active && this.mode === 'overview' && !this.exteriorView) {
        this.updateCutaway();
      }
    });
    scene.onAfterRenderObservable.add(() => this.frameRendered());
  }

  /** The frame is built only when someone listens: some of its fields are not free. */
  private emitFrame(build: () => FrameInfo) {
    if (!this.onFrame && !this.onRendered) return;
    const frame = build();
    this.lastFrame = frame;
    this.onFrame?.(frame);
  }

  private frameRendered() {
    const frame = this.lastFrame;
    this.lastFrame = undefined;
    if (frame) this.onRendered?.(frame);
  }

  /**
   * Freezes the orbit camera for a drag and returns the release: it gives the camera back
   * unless the visit has taken over meanwhile, and does nothing when called twice.
   */
  beginGesture(): () => void {
    this.cancelCameraTransition();
    this.orbit.detachControl();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (this.currentMode !== 'walk') this.orbit.attachControl(this.canvas, true);
    };
  }

  setMode(mode: ViewMode, exterior = false, destination?: Point2): boolean {
    if (!this.scene || this.canChangeMode?.(mode) === false) return false;
    if (this.immersive && mode === 'walk') return true;
    const switchToken = ++this.modeSwitchToken;
    const previousMode = this.currentMode;
    const previousExterior = this.currentExteriorView;
    const nextExterior = exterior && mode === 'overview';
    const stayingInOverview = previousMode === 'overview' && mode === 'overview';
    const togglingExterior = stayingInOverview && previousExterior !== nextExterior;
    const previousCameraIsWalk = this.scene.activeCamera === this.walk;
    const previousOrbit = this.orbit ? captureOrbitPose(this.orbit) : undefined;
    let previousWalk:
      | {
          position: [number, number, number];
          forward: [number, number, number];
          fov: number;
        }
      | undefined;
    if (previousCameraIsWalk && this.walk) {
      this.walk.computeWorldMatrix();
      const fwd = this.walk.getDirection(Vector3.Forward(this.scene.useRightHandedSystem));
      previousWalk = {
        position: [this.walk.position.x, this.walk.position.y, this.walk.position.z],
        forward: [fwd.x, fwd.y, fwd.z],
        fov: this.walk.fov,
      };
    }
    let walkDestination: Point2 | undefined;
    if (mode === 'walk') {
      const current: Point2 = [this.walk.position.x, this.walk.position.z];
      // Coming back from the plan while standing on the parcel keeps that spot:
      // the visit is not only an interior viewpoint any more.
      const point =
        destination !== undefined
          ? isSceneVisitDestination(this.scene, this.level, destination)
            ? destination
            : undefined
          : (findVisitDestination(this.scene, this.level, current) ??
            (isParcelDestination(this.level, this.site, current) ? current : undefined));
      if (!point) {
        this.onDestinationRejected?.();
        return false;
      }
      walkDestination = point;
    }
    this.requestRender();
    this.pendingModeTransition = undefined;
    this.modeDissolveActive = false;
    if (this.prepareOverlayTimer !== undefined) {
      clearTimeout(this.prepareOverlayTimer);
      this.prepareOverlayTimer = undefined;
    }
    this.cancelOrbitTour();
    this.cameraTransition?.cancel(false);
    const outgoingWarm = !(
      this.hardwareRenderer &&
      !this.immersive &&
      this.warmth?.isCold(this.currentViewKey())
    );
    const nextKey = viewKey(mode, exterior && mode === 'overview');
    const willPrepare = Boolean(
      this.hardwareRenderer && !this.immersive && this.warmth?.isCold(nextKey),
    );
    const animated = Boolean(this.hasRenderedFrame && !this.immersive && !prefersReducedMotion());
    if (
      (willPrepare || animated) &&
      this.hasRenderedFrame &&
      outgoingWarm &&
      !this.heldFrame?.active &&
      !this.modeSwitchHold
    ) {
      this.modeSwitchHold = this.holdImage(() => {
        this.modeSwitchHold = undefined;
      });
    } else if (!willPrepare && !animated) {
      if (this.modeSwitchHold) {
        const release = this.modeSwitchHold;
        this.modeSwitchHold = undefined;
        release(0);
      } else {
        this.heldFrame?.clearFading();
      }
    }
    if (walkDestination) {
      this.walk.position.set(
        walkDestination[0],
        groundElevationAt(this.level, this.site, walkDestination) + this.eyeHeight,
        walkDestination[1],
      );
    }
    if (this.immersive) {
      // The session ends asynchronously; `leaveImmersive` then restores this mode's camera.
      void this.headset.exit();
    }
    this.clearKeys();
    this.cancelCaptureRetry();
    stopOrbit(this.orbit);
    // Only leaving the visit frees the mouse: a stair re-enters it, still captured.
    if (mode !== 'walk' && document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.orbit.detachControl();
    this.walk.detachControl();
    this.currentMode = mode;
    this.currentExteriorView = exterior && mode === 'overview';
    this.exterior?.root.setEnabled(mode !== 'plan');
    this.updateRoofVisibility();
    this.updateOtherLevels();
    this.updateSky();
    this.setGoToMode(false);
    this.setMeasureMode(false);
    if (mode === 'walk') {
      this.scene.activeCamera = this.walk;
      this.walk.attachControl(this.canvas, true);
    } else {
      this.scene.activeCamera = this.orbit;
      this.orbit.attachControl(this.canvas, true);
      this.orbit.mode = mode === 'plan' ? Camera.ORTHOGRAPHIC_CAMERA : Camera.PERSPECTIVE_CAMERA;
      if (mode === 'plan') {
        this.framePlan();
      } else {
        this.orbit.lowerAlphaLimit = this.orbit.upperAlphaLimit = null;
        this.orbit.lowerRadiusLimit = 2;
        this.orbit.lowerBetaLimit = 0.03;
        this.orbit.upperBetaLimit = Math.PI * 0.48;
        if (stayingInOverview) {
          this.orbit.beta = Math.min(Math.PI * 0.48, Math.max(0.03, this.orbit.beta));
        } else {
          this.orbit.beta = 0.66;
          this.orbit.alpha = Math.PI * 0.66;
        }
        this.fitOverview();
      }
    }
    // The ambience is the only part of a mode change that can fail on a given
    // backend. It must not take the rest with it: the section plane, the cutaways
    // and the chrome all depend on this method reaching its end.
    try {
      this.updateLighting();
      this.updateInteriorAmbience();
      this.updateOrbitBloom();
    } catch (error) {
      console.info(
        `[visite] ambiance indisponible : ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    this.dimensions.forEach((mesh) => mesh.setEnabled(this.dimensionOn && mode !== 'walk'));
    this.house?.setPlanStyle?.(mode === 'plan' && !this.currentPlanColors);
    this.updateSection();
    this.updateCutaway();
    if (this.exteriorView && this.exteriorFrame && !stayingInOverview) {
      exteriorOverview(
        this.orbit,
        this.exteriorFrame,
        this.exteriorSubject,
        this.parcelInView,
        this.canvas.clientWidth,
        this.canvas.clientHeight,
      );
    }
    // Notify the host before capturing destination framing so Plan edit bars update planReserve first.
    this.onViewChange?.(mode);
    const shouldAnimate = Boolean(animated && !(mode === 'plan' && this.planReserve));
    const targetUpperRadius = this.orbit.upperRadiusLimit;
    let runModeTransition: (() => number) | undefined;
    if (shouldAnimate) {
      if (mode === 'walk') {
        // Visite uses a clean eye-level dissolve without plunging through walls or ceilings.
        runModeTransition = () => WALK_CROSSFADE_MS;
      } else {
        const destPose: OrbitPose = captureOrbitPose(this.orbit);
        let fromPose: OrbitPose | undefined;
        let duration = MODE_TRANSITION_MS;
        if (previousCameraIsWalk && previousWalk) {
          const destForWalk =
            mode === 'plan'
              ? planOverheadPose(
                  destPose.target,
                  destPose.orthoHalfHeight ?? 8,
                  OVERVIEW_FOV,
                  destPose.alpha,
                  0.02,
                )
              : destPose;
          const walkYaw = Math.atan2(-previousWalk.forward[2], -previousWalk.forward[0]);
          const yawOffset = Math.max(
            -0.35,
            Math.min(0.35, shortestAngleDelta(destForWalk.alpha, walkYaw)),
          );
          fromPose = {
            alpha: destForWalk.alpha + yawOffset,
            beta: Math.min(Math.PI * 0.46, destForWalk.beta + 0.1),
            radius: Math.max(2, destForWalk.radius * 0.84),
            target: [
              previousWalk.position[0] * 0.35 + destForWalk.target[0] * 0.65,
              destForWalk.target[1],
              previousWalk.position[2] * 0.35 + destForWalk.target[2] * 0.65,
            ],
            fov: OVERVIEW_FOV,
          };
          duration = WALK_EXIT_TRANSITION_MS;
        } else if (previousOrbit?.orthoHalfHeight !== undefined && mode === 'plan') {
          fromPose = previousOrbit;
          duration = PLAN_TRANSITION_MS;
        } else if (previousOrbit?.orthoHalfHeight !== undefined) {
          fromPose = planOverheadPose(
            previousOrbit.target,
            previousOrbit.orthoHalfHeight,
            OVERVIEW_FOV,
            previousOrbit.alpha,
            0.06,
          );
          duration = PLAN_MODE_TRANSITION_MS;
        } else if (previousOrbit) {
          fromPose = {
            ...previousOrbit,
            orthoHalfHeight: undefined,
            fov: OVERVIEW_FOV,
          };
          duration =
            mode === 'plan'
              ? PLAN_MODE_TRANSITION_MS
              : togglingExterior
                ? EXTERIOR_TOGGLE_MS
                : MODE_TRANSITION_MS;
        }
        if (fromPose) {
          if (mode === 'overview') {
            const targetPose: OrbitPose = {
              ...destPose,
              orthoHalfHeight: undefined,
              fov: OVERVIEW_FOV,
            };
            const restoreOverviewLimits = () => {
              if (!this.orbit || this.modeSwitchToken !== switchToken) return;
              this.orbit.fov = OVERVIEW_FOV;
              this.orbit.lowerRadiusLimit = 2;
              this.orbit.upperRadiusLimit = targetUpperRadius;
              this.orbit.lowerBetaLimit = 0.03;
              this.orbit.upperBetaLimit = Math.PI * 0.48;
              this.orbit.resetViewHistory?.();
              if (this.mode === 'overview' && !this.exteriorView) this.updateCutaway();
              this.requestRender();
              this.onViewSettled?.();
            };
            runModeTransition = () => {
              if (!this.orbit) return 0;
              this.orbit.lowerRadiusLimit = 0.2;
              this.orbit.lowerBetaLimit = 0.001;
              this.orbit.upperBetaLimit = Math.PI * 0.72;
              this.orbit.upperRadiusLimit = Math.max(
                targetUpperRadius ?? 60,
                fromPose.radius * 1.1,
                targetPose.radius * 1.1,
              );
              this.cameraTransition?.start(this.orbit, fromPose, targetPose, this.aspectRatio(), {
                duration,
                easing: 'inOut',
                reducedMotion: false,
                immersive: false,
                onComplete: restoreOverviewLimits,
                onCancel: restoreOverviewLimits,
              });
              if (this.mode === 'overview' && !this.exteriorView) this.updateCutaway();
              return 0;
            };
          } else if (mode === 'plan') {
            const finalPlanPose = destPose;
            const stayOrtho = !previousCameraIsWalk && previousOrbit?.orthoHalfHeight !== undefined;
            const overheadPose = stayOrtho
              ? finalPlanPose
              : planOverheadPose(
                  finalPlanPose.target,
                  finalPlanPose.orthoHalfHeight ?? 8,
                  OVERVIEW_FOV,
                  finalPlanPose.alpha,
                  0.02,
                );
            const finalizePlan = () => {
              if (!this.orbit || this.modeSwitchToken !== switchToken) return;
              this.orbit.mode = Camera.ORTHOGRAPHIC_CAMERA;
              this.orbit.fov = OVERVIEW_FOV;
              this.orbit.lowerRadiusLimit = 2;
              this.orbit.upperRadiusLimit = targetUpperRadius;
              this.orbit.lowerAlphaLimit = this.orbit.upperAlphaLimit = finalPlanPose.alpha;
              this.orbit.lowerBetaLimit = this.orbit.upperBetaLimit = 0.001;
              applyOrbitPose(this.orbit, finalPlanPose, this.aspectRatio());
              this.orbit.getViewMatrix(true);
              this.orbit.getProjectionMatrix(true);
              this.requestRender();
              this.onViewSettled?.();
            };
            runModeTransition = () => {
              if (!this.orbit) return 0;
              if (stayOrtho) {
                if (posesClose(fromPose, finalPlanPose)) return 0;
                this.cameraTransition?.start(
                  this.orbit,
                  fromPose,
                  finalPlanPose,
                  this.aspectRatio(),
                  {
                    duration,
                    easing: 'inOut',
                    reducedMotion: false,
                    immersive: false,
                    onComplete: finalizePlan,
                    onCancel: finalizePlan,
                  },
                );
                return 0;
              }
              this.orbit.mode = Camera.PERSPECTIVE_CAMERA;
              this.orbit.lowerAlphaLimit = this.orbit.upperAlphaLimit = null;
              this.orbit.lowerBetaLimit = 0.001;
              this.orbit.upperBetaLimit = Math.PI * 0.72;
              this.orbit.lowerRadiusLimit = 0.2;
              this.orbit.upperRadiusLimit = Math.max(
                targetUpperRadius ?? 60,
                fromPose.radius * 1.1,
                overheadPose.radius * 1.1,
              );
              this.cameraTransition?.start(this.orbit, fromPose, overheadPose, this.aspectRatio(), {
                duration,
                easing: 'inOut',
                reducedMotion: false,
                immersive: false,
                onComplete: finalizePlan,
                onCancel: finalizePlan,
              });
              return 0;
            };
          }
        }
      }
    }
    if (!shouldAnimate && !willPrepare && this.modeSwitchHold) {
      const release = this.modeSwitchHold;
      this.modeSwitchHold = undefined;
      release(0);
    }
    if (willPrepare || this.preparing) {
      this.pendingModeTransition = runModeTransition;
    } else {
      const crossfadeMs = runModeTransition ? runModeTransition() : 0;
      const releaseHold = this.modeSwitchHold;
      this.modeSwitchHold = undefined;
      if (releaseHold) {
        if (this.engine.getRenderWidth() > 0 && this.engine.getRenderHeight() > 0) {
          this.scene.render();
        }
        if (crossfadeMs > 0 && !this.cameraTransition?.active) {
          this.modeDissolveActive = true;
          releaseHold(crossfadeMs, () => {
            if (this.modeSwitchToken !== switchToken) return;
            this.modeDissolveActive = false;
            this.onViewSettled?.();
          });
        } else {
          releaseHold(crossfadeMs);
          if (!this.cameraTransition?.active) this.onViewSettled?.();
        }
      } else if (!this.cameraTransition?.active) {
        this.onViewSettled?.();
      }
    }
    return true;
  }

  private currentViewKey(): string {
    return viewKey(this.mode, this.exteriorView);
  }

  private async prepareView() {
    const scene = this.scene;
    const key = this.currentViewKey();
    const first = this.warmth.untouched;
    const preparedToken = this.modeSwitchToken;
    this.preparing = true;
    shaderLog.markView(key, 'start', pluginSummary(scene.materials));
    const progress = new PreparationProgress();
    if (this.prepareOverlayTimer !== undefined) {
      clearTimeout(this.prepareOverlayTimer);
      this.prepareOverlayTimer = undefined;
    }
    this.onPreparingProgress?.(0);
    // Start-up prepares immediately behind the full-screen veil (unless an external rebuild
    // already holds the picture); later cold view switches hold the prior frame silently first
    // and only reveal the loading spinner if shader linking runs longer than SLOW_PREPARE_OVERLAY_MS.
    if (first) {
      if (!this.heldFrame?.active) this.onPreparing?.(true, true);
    } else if (!this.heldFrame?.active || this.modeSwitchHold) {
      this.prepareOverlayTimer = setTimeout(() => {
        this.prepareOverlayTimer = undefined;
        if (this.preparing && scene === this.scene && !scene.isDisposed) {
          this.onPreparing?.(true, false);
        }
      }, SLOW_PREPARE_OVERLAY_MS);
    }
    // Programs that existed before this preparation are not its work.
    const effects = () =>
      (this.engine as unknown as { _compiledEffects?: Record<string, { isReady(): boolean }> })
        ._compiledEffects ?? {};
    const before = new Set(Object.keys(effects()));
    try {
      await nextPaint();
      if (scene !== this.scene || scene.isDisposed || key !== this.currentViewKey()) return;
      let image = 0;
      // Keep the view's lighting while drawing both wall material variants and restoring its cut.
      const variants: Array<WallDisplay | undefined> =
        key === 'overview' &&
        (this.wallDisplay ?? 'auto') === 'auto' &&
        this.sectionHeight === undefined
          ? ['full', 'low', undefined]
          : [undefined];
      let variant = 0;
      const selectVariant = () => {
        const mode = variants[variant];
        if (mode) this.wallCutaway?.apply(mode, [this.orbit.position.x, this.orbit.position.z]);
        else this.updateCutaway();
        this.shadowRefresh?.invalidate();
      };
      // Ask for every state's programs at once: the driver links them side by side rather
      // than one state after the other (#383).
      for (variant = 1; variant < variants.length; variant++) {
        selectVariant();
        scene.render();
      }
      variant = 0;
      selectVariant();
      await warmFrames({
        renderFrame: () => {
          if (scene !== this.scene || scene.isDisposed) return;
          scene.render();
          this.updateOrbitBloom();
          const fresh = Object.entries(effects()).filter(([key]) => !before.has(key));
          this.onPreparingProgress?.(
            progress.update(
              variant,
              variants.length,
              fresh.filter(([, effect]) => effect.isReady()).length,
              fresh.length,
            ),
          );
          shaderLog.mark(
            `  image ${++image} · effets ${shaderLog.effectCount} · prêts ${this.engine.areAllEffectsReady()} · ombre ${this.shadowRefresh?.settled ?? '-'} · attente ${scene.getWaitingItemsCount()} · actifs ${scene.getActiveMeshes().length}`,
          );
        },
        // Not only the effects: a receiver relinks once the sun shadow map is ready,
        // which only happens after its own settling frames.
        effectsReady: () =>
          scene !== this.scene ||
          scene.isDisposed ||
          (this.engine.areAllEffectsReady() &&
            (this.shadowRefresh?.settled ?? true) &&
            scene.getWaitingItemsCount() === 0),
        nextVariant: () => {
          if (
            scene !== this.scene ||
            scene.isDisposed ||
            key !== this.currentViewKey() ||
            ++variant >= variants.length
          )
            return false;
          selectVariant();
          return true;
        },
      });
    } catch (error) {
      console.info(
        `[vue] préchauffage des shaders interrompu : ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      if (this.prepareOverlayTimer !== undefined) {
        clearTimeout(this.prepareOverlayTimer);
        this.prepareOverlayTimer = undefined;
      }
      // A scene replaced meanwhile has released its effects: it stays cold.
      if (scene === this.scene && !scene.isDisposed) {
        this.updateCutaway();
        if (key === this.currentViewKey()) this.warmth.markWarm(key);
      }
      shaderLog.markView(key, 'end', pluginSummary(scene.materials));
      this.preparing = false;
      this.requestRender();
      this.onPreparingProgress?.(1);
      this.onPreparing?.(false, first);
      const nextCold = Boolean(
        scene === this.scene &&
        !scene.isDisposed &&
        this.hardwareRenderer &&
        !this.immersive &&
        this.warmth.isCold(this.currentViewKey()),
      );
      if (nextCold) return;
      const settleToken = this.modeSwitchToken;
      if (this.modeSwitchHold) {
        const releaseHold = this.modeSwitchHold;
        this.modeSwitchHold = undefined;
        const runPending = this.pendingModeTransition;
        this.pendingModeTransition = undefined;
        if (scene === this.scene && !scene.isDisposed) {
          const crossfadeMs = runPending ? runPending() : 0;
          if (this.engine.getRenderWidth() > 0 && this.engine.getRenderHeight() > 0) {
            this.scene.render();
          }
          if (crossfadeMs > 0 && !this.cameraTransition?.active) {
            this.modeDissolveActive = true;
            releaseHold(crossfadeMs, () => {
              if (this.modeSwitchToken !== settleToken) return;
              this.modeDissolveActive = false;
              this.onViewSettled?.();
            });
          } else {
            releaseHold(crossfadeMs);
            if (!this.cameraTransition?.active) this.onViewSettled?.();
          }
        } else {
          releaseHold(0);
        }
      } else if (!first || this.modeSwitchToken !== preparedToken) {
        this.pendingModeTransition = undefined;
        if (!this.cameraTransition?.active) this.onViewSettled?.();
      }
    }
  }

  /**
   * Keeps the picture on screen across a scene rebuild, until the new scene has drawn it
   * complete; `done` then drops what was held over it. Returns the early release.
   */
  holdImage(done: () => void): (fadeMs?: number, onFaded?: () => void) => void {
    if (this.engine.getRenderWidth() > 0 && this.engine.getRenderHeight() > 0) {
      this.scene.render();
    }
    this.heldFrame ??= new HeldFrame(this.canvas);
    return this.heldFrame.hold(done);
  }

  /** Resolves once the current view is drawn for real; gives up after `timeoutMs`. */
  async whenReady(timeoutMs = 20000): Promise<void> {
    const end = performance.now() + timeoutMs;
    while (
      this.scene &&
      this.hardwareRenderer &&
      (this.preparing || this.warmth.isCold(this.currentViewKey())) &&
      performance.now() < end
    )
      await new Promise((resolve) => setTimeout(resolve, 16));
  }

  captureMouse() {
    this.dismissModeDissolve(false);
    this.finishCameraTransition();
    this.canvas.focus();
    this.cancelCaptureRetry();
    try {
      const result = this.canvas.requestPointerLock();
      if (result && typeof result.catch === 'function')
        result.catch(() => this.scheduleCaptureRetry());
    } catch {
      this.scheduleCaptureRetry();
    }
  }

  /**
   * Chromium refuses a new capture for about a second after the pointer lock
   * left through the keyboard (Escape): a request inside that window rejects.
   * Retry once at the end of the window, while the click's activation still
   * holds; only a second failure is reported to the user.
   */
  private scheduleCaptureRetry() {
    this.captureRetry = window.setTimeout(() => {
      this.captureRetry = undefined;
      if (this.mode !== 'walk' || this.paused || document.pointerLockElement === this.canvas)
        return;
      try {
        const result = this.canvas.requestPointerLock();
        if (result && typeof result.catch === 'function')
          result.catch(() => this.onPointerLockError?.());
      } catch {
        this.onPointerLockError?.();
      }
    }, 1300);
  }

  private cancelCaptureRetry() {
    if (this.captureRetry === undefined) return;
    window.clearTimeout(this.captureRetry);
    this.captureRetry = undefined;
  }

  /** A previous interrupted furniture gesture must not strand the orbit controls. */
  private recoverOrbitControls(event: PointerEvent) {
    if (!this.scene || this.mode === 'walk' || this.paused || ![0, 2].includes(event.button))
      return;
    this.canvas.focus({ preventScroll: true });
    if (this.orbit.inputs.attachedToElement) return;
    const rect = this.canvas.getBoundingClientRect();
    const hit = this.scene.pick(event.clientX - rect.left, event.clientY - rect.top);
    if (hit?.pickedMesh?.metadata?.kind === 'furniture') return;
    this.orbit.attachControl(this.canvas, true);
  }

  focusRoom(id: string, enter = false) {
    const room = this.level.rooms.find((r) => r.id === id);
    if (!room) return;
    if (enter || this.mode === 'walk') {
      // A room without viewpoint is never a destination, not even through a neighbour.
      const point = room.viewpoint && findVisitDestination(this.scene, this.level, room.viewpoint);
      if (!point) {
        this.onDestinationRejected?.();
        return;
      }
      if (enter && this.mode !== 'walk' && !this.setMode('walk', false, point)) return;
      this.walk.position.set(
        point[0],
        floorElevationAt(this.level, point) + this.eyeHeight,
        point[1],
      );
      this.walk.rotation.set(
        0,
        cameraYaw(this.level.spawn.yaw, this.scene.useRightHandedSystem),
        0,
      );
      this.walk.cameraDirection.setAll(0);
    }
    this.house.highlights.forEach((m, key) => m.setEnabled(this.mode !== 'walk' && key === id));
  }

  /**
   * Preview rotation: shows the drag gesture without changing the target or the framing.
   * Any interaction with the scene interrupts it.
   */
  tourOrbit(radians = Math.PI / 3, duration = 1800) {
    if (this.mode !== 'overview' || this.exteriorView || !this.orbit) return false;
    this.finishCameraTransition();
    stopOrbit(this.orbit);
    // The motion is decorative: without animation, the rotation stays immediate.
    const immediate = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.orbitTour = {
      from: this.orbit.alpha,
      to: this.orbit.alpha + radians,
      start: performance.now(),
      duration: immediate ? 0 : duration,
    };
    this.canvas.dataset.orbitTour = 'running';
    this.canvas.dataset.orbitTourAngle = '0';
    if (immediate) this.stepOrbitTour();
    return true;
  }

  private cancelOrbitTour() {
    if (this.orbitTour) this.canvas.dataset.orbitTour = 'cancelled';
    this.orbitTour = undefined;
  }

  private aspectRatio(): number {
    const width = Math.max(1, this.canvas?.clientWidth || 1);
    const height = Math.max(1, this.canvas?.clientHeight || 1);
    return width / height;
  }

  private stepCameraTransition() {
    if (!this.orbit) return;
    this.cameraTransition?.step(this.orbit, this.aspectRatio());
  }

  private cancelCameraTransition() {
    if (!this.cameraTransition?.active) return;
    this.cameraTransition.cancel();
    this.orbit?.resetViewHistory?.();
    if (this.mode === 'plan' && this.orbit?.orthoTop && this.level && this.canvas) {
      const baseHalfHeight = planFraming(
        this.level,
        this.canvas.clientWidth,
        this.canvas.clientHeight,
        this.planReserve,
      ).halfHeight;
      if (baseHalfHeight > 0) this.planZoom = this.orbit.orthoTop / baseHalfHeight;
    }
  }

  private finishCameraTransition() {
    if (!this.orbit || !this.cameraTransition?.finish(this.orbit, this.aspectRatio())) return;
    this.orbit.resetViewHistory?.();
    if (this.mode === 'overview' && !this.exteriorView) this.updateCutaway();
  }

  private stepOrbitTour() {
    const tour = this.orbitTour;
    if (!tour || !this.orbit) return;
    const progress =
      tour.duration <= 0 ? 1 : Math.min(1, (performance.now() - tour.start) / tour.duration);
    const eased = progress * progress * (3 - 2 * progress);
    this.orbit.alpha = tour.from + (tour.to - tour.from) * eased;
    this.canvas.dataset.orbitTourAngle = String(this.orbit.alpha - tour.from);
    if (progress >= 1) {
      this.orbitTour = undefined;
      this.canvas.dataset.orbitTour = 'complete';
    }
  }

  reset() {
    const transitioning = Boolean(this.cameraTransition?.active);
    this.cancelOrbitTour();
    this.dismissModeDissolve(false);
    const before =
      !transitioning &&
      this.hasRenderedFrame &&
      !this.immersive &&
      this.mode !== 'walk' &&
      !(this.mode === 'plan' && this.planReserve) &&
      this.orbit
        ? captureOrbitPose(this.orbit)
        : undefined;
    this.cameraTransition?.cancel(false);
    stopOrbit(this.orbit);
    const destination = findVisitDestination(this.scene, this.level, this.level.spawn.position);
    if (!destination && this.mode === 'walk') {
      this.setMode('overview');
      this.onDestinationRejected?.();
    }
    const point = destination ?? this.level.spawn.position;
    this.walk.position.set(
      point[0],
      floorElevationAt(this.level, point) + this.eyeHeight,
      point[1],
    );
    this.walk.rotation.set(0, cameraYaw(this.level.spawn.yaw, this.scene.useRightHandedSystem), 0);
    this.walk.cameraDirection.setAll(0);
    const extent = bounds(this.level.outline);
    this.orbit.setTarget(
      new Vector3(extent.center[0], this.level.elevation + 0.35, extent.center[1]),
      false,
      true,
      true,
    );
    this.orbit.radius = Math.max(extent.width, extent.depth) * 1.9;
    if (this.mode === 'plan') {
      this.framePlan();
    } else if (this.mode === 'overview') {
      this.orbit.lowerRadiusLimit = 2;
      this.orbit.alpha = Math.PI * 0.66;
      this.orbit.beta = 0.66;
      this.fitOverview();
    }
    if (before && this.orbit && (this.mode === 'plan' || this.mode === 'overview')) {
      this.cameraTransition?.start(
        this.orbit,
        before,
        captureOrbitPose(this.orbit),
        this.aspectRatio(),
        {
          duration: this.mode === 'plan' ? PLAN_TRANSITION_MS : DEFAULT_TRANSITION_MS,
          reducedMotion: prefersReducedMotion(),
          immersive: Boolean(this.immersive),
        },
      );
      if (this.mode === 'overview' && !this.exteriorView) this.updateCutaway();
    }
    this.clearKeys();
    this.requestRender();
  }

  /**
   * E or a click in the visit: the door ahead opens or closes, the stair ahead is taken.
   * A click that is not made with a captured mouse never changes floor.
   */
  private useAhead(stairs: boolean) {
    const hit = this.scene.pickWithRay(this.walk.getForwardRay(WALK_REACH));
    const metadata = hit?.pickedMesh?.metadata;
    if (metadata?.kind === 'door') this.toggleDoor(metadata.id);
    else if (stairs && metadata?.kind === 'stair') this.takeStair(metadata.id, metadata.direction);
  }

  /**
   * The visit takes a stair: the arrival level replaces the displayed one inside the same
   * scene (a headset session belongs to the scene and survives), and the visitor lands past
   * the flight, facing the way it was walked. A flight `walked` on screen changes the floor
   * under the visitor, who keeps place, heading and held keys. False when the stair leads
   * nowhere modelled.
   */
  takeStair(stairId: string, direction: StairDirection, walked = false): boolean {
    const project = this.loadedProject;
    if (!project || !this.scene || this.mode !== 'walk') return false;
    const passage = stairPassage(project, this.level, stairId, direction);
    const next = passage && project.levels.find((level) => level.id === passage.levelId);
    if (!passage || !next) return false;
    this.cancelOrbitTour();
    if (!walked) this.clearKeys();
    // A floor already drawn beside the visitor brings its shaders along: no preparation to wait for.
    const preloaded = this.otherLevels.some((built) => built.level.id === next.id);
    this.releaseLevels();
    this.level = next;
    this.buildLevels(project, next);
    this.buildLevelOverlays();
    refreshFixtureLights(this.scene);
    this.cutawaySelection = '';
    this.aim.forget();
    // The host mounts the new level's furniture before the landing is checked against it.
    this.onLevelChange?.(next.id);
    const arrival = findVisitDestination(this.scene, next, passage.arrival) ?? passage.arrival;
    const yaw = yawFromDirection(new Vector3(passage.heading[0], 0, passage.heading[1]));
    const immersive = this.immersive;
    if (immersive) {
      immersive.arrive(arrival, yaw);
      this.refreshDisplayedLevel();
    } else if (walked) {
      if (!preloaded) this.warmth.reset();
      this.refreshDisplayedLevel();
    } else {
      // A level never drawn is a new set of shaders: the walk is prepared again behind the overlay.
      if (!preloaded) this.warmth.reset();
      this.walk.rotation.set(0, yaw, 0);
      this.walk.cameraDirection.setAll(0);
      this.setMode('walk', false, arrival);
    }
    this.requestRender();
    return true;
  }

  /** Walking up to the top of a flight, or half way down one going down, takes it. */
  private walkedOntoStair() {
    const project = this.loadedProject;
    if (!project || this.stairPending) return;
    const { x, z, y } = this.walk.position;
    const feet = y - walkEyeHeight(this.walk) - groundElevationAt(this.level, this.site, [x, z]);
    const passage = stairTrigger(project, this.level, [x, z], feet);
    if (!passage) return;
    // The rebuild disposes and creates meshes: it runs between two images, like E, never inside one.
    const from = this.level;
    this.stairPending = true;
    setTimeout(() => {
      this.stairPending = false;
      try {
        if (this.scene && this.mode === 'walk' && this.level === from)
          this.takeStair(passage.stairId, passage.direction, true);
      } catch (error) {
        console.error('[visite] escalier impossible', error);
      }
    }, 0);
  }

  /** What `setMode` would redo for the displayed level, without leaving the headset. */
  private refreshDisplayedLevel() {
    this.updateRoofVisibility();
    this.updateOtherLevels();
    try {
      this.updateLighting();
      this.updateInteriorAmbience();
    } catch (error) {
      console.info(
        `[visite] ambiance indisponible : ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    this.dimensions.forEach((mesh) => mesh.setEnabled(false));
    this.updateSection();
    this.updateCutaway();
  }

  toggleDoor(id: string) {
    const door =
      this.house.doors.find((d) => d.id === id) ?? this.exterior?.gates.find((g) => g.id === id);
    if (door) {
      door.open = !door.open;
      door.target = door.open ? 1 : 0;
    }
  }

  setInteriorDoors(open: boolean) {
    this.house.doors
      .filter((d) => !d.exterior)
      .forEach((d) => {
        d.open = open;
        d.target = open ? 1 : 0;
      });
  }

  setLights(enabled: boolean) {
    this.lightOn = enabled;
    this.updateLighting();
  }

  pickWallFace(clientX: number, clientY: number) {
    const rect = this.canvas.getBoundingClientRect();
    return pickWallFace(
      this.scene,
      this.level,
      this.house.wallNodes,
      clientX - rect.left,
      clientY - rect.top,
    );
  }

  pickSurfaceColor(clientX: number, clientY: number, defaultWallColor: string) {
    const rect = this.canvas.getBoundingClientRect();
    return pickSurfaceColor(
      this.scene,
      this.level,
      this.house.wallNodes,
      clientX - rect.left,
      clientY - rect.top,
      defaultWallColor,
    );
  }

  /**
   * A room's `wallColor` changed on the displayed level: only its paint is rebuilt, then
   * the façade cutaway, which must know the new meshes to clip them with their walls.
   */
  repaintWalls() {
    if (!this.house || !this.materials) return;
    this.wallCutaway?.dispose();
    this.wallCutaway = undefined;
    this.house.paint.forEach((mesh) => mesh.dispose());
    this.house.paint = buildWallPaint(
      this.level,
      this.scene,
      this.materials,
      this.house.wallNodes,
      this.house.wallPieces,
    );
    this.wallCutaway = buildWallCutaway(this.scene, this.level);
    this.cutawaySelection = '';
    this.updateCutaway();
    this.shadowRefresh?.invalidate();
    this.requestRender();
  }
  setDimensions(enabled: boolean) {
    this.dimensionOn = enabled;
    this.dimensions.forEach((m) => m.setEnabled(enabled && this.mode !== 'walk'));
  }
  setPaused(paused: boolean) {
    this.paused = paused;
    this.clearKeys();
  }

  /** The display settings the viewer keeps across `load()` and a stair; the app sets them on a user change. */
  get displaySettings() {
    return {
      eyeHeight: this.eyeHeight,
      wallDisplay: this.wallDisplay,
      sectionHeight: this.sectionHeight,
    };
  }

  setEyeHeight(heightMeters: number) {
    this.eyeHeight = applyEyeHeight(
      this.walk,
      this.level,
      heightMeters,
      groundElevationAt(this.level, this.site, [this.walk.position.x, this.walk.position.z]),
    );
    return this.eyeHeight;
  }

  setWalkSpeed(metersPerSecond: number) {
    this.walkSpeed = Number.isFinite(metersPerSecond)
      ? Math.max(1, Math.min(5, metersPerSecond))
      : DEFAULT_WALK_SPEED;
    return this.walkSpeed;
  }

  setLookSensitivity(multiplier: number) {
    this.lookSensitivity = applyLookSensitivity(this.walk, multiplier);
    return this.lookSensitivity;
  }

  setGoToMode(enabled: boolean) {
    this.goToMode = enabled && this.mode !== 'walk';
    if (this.goToMode) this.setMeasureMode(false);
    this.canvas.classList.toggle('going-to', this.goToMode);
    this.canvas.style.cursor = this.goToMode ? 'crosshair' : '';
  }

  /** Start a visit at a clear floor point; this is a viewpoint change, not an automatic walk. */
  goTo(point: Point2) {
    if (!isSceneVisitDestination(this.scene, this.level, point)) return false;
    if (!this.setMode('walk', false, point)) return false;
    this.walk.cameraDirection.setAll(0);
    this.canvas.focus();
    const room = this.level.rooms.find((r) => pointInPolygon(point, r.polygon));
    if (room) this.onSelectRoom?.(room.id);
    this.onDestination?.(point);
    return true;
  }

  setExteriorView(enabled: boolean) {
    return this.setMode('overview', enabled);
  }

  setPlanColors(colors: boolean) {
    if (this.currentPlanColors === colors) return;
    this.currentPlanColors = colors;
    if (!this.scene) return;
    this.house?.setPlanStyle?.(this.mode === 'plan' && !this.currentPlanColors);
    this.updateSky();
    this.updateSection();
    this.requestRender();
    this.onAmbienceChange?.();
  }

  /**
   * The roof is what makes the house whole from outside: the maison fermée state shows
   * it, and so does the visit, which can now step out onto the parcel. Inside, the
   * ceiling hides it.
   */
  /**
   * Vue 3D stacks the levels under the displayed one, which stays on top with its
   * cutaway; the maison fermée state shows every level, seen through the windows and roof windows.
   * Plan and Visite keep the displayed level alone.
   */
  private updateOtherLevels() {
    this.house?.stairsDown?.forEach((step) => step.setEnabled(this.mode === 'walk'));
    for (const { level, house } of this.otherLevels ?? []) {
      house.root.setEnabled(this.shows(level));
      // In the visit, the floor above is seen up the stairwell: it is a room with its ceiling.
      house.ceiling.setEnabled(this.mode === 'walk');
    }
    this.levelsPending = Boolean(
      this.loadedProject?.levels.some(
        (level) =>
          level.id !== this.level.id &&
          this.shows(level) &&
          !this.otherLevels.some((built) => built.level.id === level.id),
      ),
    );
    this.shadowRefresh?.invalidate();
  }

  /** Whether the view shows another level stacked with the displayed one. */
  private shows(level: Level): boolean {
    // The visit keeps the floors above and below built, so a climb never meets an empty storey.
    if (this.mode === 'walk') {
      const project = this.loadedProject;
      return (
        !!project &&
        (levelAbove(project, this.level)?.id === level.id ||
          levelBelow(project, this.level)?.id === level.id)
      );
    }
    return (
      this.mode === 'overview' && (this.exteriorView || level.elevation < this.level.elevation)
    );
  }

  private buildPendingLevels() {
    const project = this.loadedProject;
    if (!project || !this.materials) return;
    for (const other of project.levels) {
      if (other.id === this.level.id || !this.shows(other)) continue;
      if (this.otherLevels.some((built) => built.level.id === other.id)) continue;
      const house = buildHouse(
        other,
        this.scene,
        this.materials,
        undefined,
        levelAbove(project, other)?.floorVoids ?? [],
        roofWindowWells(project, other),
        stairsDown(project, other),
        false,
        project,
      );
      for (const mesh of house.root.getChildMeshes()) {
        mesh.isPickable = false;
        mesh.checkCollisions = false;
        // Floor picks use their own predicate, which ignores `isPickable`.
        mesh.metadata = { otherLevel: other.id };
      }
      this.otherLevels.push({ level: other, house });
    }
    // The fixture assignment lists every mesh it lights or excludes: the new ones included.
    refreshFixtureLights(this.scene);
    this.updateOtherLevels();
  }

  private updateRoofVisibility() {
    const visible = this.mode === 'walk' || (this.exteriorView && this.mode === 'overview');
    this.exterior?.roofMeshes.forEach((mesh) => mesh.setEnabled(visible));
    this.shadowRefresh?.invalidate();
  }

  /**
   * What the visit did with its own ambience, for the diagnostic report. The
   * occlusion is created on entering the visit, so an absent pipeline outside the
   * visit means "not asked for", not "failed".
   */
  get ambience(): { environment: boolean; occlusion: OcclusionState } {
    return (
      this.viewEffects?.status(this.mode === 'walk') ?? {
        environment: false,
        occlusion: this.mode === 'walk' ? 'unavailable' : 'idle',
      }
    );
  }

  private fitOverview() {
    // The plot only enters the computation in the maison fermée state: the coupe frames
    // on the level, as before.
    const frame = this.exteriorView && this.exteriorFrame ? this.exteriorFrame : this.level;
    fitOverview(
      this.orbit,
      frame,
      this.canvas.clientWidth,
      this.canvas.clientHeight,
      this.exteriorView && this.exteriorFrame ? this.parcelInView : undefined,
    );
  }

  setCutaway(enabled: boolean) {
    this.setWallDisplay(enabled ? 'auto' : 'full');
  }

  setWallDisplay(mode: WallDisplay) {
    this.requestRender();
    this.wallDisplay = mode;
    this.updateCutaway();
    this.updateShadowPolicy();
  }

  setSectionHeight(height: number | undefined) {
    this.requestRender();
    this.sectionHeight = height;
    this.updateSection();
    this.updateCutaway();
    this.updateShadowPolicy();
  }

  setSolar(position?: SolarPosition) {
    this.requestRender();
    this.solarPosition = position;
    this.updateLighting();
  }

  /**
   * The sky everywhere but the plan, which keeps its flat background, and a
   * headset, where a screen-space gradient would turn with the head. Brighter in
   * Visite, where the view through a window is meant to bloom.
   */
  private updateSky() {
    this.walkHorizon?.setEnabled(this.mode === 'walk');
    if (this.scene) {
      this.scene.clearColor =
        this.mode === 'plan' && !this.currentPlanColors
          ? new Color4(0.957, 0.957, 0.941, 0)
          : new Color4(0.918, 0.925, 0.906, 0);
    }
    if (!this.sky) return;
    this.sky.isEnabled = this.mode !== 'plan' && !this.immersive;
    const gain = this.mode === 'walk' ? WALK_SKY_GAIN : 1;
    this.sky.color.set(gain, gain, gain, 1);
  }

  private updateShadowPolicy() {
    if (!this.scene) return;
    // Every caller changed the mode, the cut, the sun or the walls on show.
    this.shadowRefresh?.invalidate();
    const explicitSection = this.sectionHeight !== undefined && Number.isFinite(this.sectionHeight);
    // The headset has no sun shadows: their lookup is too costly for a Quest 2, and the
    // 1024 px map's soft, jagged edges show more in a headset than on a screen.
    const suppressed =
      !!this.immersive ||
      this.mode === 'plan' ||
      (this.mode === 'overview' &&
        !this.exteriorView &&
        !explicitSection &&
        (this.wallDisplay ?? 'auto') !== 'full');
    this.lighting?.suppressShadows(suppressed);
  }

  private updateSection() {
    const height =
      this.sectionHeight ??
      (this.mode === 'plan' ? Math.min(1.2, this.level.ceilingHeight - 0.1) : undefined);
    this.scene.clipPlane =
      this.mode === 'walk' || this.exteriorView ? null : sectionPlane(this.level, height);
    this.planOpenings?.setVisible(this.mode === 'plan', height, {
      poche: !this.currentPlanColors,
    });
  }

  private updateCutaway() {
    if (!this.scene || !this.level || !this.orbit) return;
    this.wallCutaway ??= buildWallCutaway(this.scene, this.level);
    const camera: Point2 = [this.orbit.position.x, this.orbit.position.z];
    const active = this.mode === 'overview' && !this.exteriorView;
    const explicitSection = this.sectionHeight !== undefined && Number.isFinite(this.sectionHeight);
    let selected: ReadonlySet<string>;
    if (this.scene.clipPlane && (!active || explicitSection)) {
      this.wallCutaway.holdForSection(this.scene.clipPlane);
      selected = new Set();
    } else
      selected = this.wallCutaway.apply(
        active && !explicitSection ? (this.wallDisplay ?? 'auto') : 'full',
        camera,
      );
    // Only a different set of cut walls changes the casters.
    const selection = [...selected].join('|');
    if (selection !== this.cutawaySelection) {
      this.cutawaySelection = selection;
      this.shadowRefresh?.invalidate();
    }
    if (this.mode !== 'plan') {
      this.planOpenings?.setVisible(
        active && (explicitSection || selected.size > 0),
        explicitSection ? this.sectionHeight : AUTO_CUT_HEIGHT,
        {
          markers: false,
          wallIds: explicitSection ? undefined : selected,
          continuous: true,
        },
      );
    }
  }

  /** The level's floor plane under a canvas pixel, in plan coordinates. */
  groundPoint(x: number, y: number): Point2 | undefined {
    const camera = this.scene.activeCamera;
    if (!camera) return;
    const ray = this.scene.createPickingRay(x, y, Matrix.Identity(), camera);
    if (Math.abs(ray.direction.y) < 1e-9) return;
    const t = (this.level.elevation - ray.origin.y) / ray.direction.y;
    return [ray.origin.x + t * ray.direction.x, ray.origin.z + t * ray.direction.z];
  }

  /** Plan metres covered by one CSS pixel of the canvas, for on-screen snap distances. */
  planMetresPerPixel() {
    const width = (this.orbit.orthoRight ?? 0) - (this.orbit.orthoLeft ?? 0);
    return width > 0 && this.canvas.clientWidth > 0 ? width / this.canvas.clientWidth : 0.01;
  }

  setMeasureMode(enabled: boolean) {
    this.measureMode = enabled && this.mode !== 'walk';
    if (this.measureMode) this.setGoToMode(false);
    this.canvas.classList.toggle('measuring', this.measureMode);
    if (!this.measureMode) this.measureTool?.cancel();
  }

  /**
   * Screen overlays project through the unjittered camera. The temporal pipeline writes
   * its sample offset into the camera's cached projection matrix; the still image is the
   * average of those offsets, so a label or a measure tag read through the jittered matrix
   * trembles on every settle frame. The cached matrix is put back so the next geometry
   * pass keeps its own sample.
   */
  private overlayTransform(): Matrix {
    const camera = this.scene.activeCamera!;
    const jittered = camera.getProjectionMatrix().clone();
    const clean = camera.getProjectionMatrix(true).clone();
    camera.getProjectionMatrix().copyFrom(jittered);
    return camera.getViewMatrix().multiply(clean);
  }

  project(point: Point2, height = 0.04) {
    return this.projector()(point, height);
  }

  /**
   * `project` for many points of one frame: the camera transform and the canvas size are
   * read once. Each `project` recomputes the projection matrix and reads the canvas's
   * client size, which after a label's style write forces a layout: the Plan labels
   * paid it once per room and per corner, every frame.
   */
  projector(): (point: Point2, height?: number) => { x: number; y: number; visible: boolean } {
    const camera = this.scene.activeCamera!;
    const renderWidth = this.engine.getRenderWidth();
    const renderHeight = this.engine.getRenderHeight();
    const viewport = camera.viewport.toGlobal(renderWidth, renderHeight);
    const transform = this.overlayTransform();
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    const elevation = this.level.elevation;
    const world = new Vector3();
    const v = new Vector3();
    return (point, pointHeight = 0.04) => {
      world.set(point[0], elevation + pointHeight, point[1]);
      Vector3.ProjectToRef(world, Matrix.IdentityReadOnly, transform, viewport, v);
      const x = (v.x / renderWidth) * width;
      const y = (v.y / renderHeight) * height;
      return {
        x,
        y,
        visible: v.z > 0 && v.z < 1 && x > -30 && y > -30 && x < width + 30 && y < height + 30,
      };
    };
  }

  /** Copy WebGL synchronously before the browser discards its drawing buffer. */
  captureCanvas(dimensions = false, background = true): HTMLCanvasElement {
    this.finishCameraTransition();
    // An image is exported at full resolution, whatever « Qualité » lowered on screen.
    const lowered = this.renderScale < 1;
    if (lowered) this.engine.setHardwareScalingLevel(this.baseScaling);
    const output = document.createElement('canvas');
    output.width = this.engine.getRenderWidth();
    output.height = this.engine.getRenderHeight();
    const context = output.getContext('2d');
    if (!context) throw new Error('Export image indisponible dans ce navigateur.');
    const changed = new Map<AbstractMesh, boolean>();
    const set = (mesh: AbstractMesh, enabled: boolean) => {
      changed.set(mesh, mesh.isEnabled(false));
      mesh.setEnabled(enabled);
    };
    let skyWasEnabled = false;
    try {
      this.capturing = true;
      // A transparent export leaves the sky out, as it leaves out the page behind it.
      skyWasEnabled = this.sky?.isEnabled ?? false;
      if (this.sky && !background) this.sky.isEnabled = false;
      if (this.walkHorizon && !background) set(this.walkHorizon, false);
      for (const mesh of this.dimensions) set(mesh, dimensions && this.mode !== 'walk');
      if (!dimensions) for (const mesh of this.measureTool?.meshes ?? []) set(mesh, false);
      for (const mesh of this.scene.meshes) {
        if (mesh.metadata?.kind !== 'furniture-overlay') continue;
        const dimension = !!mesh.metadata.label || mesh.name === 'furniture:dimension-label';
        set(mesh, dimensions && dimension);
      }
      // Freeze camera input and animations for this extra render: exporting is not navigation.
      const render = () => this.scene.render(false, true);
      if (this.viewEffects) this.viewEffects.renderCapture(render);
      else render();
      context.drawImage(this.canvas, 0, 0);
      return output;
    } finally {
      for (const [mesh, enabled] of changed) if (!mesh.isDisposed()) mesh.setEnabled(enabled);
      if (this.sky) this.sky.isEnabled = skyWasEnabled;
      this.capturing = false;
      if (lowered) this.engine.setHardwareScalingLevel(this.baseScaling / this.renderScale);
      this.scene.activeCamera?.resetViewHistory?.();
      this.requestRender();
    }
  }

  private updateLighting() {
    const interior = this.mode === 'walk';
    this.updateShadowPolicy();
    this.house.ceiling.setEnabled(interior);
    this.house.fixtures.forEach((f) => f.setEnabled(interior));
    applyFixtureLights(this.scene, this.house.pointLights, this.mode, this.lightOn);
    this.lighting.apply(this.mode, this.level, this.solarPosition);
    this.viewEffects ??= new ViewEffects(this.scene, undefined, undefined, () =>
      this.requestRender(),
    );
    if (this.exterior) this.viewEffects.setExteriorMaterials(this.exterior.materials);
    this.viewEffects.updateEnvironment(this.mode, this.lighting.sun.direction);
    if (interior) this.house.highlights.forEach((m) => m.setEnabled(false));
  }

  /**
   * Visit-only ambience. The plan keeps its neutral lighting and the overview its
   * façade cutaways, so both must stay exactly as they were: the environment and
   * the geometry buffer are attached on entering the visit and released on leaving.
   */
  /** Called when active ambient occlusion state changes so overlays can adapt contrast. */
  onAmbienceChange?: () => void;
  private lastOcclusionActive?: boolean;

  private notifyAmbienceChange() {
    const active = this.ambience.occlusion === 'active';
    if (active === this.lastOcclusionActive) return;
    this.lastOcclusionActive = active;
    this.onAmbienceChange?.();
  }

  private updateInteriorAmbience() {
    if (!this.scene) return;
    this.viewEffects ??= new ViewEffects(this.scene, undefined, undefined, () =>
      this.requestRender(),
    );
    this.viewEffects.updateWalk({
      active: this.mode === 'walk',
      camera: this.immersive?.camera ?? this.walk,
      headset: Boolean(this.immersive),
      effectTier: this.currentEffectTier,
    });
    this.viewEffects.updateEnvironment(this.mode, this.lighting.sun.direction);
    this.notifyAmbienceChange();
  }

  private rebuildWalkPipelines() {
    if (!this.scene) return;
    this.viewEffects?.releaseWalkPipelines();
    try {
      this.updateInteriorAmbience();
    } catch (error) {
      console.info(
        `[visite] ambiance indisponible : ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    this.requestRender();
  }

  get immersiveActive(): boolean {
    return !!this.immersive;
  }

  /**
   * Opens the visit in a headset, from the walk only. Rejects with the browser's
   * error when the session cannot start (no headset, permission refused).
   */
  async enterImmersive() {
    if (this.headset.busy || this.mode !== 'walk' || !this.scene) return;
    this.cancelCameraTransition();
    this.clearKeys();
    this.cancelCaptureRetry();
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    const scene = this.scene;
    const viewer = this;
    const opened = await this.headset.open({
      scene,
      engine: this.engine,
      get level() {
        return viewer.level;
      },
      site: this.site,
      eyeHeight: this.eyeHeight,
      start: { point: [this.walk.position.x, this.walk.position.z], yaw: this.walk.rotation.y },
      isDestination: (point) =>
        isSceneVisitDestination(scene, this.level, point) ||
        isParcelDestination(this.level, this.site, point),
      toggleDoor: (id) => this.toggleDoor(id),
      takeStair: (id, direction) => this.takeStair(id, direction),
      stairAt: (point) => {
        const passage = this.loadedProject && stairTrigger(this.loadedProject, this.level, point);
        return passage ? { id: passage.stairId, direction: passage.direction } : undefined;
      },
      // A project load or a mode change may happen while the session starts.
      isCurrent: () => this.scene === scene && this.mode === 'walk',
      onEnd: (ended) => this.leaveImmersive(ended),
    });
    if (!opened) return;
    this.updateSky();
    this.updateShadowPolicy();
    // The screen walk's pipelines are bound to its camera: dropped until the headset is ready.
    this.viewEffects?.releaseWalkPipelines();
    this.onImmersiveChange?.(true);
  }

  async exitImmersive() {
    await this.headset.exit();
  }

  /** Back to the screen where the headset left the visitor, at the chosen eye height. */
  private leaveImmersive(walk: ImmersiveWalk) {
    const [x, z] = walk.position;
    const forward = walk.camera.getDirection(Vector3.Forward(true));
    if (!this.headset.release(walk)) return;
    const report = walk.frameReport();
    this.updateSky();
    this.updateShadowPolicy();
    if (!this.scene || !this.walk) return;
    this.walk.position.set(x, groundElevationAt(this.level, this.site, [x, z]) + this.eyeHeight, z);
    this.walk.rotation.set(0, yawFromDirection(forward), 0);
    this.walk.cameraDirection.setAll(0);
    // Babylon restored the camera that was active on entry; the mode may have changed since.
    this.walk.detachControl();
    this.orbit.detachControl();
    if (this.mode === 'walk') {
      this.scene.activeCamera = this.walk;
      this.walk.attachControl(this.canvas, true);
    } else {
      this.scene.activeCamera = this.orbit;
      this.orbit.attachControl(this.canvas, true);
    }
    this.rebuildWalkPipelines();
    this.onImmersiveChange?.(false, report);
  }

  /**
   * Orbit bloom: the 3D view (cut façades) and the Exterior (sun,
   * roof, sky). Plan shares the camera in orthographic mode — a plan must
   * bloom nothing, the pipeline is turned off without being destroyed: rebuilding it
   * on every switch would cost recreating a post-processing chain.
   */
  private updateOrbitBloom() {
    if (!this.scene || !this.orbit) return;
    // The maison fermée toggle keeps occlusion on, so the occlusion flip no longer
    // reveals the view switch: signal it explicitly to drop the stale TAA history.
    const switched =
      this.lastSeenExteriorView !== undefined && this.exteriorView !== this.lastSeenExteriorView;
    this.lastSeenExteriorView = this.exteriorView;
    this.viewEffects?.updateOrbit(this.mode === 'overview', this.orbit, {
      occlusion: this.hardwareRenderer,
      hardwareRenderer: this.hardwareRenderer,
      viewSwitched: switched,
      effectTier: this.currentEffectTier,
    });
    this.notifyAmbienceChange();
  }

  private setOrthoSize() {
    fitPlan(
      this.orbit,
      this.level,
      this.canvas.clientWidth,
      this.canvas.clientHeight,
      this.planZoom,
      this.planReserve,
    );
  }

  /** The default Plan framing (and « Recentrer »): the level centred in the free area. */
  private framePlan() {
    setPlanView(this.orbit, this.level);
    const { target } = planFraming(
      this.level,
      this.canvas.clientWidth,
      this.canvas.clientHeight,
      this.planReserve,
    );
    this.orbit.setTarget(
      new Vector3(target[0], this.level.elevation, target[1]),
      false,
      true,
      true,
    );
    this.planDefaultTarget = this.orbit.target.clone();
    this.planZoom = 1;
    this.setOrthoSize();
    this.orbit.getViewMatrix(true);
    this.orbit.getProjectionMatrix(true);
  }

  /** True while the visitor has neither zoomed nor panned since the default framing. */
  private planAtDefault() {
    return (
      this.planZoom === 1 &&
      !!this.planDefaultTarget &&
      this.orbit.target.equalsWithEpsilon(this.planDefaultTarget, 1e-6)
    );
  }

  /**
   * Screen space an open edit bar covers. The default framing moves into the space left free,
   * once per change; a view the visitor zoomed or panned keeps its target and scale.
   */
  setPlanReserve(reserve: PlanReserve | undefined) {
    const same = (a?: PlanReserve, b?: PlanReserve) =>
      a === b ||
      (!!a &&
        !!b &&
        (['top', 'right', 'bottom', 'left'] as const).every((side) => a[side] === b[side]));
    if (same(reserve, this.planReserve)) return;
    this.finishCameraTransition();
    const atDefault = this.mode === 'plan' && this.planAtDefault();
    this.planReserve = reserve;
    if (this.mode !== 'plan') return;
    if (atDefault) this.framePlan();
    else {
      // Keep the half height: the zoom is relative to the default framing, which just changed.
      const halfHeight = this.orbit.orthoTop!;
      this.planZoom = 1;
      this.setOrthoSize();
      this.planZoom = halfHeight / this.orbit.orthoTop!;
      this.setOrthoSize();
    }
    this.requestRender();
  }

  private settleFrames(): number {
    return this.viewEffects?.temporalActive ? RENDER_SETTLE_FRAMES : STATIC_SETTLE_FRAMES;
  }

  /** Asks for images until the scene is still again; the loop skips them otherwise. */
  requestRender() {
    // Optional: scene tests build a viewer from its prototype, without the constructor.
    this.aim?.invalidate();
    // Optional: scene tests build a viewer from its prototype, without the constructor.
    this.renderScheduler?.request(this.settleFrames());
  }

  /** True while the loop only redraws once a second because nothing moves. */
  /**
   * Draws every image, still or not, until the returned function is called: what
   * `mybob.profile()` needs to measure the cost of an image of a still view.
   */
  holdRendering(): () => void {
    this.renderingHolds++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.renderingHolds--;
      this.renderScheduler.request(this.settleFrames());
    };
  }

  /**
   * Keeps the resolution and effect tier until the returned function is called: the pass
   * breakdown compares images that differ by one pass only (`passBreakdown.ts`).
   */
  freezeQuality(): () => void {
    this.qualityFreezes++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.qualityFreezes--;
      // The frames drawn meanwhile measured a partial chain, not this view.
      this.adaptiveResolution?.resume();
    };
  }

  get renderingIdle(): boolean {
    return this.renderScheduler?.idle ?? false;
  }

  /**
   * Fewer pixels on a machine too slow for 40 fps in this view, at rest and in motion
   * alike: a resize hitches, so it never follows the camera (`adaptiveResolution.ts`).
   */
  private applyRenderScale(now: number, render: boolean) {
    if (this.qualityFreezes > 0) return;
    // A late shader or texture is preparation work, not the machine's steady frame rate.
    if (!this.engine.areAllEffectsReady() || this.scene.getWaitingItemsCount() > 0) {
      this.adaptiveResolution.resume();
      return;
    }
    const frameMs = render && this.lastRenderAt !== undefined ? now - this.lastRenderAt : undefined;
    const scale = this.adaptiveResolution.update(frameMs, this.refresh?.hz);
    const tier = this.currentEffectTier;
    this.applyEffectTier();
    const rescaled = scale !== this.renderScale;
    if (rescaled || tier !== this.reportedTier) {
      this.reportedTier = tier;
      this.onQualityChange?.(this.currentViewKey(), { scale, tier });
    }
    if (!rescaled) return;
    this.renderScale = scale;
    this.engine.setHardwareScalingLevel(this.baseScaling / scale);
    // The targets were resized: the image is drawn again and settled.
    this.renderScheduler.request(this.settleFrames());
  }

  /**
   * Lighter visit effects once the resolution is at its floor and the machine is still
   * under 40 fps (`adaptiveResolution.ts`). Idempotent: also called as the pipelines are built.
   */
  private applyEffectTier() {
    const tier = this.currentEffectTier;
    const view = this.currentViewKey();
    const givenBack = view === this.appliedView && tier < this.appliedTier;
    this.appliedView = view;
    this.appliedTier = tier;
    let changed = this.viewEffects?.applyEffectTier(tier) ?? false;
    // The visit's chain is rebuilt whole so its order holds; the orbit rebuilds on its next image.
    if (givenBack && this.mode === 'walk') this.rebuildWalkPipelines();
    // The plan shows no sun shadow: keeping the filtering of the view left avoids a relink.
    if (this.shadow && this.mode !== 'plan' && applyShadowTier(this.shadow, tier)) changed = true;
    this.notifyAmbienceChange();
    if (changed) this.requestRender();
  }

  /**
   * Development bench only: pins the effect tier and rebuilds the visit pipelines, which
   * is the one way to go back down (a real tier is never lifted).
   */
  forceEffectTier(tier?: number): void {
    this.resolutions.force(tier);
    this.rebuildWalkPipelines();
  }

  /** Effect tier in use on this machine (0 = full quality), for the diagnostic. */
  get currentEffectTier(): number {
    return this.adaptiveResolution?.effectTier ?? 0;
  }

  /** A view changed scale or tier: the host remembers it as the next session's start. */
  onQualityChange?: (view: string, start: QualityStart) => void;

  /** The window now sits on a screen with another cap (multi-screen): views start over. */
  setScreenCap(cap: number) {
    if (!this.resolutions.setCap(cap)) return;
    this.renderScale = Number.NaN;
    this.requestRender();
  }

  /**
   * « Qualité » for every view: automatic views start at `starts[view]`, where this machine
   * left them, or at `seed` (`qualitySeed`). Effects a lower tier removed are built again.
   */
  setQuality(quality: Quality, starts: Record<string, QualityStart>, seed?: QualityStart) {
    this.resolutions.configure(quality, starts, seed);
    this.renderScale = Number.NaN; // the next image applies the policy's scale
    if (!this.scene) return;
    this.applyEffectTier();
    this.updateOrbitBloom();
  }

  /** Display refresh rate read while the view was still, for the diagnostic. */
  get refreshRate(): number | undefined {
    return this.refresh.hz;
  }

  /** Render scale in use on this machine (1 = full resolution), for the diagnostic. */
  get currentRenderScale(): number {
    return this.adaptiveResolution?.scale ?? 1;
  }

  /**
   * Everything about the active camera that changes the image, written into one reused
   * buffer: this runs on every display frame, drawn or not (`RenderScheduler` rounds it).
   */
  private cameraSignature(): Float64Array {
    const values = this.signatureValues;
    values.fill(0);
    const camera = this.scene.activeCamera;
    if (!camera) return values;
    let index = 0;
    const put = (value: number) => (values[index++] = value);
    put(camera.position.x);
    put(camera.position.y);
    put(camera.position.z);
    put(camera.fov);
    put(camera.mode);
    put(camera.orthoLeft ?? 0);
    put(camera.orthoRight ?? 0);
    put(camera.orthoTop ?? 0);
    put(camera.orthoBottom ?? 0);
    // The canvas size, not the render size: the adaptive resolution changes the
    // latter, and must not read as a camera motion.
    put(this.canvas.clientWidth);
    put(this.canvas.clientHeight);
    // The camera's kind, so an orbit and a walk signature never match through the zero padding.
    if (camera === this.orbit) {
      const o = this.orbit;
      put(1);
      put(o.alpha);
      put(o.beta);
      put(o.radius);
      put(o.target.x);
      put(o.target.y);
      put(o.target.z);
      // Inertia still to spend moves the camera on the next images.
      put(o.inertialAlphaOffset);
      put(o.inertialBetaOffset);
      put(o.inertialRadiusOffset);
      put(o.inertialPanningX);
      put(o.inertialPanningY);
    } else if (camera === this.walk) {
      const w = this.walk;
      put(2);
      put(w.rotation.x);
      put(w.rotation.y);
      put(w.rotation.z);
      put(w.cameraDirection.x);
      put(w.cameraDirection.y);
      put(w.cameraDirection.z);
      put(w.cameraRotation.x);
      put(w.cameraRotation.y);
    }
    return values;
  }

  /** Changes on screen that no event announces: held keys, swinging doors, compiling shaders. */
  private busy(): boolean {
    return (
      this.keys.any ||
      this.orbitTour !== undefined ||
      Boolean(this.cameraTransition?.active) ||
      this.capturing ||
      anySwinging(this.house?.doors, this.exterior?.gates) ||
      (this.shadowRefresh !== undefined && !this.shadowRefresh.settled) ||
      !this.engine.areAllEffectsReady() ||
      this.scene.getWaitingItemsCount() > 0
    );
  }

  private resize(render = true) {
    this.finishCameraTransition();
    this.requestRender();
    this.engine.resize();
    if (this.mode === 'plan' && this.level) {
      if (this.planAtDefault()) this.framePlan();
      else this.setOrthoSize();
    } else if (this.mode === 'overview' && this.level && this.orbit) this.fitOverview();
    if (
      render &&
      this.scene?.activeCamera &&
      this.engine.getRenderWidth() > 0 &&
      this.engine.getRenderHeight() > 0 &&
      !this.preparing &&
      !this.immersive &&
      !this.capturing &&
      !this.heldFrame?.active
    ) {
      this.scene.render();
    }
  }

  private beforeFrame() {
    if (this.capturing) return;
    if (this.levelsPending) this.buildPendingLevels();
    const revision = furnitureRevision(this.scene);
    if (revision !== this.furnitureRevision) {
      this.furnitureRevision = revision;
      this.aim.invalidate();
      const map = this.shadow?.getShadowMap();
      if (map?.renderList) {
        map.renderList = map.renderList.filter(
          (mesh) => mesh.metadata?.kind !== 'furniture' && !mesh.isDisposed(),
        );
        map.renderList.push(
          ...this.scene.meshes.filter((mesh) => mesh.metadata?.kind === 'furniture'),
        );
      }
      this.shadowRefresh?.invalidate();
    }
    // Prototype-based scene tests have no scheduler; treat their explicit frames
    // as fresh observations rather than reusing an untracked camera signature.
    const cameraMoved = this.renderScheduler?.cameraMoved ?? true;
    if (cameraMoved && !this.preparing && this.mode === 'overview' && !this.exteriorView)
      this.updateCutaway();
    const dt = Math.min(this.engine.getDeltaTime() / 1000, 0.045);
    // Match the collision displacement to frame time, including the garage step.
    this.scene.gravity.y = -15 * dt;
    const doorsMoved = stepSwings(dt, this.house.doors, this.exterior?.gates);
    if (doorsMoved) this.shadowRefresh?.invalidate();
    this.shadowRefresh?.step();
    const immersive = this.immersive;
    // Nothing in the page is seen from the headset: no 2D overlay frame while immersive.
    if (immersive) {
      immersive.step(dt);
      return;
    }
    if (this.mode === 'walk') {
      const p = this.walk.position;
      if (outsideVisit(this.level, this.site, p, this.flightsBelow)) this.reset();
      const active =
        document.activeElement === this.canvas || document.pointerLockElement === this.canvas;
      const axes = !this.paused && active ? this.keys.axes() : undefined;
      stepWalk(this.walk, this.level, this.site, axes, this.walkSpeed, dt, this.flightsBelow);
      if (!this.paused) this.walkedOntoStair();
      const room = this.level.rooms.find((r) => pointInPolygon([p.x, p.z], r.polygon));
      const aim = this.aim.update(this.scene, this.walk, cameraMoved || doorsMoved);
      this.emitFrame(() => ({
        cameraMoved,
        furnitureObstaclesRevision: furnitureObstaclesRevision(this.scene),
        position: [p.x, p.z],
        headingDegrees: planHeading(this.walk),
        planUpDegrees: this.planUpDegrees(cameraMoved),
        roomId: room?.id,
        nearDoor: aim.nearDoor,
        nearStair: aim.nearStair,
        nearFurnitureId: this.paused ? undefined : aim.furnitureId,
        locked: document.pointerLockElement === this.canvas,
      }));
    } else {
      if (
        !this.paused &&
        document.activeElement === this.canvas &&
        this.orbit.inputs.attachedToElement
      ) {
        const { forward, side, fast } = this.keys.axes();
        panOrbitWithKeys(this.orbit, forward, side, dt, fast);
      }
      this.emitFrame(() => ({
        cameraMoved,
        furnitureObstaclesRevision: furnitureObstaclesRevision(this.scene),
        position: [this.walk.position.x, this.walk.position.z],
        headingDegrees: planHeading(this.walk),
        planUpDegrees: this.planUpDegrees(cameraMoved),
        nearDoor: false,
        locked: false,
      }));
    }
  }

  private keydown = (event: KeyboardEvent) => this.handleKeydown(event);

  private handleKeydown(event: KeyboardEvent) {
    this.resnapMeasurement(event);
    if (
      this.paused ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      (document.activeElement !== this.canvas && document.pointerLockElement !== this.canvas)
    )
      return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code))
      event.preventDefault();
    if (this.mode === 'walk' && event.code === 'KeyE' && !event.repeat) this.useAhead(true);
    if (this.mode === 'walk' && event.code === 'KeyF') {
      if (!event.repeat) {
        const id = findEditableFurniture(this.walk, this.scene);
        if (id) {
          event.preventDefault();
          this.onEditFurniture?.(id);
        }
      }
      return;
    }
    if (!['ShiftLeft', 'ShiftRight', 'AltLeft', 'AltRight'].includes(event.code)) {
      this.dismissModeDissolve();
      this.cancelCameraTransition();
    }
    this.keys.press(event.code);
  }
  /** The plan's north on screen, measured again only when the camera or the level changed. */
  private planUpDegrees(cameraMoved: boolean) {
    if (cameraMoved || this.planUp === undefined || this.planUpLevel !== this.level) {
      const center = bounds(this.level.outline).center;
      const origin = this.project(center),
        up = this.project([center[0], center[1] - 1]);
      this.planUp = (Math.atan2(up.x - origin.x, origin.y - up.y) * 180) / Math.PI;
      this.planUpLevel = this.level;
    }
    return this.planUp;
  }
  private keyup = (event: KeyboardEvent) => {
    this.keys.release(event.code);
    this.resnapMeasurement(event);
  };
  /** Leaving or returning to the page: the next images say nothing about the machine. */
  private pauseMeasure = () => {
    this.resolutions.resume();
    this.lastRenderAt = undefined;
  };
  private clearKeys = () => {
    this.keys.clear();
    this.walk?.cameraDirection.setAll(0);
  };
  private planWheel = (event: WheelEvent) => {
    if (this.mode !== 'plan') return;
    event.preventDefault();
    this.dismissModeDissolve();
    this.cancelCameraTransition();
    this.zoomPlan(Math.exp(event.deltaY * 0.001));
  };

  /** The Plan framing, so that a plan edit, which reloads the project, does not reframe it. */
  planView(): PlanView | undefined {
    if (this.mode !== 'plan') return;
    const { x, y, z } = this.orbit.target;
    return { target: [x, y, z], halfHeight: this.orbit.orthoTop ?? 0 };
  }

  restorePlanView(view: PlanView) {
    if (this.mode !== 'plan' || !(view.halfHeight > 0)) return;
    this.orbit.setTarget(new Vector3(...view.target), false, true, true);
    // The zoom is relative to the outline's own framing, which the edit may have changed.
    this.planZoom = 1;
    this.setOrthoSize();
    this.planZoom = view.halfHeight / this.orbit.orthoTop!;
    this.setOrthoSize();
    this.requestRender();
  }

  private zoomPlan(factor: number) {
    if (this.mode !== 'plan' || !Number.isFinite(factor) || factor <= 0) return;
    this.planZoom = Math.max(0.18, Math.min(4, this.planZoom * factor));
    this.setOrthoSize();
  }

  /** Shift forces an axis, Alt frees the snap: the following measurement re-snaps at once. */
  private resnapMeasurement(event: KeyboardEvent) {
    const cursor = this.measureTool?.cursor;
    if (
      this.measureMode &&
      cursor &&
      ['ShiftLeft', 'ShiftRight', 'AltLeft', 'AltRight'].includes(event.code)
    )
      this.measureTool!.preview(cursor, event.shiftKey, event.altKey);
  }

  /** Validated measurements stay on the floor until explicitly cleared. */
  clearPinnedMeasurements(): boolean {
    return this.measureTool?.clearPinned() ?? false;
  }

  private buildDimensions() {
    const y = this.level.elevation + 0.02;
    const polylines = overallDimensionPolylines(this.level.outline);
    this.dimensions.push(
      createScreenLines(
        'overall-dimensions',
        polylines.map((points) => points.map(([x, z]) => new Vector3(x, y, z))),
        this.scene,
        Color3.FromHexString(OVERALL_DIMENSION_COLOR),
      ),
    );
    this.dimensions.forEach((m) => m.setEnabled(false));
  }

  dispose() {
    this.cancelCaptureRetry();
    this.releaseScene();
    window.removeEventListener('keydown', this.keydown);
    window.removeEventListener('keyup', this.keyup);
    window.removeEventListener('blur', this.clearKeys);
    window.removeEventListener('blur', this.pauseMeasure);
    window.removeEventListener('focus', this.pauseMeasure);
    document.removeEventListener('visibilitychange', this.pauseMeasure);
    document.removeEventListener('pointerlockchange', this.clearKeys);
    document.removeEventListener('pointerlockerror', this.pointerLockError);
    this.canvas.removeEventListener('blur', this.clearKeys);
    this.resizeObserver.disconnect();
    this.heldFrame?.release(0);
    this.engine.dispose();
    this.canvas.removeEventListener('wheel', this.planWheel);
    this.canvas.removeEventListener('pointerdown', this.orbitPointerDown, true);
    document.removeEventListener('visibilitychange', this.wake);
    for (const type of WAKE_EVENTS) window.removeEventListener(type, this.wake, true);
  }
}
