import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import type { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { Scene } from '@babylonjs/core/scene';
import type { Level } from '../model/types';
import {
  MAX_PIXEL_RATIO,
  screenCap,
  ViewResolutions,
  type Quality,
  type QualityStart,
} from './adaptiveResolution';
import type { ExteriorScene } from './buildExterior';
import type { HouseScene } from './buildHouse';
import { RefreshRateEstimator } from './deviceProfile';
import { anySwinging, type HeldKeys } from './frameMotion';
import { overviewAtDefault } from './framing';
import {
  RENDER_SETTLE_FRAMES,
  RenderScheduler,
  STATIC_SETTLE_FRAMES,
} from '../model/renderScheduler';
import { applyShadowTier } from './sceneLighting';
import type { ShadowRefresh } from './shadowRefresh';
import type { ViewEffects } from './viewEffects';
import type { ViewMode } from './viewer';
import type { ImmersiveWalk } from './xrWalk';

export interface QualityHost {
  readonly canvas: HTMLCanvasElement;
  readonly engine: AbstractEngine;
  getScene(): Scene | undefined;
  getOrbit(): ArcRotateCamera | undefined;
  getWalk(): UniversalCamera | undefined;
  getMode(): ViewMode;
  getLevel(): Level | undefined;
  getViewEffects(): ViewEffects | undefined;
  getShadow(): ShadowGenerator | undefined;
  getShadowRefresh(): ShadowRefresh | undefined;
  getHouse(): HouseScene | undefined;
  getExterior(): ExteriorScene | undefined;
  getImmersive(): ImmersiveWalk | undefined;
  getKeys(): HeldKeys;
  getHasOrbitTour(): boolean;
  getCameraTransitionActive(): boolean;
  getIsPreparing(): boolean;
  getIsCapturing(): boolean;
  getHasHeldFrame(): boolean;
  currentViewKey(): string;
  requestRender(): void;
  rebuildWalkPipelines(): void;
  updateOrbitBloom(): void;
  notifyAmbienceChange(): void;
  onQualityChange(view: string, start: QualityStart): void;
  finishCameraTransition(): void;
  fitOverview(): void;
  framePlan(): void;
  planAtDefault(): boolean;
  setOrthoSize(): void;
}

/** Manages adaptive resolution, effect tiers, idle render scheduling, and canvas resizing. */
export class QualityController {
  private readonly renderScheduler = new RenderScheduler();
  private readonly signatureValues = new Float64Array(24);
  private readonly refresh = new RefreshRateEstimator();
  private readonly resolutions = new ViewResolutions(screenCap());
  /** Hardware scaling at full resolution: the screen's pixel ratio, capped (`MAX_PIXEL_RATIO`). */
  private readonly baseScaling =
    1 / Math.min(typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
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

  constructor(private readonly host: QualityHost) {
    this.host.engine?.setHardwareScalingLevel?.(this.baseScaling);
  }

  private get adaptiveResolution() {
    return this.resolutions.for(this.host.currentViewKey());
  }

  get renderingIdle(): boolean {
    return this.renderScheduler.idle;
  }

  get currentEffectTier(): number {
    return this.adaptiveResolution?.effectTier ?? 0;
  }

  get refreshRate(): number | undefined {
    return this.refresh.hz;
  }

  get currentRenderScale(): number {
    return this.adaptiveResolution?.scale ?? 1;
  }

  get cameraMoved(): boolean {
    return this.renderScheduler.cameraMoved;
  }

  settleFrames(): number {
    return this.host.getViewEffects()?.temporalActive ? RENDER_SETTLE_FRAMES : STATIC_SETTLE_FRAMES;
  }

  requestRender() {
    this.renderScheduler.request(this.settleFrames());
  }

  shouldRender(now: number): boolean {
    return (
      Boolean(this.host.getImmersive()) ||
      this.renderingHolds > 0 ||
      this.host.getHasHeldFrame() ||
      this.renderScheduler.shouldRender(
        now,
        this.cameraSignature(),
        () => this.busy(),
        !this.host.getViewEffects()?.temporalActive,
        this.settleFrames(),
      )
    );
  }

  stepAdaptiveScale(now: number, render: boolean) {
    if (!this.host.getImmersive()) {
      this.applyRenderScale(now, render && this.renderingHolds === 0);
    }
  }

  recordFrame(now: number, render: boolean) {
    this.refresh.tick(now, render);
    this.lastRenderAt = render ? now : undefined;
  }

  clearLastRenderAt() {
    this.lastRenderAt = undefined;
  }

  pauseMeasure() {
    this.resolutions.resume();
    this.lastRenderAt = undefined;
  }

  withFullResolution<T>(fn: () => T): T {
    const lowered = this.renderScale < 1;
    if (lowered) this.host.engine.setHardwareScalingLevel(this.baseScaling);
    try {
      return fn();
    } finally {
      if (lowered) this.host.engine.setHardwareScalingLevel(this.baseScaling / this.renderScale);
    }
  }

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
      this.requestRender();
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

  /**
   * Fewer pixels on a machine too slow for 40 fps in this view, at rest and in motion
   * alike: a resize hitches, so it never follows the camera (`adaptiveResolution.ts`).
   */
  private applyRenderScale(now: number, render: boolean) {
    if (this.qualityFreezes > 0) return;
    const scene = this.host.getScene();
    if (!scene) return;
    // A late shader or texture is preparation work, not the machine's steady frame rate.
    if (!this.host.engine.areAllEffectsReady() || scene.getWaitingItemsCount() > 0) {
      this.adaptiveResolution.resume();
      return;
    }
    const frameMs = render && this.lastRenderAt !== undefined ? now - this.lastRenderAt : undefined;
    const scale = this.adaptiveResolution.update(frameMs, this.refresh.hz);
    const tier = this.currentEffectTier;
    this.applyEffectTier();
    const rescaled = scale !== this.renderScale;
    if (rescaled || tier !== this.reportedTier) {
      this.reportedTier = tier;
      this.host.onQualityChange(this.host.currentViewKey(), { scale, tier });
    }
    if (!rescaled) return;
    this.renderScale = scale;
    this.host.engine.setHardwareScalingLevel(this.baseScaling / scale);
    // The targets were resized: the image is drawn again and settled.
    this.requestRender();
  }

  /**
   * Lighter visit effects once the resolution is at its floor and the machine is still
   * under 40 fps (`adaptiveResolution.ts`). Idempotent: also called as the pipelines are built.
   */
  private applyEffectTier() {
    const tier = this.currentEffectTier;
    const view = this.host.currentViewKey();
    const givenBack = view === this.appliedView && tier < this.appliedTier;
    this.appliedView = view;
    this.appliedTier = tier;
    let changed = this.host.getViewEffects()?.applyEffectTier(tier) ?? false;
    // The visit's chain is rebuilt whole so its order holds; the orbit rebuilds on its next image.
    if (givenBack && this.host.getMode() === 'walk') this.host.rebuildWalkPipelines();
    const shadow = this.host.getShadow();
    // The plan shows no sun shadow: keeping the filtering of the view left avoids a relink.
    if (shadow && this.host.getMode() !== 'plan' && applyShadowTier(shadow, tier)) changed = true;
    this.host.notifyAmbienceChange();
    if (changed) this.host.requestRender();
  }

  /**
   * Development bench only: pins the effect tier and rebuilds the visit pipelines, which
   * is the one way to go back down (a real tier is never lifted).
   */
  forceEffectTier(tier?: number): void {
    this.resolutions.force(tier);
    this.host.rebuildWalkPipelines();
  }

  /** The window now sits on a screen with another cap (multi-screen): views start over. */
  setScreenCap(cap: number) {
    if (!this.resolutions.setCap(cap)) return;
    this.renderScale = Number.NaN;
    this.host.requestRender();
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
    this.resolutions.configure(quality, starts, seed, floor);
    this.renderScale = Number.NaN; // the next image applies the policy's scale
    if (!this.host.getScene()) return;
    this.applyEffectTier();
    this.host.updateOrbitBloom();
  }

  resize(render = true) {
    this.host.finishCameraTransition();
    this.host.requestRender();
    this.host.engine.resize();
    const mode = this.host.getMode();
    const level = this.host.getLevel();
    const orbit = this.host.getOrbit();
    if (mode === 'plan' && level) {
      if (this.host.planAtDefault()) this.host.framePlan();
      else this.host.setOrthoSize();
    } else if (mode === 'overview' && level && orbit) {
      if (overviewAtDefault(orbit)) this.host.fitOverview();
    }
    const scene = this.host.getScene();
    if (
      render &&
      scene?.activeCamera &&
      this.host.engine.getRenderWidth() > 0 &&
      this.host.engine.getRenderHeight() > 0 &&
      !this.host.getIsPreparing() &&
      !this.host.getImmersive() &&
      !this.host.getIsCapturing() &&
      !this.host.getHasHeldFrame()
    ) {
      scene.render();
    }
  }

  /**
   * Everything about the active camera that changes the image, written into one reused
   * buffer: this runs on every display frame, drawn or not (`RenderScheduler` rounds it).
   */
  private cameraSignature(): Float64Array {
    const values = this.signatureValues;
    values.fill(0);
    const camera = this.host.getScene()?.activeCamera;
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
    put(this.host.canvas.clientWidth);
    put(this.host.canvas.clientHeight);
    const orbit = this.host.getOrbit();
    const walk = this.host.getWalk();
    // The camera's kind, so an orbit and a walk signature never match through the zero padding.
    if (camera === orbit && orbit) {
      put(1);
      put(orbit.alpha);
      put(orbit.beta);
      put(orbit.radius);
      put(orbit.target.x);
      put(orbit.target.y);
      put(orbit.target.z);
      // Inertia still to spend moves the camera on the next images.
      put(orbit.inertialAlphaOffset);
      put(orbit.inertialBetaOffset);
      put(orbit.inertialRadiusOffset);
      put(orbit.inertialPanningX);
      put(orbit.inertialPanningY);
    } else if (camera === walk && walk) {
      put(2);
      // Bending under a slope lowers the view alone, not `position`.
      put(walk.globalPosition.y);
      put(walk.rotation.x);
      put(walk.rotation.y);
      put(walk.rotation.z);
      put(walk.cameraDirection.x);
      put(walk.cameraDirection.y);
      put(walk.cameraDirection.z);
      put(walk.cameraRotation.x);
      put(walk.cameraRotation.y);
    }
    return values;
  }

  /** Changes on screen that no event announces: held keys, swinging doors, compiling shaders. */
  private busy(): boolean {
    const scene = this.host.getScene();
    const shadowRefresh = this.host.getShadowRefresh();
    return (
      this.host.getKeys().any ||
      this.host.getHasOrbitTour() ||
      this.host.getCameraTransitionActive() ||
      this.host.getIsCapturing() ||
      anySwinging(
        this.host.getHouse()?.doors,
        this.host.getExterior()?.gates,
        this.host.getExterior()?.shutters,
      ) ||
      (shadowRefresh !== undefined && !shadowRefresh.settled) ||
      !this.host.engine.areAllEffectsReady() ||
      Boolean(scene && scene.getWaitingItemsCount() > 0)
    );
  }
}
