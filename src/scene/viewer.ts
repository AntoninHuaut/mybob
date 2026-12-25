import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { createScreenLines } from './screenLines';
import { OVERALL_DIMENSION_COLOR, overallDimensionPolylines } from './dimensions';
import {
  DEFAULT_TRANSITION_MS,
  PLAN_TRANSITION_MS,
  captureOrbitPose,
  prefersReducedMotion,
} from './cameraTransition';
import { smoothstep } from './surfaceMaps';
import { aimedPost, type AimedPost } from './plateAim';
import {
  installRoomLights,
  LAMP_NIGHT_COLOR,
  type OpeningProgressOf,
  type RoomLight,
} from './roomLights';
import {
  plateTargets,
  postAction,
  type PostAction,
} from '../furniture/categories/wall-plate/controls';
import {
  BACKDROP_STOPS,
  createSkyLayer,
  createWalkHorizon,
  cutTint,
  nightTint,
  paintSky,
  SKY_STOPS,
  WALK_SKY_GAIN,
} from './sky';
import { MirrorReflection } from './mirrorReflection';
import { RoomSight, type SightHost } from './roomSight';
import { createModelPlinth, plinthThickness } from './modelPlinth';
import { createModelGround, groundLight, lightModelGround } from './modelGround';
import { createModelShadow } from './modelShadow';
import { createStars } from './stars';
import { ambienceSun, type Ambience } from './ambience';
import { LampHalos } from './lampHalos';
import type { Layer } from '@babylonjs/core/Layers/layer';
import { installCanonicalDefineOrder } from './canonicalDefines';
import { installSunShadowSkip } from './sunShadowSkip';
import { installSharpTemporal } from './sharpTemporal';
import { installDiffuseModel } from './diffuseModel';
import { installLeanPrePass } from './leanPrePass';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';

import { HouseOrbitPointersInput } from './orbitPointerInput';
import { MeasureTool, type Measurement } from './measureTool';
import type { PickingInfo } from '@babylonjs/core/Collisions/pickingInfo';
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
import {
  bounds,
  floorElevationAt,
  groundElevationAt,
  groundLevel,
  pointInPolygon,
} from '../model/geometry';
import { buildHouse, type HouseScene } from './buildHouse';
import { createMaterials, type Materials } from './materials';
import { buildExterior, ROOF_PANE, type ExteriorScene } from './buildExterior';
import { mergeStillExterior } from './exteriorDetails';
import {
  applyLookSensitivity,
  walkFov,
  createWalkCamera,
  DEFAULT_WALK_SPEED,
  EYE_HEIGHT,
  bendWalk,
  walkEyeHeight,
  withLevelPhoto,
} from './walkCamera';
import { builtOutline, fitOverview, siteOverviewLevel, type PlanReserve } from './framing';
import { fitOrbitNearPlane, OrbitContentMotion, panOrbitWithKeys } from './orbitNavigation';
import {
  editableFurnitureId,
  HeldKeys,
  outsideVisit,
  stepSwings,
  stepWalk,
  WalkRest,
  WALK_REACH,
  WalkAim,
} from './frameMotion';
import { canCaptureMouse, MouseLook } from './mouseLook';
import { buildPlanOpenings, type PlanOpenings } from './planOpenings';
import { ModeTransitionCoordinator } from './modeTransitionCoordinator';
import { PlanViewController } from './planViewController';
import { QualityController } from './qualityController';
import { ShadowRefresh } from './shadowRefresh';
import { furnitureRevision, furnitureObstaclesRevision } from '../furniture/layer';
import { WAKE_EVENTS, wakesScene } from './renderScheduler';
import { gpuClass } from './deviceProfile';
import { isSoftwareRenderer, viewKey } from './shaderWarmup';
import { shaderLog } from './shaderLog';
import { OCCLUSION_TIER, type Quality, type QualityStart } from './adaptiveResolution';
import {
  AUTO_CUT_HEIGHT,
  buildWallCutaway,
  type WallCutaway,
  type WallDisplay,
} from './wallCutaway';
import { twilight, type SolarPosition } from './solar';
import {
  applyEyeHeight,
  findVisitDestination,
  isHeadsetDestination,
  isSceneVisitDestination,
  sectionPlane,
  standsInOpening,
} from './navigation';
import {
  cameraYaw,
  planHeading,
  stopOrbit,
  usePlanCoordinates,
  yawFromDirection,
} from './coordinates';
import { applyFixtureLights, createSceneLighting, type SceneLighting } from './sceneLighting';
import { ViewEffects } from './viewEffects';
import {
  activeRenderProfile,
  isArchitecturalActive,
  STANDARD_RENDER_PROFILE,
} from './architecturalMode';
import { buildWallPaint, pickSurfaceColor, pickWallFace } from './wallPaint';
import type { OcclusionState } from './diagnostics';
import type { ImmersiveWalk } from './xrWalk';
import { HeadsetSession } from './headsetSession';
import { roofWindowWells } from '../model/ceiling';
import { visitBend } from '../model/bend';

// Babylon sends no tap for a click exactly this long after the previous one: whole milliseconds never match it.
Scene.DoubleClickDelay = 300.5;

export type ViewMode = 'overview' | 'plan' | 'walk';
/** Plan pointer events offered to an edit tool before the camera and the default click. */
export type PlanPointerKind = 'down' | 'move' | 'up' | 'tap';
export interface PlanView {
  target: [number, number, number];
  halfHeight: number;
}

