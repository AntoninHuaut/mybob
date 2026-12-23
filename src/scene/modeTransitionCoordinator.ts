import { Camera } from '@babylonjs/core/Cameras/camera';
import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import type { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { GreasedLineMesh } from '@babylonjs/core/Meshes/GreasedLine/greasedLineMesh';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { groundElevationAt } from '../model/geometry';
import type { Level, Point2, ProjectSite } from '../model/types';
import type { ExteriorScene } from './buildExterior';
import type { HouseScene } from './buildHouse';
import {
  CameraTransition,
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
import { stopOrbit } from './coordinates';
import { exteriorOverview, type PlanReserve } from './framing';
import { HeldFrame } from './heldFrame';
import { findVisitDestination, isParcelDestination, isSceneVisitDestination } from './navigation';
import { pluginSummary, shaderLog } from './shaderLog';
import {
  LOOKUP_MAX_FRAMES,
  PreparationProgress,
  ViewWarmth,
  nextFrame,
  nextPaint,
  primeMaterials,
  viewKey,
  warmFrames,
} from './shaderWarmup';
import type { ShadowRefresh } from './shadowRefresh';
import type { WallCutaway, WallDisplay } from './wallCutaway';
import type { ImmersiveWalk } from './xrWalk';
import type { ViewMode } from './viewer';

export interface ModeTransitionHost {
  readonly canvas: HTMLCanvasElement;
  readonly engine: AbstractEngine;
  readonly hardwareRenderer: boolean;
  getScene(): Scene | undefined;
  getOrbit(): ArcRotateCamera | undefined;
  getWalk(): UniversalCamera | undefined;
  getLevel(): Level;
  getSite(): ProjectSite | undefined;
  getMode(): ViewMode;
  setModeState(mode: ViewMode, exteriorView: boolean): void;
  getExteriorView(): boolean;
  getPlanColors(): boolean;
  getExterior(): ExteriorScene | undefined;
  getExteriorFrame(): Level | undefined;
  getExteriorSubject(): Vector3[];
  getParcelInView(): Vector3[] | undefined;
  getHouse(): HouseScene | undefined;
  getDimensions(): GreasedLineMesh[];
  getDimensionOn(): boolean;
  getEyeHeight(): number;
  getHasRenderedFrame(): boolean;
  getImmersive(): ImmersiveWalk | undefined;
  exitImmersive(): void;
  getWallDisplay(): WallDisplay;
  getWallCutaway(): WallCutaway | undefined;
  getSectionHeight(): number | undefined;
  getShadowRefresh(): ShadowRefresh | undefined;
  getPlanReserve(): PlanReserve | undefined;
  currentViewKey(): string;
  aspectRatio(): number;
  requestRender(): void;
  clearKeys(): void;
  cancelCaptureRetry(): void;
  cancelOrbitTour(): void;
  updateRoofVisibility(): void;
  updateOtherLevels(): void;
  updateSky(): void;
  setGoToMode(enabled: boolean): void;
  setMeasureMode(enabled: boolean): void;
  framePlan(): void;
  fitOverview(): void;
  updateLighting(): void;
  updateInteriorAmbience(): void;
  updateOrbitBloom(): void;
  updateSection(): void;
  updateCutaway(): void;
  onViewChange(mode: ViewMode): void;
  onDestinationRejected(): void;
  onPreparationCue(mode?: ViewMode): void;
  onPreparing(active: boolean, first: boolean): void;
  onPreparingProgress(fraction: number): void;
  onViewSettled(): void;
}

/** Coordinates view mode switches, shader warmup, held-frame dissolves, and camera transitions. */
export class ModeTransitionCoordinator {
  private readonly warmth = new ViewWarmth();
  private preparing = false;
  private heldFrame?: HeldFrame;
  readonly cameraTransition = new CameraTransition();
  private modeSwitchHold?: (fadeMs?: number, onFaded?: () => void) => void;
  private pendingModeTransition?: () => number;
  private modeDissolveActive = false;
  private modeSwitchToken = 0;
  private cueActive = false;
  private prepareOverlayTimer?: ReturnType<typeof setTimeout>;

  constructor(private readonly host: ModeTransitionHost) {}

  get viewSettled(): boolean {
    return (
      !this.preparing &&
      !this.cameraTransition.active &&
      !this.modeSwitchHold &&
      !this.modeDissolveActive
    );
  }

  get isPreparing(): boolean {
    return this.preparing;
  }

  get hasHeldFrame(): boolean {
    return Boolean(this.heldFrame?.active);
  }

  get isModeDissolveActive(): boolean {
    return this.modeDissolveActive;
  }

  isCold(key: string): boolean {
    return this.warmth.isCold(key);
  }

  resetWarmth() {
    this.warmth.reset();
  }

  drawnHeldFrame(effectsReady: boolean) {
    if (this.heldFrame?.active) this.heldFrame.drawn(effectsReady);
  }

  releaseHeldFrame(fadeMs = 0) {
    this.heldFrame?.release(fadeMs);
  }

  private clearPreparationFeedback() {
    clearTimeout(this.prepareOverlayTimer);
    this.prepareOverlayTimer = undefined;
    if (this.cueActive) {
      this.cueActive = false;
      this.host.onPreparationCue();
    }
  }

  clearTransitionState() {
    this.clearPreparationFeedback();
    this.pendingModeTransition = undefined;
    this.modeDissolveActive = false;
    const releaseHold = this.modeSwitchHold;
    this.modeSwitchHold = undefined;
    releaseHold?.(0);
    this.heldFrame?.clearFading();
  }

  cancelSceneTransitions() {
    this.cameraTransition.cancel(false);
    this.clearTransitionState();
  }

  dismissModeDissolve(notify = true) {
    this.heldFrame?.clearFading();
    if (!this.modeDissolveActive) return;
    this.modeDissolveActive = false;
    if (notify) this.host.onViewSettled();
  }

  stepCameraTransition() {
    const orbit = this.host.getOrbit();
    if (orbit) this.cameraTransition.step(orbit, this.host.aspectRatio());
  }

  cancelCameraTransition() {
    if (!this.cameraTransition.active) return;
    this.cameraTransition.cancel();
  }

  finishCameraTransition() {
    const orbit = this.host.getOrbit();
    if (!orbit || !this.cameraTransition.finish(orbit, this.host.aspectRatio())) return;
  }

  /**
   * Releases a hold held across a view switch: one render of the finished scene under the
   * held picture, then either a crossfade that keeps the dissolve alive until the new view
   * has fully replaced it, or an immediate release. A stale token leaves the dissolve alone.
   */
  private settleModeHold(
    releaseHold: (fadeMs?: number, onFaded?: () => void) => void,
    token: number,
    crossfadeMs: number,
  ) {
    const scene = this.host.getScene();
    if (
      !this.hasHeldFrame &&
      scene &&
      this.host.engine.getRenderWidth() > 0 &&
      this.host.engine.getRenderHeight() > 0
    ) {
      scene.render();
    }
    if (crossfadeMs > 0 && !this.cameraTransition.active) {
      this.modeDissolveActive = true;
      releaseHold(crossfadeMs, () => {
        if (this.modeSwitchToken !== token) return;
        this.modeDissolveActive = false;
        this.host.onViewSettled();
      });
    } else {
      releaseHold(crossfadeMs);
      if (!this.cameraTransition.active) this.host.onViewSettled();
    }
  }

  setMode(mode: ViewMode, exterior = false, destination?: Point2): boolean {
    const scene = this.host.getScene();
    if (!scene) return false;
    const immersive = this.host.getImmersive();
    if (immersive && mode === 'walk') return true;
    const orbit = this.host.getOrbit();
    const walk = this.host.getWalk();
    const level = this.host.getLevel();
    const site = this.host.getSite();

    const switchToken = ++this.modeSwitchToken;
    const previousMode = this.host.getMode();
    const previousExterior = this.host.getExteriorView();
    const nextExterior = exterior && mode === 'overview';
    const stayingInOverview = previousMode === 'overview' && mode === 'overview';
    const togglingExterior = stayingInOverview && previousExterior !== nextExterior;
    const previousCameraIsWalk = scene.activeCamera === walk;
    const previousOrbit = orbit ? captureOrbitPose(orbit) : undefined;
    let previousWalk:
      | {
          position: [number, number, number];
          forward: [number, number, number];
          fov: number;
        }
      | undefined;
    if (previousCameraIsWalk && walk) {
      walk.computeWorldMatrix();
      const fwd = walk.getDirection(Vector3.Forward(scene.useRightHandedSystem));
      previousWalk = {
        // The eyes, lower than `position` while the visitor bends.
        position: walk.globalPosition.asArray() as [number, number, number],
        forward: [fwd.x, fwd.y, fwd.z],
        fov: walk.fov,
      };
    }
    let walkDestination: Point2 | undefined;
    if (mode === 'walk' && walk) {
      const current: Point2 = [walk.position.x, walk.position.z];
      // Coming back from the plan while standing on the parcel keeps that spot:
      // the visit is not only an interior viewpoint any more.
      const point =
        destination !== undefined
          ? isSceneVisitDestination(scene, level, destination)
            ? destination
            : undefined
          : (findVisitDestination(scene, level, current) ??
            (isParcelDestination(level, site, current) ? current : undefined));
      if (!point) {
        this.host.onDestinationRejected();
        return false;
      }
      walkDestination = point;
    }
    this.host.requestRender();
    this.pendingModeTransition = undefined;
    this.modeDissolveActive = false;
    this.clearPreparationFeedback();
    this.host.cancelOrbitTour();
    this.cameraTransition.cancel(false);
    const outgoingWarm = !(
      this.host.hardwareRenderer &&
      !immersive &&
      this.warmth.isCold(this.host.currentViewKey())
    );
    const nextKey = viewKey(mode, exterior && mode === 'overview');
    const willPrepare = Boolean(
      this.host.hardwareRenderer && !immersive && this.warmth.isCold(nextKey),
    );
    const hasRenderedFrame = this.host.getHasRenderedFrame();
    const animated = Boolean(hasRenderedFrame && !immersive && !prefersReducedMotion());
    if (
      (willPrepare || animated) &&
      hasRenderedFrame &&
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
    if (walkDestination && walk) {
      walk.position.set(
        walkDestination[0],
        groundElevationAt(level, site, walkDestination) + this.host.getEyeHeight(),
        walkDestination[1],
      );
    }
    if (immersive) {
      // The session ends asynchronously; `leaveImmersive` then restores this mode's camera.
      this.host.exitImmersive();
    }
    this.host.clearKeys();
    this.host.cancelCaptureRetry();
    if (orbit) stopOrbit(orbit);
    // Only leaving the visit frees the mouse: a stair re-enters it, still captured.
    if (
      mode !== 'walk' &&
      document.pointerLockElement &&
      document.pointerLockElement === this.host.canvas
    ) {
      document.exitPointerLock?.();
    }
    orbit?.detachControl();
    walk?.detachControl();
    this.host.setModeState(mode, exterior && mode === 'overview');
    this.host.getExterior()?.root.setEnabled(mode !== 'plan');
    this.host.updateRoofVisibility();
    this.host.updateOtherLevels();
    this.host.updateSky();
    this.host.setGoToMode(false);
    this.host.setMeasureMode(false);
    if (mode === 'walk' && walk) {
      scene.activeCamera = walk;
      walk.attachControl(this.host.canvas, true);
    } else if (orbit) {
      scene.activeCamera = orbit;
      orbit.attachControl(this.host.canvas, true);
      orbit.mode = mode === 'plan' ? Camera.ORTHOGRAPHIC_CAMERA : Camera.PERSPECTIVE_CAMERA;
      if (mode === 'plan') {
        this.host.framePlan();
      } else {
        orbit.lowerAlphaLimit = orbit.upperAlphaLimit = null;
        orbit.lowerRadiusLimit = 2;
        orbit.lowerBetaLimit = 0.03;
        orbit.upperBetaLimit = Math.PI * 0.48;
        if (stayingInOverview) {
          orbit.beta = Math.min(Math.PI * 0.48, Math.max(0.03, orbit.beta));
        } else {
          orbit.beta = 0.66;
          orbit.alpha = Math.PI * 0.66;
        }
        this.host.fitOverview();
      }
    }
    // The ambience is the only part of a mode change that can fail on a given
    // backend. It must not take the rest with it: the section plane, the cutaways
    // and the chrome all depend on this method reaching its end.
    try {
      this.host.updateLighting();
      this.host.updateInteriorAmbience();
      this.host.updateOrbitBloom();
    } catch (error) {
      console.info(
        `[visite] ambiance indisponible : ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const dimensionOn = this.host.getDimensionOn();
    this.host.getDimensions().forEach((mesh) => mesh.setEnabled(dimensionOn && mode !== 'walk'));
    this.host.getHouse()?.setPlanStyle?.(mode === 'plan' && !this.host.getPlanColors());
    this.host.updateSection();
    this.host.updateCutaway();
    const exteriorFrame = this.host.getExteriorFrame();
    if (this.host.getExteriorView() && exteriorFrame && !stayingInOverview && orbit) {
      exteriorOverview(
        orbit,
        exteriorFrame,
        this.host.getExteriorSubject(),
        this.host.getParcelInView(),
        this.host.canvas.clientWidth,
        this.host.canvas.clientHeight,
      );
    }
    // Notify the host before capturing destination framing so Plan edit bars update planReserve first.
    this.host.onViewChange(mode);
    const shouldAnimate = Boolean(animated && !(mode === 'plan' && this.host.getPlanReserve()));
    const targetUpperRadius = orbit?.upperRadiusLimit ?? null;
    let runModeTransition: (() => number) | undefined;
    if (shouldAnimate && orbit) {
      if (mode === 'walk') {
        // Visite uses a clean eye-level dissolve without plunging through walls or ceilings.
        runModeTransition = () => WALK_CROSSFADE_MS;
      } else {
        const destPose: OrbitPose = captureOrbitPose(orbit);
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
              const currentOrbit = this.host.getOrbit();
              if (!currentOrbit || this.modeSwitchToken !== switchToken) return;
              currentOrbit.fov = OVERVIEW_FOV;
              currentOrbit.lowerRadiusLimit = 2;
              currentOrbit.upperRadiusLimit = targetUpperRadius;
              currentOrbit.lowerBetaLimit = 0.03;
              currentOrbit.upperBetaLimit = Math.PI * 0.48;
              currentOrbit.resetViewHistory?.();
              if (this.host.getMode() === 'overview' && !this.host.getExteriorView()) {
                this.host.updateCutaway();
              }
              this.host.requestRender();
              this.host.onViewSettled();
            };
            runModeTransition = () => {
              const currentOrbit = this.host.getOrbit();
              if (!currentOrbit) return 0;
              currentOrbit.lowerRadiusLimit = 0.2;
              currentOrbit.lowerBetaLimit = 0.001;
              currentOrbit.upperBetaLimit = Math.PI * 0.72;
              currentOrbit.upperRadiusLimit = Math.max(
                targetUpperRadius ?? 60,
                fromPose.radius * 1.1,
                targetPose.radius * 1.1,
              );
              this.cameraTransition.start(
                currentOrbit,
                fromPose,
                targetPose,
                this.host.aspectRatio(),
                {
                  duration,
                  easing: 'inOut',
                  reducedMotion: false,
                  immersive: false,
                  onComplete: restoreOverviewLimits,
                  onCancel: restoreOverviewLimits,
                },
              );
              if (this.host.getMode() === 'overview' && !this.host.getExteriorView()) {
                this.host.updateCutaway();
              }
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
              const currentOrbit = this.host.getOrbit();
              if (!currentOrbit || this.modeSwitchToken !== switchToken) return;
              currentOrbit.mode = Camera.ORTHOGRAPHIC_CAMERA;
              currentOrbit.fov = OVERVIEW_FOV;
              currentOrbit.lowerRadiusLimit = 2;
              currentOrbit.upperRadiusLimit = targetUpperRadius;
              currentOrbit.lowerAlphaLimit = currentOrbit.upperAlphaLimit = finalPlanPose.alpha;
              currentOrbit.lowerBetaLimit = currentOrbit.upperBetaLimit = 0.001;
              applyOrbitPose(currentOrbit, finalPlanPose, this.host.aspectRatio());
              currentOrbit.getViewMatrix(true);
              currentOrbit.getProjectionMatrix(true);
              this.host.requestRender();
              this.host.onViewSettled();
            };
            runModeTransition = () => {
              const currentOrbit = this.host.getOrbit();
              if (!currentOrbit) return 0;
              if (stayOrtho) {
                if (posesClose(fromPose, finalPlanPose)) return 0;
                this.cameraTransition.start(
                  currentOrbit,
                  fromPose,
                  finalPlanPose,
                  this.host.aspectRatio(),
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
              currentOrbit.mode = Camera.PERSPECTIVE_CAMERA;
              currentOrbit.lowerAlphaLimit = currentOrbit.upperAlphaLimit = null;
              currentOrbit.lowerBetaLimit = 0.001;
              currentOrbit.upperBetaLimit = Math.PI * 0.72;
              currentOrbit.lowerRadiusLimit = 0.2;
              currentOrbit.upperRadiusLimit = Math.max(
                targetUpperRadius ?? 60,
                fromPose.radius * 1.1,
                overheadPose.radius * 1.1,
              );
              this.cameraTransition.start(
                currentOrbit,
                fromPose,
                overheadPose,
                this.host.aspectRatio(),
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
        this.settleModeHold(releaseHold, switchToken, crossfadeMs);
      } else if (!this.cameraTransition.active) {
        this.host.onViewSettled();
      }
    }
    return true;
  }

  async prepareView() {
    const scene = this.host.getScene();
    if (!scene) return;
    const key = this.host.currentViewKey();
    const first = this.warmth.untouched;
    const preparedToken = this.modeSwitchToken;
    this.preparing = true;
    shaderLog.markView(key, 'start', pluginSummary(scene.materials));
    const progress = new PreparationProgress();
    this.clearPreparationFeedback();
    this.host.onPreparingProgress(0);
    // External rebuilds own their veil. Only a held mode switch needs a destination cue.
    if (first) {
      if (!this.heldFrame?.active) this.host.onPreparing(true, true);
    } else if (!this.heldFrame?.active || this.modeSwitchHold) {
      if (this.modeSwitchHold) {
        this.cueActive = true;
        this.host.onPreparationCue(this.host.getMode());
      }
      this.prepareOverlayTimer = setTimeout(() => {
        this.clearPreparationFeedback();
        if (this.preparing && scene === this.host.getScene() && !scene.isDisposed) {
          this.host.onPreparing(true, false);
        }
      }, SLOW_PREPARE_OVERLAY_MS);
    }
    // Programs that existed before this preparation are not its work.
    const effects = () =>
      (this.host.engine as unknown as { _compiledEffects?: Record<string, { isReady(): boolean }> })
        ._compiledEffects ?? {};
    const before = new Set(Object.keys(effects()));
    const current = () =>
      scene === this.host.getScene() && !scene.isDisposed && key === this.host.currentViewKey();
    try {
      await nextPaint();
      if (!current()) return;
      let image = 0;
      // Keep the view's lighting while drawing both wall material variants and restoring its cut.
      const variants: Array<WallDisplay | undefined> =
        key === 'overview' &&
        (this.host.getWallDisplay() ?? 'auto') === 'auto' &&
        this.host.getSectionHeight() === undefined
          ? ['full', 'low', undefined]
          : [undefined];
      let variant = 0;
      const selectVariant = () => {
        const mode = variants[variant];
        const orbit = this.host.getOrbit();
        if (mode && orbit) {
          this.host.getWallCutaway()?.apply(mode, [orbit.position.x, orbit.position.z]);
        } else {
          this.host.updateCutaway();
        }
        this.host.getShadowRefresh()?.invalidate();
      };
      // A program asked for by a half-ready view is linked for nothing. The view's effects are
      // built after a first frame and their prepass turns on during the next: those two draw no
      // mesh. And Babylon asks for no PBR program before the reflection lookup is decoded.
      const camera = scene.activeCamera;
      if (camera) {
        const mask = camera.layerMask;
        camera.layerMask = 0;
        scene.render();
        this.host.updateOrbitBloom();
        scene.render();
        camera.layerMask = mask;
      }
      for (
        let wait = 0;
        wait < LOOKUP_MAX_FRAMES && !(scene.environmentBRDFTexture?.isReady() ?? true);
        wait++
      ) {
        await nextFrame();
        if (!current()) return;
      }
      // Start links for each state before waiting for readiness. Only split a covered image.
      const covered = first || this.heldFrame?.active;
      if (covered && variants.length === 1 && key !== 'plan') {
        await primeMaterials(scene, current);
        if (!current()) return;
      }
      for (variant = 1; variant < variants.length; variant++) {
        selectVariant();
        if (covered && variant === 1) await primeMaterials(scene, current);
        else {
          scene.render();
          await nextFrame();
        }
        if (!current()) return;
      }
      variant = 0;
      selectVariant();
      await warmFrames({
        renderFrame: () => {
          if (scene !== this.host.getScene() || scene.isDisposed) return;
          scene.render();
          this.host.updateOrbitBloom();
          const fresh = Object.entries(effects()).filter(([k]) => !before.has(k));
          this.host.onPreparingProgress(
            progress.update(
              variant,
              variants.length,
              fresh.filter(([, effect]) => effect.isReady()).length,
              fresh.length,
            ),
          );
          shaderLog.mark(
            `  image ${++image} · effets ${shaderLog.effectCount} · prêts ${this.host.engine.areAllEffectsReady()} · ombre ${this.host.getShadowRefresh()?.settled ?? '-'} · attente ${scene.getWaitingItemsCount()} · actifs ${scene.getActiveMeshes().length}`,
          );
        },
        // Not only the effects: a receiver relinks once the sun shadow map is ready,
        // which only happens after its own settling frames.
        effectsReady: () =>
          scene !== this.host.getScene() ||
          scene.isDisposed ||
          (this.host.engine.areAllEffectsReady() &&
            (this.host.getShadowRefresh()?.settled ?? true) &&
            scene.getWaitingItemsCount() === 0),
        nextVariant: () => {
          if (
            scene !== this.host.getScene() ||
            scene.isDisposed ||
            key !== this.host.currentViewKey() ||
            ++variant >= variants.length
          ) {
            return false;
          }
          selectVariant();
          return true;
        },
      });
    } catch (error) {
      console.info(
        `[vue] préchauffage des shaders interrompu : ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.clearPreparationFeedback();
      // A scene replaced meanwhile has released its effects: it stays cold.
      if (scene === this.host.getScene() && !scene.isDisposed) {
        this.host.updateCutaway();
        // The temporal pass blended the preparation's empty frames: they would tint the view.
        scene.activeCamera?.resetViewHistory?.();
        if (key === this.host.currentViewKey()) this.warmth.markWarm(key);
      }
      shaderLog.markView(key, 'end', pluginSummary(scene.materials));
      this.preparing = false;
      this.host.requestRender();
      this.host.onPreparingProgress(1);
      this.host.onPreparing(false, first);
      const nextCold = Boolean(
        scene === this.host.getScene() &&
        !scene.isDisposed &&
        this.host.hardwareRenderer &&
        !this.host.getImmersive() &&
        this.warmth.isCold(this.host.currentViewKey()),
      );
      if (nextCold) return;
      const settleToken = this.modeSwitchToken;
      if (this.modeSwitchHold) {
        const releaseHold = this.modeSwitchHold;
        this.modeSwitchHold = undefined;
        const runPending = this.pendingModeTransition;
        this.pendingModeTransition = undefined;
        if (scene === this.host.getScene() && !scene.isDisposed) {
          this.settleModeHold(releaseHold, settleToken, runPending ? runPending() : 0);
        } else {
          releaseHold(0);
        }
      } else if (!first || this.modeSwitchToken !== preparedToken) {
        this.pendingModeTransition = undefined;
        if (!this.cameraTransition.active) this.host.onViewSettled();
      }
    }
  }

  /**
   * Keeps the picture on screen across a scene rebuild, until the new scene has drawn it
   * complete; `done` then drops what was held over it. Returns the early release.
   */
  holdImage(done: () => void): (fadeMs?: number, onFaded?: () => void) => void {
    const scene = this.host.getScene();
    if (scene && this.host.engine.getRenderWidth() > 0 && this.host.engine.getRenderHeight() > 0) {
      scene.render();
    }
    this.heldFrame ??= new HeldFrame(this.host.canvas);
    return this.heldFrame.hold(done);
  }

  /** Resolves once the current view is drawn for real; gives up after `timeoutMs`. */
  async whenReady(timeoutMs = 20000): Promise<void> {
    const end = performance.now() + timeoutMs;
    while (
      this.host.getScene() &&
      this.host.hardwareRenderer &&
      (this.preparing || this.warmth.isCold(this.host.currentViewKey())) &&
      performance.now() < end
    ) {
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
  }
}
