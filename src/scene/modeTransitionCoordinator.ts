import { Camera } from '@babylonjs/core/Cameras/camera';
import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import type { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import {
  CameraTransition,
  OVERVIEW_FOV,
  SLOW_PREPARE_OVERLAY_MS,
  WALK_CROSSFADE_MS,
  applyOrbitPose,
  captureOrbitPose,
  posesClose,
  prefersReducedMotion,
  type OrbitPose,
} from './cameraTransition';
import { HeldFrame } from './heldFrame';
import { pluginSummary, shaderLog } from './shaderLog';
import {
  LOOKUP_MAX_FRAMES,
  PreparationProgress,
  ViewWarmth,
  nextFrame,
  nextPaint,
  primeMaterials,
  warmFrames,
} from './shaderWarmup';
import type { ShadowRefresh } from './shadowRefresh';
import { viewMotion, type DeparturePose, type ViewMotion } from './viewMotion';
import type { WallDisplay } from './wallCutaway';
import type { ViewMode } from './viewer';

/** What the transitions read of the scene and tell the page; changing the view stays the viewer's. */
export interface ModeTransitionHost {
  readonly canvas: HTMLCanvasElement;
  readonly engine: AbstractEngine;
  readonly hardwareRenderer: boolean;
  getScene(): Scene | undefined;
  getOrbit(): ArcRotateCamera | undefined;
  getWalk(): UniversalCamera | undefined;
  getMode(): ViewMode;
  getHasRenderedFrame(): boolean;
  /** A headset session shows every change at once: no glide, no held picture, no preparation. */
  inHeadset(): boolean;
  getShadowRefresh(): ShadowRefresh | undefined;
  currentViewKey(): string;
  aspectRatio(): number;
  requestRender(): void;
  updateOrbitBloom(): void;
  /** True when the walls are cut by where the camera stands, so both their states get drawn. */
  cutsByCamera(): boolean;
  /** Cuts the walls for the current view, or as `display` asks. */
  applyCutaway(display?: WallDisplay): void;
  onPreparationCue(mode?: ViewMode): void;
  onPreparing(active: boolean, first: boolean): void;
  onPreparingProgress(fraction: number): void;
  onViewSettled(): void;
}

/** Shows the view just applied: glides to it, or keeps the last picture until it can be seen. */
export type ShowView = (options: { glide: boolean }) => void;

/** What is on screen between two views: shader warm-up, held picture, dissolve and camera glide. */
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

  /**
   * Starts a change of view, before the viewer touches its cameras or its state: remembers where
   * the view was seen from and holds its picture. The viewer applies the new view, then calls
   * what this returns, once.
   */
  begin(mode: ViewMode, nextKey: string): ShowView {
    const token = ++this.modeSwitchToken;
    const departure = this.departurePose();
    const inHeadset = this.host.inHeadset();
    const previousKey = this.host.currentViewKey();
    // Asked of the mode: a glide into Plan cut short leaves the camera in perspective.
    const exteriorToggled =
      this.host.getMode() === 'overview' && mode === 'overview' && previousKey !== nextKey;
    this.host.requestRender();
    this.pendingModeTransition = undefined;
    this.modeDissolveActive = false;
    this.clearPreparationFeedback();
    this.cameraTransition.cancel(false);
    const cold = (key: string) =>
      this.host.hardwareRenderer && !inHeadset && this.warmth.isCold(key);
    const willPrepare = cold(nextKey);
    const hasRenderedFrame = this.host.getHasRenderedFrame();
    const animated = Boolean(hasRenderedFrame && !inHeadset && !prefersReducedMotion());
    if (willPrepare || animated) {
      if (
        hasRenderedFrame &&
        !cold(previousKey) &&
        !this.heldFrame?.active &&
        !this.modeSwitchHold
      ) {
        this.modeSwitchHold = this.holdImage(() => {
          this.modeSwitchHold = undefined;
        });
      }
    } else if (this.modeSwitchHold) this.releaseModeHold();
    else this.heldFrame?.clearFading();

    return ({ glide }) => {
      const orbit = this.host.getOrbit();
      let run: (() => number) | undefined;
      if (animated && glide && orbit && departure) {
        if (mode === 'walk') {
          // Visite uses a clean eye-level dissolve without plunging through walls or ceilings.
          run = () => WALK_CROSSFADE_MS;
        } else {
          const arrival = captureOrbitPose(orbit);
          const upperRadius = orbit.upperRadiusLimit;
          const motion = viewMotion(departure, arrival, mode, exteriorToggled);
          run = () => {
            this.glide(motion, token, () => this.standAt(arrival, mode, upperRadius), upperRadius);
            return 0;
          };
        }
      }
      if (!run && !willPrepare) this.releaseModeHold();
      if (willPrepare || this.preparing) {
        this.pendingModeTransition = run;
        return;
      }
      const crossfadeMs = run?.() ?? 0;
      const releaseHold = this.modeSwitchHold;
      this.modeSwitchHold = undefined;
      if (releaseHold) this.settleModeHold(releaseHold, token, crossfadeMs);
      else if (!this.cameraTransition.active) this.host.onViewSettled();
    };
  }

  private releaseModeHold() {
    const release = this.modeSwitchHold;
    this.modeSwitchHold = undefined;
    release?.(0);
  }

  private departurePose(): DeparturePose | undefined {
    const scene = this.host.getScene();
    const orbit = this.host.getOrbit();
    const walk = this.host.getWalk();
    if (!scene || !orbit) return undefined;
    const pose: DeparturePose = { orbit: captureOrbitPose(orbit) };
    if (walk && scene.activeCamera === walk) {
      walk.computeWorldMatrix();
      const forward = walk.getDirection(Vector3.Forward(scene.useRightHandedSystem));
      pose.walk = {
        // The eyes, lower than `position` while the visitor bends.
        position: walk.globalPosition.asArray() as [number, number, number],
        forward: [forward.x, forward.y, forward.z],
      };
    }
    return pose;
  }

  /** Runs a glide with the orbit's limits opened; `land` closes them on the view's own. */
  private glide(
    { from, to, duration }: ViewMotion,
    token: number,
    land: () => void,
    upper: number | null,
  ) {
    const orbit = this.host.getOrbit();
    if (!orbit) return;
    if (to.orthoHalfHeight !== undefined) {
      if (posesClose(from, to)) return;
    } else {
      orbit.mode = Camera.PERSPECTIVE_CAMERA;
      orbit.lowerAlphaLimit = orbit.upperAlphaLimit = null;
      orbit.lowerBetaLimit = 0.001;
      orbit.upperBetaLimit = Math.PI * 0.72;
      orbit.lowerRadiusLimit = 0.2;
      orbit.upperRadiusLimit = Math.max(upper ?? 60, from.radius * 1.1, to.radius * 1.1);
    }
    const settle = () => {
      if (!this.host.getOrbit() || this.modeSwitchToken !== token) return;
      land();
      this.host.requestRender();
      this.host.onViewSettled();
    };
    this.cameraTransition.start(orbit, from, to, this.host.aspectRatio(), {
      duration,
      easing: 'inOut',
      reducedMotion: false,
      immersive: false,
      onComplete: settle,
      onCancel: settle,
    });
    if (this.host.currentViewKey() === 'overview') this.host.applyCutaway();
  }

  /** The orbit camera's final state in a view, whatever the glide left. */
  private standAt(arrival: OrbitPose, mode: 'overview' | 'plan', upperRadius: number | null) {
    const orbit = this.host.getOrbit()!;
    orbit.fov = OVERVIEW_FOV;
    orbit.lowerRadiusLimit = 2;
    orbit.upperRadiusLimit = upperRadius;
    if (mode === 'plan') {
      orbit.mode = Camera.ORTHOGRAPHIC_CAMERA;
      orbit.lowerAlphaLimit = orbit.upperAlphaLimit = arrival.alpha;
      orbit.lowerBetaLimit = orbit.upperBetaLimit = 0.001;
      applyOrbitPose(orbit, arrival, this.host.aspectRatio());
      orbit.getViewMatrix(true);
      orbit.getProjectionMatrix(true);
      return;
    }
    orbit.lowerBetaLimit = 0.03;
    orbit.upperBetaLimit = Math.PI * 0.48;
    orbit.resetViewHistory?.();
    if (this.host.currentViewKey() === 'overview') this.host.applyCutaway();
  }

  async prepareView() {
    const scene = this.host.getScene();
    if (!scene) return;
    const key = this.host.currentViewKey();
    const first = this.warmth.untouched;
    const { generation } = this.warmth;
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
      scene === this.host.getScene() &&
      !scene.isDisposed &&
      key === this.host.currentViewKey() &&
      generation === this.warmth.generation;
    try {
      await nextPaint();
      if (!current()) return;
      let image = 0;
      // Keep the view's lighting while drawing both wall material variants and restoring its cut.
      const variants: Array<WallDisplay | undefined> =
        key === 'overview' && this.host.cutsByCamera() ? ['full', 'low', undefined] : [undefined];
      let variant = 0;
      const selectVariant = () => {
        this.host.applyCutaway(variants[variant]);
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
          !current() ||
          (this.host.engine.areAllEffectsReady() &&
            (this.host.getShadowRefresh()?.settled ?? true) &&
            scene.getWaitingItemsCount() === 0),
        nextVariant: () => {
          if (!current() || ++variant >= variants.length) {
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
        this.host.applyCutaway();
        // The temporal pass blended the preparation's empty frames: they would tint the view.
        scene.activeCamera?.resetViewHistory?.();
        if (current()) this.warmth.markWarm(key);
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
        !this.host.inHeadset() &&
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