/** Where a view is seen from, to show another plan of the house from the same place. */
export interface CameraView {
  plan?: PlanView;
  orbit: { alpha: number; beta: number; radius: number; target: [number, number, number] };
  walk: { position: Point2; yaw: number; pitch: number };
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
  /** The control post aimed at within reach, and what it would do. */
  nearPost?: PostAction;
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

/** The panes are nearly clear, which divides their own light by as much. */
const LIT_PANE_GLOW = 2.5;
const LIT_FROSTED_GLOW = 0.6;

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
  private currentArchitecturalMode = false;
  get architecturalMode(): boolean {
    return this.currentArchitecturalMode;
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
    changed: (measurement) => this.onMeasure?.(measurement, this.measureTool?.hasPinned ?? false),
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
  onMeasure?: (measurement: Measurement | undefined, hasPinned: boolean) => void;
  /**
   * A Plan tool (wall drawing) offered moves and clicks in plan coordinates; returns whether it
   * took them, so that room selection does not also run.
   */
  planPointer?: (type: PlanPointerKind, point: Point2, event: PointerEvent) => boolean;
  /** Lets `planPointer` answer in Vue 3D too. */
  pointerIn3d = false;
  onPointerLockError?: () => void;
  /** Optional host policy, checked before any transition side effects. */
  onViewChange?: (mode: ViewMode) => void;
  onDestination?: (point: Point2) => void;
  onDestinationRejected?: () => void;
  onEditFurniture?: (id: string) => void;
  /**
   * The displayed level changed inside the same scene, by a stair of the visit or by its name; a
   * headset session survives it. The host re-mounts what belongs to a level (furniture, room list).
   */
  onLevelChange?: (levelId: string, byStair: boolean) => void;
  private loadedProject?: HouseProject;
  /** A stair reached on foot waits for the end of the image to be taken. */
  private stairPending = false;
  /** Flights of the level below climbing into the displayed one: walked down in the visit. */
  private flightsBelow: Stair[] = [];
  /** How far the visitor bends under the ceilings of the displayed level and of its stairwells. */
  private bendAt: ReturnType<typeof visitBend> = () => 0;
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
  /** The visit is under a finger: faster look, wider portrait view (`setTouchWalk`). */
  private touchWalk = false;
  private wallDisplay: WallDisplay = 'auto';
  private wallCutaway?: WallCutaway;
  private cutawaySelection = '';
  private shadowRefresh?: ShadowRefresh;
  private furnitureRevision = -1;
  private readonly aim = new WalkAim();
  private readonly walkRest = new WalkRest();
  /** How long the last `load` spent on each part of the scene, for the start-up report. */
  loadTimings?: { materialsMs: number; levelsMs: number; exteriorMs: number; totalMs: number };
  /**
   * A GPU rather than a software rasteriser (`isSoftwareRenderer`): only then are views
   * prepared behind the overlay and does Vue 3D get its occlusion. CI's software renderer
   * gets neither, which keeps its e2e scenarios within their timeouts.
   */
  private readonly hardwareRenderer: boolean;
  private readonly discreteGpu: boolean;
  /** The browser draws with a CPU rasteriser: graphics acceleration is off or unavailable. */
  get softwareRendering(): boolean {
    return !this.hardwareRenderer;
  }
  onPreparationCue?: (mode?: ViewMode) => void;
  /** The host shows its overlay while shaders are linked; `first` is the start-up, not a switch. */
  onPreparing?: (active: boolean, first: boolean) => void;
  /** Share of the current preparation done, 0 to 1, for the overlay's bar. */
  onPreparingProgress?: (fraction: number) => void;
  /** Fires once an animated or prepared view switch has settled cleanly on screen. */
  onViewSettled?: () => void;
  /** Any input anywhere in the page may change what the scene shows. */
  private wake = (event?: Event) => {
    // A captured or followed mouse turns the walk camera, which Babylon applies only while rendering:
    // its signature cannot change before an image is drawn, so the move itself must wake.
    const hover = this.measureMode || this.mouseCaptured;
    if (!event || wakesScene(event, this.canvas, hover)) this.quality?.requestRender();
  };
  private sectionHeight?: number;
  private planOpenings?: PlanOpenings;
  private dimensions: GreasedLineMesh[] = [];
  private readonly keys = new HeldKeys();
  private readonly mouseLook: MouseLook;
  private lighting!: SceneLighting;
  private viewEffects?: ViewEffects;
  private sky?: Layer;
  private walkHorizon?: Mesh;
  private modelPlinth?: Mesh;
  private modelGround?: Mesh;
  private modelShadow?: Mesh;
  private stars?: Mesh;
  private mirrorReflection?: MirrorReflection;
  private solarPreview?: SolarPosition;
  private ambienceChoice: Ambience = 'day';
  private lampHalos?: LampHalos;
  private lightOn = true;
  /** Lights a switch has set apart from `lightOn`. */
  private readonly switched = new Set<string>();
  /** The displayed level's wall lights, held by the furniture. */
  private wallLamps: readonly RoomLight[] = [];
  private dimensionOn = false;
  private paused = false;
  private capturing = false;
  private resizeObserver: ResizeObserver;
  private pointerLockError = () => this.onPointerLockError?.();
  private captureRetry: number | undefined;
  private orbitTour: { from: number; to: number; start: number; duration: number } | undefined;
  private hasRenderedFrame = false;
  private _transitions?: ModeTransitionCoordinator;
  private _planViewCtrl?: PlanViewController;
  private _quality?: QualityController;
  private renderScheduler?: { cameraMoved: boolean };

  private get cameraTransition() {
    return this.transitions.cameraTransition;
  }

  private get quality(): QualityController {
    return (this._quality ??= new QualityController({
      canvas: this.canvas,
      engine: this.engine,
      getScene: () => this.scene,
      getOrbit: () => this.orbit,
      getWalk: () => this.walk,
      getMode: () => this.mode,
      getLevel: () => this.level,
      getViewEffects: () => this.viewEffects,
      getShadow: () => this.shadow,
      getShadowRefresh: () => this.shadowRefresh,
      getHouse: () => this.house,
      getExterior: () => this.exterior,
      getImmersive: () => this.immersive,
      getKeys: () => this.keys,
      getHasOrbitTour: () => this.orbitTour !== undefined,
      getCameraTransitionActive: () => Boolean(this._transitions?.cameraTransition.active),
      getIsPreparing: () => Boolean(this._transitions?.isPreparing),
      getIsCapturing: () => this.capturing,
      getHasHeldFrame: () => Boolean(this._transitions?.hasHeldFrame),
      currentViewKey: () => this.currentViewKey(),
      requestRender: () => this.requestRender(),
      rebuildWalkPipelines: () => this.rebuildWalkPipelines(),
      updateOrbitBloom: () => this.updateOrbitBloom(),
      notifyAmbienceChange: () => this.notifyAmbienceChange(),
      onQualityChange: (view, start) => this.onQualityChange?.(view, start),
      finishCameraTransition: () => this.finishCameraTransition(),
      fitOverview: () => this.fitOverview(),
      framePlan: () => this.framePlan(),
      planAtDefault: () => this.planAtDefault(),
      setOrthoSize: () => this.setOrthoSize(),
    }));
  }

  private get planViewCtrl(): PlanViewController {
    return (this._planViewCtrl ??= new PlanViewController({
      canvas: this.canvas,
      getOrbit: () => this.orbit,
      getLevel: () => this.level,
      getMode: () => this.mode,
      finishCameraTransition: () => this.finishCameraTransition(),
      requestRender: () => this.requestRender(),
      project: (point, height) => this.project(point, height),
    }));
  }

  private get transitions(): ModeTransitionCoordinator {
    return (this._transitions ??= new ModeTransitionCoordinator({
      canvas: this.canvas,
      engine: this.engine,
      hardwareRenderer: this.hardwareRenderer,
      getScene: () => this.scene,
      getOrbit: () => this.orbit,
      getWalk: () => this.walk,
      getLevel: () => this.level,
      getSite: () => this.site,
      getMode: () => this.mode,
      setModeState: (mode, exteriorView) => {
        this.currentMode = mode;
        this.currentExteriorView = exteriorView;
        if (mode !== 'walk') this.mouseLook?.stop();
      },
      getExteriorView: () => this.exteriorView,
      getPlanColors: () => this.currentPlanColors,
      getExterior: () => this.exterior,
      getExteriorFrame: () => this.exteriorFrame,
      getExteriorSubject: () => this.exteriorSubject,
      getParcelInView: () => this.parcelInView,
      getHouse: () => this.house,
      getDimensions: () => this.dimensions,
      getDimensionOn: () => this.dimensionOn,
      getEyeHeight: () => this.eyeHeight,
      getHasRenderedFrame: () => this.hasRenderedFrame,
      getImmersive: () => this.immersive,
      exitImmersive: () => {
        void this.headset.exit();
      },
      getWallDisplay: () => this.wallDisplay,
      getWallCutaway: () => this.wallCutaway,
      getSectionHeight: () => this.sectionHeight,
      getShadowRefresh: () => this.shadowRefresh,
      getPlanReserve: () => this._planViewCtrl?.reserve,
      currentViewKey: () => this.currentViewKey(),
      aspectRatio: () => this.aspectRatio(),
      requestRender: () => this.requestRender(),
      clearKeys: () => this.clearKeys(),
      cancelCaptureRetry: () => this.cancelCaptureRetry(),
      cancelOrbitTour: () => this.cancelOrbitTour(),
      updateRoofVisibility: () => this.updateRoofVisibility(),
      updateOtherLevels: () => this.updateOtherLevels(),
      updateSky: () => this.updateSky(),
      setGoToMode: (enabled) => this.setGoToMode(enabled),
      setMeasureMode: (enabled) => this.setMeasureMode(enabled),
      framePlan: () => this.framePlan(),
      fitOverview: () => this.fitOverview(),
      updateLighting: () => this.updateLighting(),
      updateInteriorAmbience: () => this.updateInteriorAmbience(),
      updateOrbitBloom: () => this.updateOrbitBloom(),
      updateSection: () => this.updateSection(),
      updateCutaway: () => this.updateCutaway(),
      onViewChange: (mode) => this.onViewChange?.(mode),
      onDestinationRejected: () => this.onDestinationRejected?.(),
      onPreparationCue: (mode) => this.onPreparationCue?.(mode),
      onPreparing: (active, first) => this.onPreparing?.(active, first),
      onPreparingProgress: (fraction) => this.onPreparingProgress?.(fraction),
      onViewSettled: () => this.onViewSettled?.(),
    }));
  }

  get viewSettled(): boolean {
    return this.transitions?.viewSettled ?? true;
  }

  private dismissModeDissolve(notify = true) {
    this.transitions?.dismissModeDissolve(notify);
  }

  /** The press under way began with the mouse already captured: its click may take a stair. */
  private pressCaptured = false;
  private orbitPointerDown = (event: PointerEvent) => {
    const hadWalkDissolve = this.mode === 'walk' && Boolean(this.transitions?.isModeDissolveActive);
    this.cancelOrbitTour();
    this.dismissModeDissolve();
    this.cancelCameraTransition();
    // Clicking during the first-visit walk dissolve settles onto the welcome card instead of pointer-locking behind it.
    if (hadWalkDissolve) return;
    // A finger drags the look and taps what it uses: it has no mouse to capture.
    if (this.mode === 'walk' && event.pointerType === 'touch') return;
    // Read at the press: the capture it may ask for arrives before the click is delivered.
    this.pressCaptured = this.mouseCaptured;
    // In walk mode without a locked pointer, a click in the view must take the
    // capture back: the toast after a failed capture sends the user here.
    if (this.mode === 'walk' && !this.paused && event.button === 0 && !this.mouseCaptured) {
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
    installRoomLights();
    installSharpTemporal();
    installLeanPrePass();
    installDiffuseModel();
    this.engine = engine;
    this.mouseLook = new MouseLook(canvas, () => this.walk);
    shaderLog.attach(engine);
    const renderer = (engine as { getGlInfo?(): { renderer?: string } }).getGlInfo?.().renderer;
    this.hardwareRenderer = !isSoftwareRenderer(renderer);
    this.discreteGpu = gpuClass(renderer, navigator.userAgent) === 'discrete';
    void this.quality;
    void this.planViewCtrl;
    void this.transitions;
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
        this.transitions.isPreparing ||
        (this.hardwareRenderer && !this.immersive && this.transitions.isCold(this.currentViewKey()))
      ) {
        if (!this.transitions.isPreparing) void this.transitions.prepareView();
        this.quality.clearLastRenderAt();
        return;
      }
      const now = performance.now();
      // A headset shows the last image again on a skipped frame, which judders:
      // in a session every frame is drawn, at the resolution the headset chose.
      const render = this.quality.shouldRender(now);
      // A profile forces images the user did not ask for: they are not the machine's
      // cadence, and a scale taken for them would be kept for the session.
      this.quality.stepAdaptiveScale(now, render);
      if (render) {
        this.mirrorReflection?.step(this.mirrorEye);
        this.scene.render();
        this.hasRenderedFrame = true;
        this.updateOrbitBloom();
        // Same task as the image: the held picture goes in the paint that shows this one.
        if (this.transitions.hasHeldFrame)
          this.transitions.drawnHeldFrame(
            this.engine.areAllEffectsReady() && this.scene.getWaitingItemsCount() === 0,
          );
      }
      this.quality.recordFrame(now, render);
    });
  }

  /**
   * The camera a mirror reflects for: the visit's, on a dedicated GPU at the full effect tier.
   * Elsewhere, and in a headset, drawing part of the room again would cost quality or frames.
   */
  private get mirrorEye() {
    return this.mode === 'walk' &&
      !this.immersive &&
      this.discreteGpu &&
      this.currentEffectTier < OCCLUSION_TIER
      ? this.walk
      : undefined;
  }

  /**
   * What hides the rooms from the visit's camera. A headset draws both eyes from one list.
   */
  private get sightHost(): SightHost | undefined {
    if (this.mode !== 'walk' || this.immersive) return undefined;
    const { level, house } = this;
    return {
      level,
      root: house.root,
      isShut: (id) => house.doors.some((door) => door.id === id && door.progress === 0),
      preparing: Boolean(this.transitions?.isPreparing),
    };
  }

  /** Release scene-owned resources before replacing the scene or disposing the viewer. */
  private releaseScene() {
    this.hasRenderedFrame = false;
    // Counted per scene: the next house may stand at the same number.
    this.furnitureRevision = -1;
    this.transitions?.cancelSceneTransitions();
    // The session belongs to the scene about to be disposed.
    const wasImmersive = this.immersiveActive;
    this.headset?.dispose();
    if (wasImmersive) this.onImmersiveChange?.(false);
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
    this.modelPlinth = undefined;
    this.modelGround = undefined;
    this.modelShadow = undefined;
    this.stars = undefined;
    this.mirrorReflection = undefined;
    this.exteriorFrame = undefined;
    this.parcelInView = undefined;
    this.exteriorSubject = [];
    this.currentExteriorView = false;
    this.keys.clear();
    this.measureMode = false;
    this.measureTool?.forget();
    this.walkRest?.forget();
    this.dimensions = [];
  }

  load(project: HouseProject, levelId?: string) {
    const loadStarted = performance.now();
    // Optional: scene tests build a viewer from its prototype, without the constructor.
    this.transitions?.resetWarmth();
    this.requestRender();
    this.cancelOrbitTour();
    this.transitions?.cancelSceneTransitions();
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
    scene.imageProcessingConfiguration.exposure = 1.15;
    scene.imageProcessingConfiguration.contrast = 1.02;
    this.orbit = new ArcRotateCamera('overview', 0, 0, 1, Vector3.Zero(), scene);
    this.standOrbitOver(level);
    this.orbit.lowerRadiusLimit = 2;
    this.orbit.lowerBetaLimit = 0.03;
    this.orbit.upperBetaLimit = Math.PI * 0.48;
    this.orbit.wheelPrecision = 12;
    configureOrbitInteractions(this.orbit, (factor) => this.zoomPlan(factor));
    fitOrbitNearPlane(this.orbit);
    this.orbit.maxZ = 1000;
    this.orbit.fov = 0.66;
    this.orbit.inertia = 0.7;
    this.orbit.attachControl(this.canvas, true);

    this.walk = createWalkCamera(scene, level);
    applyLookSensitivity(this.walk, this.lookSensitivity, this.touchWalk);
    this.syncWalkFov();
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
    // are those of the ground floor, the roof covers the rest, and the upper
    // levels' openings are cut through it. Building from the attic only showed
    // the roof, and put the lawn at its altitude.
    const ground = groundLevel(project);
    this.exterior = buildExterior(project, ground, scene);
    mergeStillExterior(this.exterior);
    const exteriorAt = performance.now();
    this.sky = createSkyLayer(scene);
    this.mirrorReflection = new MirrorReflection(scene, this.sky);
    new RoomSight(scene, () => this.sightHost);
    this.lampHalos = new LampHalos(scene);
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
    const plot = project.site?.boundary;
    const plotTop = ground.elevation + (project.site?.elevation ?? 0);
    const modelFoot = plotTop - (plot ? plinthThickness(plot) : 0);
    if (plot && this.exterior) {
      this.modelPlinth = createModelPlinth(scene, plot, plotTop);
      this.modelGround = createModelGround(scene, plot, plotTop, this.exterior.lawn);
    } else this.modelShadow = createModelShadow(scene, ground.outline, plotTop - 0.08);
    this.stars = createStars(scene);
    const exteriorScene = this.exterior;
    if (project.site && exteriorScene) {
      const site = project.site;
      this.exteriorFrame = siteOverviewLevel(ground, site, exteriorScene.height);
      // The plot stays a visible background: framing does not follow it, it
      // fits it in the whole image without making it the frame.
      const yard = ground.elevation + site.elevation;
      this.parcelInView = site.boundary.flatMap(([x, z]) => [
        new Vector3(x, yard, z),
        new Vector3(x, modelFoot, z),
      ]);
      this.exteriorSubject = builtOutline(ground, site).flatMap(([x, z]) => [
        new Vector3(x, yard, z),
        new Vector3(x, ground.elevation + exteriorScene.height, z),
      ]);
      for (const mesh of this.exterior.meshes) {
        mesh.receiveShadows = true;
        // Gutters are thinner than a shadow texel and would scallop the covering's clean edge.
        if (mesh.name === 'roof-trim') continue;
        if (this.exterior.roofMeshes.includes(mesh) || this.exterior.boundaryMeshes.includes(mesh))
          shadow.addShadowCaster(mesh);
      }
      for (const { curtain } of exteriorScene.shutters) shadow.addShadowCaster(curtain);
    }
    this.buildLevelOverlays();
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
    this.bendAt = visitBend(project, level);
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
    this.planOpenings.setCutawayTint(cutTint(this.sunAltitude));
    this.wallCutaway = buildWallCutaway(this.scene, this.level);
    this.buildDimensions();
  }

  /** Disposes what `buildLevels` and `buildLevelOverlays` made; the shared materials stay. */
  private releaseLevels() {
    for (const { house } of this.otherLevels) house.root.dispose(false, false);
    this.otherLevels = [];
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
      const pointed = this.mode === 'plan' || (this.mode === 'overview' && this.pointerIn3d);
      if (this.planPointer && pointed && (move || tap || down || up)) {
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
        if ((event.event as PointerEvent).pointerType === 'touch') this.useTouched();
        else this.useAhead(this.pressCaptured);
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
      if (hit?.pickedMesh?.metadata?.kind === 'furniture') {
        if (this.answersPost(hit)) this.operatePost(aimedPost(hit)!);
        return;
      }
      if (hit?.pickedMesh?.metadata?.kind === 'door') {
        const { id } = hit.pickedMesh.metadata;
        // A shutter does not answer where its wall is not drawn: in the plan, or above a section.
        const hidden =
          this.mode === 'plan' || (scene.clipPlane?.dotCoordinate(hit.pickedPoint!) ?? 0) > 0;
        if (hidden && this.exterior?.shutters.some((shutter) => shutter.id === id)) return;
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
    const furniture = new OrbitContentMotion(() => furnitureObstaclesRevision(scene));
    scene.onBeforeRenderObservable.add(() => {
      if (scene.activeCamera === this.orbit) furniture.apply(this.orbit);
      if (
        this.transitions?.cameraTransition.active &&
        this.mode === 'overview' &&
        !this.exteriorView
      ) {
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
    return this.transitions.setMode(mode, exterior, destination);
  }

  private currentViewKey(): string {
    return viewKey(this.mode, this.exteriorView);
  }

  /**
   * Keeps the picture on screen across a scene rebuild, until the new scene has drawn it
   * complete; `done` then drops what was held over it. Returns the early release.
   */
  holdImage(done: () => void): (fadeMs?: number, onFaded?: () => void) => void {
    return this.transitions.holdImage(done);
  }

  /** Resolves once the current view is drawn for real; gives up after `timeoutMs`. */
  async whenReady(timeoutMs = 20000): Promise<void> {
    return this.transitions.whenReady(timeoutMs);
  }

  /** The mouse drives the look: captured by the browser or, failing that, followed (`MouseLook`). */
  get mouseCaptured(): boolean {
    return document.pointerLockElement === this.canvas || this.mouseLook?.active === true;
  }

  captureMouse() {
    this.dismissModeDissolve(false);
    this.finishCameraTransition();
    this.canvas.focus();
    this.cancelCaptureRetry();
    if (!canCaptureMouse(this.canvas)) {
      this.mouseLook.start();
      return;
    }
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

  /**
   * Drops the visitor at `point` at eye height over the floor there, facing the level's
   * spawn yaw, with no residual look direction.
   */
  private placeWalk(point: Point2) {
    this.walk.position.set(
      point[0],
      floorElevationAt(this.level, point) + this.eyeHeight,
      point[1],
    );
    this.walk.rotation.set(0, cameraYaw(this.level.spawn.yaw, this.scene.useRightHandedSystem), 0);
    this.walk.cameraDirection.setAll(0);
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
      this.placeWalk(point);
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
    const immediate = prefersReducedMotion();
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
    this.transitions?.stepCameraTransition();
  }

  private cancelCameraTransition() {
    if (!this.cameraTransition.active) return;
    this.transitions.cancelCameraTransition();
    this.orbit?.resetViewHistory?.();
    this.planViewCtrl?.syncZoomAfterTransition();
  }

  private finishCameraTransition() {
    if (!this.orbit || !this.cameraTransition.finish(this.orbit, this.aspectRatio())) {
      return;
    }
    this.orbit.resetViewHistory?.();
    if (this.mode === 'overview' && !this.exteriorView) this.updateCutaway();
  }

  private stepOrbitTour() {
    const tour = this.orbitTour;
    if (!tour || !this.orbit) return;
    const progress =
      tour.duration <= 0 ? 1 : Math.min(1, (performance.now() - tour.start) / tour.duration);
    const eased = smoothstep(0, 1, progress);
    this.orbit.alpha = tour.from + (tour.to - tour.from) * eased;
    this.canvas.dataset.orbitTourAngle = String(this.orbit.alpha - tour.from);
    if (progress >= 1) {
      this.orbitTour = undefined;
      this.canvas.dataset.orbitTour = 'complete';
    }
  }

  reset() {
    const transitioning = Boolean(this.transitions?.cameraTransition.active);
    this.cancelOrbitTour();
    this.dismissModeDissolve(false);
    const before =
      !transitioning &&
      this.hasRenderedFrame &&
      !this.immersive &&
      this.mode !== 'walk' &&
      !(this.mode === 'plan' && this.planViewCtrl?.reserve) &&
      this.orbit
        ? captureOrbitPose(this.orbit)
        : undefined;
    this.transitions?.cameraTransition.cancel(false);
    stopOrbit(this.orbit);
    const destination = findVisitDestination(this.scene, this.level, this.level.spawn.position);
    if (!destination && this.mode === 'walk') {
      this.setMode('overview');
      this.onDestinationRejected?.();
    }
    const point = destination ?? this.level.spawn.position;
    this.placeWalk(point);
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
      this.transitions?.cameraTransition.start(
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
   * E or a click in the visit: the door, shower flap, switch or shutter control ahead answers,
   * the stair ahead is taken.
   * A click that is not made with a captured mouse never changes floor.
   */
  useAhead(stairs = true) {
    this.use(this.scene.pickWithRay(this.walk.getForwardRay(WALK_REACH)), stairs);
  }

  /** A finger uses what it taps, wherever it is on screen, within the same reach. */
  private useTouched() {
    const hit = this.scene.pick(this.scene.pointerX, this.scene.pointerY);
    if (hit.distance <= WALK_REACH) this.use(hit, true);
  }

  private use(hit: PickingInfo | null, stairs: boolean) {
    const metadata = hit?.pickedMesh?.metadata;
    const post = aimedPost(hit);
    if (post) this.operatePost(post);
    else if (metadata?.kind === 'door') this.toggleDoor(metadata.id);
    else if (typeof metadata?.toggle === 'function') {
      metadata.toggle();
      this.requestRender();
    } else if (stairs && metadata?.kind === 'stair')
      this.takeStair(metadata.id, metadata.direction);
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
    const preloaded = this.replaceLevel(project, next, true);
    const arrival = findVisitDestination(this.scene, next, passage.arrival) ?? passage.arrival;
    const yaw = yawFromDirection(new Vector3(passage.heading[0], 0, passage.heading[1]));
    const immersive = this.immersive;
    if (immersive) {
      immersive.arrive(arrival, yaw);
      this.refreshDisplayedLevel();
    } else if (walked) {
      if (!preloaded) this.transitions?.resetWarmth();
      this.refreshDisplayedLevel();
    } else {
      // A level never drawn is a new set of shaders: the walk is prepared again behind the overlay.
      if (!preloaded) this.transitions?.resetWarmth();
      this.walk.rotation.set(0, yaw, 0);
      this.walk.cameraDirection.setAll(0);
      this.setMode('walk', false, arrival);
    }
    this.requestRender();
    return true;
  }

  /**
   * Another level chosen by name: the same view, from that level's start, inside the same scene.
   * False when the project has no such level, or in a headset.
   */
  showLevel(levelId: string): boolean {
    const project = this.loadedProject;
    const next = project?.levels.find((level) => level.id === levelId);
    if (!project || !next || !this.scene || this.immersive) return false;
    const { mode, exteriorView } = this;
    this.cancelOrbitTour();
    this.clearKeys();
    this.transitions.cancelSceneTransitions();
    // The outgoing level is not a picture to animate from.
    this.hasRenderedFrame = false;
    if (!this.replaceLevel(project, next, false)) this.transitions.resetWarmth();
    this.standOrbitOver(next);
    this.eyeHeight = applyEyeHeight(this.walk, next, this.eyeHeight);
    this.placeWalk(next.spawn.position);
    if (!this.setMode(mode, exteriorView)) this.setMode('overview');
    // The temporal passes would blend the old level into the first images.
    this.scene.activeCamera?.resetViewHistory?.();
    this.requestRender();
    return true;
  }

  /**
   * Replaces the displayed level in the scene. True when it was already drawn beside the old one:
   * its shaders came along, there is no preparation to wait for.
   */
  private replaceLevel(project: HouseProject, next: Level, byStair: boolean): boolean {
    // A preparation under way draws the meshes that leave: it starts over.
    const preloaded =
      !this.transitions?.isPreparing &&
      this.otherLevels.some((built) => built.level.id === next.id);
    this.measureTool?.cancel();
    this.measureTool?.clearPinned();
    this.releaseLevels();
    this.level = next;
    this.buildLevels(project, next);
    this.buildLevelOverlays();
    this.cutawaySelection = '';
    this.aim.forget();
    this.walkRest.forget();
    // The host mounts the new level's furniture before a landing is checked against it.
    this.onLevelChange?.(next.id, byStair);
    return preloaded;
  }

  /** The orbit camera's default angle, distance and limits over a level. */
  private standOrbitOver(level: Level) {
    const extent = bounds(level.outline);
    const reach = Math.max(extent.width, extent.depth);
    this.orbit.setTarget(
      new Vector3(extent.center[0], level.elevation + 0.35, extent.center[1]),
      false,
      true,
      true,
    );
    this.orbit.upperRadiusLimit = reach * 6;
    this.orbit.alpha = Math.PI * 0.66;
    this.orbit.beta = 0.66;
    this.orbit.radius = reach * 1.9;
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

  /** What the post's links still lead to on the displayed level, with their present state. */
  private postTargets({ post, targets }: AimedPost) {
    const lamps = this.wallLamps.map(({ id, position: { x, z } }) => ({
      id,
      position: [x, z] as Point2,
    }));
    return plateTargets(this.level, this.site, lamps)
      .filter((target) => target.post === post && targets.includes(target.id))
      .flatMap((target) => {
        if (target.post === 'switch')
          return [
            {
              ...target,
              on: this.isLit(target.id),
              set: (on: boolean) => this.switchLight(target.id, on),
            },
          ];
        const shutter = this.exterior?.shutters.find((s) => s.id === `shutter:${target.id}`);
        if (!shutter) return [];
        const set = (on: boolean) => void (shutter.target = on ? 0 : 1);
        return [{ ...target, on: shutter.target === 0, set }];
      });
  }

  private operatePost(aimed: AimedPost) {
    const targets = this.postTargets(aimed);
    const { on } = postAction(aimed.post, targets);
    if (on === undefined) return;
    for (const target of targets) target.set(on);
    if (aimed.post === 'switch') this.updateLamps();
    this.requestRender();
  }

  private isLit(id: string) {
    return this.lightOn !== this.switched.has(id);
  }

  private switchLight(id: string, on: boolean) {
    if (on === this.lightOn) this.switched.delete(id);
    else this.switched.add(id);
  }

  /** In Vue 3D, a click on a linked switch or shutter control operates it. */
  answersPost(hit: PickingInfo | null): boolean {
    const post = this.mode === 'overview' ? aimedPost(hit) : undefined;
    return !!post && this.postTargets(post).length > 0;
  }

  /** A door, a window, a garden gate or a roller shutter. */
  toggleDoor(id: string) {
    const shutter = this.exterior?.shutters.find((s) => s.id === id);
    if (shutter) {
      shutter.target = 1 - shutter.target;
      return;
    }
    const door =
      this.house.doors.find((d) => d.id === id) ?? this.exterior?.gates.find((g) => g.id === id);
    if (door) {
      // A leaf never closes on the visitor: the two would be stuck in each other.
      if (door.open && this.mode === 'walk' && standsInOpening(this.level, id, this.visitorPoint()))
        return;
      door.open = !door.open;
      door.target = door.open ? 1 : 0;
    }
  }

  /** Where the visitor stands in the plan, on screen or in the headset. */
  private visitorPoint(): Point2 {
    return this.immersive?.position ?? [this.walk.position.x, this.walk.position.z];
  }

  setInteriorDoors(open: boolean) {
    this.house.doors
      .filter((d) => !d.exterior)
      .forEach((d) => {
        d.open = open;
        d.target = open ? 1 : 0;
      });
  }

  setWallLamps(lamps: readonly RoomLight[]) {
    this.wallLamps = lamps;
    this.updateLamps();
    this.requestRender();
  }

  /** Sets every light; each switch is then free to change its own. */
  setLights(enabled: boolean) {
    this.lightOn = enabled;
    this.switched.clear();
    this.updateLamps();
    this.requestRender();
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
    if (paused) this.mouseLook?.stop();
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
    this.lookSensitivity = applyLookSensitivity(this.walk, multiplier, this.touchWalk);
    return this.lookSensitivity;
  }

  /** The visit is driven by a finger or, again, by the mouse. */
  setTouchWalk(active: boolean) {
    this.touchWalk = active;
    if (active) this.mouseLook?.stop();
    if (!this.walk) return;
    applyLookSensitivity(this.walk, this.lookSensitivity, active);
    this.syncWalkFov();
    this.requestRender();
  }

  /** The on-screen stick's tilt, undefined at rest; it walks whatever holds the focus. */
  setWalkStick(axes: { forward: number; side: number } | undefined) {
    if (axes) {
      this.dismissModeDissolve();
      this.cancelCameraTransition();
    }
    this.keys.stick = axes;
    this.requestRender();
  }

  private syncWalkFov() {
    if (this.walk) this.walk.fov = walkFov(this.aspectRatio(), this.touchWalk);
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

  setArchitecturalMode(enabled: boolean) {
    if (this.currentArchitecturalMode === enabled) return;
    this.currentArchitecturalMode = enabled;
    if (!this.scene) return;
    this.updateLighting();
    this.requestRender();
  }

  private applyArchitecturalGrading() {
    if (!this.scene) return;
    const active = isArchitecturalActive(
      this.currentArchitecturalMode,
      this.mode,
      this.immersiveActive,
    );
    const profile = activeRenderProfile(
      this.currentArchitecturalMode,
      this.mode,
      this.immersiveActive,
    );
    this.scene.imageProcessingConfiguration.exposure = profile.exposure;
    this.scene.imageProcessingConfiguration.contrast = profile.contrast;
    this.shadow?.setDarkness(
      !this.solarPosition && active
        ? profile.shadowDarkness
        : STANDARD_RENDER_PROFILE.shadowDarkness,
    );
    this.viewEffects?.setOcclusionStrength(profile.occlusionStrength);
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
    this.solarPreview = position;
    this.refreshSun();
  }

  get lightAmbience() {
    return this.ambienceChoice;
  }

  /** A ready-made light, shown over the solar preview until « Jour » gives it back. */
  setLightAmbience(ambience: Ambience) {
    if (this.ambienceChoice === ambience) return;
    this.requestRender();
    this.ambienceChoice = ambience;
    this.refreshSun();
  }

  private refreshSun() {
    if (!this.scene) return;
    this.updateSky();
    this.updateLighting();
  }

  private get solarPosition(): SolarPosition | undefined {
    return ambienceSun(this.ambienceChoice) ?? this.solarPreview;
  }

  /** None in the plan, whose light is neutral, nor under the standard light. */
  private get sunAltitude() {
    return this.mode === 'plan' ? undefined : this.solarPosition?.altitudeDeg;
  }

  /** Where the sky's light comes from: at night the scene's sun is the moon, not the real one. */
  private get skyDirection() {
    const direction = this.solarPosition?.lightDirection;
    return direction
      ? new Vector3(direction.x, direction.y, direction.z)
      : this.lighting.sun.direction;
  }

  private get nightShare() {
    return this.sunAltitude === undefined ? 0 : 1 - twilight(this.sunAltitude);
  }

  /** The background is dark: the interface takes its night colours. */
  get darkSky() {
    return this.nightShare > 0.6;
  }

  /**
   * What lies behind and around the house: the sky in Visite; in Vue 3D a backdrop, stars at
   * night, and the meadow around the plot or the shadow of a house without one. None in the
   * plan, which stays flat, nor in a headset, where a screen-space gradient would turn with
   * the head.
   */
  private updateSky() {
    const tint = nightTint(this.sunAltitude);
    this.planOpenings?.setCutawayTint(cutTint(this.sunAltitude));
    const horizon = this.walkHorizon?.material as StandardMaterial | undefined;
    horizon?.emissiveColor.copyFrom(tint);
    horizon?.diffuseColor.copyFrom(tint);
    this.walkHorizon?.setEnabled(this.mode === 'walk');
    this.modelGround?.setEnabled(this.mode === 'overview');
    this.modelShadow?.setEnabled(this.mode === 'overview');
    this.stars?.setEnabled(this.mode === 'overview' && this.darkSky);
    // The next view is prepared before its first image: the glass must not be part of it.
    if (!this.mirrorEye) this.mirrorReflection?.step();
    if (this.scene) {
      this.scene.clearColor =
        this.mode === 'plan' && !this.currentPlanColors
          ? new Color4(0.957, 0.957, 0.941, 0)
          : new Color4(0.918, 0.925, 0.906, 0);
      // The headset has no sky layer: its plain background takes the night itself.
      if (this.immersive) this.scene.clearColor.multiplyInPlace(tint.toColor4(1));
    }
    if (!this.sky) return;
    this.sky.isEnabled = this.mode !== 'plan' && !this.immersive;
    paintSky(this.sky, this.sunAltitude, this.mode === 'walk' ? SKY_STOPS : BACKDROP_STOPS);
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

  /**
   * Links the shaders of the dimension lines and of a transparent export's plinth: hidden on
   * screen, they are first drawn by the capture, which skips a mesh whose shader is still
   * compiling in the background.
   */
  async prepareCapture(dimensions: boolean, background = true): Promise<void> {
    const drawn: Mesh[] = dimensions && this.mode !== 'walk' ? [...this.dimensions] : [];
    if (!background && this.mode === 'overview' && this.modelPlinth) drawn.push(this.modelPlinth);
    await Promise.all(drawn.map((mesh) => mesh.material?.forceCompilationAsync(mesh)));
  }

  /** Copy WebGL synchronously before the browser discards its drawing buffer. */
  captureCanvas(dimensions = false, background = true, levelPhoto = false): HTMLCanvasElement {
    if (levelPhoto && this.mode === 'walk' && !this.immersive)
      return withLevelPhoto(this.walk, () => this.captureCanvas(dimensions, background));
    this.finishCameraTransition();
    // An image is exported at full resolution, whatever « Qualité » lowered on screen.
    return this.quality.withFullResolution(() => {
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
        // A transparent export leaves out the background and the model's surroundings, like the page behind it.
        skyWasEnabled = this.sky?.isEnabled ?? false;
        if (this.sky && !background) this.sky.isEnabled = false;
        if (this.walkHorizon && !background) set(this.walkHorizon, false);
        for (const mesh of [this.modelGround, this.modelShadow, this.stars])
          if (mesh && !background) set(mesh, false);
        // The meadow would let it show through; without it, the plinth gives the plot its edge.
        if (this.modelPlinth && !background) set(this.modelPlinth, this.mode === 'overview');
        for (const mesh of this.dimensions) set(mesh, dimensions && this.mode !== 'walk');
        if (!dimensions) for (const mesh of this.measureTool?.meshes ?? []) set(mesh, false);
        for (const mesh of this.house?.highlights.values() ?? []) set(mesh, false);
        for (const mesh of this.scene.meshes) {
          if (mesh.metadata?.kind !== 'furniture-overlay') continue;
          const dimension = !!mesh.metadata.label || mesh.name === 'furniture:dimension-label';
          set(mesh, dimensions && dimension);
        }
        // Freeze camera input and animations for this extra render: exporting is not navigation.
        const render = () => this.scene.render(false, true);
        // The export may have levelled the camera since the last image.
        this.mirrorReflection?.step(this.mirrorEye);
        if (this.viewEffects) this.viewEffects.renderCapture(render);
        else render();
        context.drawImage(this.canvas, 0, 0);
        return output;
      } finally {
        for (const [mesh, enabled] of changed) if (!mesh.isDisposed()) mesh.setEnabled(enabled);
        if (this.sky) this.sky.isEnabled = skyWasEnabled;
        this.capturing = false;
        this.scene.activeCamera?.resetViewHistory?.();
        this.requestRender();
      }
    });
  }

  private updateLamps() {
    const lamps = [...this.house.roomLights, ...this.wallLamps];
    applyFixtureLights(
      this.scene,
      lamps,
      this.mode,
      (id) => this.isLit(id),
      this.solarPosition?.altitudeDeg,
      this.openingProgress(),
    );
    const night = this.mode === 'overview' ? this.nightShare : 0;
    this.lampHalos?.update(lamps, night);
    // From outside, a lit house shows by its windows; the panes let too little of a room through.
    const lit = this.exteriorView && lamps.some(({ intensity }) => intensity > 0) ? night : 0;
    const glow = (strength: number) => LAMP_NIGHT_COLOR.scale(strength * lit);
    const roofPane = this.exterior?.materials.find(({ name }) => name === ROOF_PANE);
    for (const pane of [this.materials?.glass, roofPane])
      pane?.emissiveColor.copyFrom(glow(LIT_PANE_GLOW));
    this.materials?.frosted?.emissiveColor.copyFrom(glow(LIT_FROSTED_GLOW));
  }

  private openingProgress(): OpeningProgressOf {
    const progress = new Map(
      [...this.house.doors, ...(this.exterior?.shutters ?? [])].map((o) => [o.id, o.progress]),
    );
    return (id) => ({
      door: progress.get(id) ?? 0,
      shutter: progress.get(`shutter:${id}`) ?? 0,
    });
  }

  private updateLighting() {
    const interior = this.mode === 'walk';
    this.updateShadowPolicy();
    this.house.ceiling.setEnabled(interior);
    this.house.fixtures.forEach((f) => f.setEnabled(interior));
    // In a room, walls hide walls: their depth first spares lighting the hidden ones.
    // From outside few are hidden, and the extra pass costs more than it saves.
    if (this.materials) this.materials.plaster.needDepthPrePass = interior && !this.immersiveActive;
    this.updateLamps();
    this.lighting.apply(
      this.mode,
      this.level,
      this.solarPosition,
      isArchitecturalActive(this.currentArchitecturalMode, this.mode, this.immersiveActive),
      this.immersiveActive,
    );
    this.viewEffects ??= new ViewEffects(this.scene, undefined, undefined, () =>
      this.requestRender(),
    );
    this.applyArchitecturalGrading();
    if (this.exterior)
      this.viewEffects.setExteriorMaterials([
        ...this.exterior.materials,
        ...(this.materials?.outdoor ?? []),
      ]);
    this.viewEffects.updateEnvironment(
      this.mode,
      this.skyDirection,
      this.solarPosition?.altitudeDeg,
    );
    if (this.modelGround && this.exterior) {
      const { hemispheric, sun } = this.lighting;
      const light = groundLight(
        hemispheric,
        sun,
        this.skyDirection,
        this.scene.environmentTexture ? this.scene.environmentIntensity : 0,
      );
      lightModelGround(this.modelGround, this.exterior.lawn, light);
    }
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
    this.viewEffects.updateEnvironment(
      this.mode,
      this.skyDirection,
      this.solarPosition?.altitudeDeg,
    );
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
    this.mouseLook?.stop();
    const scene = this.scene;
    const viewer = this;
    const opened = await this.headset.open({
      scene,
      engine: this.engine,
      get level() {
        return viewer.level;
      },
      get flightsBelow() {
        return viewer.flightsBelow;
      },
      site: this.site,
      eyeHeight: this.eyeHeight,
      start: { point: [this.walk.position.x, this.walk.position.z], yaw: this.walk.rotation.y },
      isDestination: (point) =>
        !!this.loadedProject && isHeadsetDestination(scene, this.loadedProject, this.level, point),
      toggleDoor: (id) => this.toggleDoor(id),
      operatePost: (post) => this.operatePost(post),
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
    this.updateLighting();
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
    this.updateLighting();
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
      multisampled: this.discreteGpu,
      viewSwitched: switched,
      effectTier: this.currentEffectTier,
    });
    this.notifyAmbienceChange();
  }

  private setOrthoSize() {
    this.planViewCtrl.setOrthoSize();
  }

  /** The default Plan framing (and « Recentrer »): the level centred in the free area. */
  private framePlan() {
    this.planViewCtrl.framePlan();
  }

  /** True while the visitor has neither zoomed nor panned since the default framing. */
  private planAtDefault() {
    return this.planViewCtrl.planAtDefault();
  }

  /**
   * Screen space an open edit bar covers. The default framing moves into the space left free,
   * once per change; a view the visitor zoomed or panned keeps its target and scale.
   */
  setPlanReserve(reserve: PlanReserve | undefined) {
    this.planViewCtrl.setPlanReserve(reserve);
  }

  /** Asks for images until the scene is still again; the loop skips them otherwise. */
  requestRender() {
    // Optional: scene tests build a viewer from its prototype, without the constructor.
    this.aim?.invalidate();
    // Optional: scene tests build a viewer from its prototype, without the constructor.
    this.quality?.requestRender();
  }

  /**
   * Draws every image, still or not, until the returned function is called: what
   * `mybob.profile()` needs to measure the cost of an image of a still view.
   */
  holdRendering(): () => void {
    return this.quality.holdRendering();
  }

  /**
   * Keeps the resolution and effect tier until the returned function is called: the pass
   * breakdown compares images that differ by one pass only (`passBreakdown.ts`).
   */
  freezeQuality(): () => void {
    return this.quality.freezeQuality();
  }

  get renderingIdle(): boolean {
    return this.quality?.renderingIdle ?? false;
  }

  /**
   * Development bench only: pins the effect tier and rebuilds the visit pipelines, which
   * is the one way to go back down (a real tier is never lifted).
   */
  forceEffectTier(tier?: number): void {
    this.quality.forceEffectTier(tier);
  }

  /** Effect tier in use on this machine (0 = full quality), for the diagnostic. */
  get currentEffectTier(): number {
    return this.quality?.currentEffectTier ?? 0;
  }

  /** A view changed scale or tier: the host remembers it as the next session's start. */
  onQualityChange?: (view: string, start: QualityStart) => void;

  /** The window now sits on a screen with another cap (multi-screen): views start over. */
  setScreenCap(cap: number) {
    this.quality.setScreenCap(cap);
  }

  /**
   * « Qualité » for every view: automatic views start at `starts[view]`, where this machine
   * left them, or at `seed` (`qualitySeed`). Effects a lower tier removed are built again.
   */
  setQuality(
    quality: Quality,
    starts: Record<string, QualityStart>,
    seed?: QualityStart,
    floor?: number,
  ) {
    this.quality.setQuality(quality, starts, seed, floor);
    // Fixed per machine, not per step: a look that changes by itself reads as a bug.
    this.setArchitecturalMode(quality === 'high' || (quality === 'auto' && !seed));
  }

  /** Display refresh rate read while the view was still, for the diagnostic. */
  get refreshRate(): number | undefined {
    return this.quality?.refreshRate;
  }

  /** Render scale in use on this machine (1 = full resolution), for the diagnostic. */
  get currentRenderScale(): number {
    return this.quality?.currentRenderScale ?? 1;
  }

  private resize(render = true) {
    this.quality.resize(render);
    this.syncWalkFov();
  }

  private beforeFrame() {
    if (this.capturing) return;
    if (this.levelsPending) this.buildPendingLevels();
    const revision = furnitureRevision(this.scene);
    if (revision !== this.furnitureRevision) {
      this.furnitureRevision = revision;
      this.aim.invalidate();
      this.walkRest.forget();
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
    const cameraMoved = this.renderScheduler?.cameraMoved ?? this._quality?.cameraMoved ?? true;
    if (
      cameraMoved &&
      !this.transitions?.isPreparing &&
      this.mode === 'overview' &&
      !this.exteriorView
    )
      this.updateCutaway();
    const dt = Math.min(this.engine.getDeltaTime() / 1000, 0.045);
    // Match the collision displacement to frame time, including the garage step.
    this.scene.gravity.y = -15 * dt;
    const doorsMoved = stepSwings(
      dt,
      this.house.doors,
      this.exterior?.gates,
      this.exterior?.shutters,
    );
    if (doorsMoved) {
      this.walkRest.forget();
      this.shadowRefresh?.invalidate();
      this.updateLamps();
    }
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
        document.activeElement === this.canvas ||
        document.pointerLockElement === this.canvas ||
        this.keys?.stick !== undefined;
      const axes = !this.paused && active ? this.keys.axes() : undefined;
      stepWalk(this.walk, this.level, this.site, axes, this.walkSpeed, dt, this.flightsBelow);
      if (this.mouseLook?.step(this.lookSensitivity, dt)) this.requestRender();
      // Where this frame's step leads: Babylon applies it after this.
      const step = this.walk.cameraDirection;
      bendWalk(this.walk, this.bendAt([p.x + step.x, p.z + step.z], p.y), dt);
      this.walkRest.step(this.walk);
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
        nearPost: aim.post && postAction(aim.post.post, this.postTargets(aim.post)),
        nearFurnitureId: this.paused ? undefined : aim.furnitureId,
        locked: this.mouseCaptured,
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

  /** Opens the editor of the piece looked at in the visit; false when there is none. */
  editFurnitureAhead(): boolean {
    const id = findEditableFurniture(this.walk, this.scene);
    if (id) this.onEditFurniture?.(id);
    return Boolean(id);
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
    // No capture to leave with Escape, which also closes the iPad's full screen: Space does it.
    if (this.mode === 'walk' && !event.repeat && !canCaptureMouse(this.canvas)) {
      if (event.code === 'Escape') this.mouseLook?.stop();
      else if (event.code === 'Space') {
        if (this.mouseCaptured) this.mouseLook?.stop();
        // Under a finger the look is three times faster: a press of the mouse ends that first.
        else if (!this.touchWalk) this.captureMouse();
      }
    }
    if (this.mode === 'walk' && event.code === 'KeyE' && !event.repeat) this.useAhead(true);
    if (this.mode === 'walk' && event.code === 'KeyF') {
      if (!event.repeat && this.editFurnitureAhead()) event.preventDefault();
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
    return this.planViewCtrl.planUpDegrees(cameraMoved);
  }
  private keyup = (event: KeyboardEvent) => {
    this.keys.release(event.code);
    this.resnapMeasurement(event);
  };
  /** Leaving or returning to the page: the next images say nothing about the machine. */
  private pauseMeasure = () => {
    this.quality.pauseMeasure();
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
    return this.planViewCtrl.planView();
  }

  cameraView(): CameraView {
    const { alpha, beta, radius, target } = this.orbit;
    const { position, rotation } = this.walk;
    return {
      plan: this.planView(),
      orbit: { alpha, beta, radius, target: [target.x, target.y, target.z] },
      walk: { position: [position.x, position.z], yaw: rotation.y, pitch: rotation.x },
    };
  }

  /** Back to `view` in the current mode; a visit whose spot is taken, even a step aside, stays at the level's start. */
  restoreCamera({ plan, orbit, walk }: CameraView) {
    this.transitions.cancelCameraTransition();
    if (this.mode === 'plan') {
      if (plan) this.restorePlanView(plan);
    } else if (this.mode === 'overview') {
      this.orbit.setTarget(new Vector3(...orbit.target), false, true, true);
      Object.assign(this.orbit, { alpha: orbit.alpha, beta: orbit.beta, radius: orbit.radius });
    } else {
      const [x, z] = walk.position;
      // A visitor may stand closer to a wall, or in a doorway, than an arrival point may be.
      const spot = isHeadsetDestination(this.scene, this.loadedProject!, this.level, walk.position)
        ? walk.position
        : findVisitDestination(this.scene, this.level, walk.position);
      if (spot && Math.hypot(spot[0] - x, spot[1] - z) < 0.75) {
        this.placeWalk(spot);
        this.walk.rotation.set(walk.pitch, walk.yaw, 0);
      }
    }
    this.requestRender();
  }

  restorePlanView(view: PlanView) {
    this.planViewCtrl.restorePlanView(view);
  }

  private zoomPlan(factor: number) {
    this.planViewCtrl.zoomPlan(factor);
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
    this.mouseLook.dispose();
    this.resizeObserver.disconnect();
    this.transitions?.releaseHeldFrame(0);
    this.engine.dispose();
    this.canvas.removeEventListener('wheel', this.planWheel);
    this.canvas.removeEventListener('pointerdown', this.orbitPointerDown, true);
    document.removeEventListener('visibilitychange', this.wake);
    for (const type of WAKE_EVENTS) window.removeEventListener(type, this.wake, true);
  }
}
