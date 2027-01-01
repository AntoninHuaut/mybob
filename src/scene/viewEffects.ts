import { twilight } from '../model/solar';
import { createExteriorEnvironment } from './exteriorAmbience';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { Material } from '@babylonjs/core/Materials/material';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import type { FxaaPostProcess } from '@babylonjs/core/PostProcesses/fxaaPostProcess';
import type { PostProcess } from '@babylonjs/core/PostProcesses/postProcess';
import type { SSAO2RenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/ssao2RenderingPipeline';
import type { TAARenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/taaRenderingPipeline';
import { TAAMaterialManager } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/taaMaterialManager';
import type { OcclusionState } from './diagnostics';
import {
  createInteriorFxaa,
  createInteriorEnvironment,
  createInteriorOcclusion,
  createInteriorTaa,
  createOrbitFxaa,
  createOrbitOcclusion,
  createOrbitTaa,
  INTERIOR_ENVIRONMENT_INTENSITY,
  NIGHT_ENVIRONMENT_SHARE,
} from './interiorAmbience';
import { BLOOM_TIER, OCCLUSION_TIER } from './adaptiveResolution';
import { STANDARD_RENDER_PROFILE } from './architecturalMode';

/** The occlusion fades out over this long instead of disappearing in one image. */
export const OCCLUSION_FADE_MS = 800;

type Bloom = Pick<DefaultRenderingPipeline, 'dispose' | 'bloomEnabled'>;
type Occlusion = Pick<SSAO2RenderingPipeline, 'dispose' | 'totalStrength'>;
type OrbitFxaa = Pick<FxaaPostProcess, 'dispose'>;
type OrbitTemporal = Pick<
  TAARenderingPipeline,
  'dispose' | 'samples' | 'isEnabled' | 'factor' | 'disableOnCameraMove'
>;
/** Babylon frees a history only with its camera or its pipeline. */
interface HistoryOwner {
  _disposeHistoriesOf?(camera: Camera): void;
}
type Temporal = Pick<TAARenderingPipeline, 'dispose' | 'samples'> &
  Partial<Pick<TAARenderingPipeline, 'reprojectHistory'>>;
interface EffectFactories {
  environment(scene: Scene): BaseTexture | undefined;
  taa(scene: Scene, camera: Camera): Temporal | undefined;
  occlusion(scene: Scene, camera: Camera): Occlusion | undefined;
  bloom(scene: Scene, camera: Camera): Bloom | undefined;
  orbitTaa?(scene: Scene, camera: Camera): OrbitTemporal | undefined;
  orbitBloom(scene: Scene, camera: Camera): Bloom | undefined;
  orbitOcclusion?(scene: Scene, camera: Camera, multisampled: boolean): Occlusion | undefined;
  orbitFxaa?(scene: Scene, camera: Camera): OrbitFxaa | undefined;
}
const factories: EffectFactories = {
  environment: createInteriorEnvironment,
  taa: createInteriorTaa,
  occlusion: createInteriorOcclusion,
  // No view carries a bloom: this slot, the visit's last pass, is its antialiasing alone. In
  // Vue 3D almost nothing crossed the threshold, and its 4x target cost a full-screen pass.
  bloom: createInteriorFxaa,
  orbitBloom: () => undefined,
  orbitTaa: createOrbitTaa,
  orbitOcclusion: createOrbitOcclusion,
  orbitFxaa: createOrbitFxaa,
};

/** Babylon has no public way to add one material to a manager. */
interface JitterManager {
  _getPlugin(material: Material): unknown;
}

/** What the overview asks of `updateOrbit` besides being on screen. */
export interface OrbitOptions {
  /** Vue 3D on a hardware renderer, coupe or maison fermée: never a software rasteriser. */
  occlusion?: boolean;
  /** False on a software rasteriser so canvas MSAA runs with zero post-process cost. */
  hardwareRenderer?: boolean;
  /** Discrete GPU: thin details (grilles, breakers) are multisampled in motion. */
  multisampled?: boolean;
  effectTier?: number;
  /** A Vue 3D <-> maison fermée switch jumped the camera; drop the stale TAA history. */
  viewSwitched?: boolean;
}

/** All view effects belong to one scene; walk pipelines also belong to one camera. */
export class ViewEffects {
  private environment?: BaseTexture;
  private exteriorEnvironment?: BaseTexture;
  /**
   * The exterior's own materials: their reflection texture keeps the sky in every
   * view, so the garden stays sky-lit during the visit instead of picking up the
   * interior environment (a low garden wall away from the sun then read as a muddy
   * dark slab through the windows).
   */
  private exteriorMaterials: PBRMaterial[] = [];
  private exteriorKey = '';
  private exteriorTimer?: ReturnType<typeof setTimeout>;
  private exteriorUnavailable = false;
  private environmentUnavailable = false;
  private taa?: Temporal;
  private readonly walkOcclusion = new OcclusionSlot();
  private bloom?: Bloom;
  private orbitBloom?: Bloom;
  private orbitAttached = false;
  /** The camera the orbit bloom is attached to, to detach it at the bloom tier. */
  private orbitCamera?: Camera;
  private orbitTaa?: OrbitTemporal;
  private orbitTaaAttempted = false;
  private readonly orbitOcclusion = new OcclusionSlot();
  private orbitOcclusionWanted?: boolean;
  private orbitFxaa?: OrbitFxaa;
  private orbitFxaaAttached = false;
  private orbitFxaaUnavailable = false;
  private camera?: Camera;
  private disposed = false;
  private occlusionStrength = STANDARD_RENDER_PROFILE.occlusionStrength;
  private idleJitter?: TAAMaterialManager;
  /** The materials already under the jitter manager in use. */
  private armed = new WeakSet<Material>();

  constructor(
    private readonly scene: Scene,
    private readonly create: EffectFactories = factories,
    private readonly createExterior: (
      scene: Scene,
      direction: Vector3,
    ) => BaseTexture | undefined = createExteriorEnvironment,
    private readonly invalidate: () => void = () => {},
  ) {
    scene.onDisposeObservable.addOnce(() => this.dispose());
    this.armJitter();
    // Babylon attaches the plugin only to the materials present: a level or furniture built later
    // joins the manager in use, the walk's or the idle one.
    // (`onNewMaterialAddedObservable` fires too late, after the image that links them.)
    scene.onBeforeRenderObservable.add(() => {
      const manager = scene._taaMaterialManager as unknown as JitterManager | null;
      for (const material of scene.materials) {
        if (this.armed.has(material)) continue;
        this.armed.add(material);
        manager?._getPlugin(material);
      }
    });
  }

  /**
   * The walk's temporal pass adds a jitter plugin to every material, and its marker define
   * stays after the visit. Every material carries it disabled from the start, so the other
   * views keep the programs they prepared (#383).
   */
  private armJitter(): void {
    this.idleJitter?.dispose();
    this.idleJitter = new TAAMaterialManager(this.scene);
    this.idleJitter.isEnabled = false;
    this.armed = new WeakSet(this.scene.materials);
  }

  updateWalk(state: {
    active: boolean;
    camera: Camera;
    headset: boolean;
    effectTier: number;
  }): void {
    if (this.disposed) return;
    if (!state.active) {
      this.restoreEnvironment();
      this.releaseWalkPipelines();
      return;
    }
    this.cancelExteriorRebuild();
    if (!this.environmentUnavailable) {
      this.environment ??= this.create.environment(this.scene);
      this.environmentUnavailable = !this.environment;
    }
    if (this.environment) {
      this.scene.environmentTexture = this.environment;
      this.scene.environmentIntensity = INTERIOR_ENVIRONMENT_INTENSITY;
    }
    if (this.camera !== state.camera) this.releaseWalkPipelines();
    this.camera = state.camera;
    // No post-processing in a headset: on a Quest 2 the TAA and SSAO passes held the visit
    // at about 5 fps, and the TAA jitter flickered between the eyes.
    if (state.headset) {
      this.releaseWalkPipelines();
      return;
    }
    // Babylon appends pipelines to the camera: temporal, occlusion, then the last pass.
    this.taa ??= this.create.taa(this.scene, state.camera);
    if (state.effectTier < OCCLUSION_TIER) {
      this.walkOcclusion.attempt(() => this.create.occlusion(this.scene, state.camera));
      this.walkOcclusion.setStrength(this.occlusionStrength);
    }
    this.applyEffectTier(state.effectTier);
    if (state.effectTier < BLOOM_TIER) this.bloom ??= this.create.bloom(this.scene, state.camera);
  }

  /** Select the current mode's sky explicitly; debounce only changes to solar direction. */
  updateEnvironment(
    mode: 'overview' | 'plan' | 'walk',
    direction: Vector3,
    altitudeDeg?: number,
  ): void {
    if (this.disposed) return;
    this.cancelExteriorRebuild();
    if (mode === 'walk') {
      if (this.environment && this.scene.environmentTexture === this.environment) {
        const day = altitudeDeg === undefined ? 1 : twilight(altitudeDeg);
        const gain = NIGHT_ENVIRONMENT_SHARE + (1 - NIGHT_ENVIRONMENT_SHARE) * day;
        this.scene.environmentIntensity = INTERIOR_ENVIRONMENT_INTENSITY * gain;
      }
      // The garden seen through the windows still follows the sun.
      if (!this.exteriorEnvironment || !this.exteriorMaterials.length) return;
    }
    if (mode === 'plan') {
      this.scene.environmentTexture = null;
      return;
    }
    if (this.exteriorUnavailable) return;
    // The exterior's materials carry the sky as their own reflection texture, so the
    // garden keeps it when the visit swaps the scene's environment for the interior's.
    const applySky = () => {
      for (const material of this.exteriorMaterials)
        material.reflectionTexture = this.exteriorEnvironment ?? null;
      if (mode === 'walk') return;
      this.scene.environmentTexture = this.exteriorEnvironment ?? null;
      this.scene.environmentIntensity = 0.55;
    };
    const snapshot = direction.clone();
    const key = snapshot.asArray().join(',');
    const rebuild = () => {
      if (this.disposed) return;
      this.exteriorTimer = undefined;
      const next = this.createExterior(this.scene, snapshot);
      if (!next) {
        this.exteriorUnavailable = true;
        return;
      }
      const previous = this.exteriorEnvironment;
      this.exteriorEnvironment = next;
      this.exteriorKey = key;
      applySky();
      // The visit keeps the sky when its own environment could not be made.
      if (previous && this.scene.environmentTexture === previous)
        this.scene.environmentTexture = next;
      previous?.dispose();
      this.invalidate();
    };
    if (!this.exteriorEnvironment) rebuild();
    else {
      applySky();
      if (key !== this.exteriorKey) this.exteriorTimer = setTimeout(rebuild, 150);
    }
  }

  /** Updates active SSAO strength without creating or disposing any pipeline. */
  setOcclusionStrength(strength: number): void {
    this.occlusionStrength = strength;
    this.walkOcclusion.setStrength(strength);
    this.orbitOcclusion.setStrength(strength);
  }

  /** Bind the exterior's materials so they keep the sky in every mode, walk included. */
  setExteriorMaterials(materials: PBRMaterial[]): void {
    this.exteriorMaterials = materials;
    //  runs right after on every mode change and applies the sky.
    if (this.exteriorEnvironment)
      for (const material of materials) material.reflectionTexture = this.exteriorEnvironment;
  }

  private detachOrbitTail(camera: Camera): void {
    if (this.orbitFxaa && this.orbitFxaaAttached) {
      camera.detachPostProcess(this.orbitFxaa as PostProcess);
      this.orbitFxaaAttached = false;
    }
    if (this.orbitBloom && this.orbitAttached) {
      this.scene.postProcessRenderPipelineManager.detachCamerasFromRenderPipeline(
        'orbit-bloom',
        camera,
      );
      this.orbitAttached = false;
    }
  }

  updateOrbit(active: boolean, camera: Camera, options: OrbitOptions = {}): void {
    if (this.disposed) return;
    this.orbitCamera = camera;
    const hardware = options.hardwareRenderer !== false;
    const wantEffects = active && hardware;
    const occlusionRequested = Boolean(options.occlusion);
    if (
      options.viewSwitched ||
      (wantEffects &&
        this.orbitOcclusionWanted !== undefined &&
        this.orbitOcclusionWanted !== occlusionRequested)
    ) {
      // Vue 3D <-> maison fermée jumps the camera and toggles PrePass without disabling
      // TAA; drop the previous view's history so it never ghosts over the new frame.
      camera.resetViewHistory?.();
    }
    this.orbitOcclusionWanted = wantEffects ? occlusionRequested : undefined;
    if (
      wantEffects &&
      !this.orbitTaaAttempted &&
      this.create.orbitTaa &&
      this.scene.getFrameId() > 0
    ) {
      this.orbitTaaAttempted = true;
      // The first scene frame establishes capabilities. Detach tail passes and replace
      // initial bloom once so temporal accumulation becomes the first stage on this camera.
      if (this.orbitFxaa && this.orbitFxaaAttached) {
        camera.detachPostProcess(this.orbitFxaa as PostProcess);
        this.orbitFxaaAttached = false;
      }
      this.orbitBloom?.dispose();
      this.orbitBloom = undefined;
      this.orbitAttached = false;
      this.orbitTaa = this.create.orbitTaa(this.scene, camera);
      this.invalidate();
    }
    if (this.orbitTaa && this.orbitTaa.isEnabled !== wantEffects) {
      // Appending TAA behind tail passes would reverse the chain on reentry.
      if (wantEffects) this.detachOrbitTail(camera);
      this.orbitTaa.isEnabled = wantEffects;
      if (!wantEffects) {
        camera.getProjectionMatrix(true);
        // Two full-size 16-bit images, which a disabled pipeline keeps and restarts anyway.
        (this.orbitTaa as unknown as HistoryOwner)._disposeHistoriesOf?.(camera);
      }
    }
    // Occlusion sits between the temporal refinement and FXAA/bloom, so it waits for
    // the refinement's one attempt and is appended with tail passes detached; FXAA and
    // bloom are attached again below, last. It leaves with Vue 3D, and the last effect
    // tier fades it out for good (`applyEffectTier`).
    const tier = options.effectTier ?? 0;
    if (!wantEffects || !options.occlusion) this.releaseOrbitOcclusion();
    else if (
      !this.orbitOcclusion.pipeline &&
      !this.orbitOcclusion.unavailable &&
      tier < OCCLUSION_TIER &&
      this.create.orbitOcclusion &&
      (this.orbitTaaAttempted || !this.create.orbitTaa)
    ) {
      this.detachOrbitTail(camera);
      this.orbitOcclusion.attempt(() =>
        this.create.orbitOcclusion!(this.scene, camera, Boolean(options.multisampled)),
      );
      this.orbitOcclusion.setStrength(this.occlusionStrength);
      this.invalidate();
    }
    if (wantEffects) {
      if (!this.orbitFxaa && !this.orbitFxaaUnavailable && this.create.orbitFxaa) {
        this.orbitFxaa = this.create.orbitFxaa(this.scene, camera);
        this.orbitFxaaUnavailable = !this.orbitFxaa;
        this.orbitFxaaAttached = Boolean(this.orbitFxaa);
      } else if (this.orbitFxaa && !this.orbitFxaaAttached) {
        camera.attachPostProcess(this.orbitFxaa as PostProcess);
        this.orbitFxaaAttached = true;
      }
    } else if (this.orbitFxaa && this.orbitFxaaAttached) {
      camera.detachPostProcess(this.orbitFxaa as PostProcess);
      this.orbitFxaaAttached = false;
    }
    if (wantEffects && !this.orbitBloom && tier < BLOOM_TIER) {
      this.orbitBloom = this.create.orbitBloom(this.scene, camera);
      this.orbitAttached = Boolean(this.orbitBloom);
    }
    if (!this.orbitBloom || wantEffects === this.orbitAttached) return;
    // Detaching keeps post-processes and their targets alive. Changing bloomEnabled
    // instead rebuilds the whole DefaultRenderingPipeline on every mode switch.
    const manager = this.scene.postProcessRenderPipelineManager;
    if (wantEffects) manager.attachCamerasToRenderPipeline('orbit-bloom', camera, true);
    else manager.detachCamerasFromRenderPipeline('orbit-bloom', camera);
    this.orbitAttached = wantEffects;
  }

  /** Fresh temporal samples prevent export overlay toggles from inheriting old pixels. */
  renderCapture(render: () => void): void {
    const temporal = this.orbitTaa;
    if (!temporal?.isEnabled) {
      render();
      return;
    }
    const factor = temporal.factor;
    const disableOnCameraMove = temporal.disableOnCameraMove;
    try {
      temporal.disableOnCameraMove = false;
      for (let sample = 0; sample < temporal.samples; sample++) {
        temporal.factor = 1 / (sample + 1);
        render();
      }
    } finally {
      temporal.factor = factor;
      temporal.disableOnCameraMove = disableOnCameraMove;
    }
  }

  /**
   * True while an effect that varies from one image to the next is on screen: the temporal
   * antialiasing (walk, or orbit in 3D view) and the visit's occlusion, which reads the
   * jittered depth. A still view must not be redrawn then (`renderScheduler.ts`).
   */
  get temporalActive(): boolean {
    return Boolean(this.taa || this.walkOcclusion.pipeline || this.orbitTaa?.isEnabled);
  }

  /**
   * Returns whether a new frame is needed. A tier never leaves a degraded look on screen:
   * the occlusion is either whole or gone, and it fades out rather than blinking off.
   */
  applyEffectTier(tier: number, now: number = performance.now()): boolean {
    if (tier < OCCLUSION_TIER) {
      // An effect given back mid-fade is rebuilt whole by `updateOrbit`, never left faded.
      if (!this.orbitOcclusion.fade) return false;
      this.releaseOrbitOcclusion();
      return true;
    }
    let changed = false;
    if (tier >= BLOOM_TIER && (this.bloom || this.orbitBloom)) {
      this.bloom?.dispose();
      this.bloom = undefined;
      if (this.orbitBloom && this.orbitAttached && this.orbitCamera)
        this.scene.postProcessRenderPipelineManager.detachCamerasFromRenderPipeline(
          'orbit-bloom',
          this.orbitCamera,
        );
      this.orbitBloom?.dispose();
      this.orbitBloom = undefined;
      this.orbitAttached = false;
      changed = true;
    }
    if (this.walkOcclusion.pipeline) {
      this.walkOcclusion.fadeOut(now, true);
      changed = true;
    }
    if (this.orbitOcclusion.pipeline) {
      this.orbitOcclusion.fadeOut(now, false, () => {
        if (!this.prePassInUse()) this.scene.disablePrePassRenderer();
        this.invalidate();
      });
      changed = true;
    }
    return changed;
  }

  /** The prepass serves both occlusions and the walk's temporal reprojection. */
  private prePassInUse(): boolean {
    return Boolean(this.taa || this.walkOcclusion.pipeline || this.orbitOcclusion.pipeline);
  }

  private releaseOrbitOcclusion(): void {
    if (!this.orbitOcclusion.pipeline) return;
    this.orbitOcclusion.release(false);
    if (!this.prePassInUse()) this.scene.disablePrePassRenderer();
    // The visit, prepared first, may keep the prepass: it must not keep Vue 3D's multisampling.
    else if (this.scene.prePassRenderer) this.scene.prePassRenderer.samples = 1;
    this.invalidate();
  }

  releaseWalkPipelines(): void {
    this.walkOcclusion.release(true);
    if (this.taa) {
      // Disposing the pipeline leaves the jitter material plugin it created attached
      // and enabled: every material keeps different defines after the visit, and the
      // other views relink all their programs. Reprojection off turns it back off.
      if ('reprojectHistory' in this.taa) this.taa.reprojectHistory = false;
      this.taa.dispose();
    }
    // The walk's manager took the plugins over and unregistered them on disposal.
    if (!this.disposed) this.armJitter();
    this.taa = undefined;
    this.bloom?.dispose();
    this.bloom = undefined;
    this.camera = undefined;
    // Vue 3D's occlusion may still read it: leaving the walk keeps the prepass then.
    if (!this.prePassInUse()) this.scene.disablePrePassRenderer();
  }

  status(walking: boolean): { environment: boolean; occlusion: OcclusionState } {
    return {
      environment: Boolean(
        this.scene.environmentTexture &&
        (this.scene.environmentTexture === this.environment ||
          this.scene.environmentTexture === this.exteriorEnvironment),
      ),
      occlusion: walking
        ? this.walkOcclusion.pipeline
          ? 'active'
          : 'unavailable'
        : this.orbitOcclusion.pipeline
          ? 'active'
          : 'idle',
    };
  }

  private cancelExteriorRebuild(): void {
    if (this.exteriorTimer !== undefined) clearTimeout(this.exteriorTimer);
    this.exteriorTimer = undefined;
  }

  private restoreEnvironment(): void {
    if (this.environment && this.scene.environmentTexture === this.environment) {
      this.scene.environmentTexture = null;
      this.scene.environmentIntensity = 1;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.restoreEnvironment();
    this.releaseWalkPipelines();
    this.idleJitter?.dispose();
    this.cancelExteriorRebuild();
    if (this.scene.environmentTexture === this.exteriorEnvironment)
      this.scene.environmentTexture = null;
    this.exteriorEnvironment?.dispose();
    this.exteriorEnvironment = undefined;
    this.environment?.dispose();
    this.environment = undefined;
    this.orbitBloom?.dispose();
    this.orbitBloom = undefined;
    this.orbitFxaa?.dispose();
    this.orbitFxaa = undefined;
    this.orbitFxaaAttached = false;
    this.orbitTaa?.dispose();
    this.orbitTaa = undefined;
    this.orbitOcclusion.release(false);
  }
}

/**
 * One occlusion pipeline with its fade bookkeeping: the walk and the orbit each own a
 * slot. `attempt` never retries a creation that failed; `fadeOut` steps the shared fade
 * and releases the pipeline once it has reached zero.
 */
class OcclusionSlot {
  pipeline?: Occlusion;
  fade?: { from: number; since: number };
  unavailable = false;

  attempt(create: () => Occlusion | undefined): void {
    if (this.unavailable || this.pipeline) return;
    this.pipeline = create();
    this.unavailable = !this.pipeline;
  }

  setStrength(strength: number): void {
    if (!this.pipeline || this.fade) return;
    this.pipeline.totalStrength = strength;
  }

  fadeOut(now: number, disposeTargets: boolean, afterRelease?: () => void): boolean {
    if (!this.pipeline) return false;
    this.fade ??= { from: this.pipeline.totalStrength, since: now };
    if (fade(this.pipeline, this.fade, now)) return true;
    this.release(disposeTargets);
    afterRelease?.();
    return false;
  }

  release(disposeTargets: boolean): void {
    if (!this.pipeline) return;
    this.pipeline.dispose(disposeTargets);
    this.pipeline = undefined;
    this.fade = undefined;
  }
}

/** One step of an occlusion fade; false once it has reached zero. */
function fade(occlusion: Occlusion, state: { from: number; since: number }, now: number): boolean {
  const progress = Math.max(0, (now - state.since) / OCCLUSION_FADE_MS);
  if (progress >= 1) return false;
  occlusion.totalStrength = state.from * (1 - progress);
  return true;
}
