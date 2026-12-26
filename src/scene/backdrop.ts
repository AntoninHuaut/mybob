import type { Layer } from '@babylonjs/core/Layers/layer';
import type { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import type { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { bounds } from '../model/geometry';
import type { Level, ProjectSite } from '../model/types';
import { createModelGround, groundLight, lightModelGround } from './modelGround';
import { createModelPlinth, plinthThickness } from './modelPlinth';
import { createModelShadow } from './modelShadow';
import {
  BACKDROP_STOPS,
  createSkyLayer,
  createWalkHorizon,
  isDarkSky,
  nightTint,
  paintSky,
  SKY_STOPS,
  WALK_SKY_GAIN,
} from './sky';
import { createStars } from './stars';
import type { ViewMode } from './viewer';

export interface BackdropView {
  mode: ViewMode;
  /** In a headset, a screen-space gradient would turn with the head: plain background instead. */
  headset: boolean;
  /** The plan drawn in colours rather than as a blueprint. */
  planColors: boolean;
  /** The sun's altitude; none under the standard light. */
  altitudeDeg?: number;
}

/**
 * What lies behind and around the house: the sky and distant ground in Visite; in Vue 3D a
 * studio backdrop, stars at night, and the meadow around the plot or the shadow of a house
 * without one. None in the plan, which stays flat. The scene owns and disposes all of it.
 */
export class Backdrop {
  /** Drawn behind every mesh; the mirrors reflect it too. */
  readonly sky: Layer;
  /** Altitude of the lowest thing the model stands on, for framing. */
  readonly foot: number;
  private readonly horizon: Mesh;
  /** Only a transparent export draws it: the meadow would let it show through. */
  private readonly plinth?: Mesh;
  private readonly meadow?: Mesh;
  private readonly shadow?: Mesh;
  private readonly stars: Mesh;
  private mode: ViewMode = 'overview';

  constructor(
    private readonly scene: Scene,
    ground: Level,
    site: ProjectSite | undefined,
    /** `lawn` is only read with a plot: a house without one has none. */
    private readonly exterior: { readonly lawn: PBRMaterial },
  ) {
    this.sky = createSkyLayer(scene);
    const plot = site?.boundary;
    const plotTop = ground.elevation + (site?.elevation ?? 0);
    const lowestFloor =
      ground.elevation + Math.min(0, ...ground.rooms.map((room) => room.floorOffset ?? 0));
    this.horizon = createWalkHorizon(
      scene,
      bounds(ground.outline).center,
      Math.min(ground.elevation, plotTop, lowestFloor) - 0.08,
      ground.outline,
    );
    this.foot = plotTop - (plot ? plinthThickness(plot) : 0);
    if (plot) {
      this.plinth = createModelPlinth(scene, plot, plotTop);
      this.meadow = createModelGround(scene, plot, plotTop, exterior.lawn);
    } else this.shadow = createModelShadow(scene, ground.outline, plotTop - 0.08);
    this.stars = createStars(scene);
  }

  show({ mode, headset, planColors, altitudeDeg }: BackdropView) {
    this.mode = mode;
    const tint = nightTint(altitudeDeg);
    const horizon = this.horizon.material as StandardMaterial;
    horizon.emissiveColor.copyFrom(tint);
    horizon.diffuseColor.copyFrom(tint);
    this.horizon.setEnabled(mode === 'walk');
    this.meadow?.setEnabled(mode === 'overview');
    this.shadow?.setEnabled(mode === 'overview');
    this.stars.setEnabled(mode === 'overview' && isDarkSky(altitudeDeg));
    this.scene.clearColor =
      mode === 'plan' && !planColors
        ? new Color4(0.957, 0.957, 0.941, 0)
        : new Color4(0.918, 0.925, 0.906, 0);
    // The headset has no sky layer: its plain background takes the night itself.
    if (headset) this.scene.clearColor.multiplyInPlace(tint.toColor4(1));
    this.sky.isEnabled = mode !== 'plan' && !headset;
    paintSky(this.sky, altitudeDeg, mode === 'walk' ? SKY_STOPS : BACKDROP_STOPS);
    const gain = mode === 'walk' ? WALK_SKY_GAIN : 1;
    this.sky.color.set(gain, gain, gain, 1);
  }

  /** Gives the meadow the light the lawn beside it receives; after the scene's lights changed. */
  light(lights: { hemispheric: HemisphericLight; sun: DirectionalLight }, skyDirection: Vector3) {
    if (!this.meadow) return;
    const { environmentTexture, environmentIntensity } = this.scene;
    const light = groundLight(
      lights.hemispheric,
      lights.sun,
      skyDirection,
      environmentTexture ? environmentIntensity : 0,
    );
    lightModelGround(this.meadow, this.exterior.lawn, light);
  }

  /** The meshes only a transparent export draws, whose shaders it must link first. */
  cutoutMeshes(): Mesh[] {
    return this.plinth && this.mode === 'overview' ? [this.plinth] : [];
  }

  /**
   * Leaves only the plinth, which gives the plot its edge, for a transparent export.
   * Returns what puts the backdrop back.
   */
  cutOut(): () => void {
    const skyWasEnabled = this.sky.isEnabled;
    const hidden = [this.horizon, this.meadow, this.shadow, this.stars, this.plinth]
      .filter((mesh) => mesh !== undefined)
      .map((mesh) => ({ mesh, wasEnabled: mesh.isEnabled(false) }));
    this.sky.isEnabled = false;
    for (const { mesh } of hidden) mesh.setEnabled(false);
    for (const mesh of this.cutoutMeshes()) mesh.setEnabled(true);
    return () => {
      this.sky.isEnabled = skyWasEnabled;
      for (const { mesh, wasEnabled } of hidden)
        if (!mesh.isDisposed()) mesh.setEnabled(wasEnabled);
    };
  }
}
