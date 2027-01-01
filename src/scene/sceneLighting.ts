import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { Scene } from '@babylonjs/core/scene';
import type { Level } from '../model/types';
import { bounds } from '../model/geometry';
import { FIXTURE_LIGHT_INTENSITY } from './buildHouse';
import { updateRoomLights, type OpeningProgressOf, type RoomLight } from './roomLights';
import {
  INTERIOR_FIXTURE_INTENSITY,
  NIGHT_FIXTURE_INTENSITY,
  NIGHT_HEMISPHERIC_INTENSITY,
  NIGHT_OVERVIEW_FIXTURE_INTENSITY,
} from './interiorAmbience';
import { twilight, type SolarPosition } from '../model/solar';
import { smoothstep } from './surfaceMaps';
import { SHADOW_TIER } from './adaptiveResolution';
import { activeRenderProfile } from './architecturalMode';

/** Vue 3D at night: a cold moon and sky, so that the lamps read as warm. */
const MOON_COLOR = Color3.FromHexString('#7f9fff');
const MOON_INTENSITY = 0.8;
const NIGHT_SKY_COLOR = Color3.FromHexString('#5f82e0');
const NIGHT_GROUND_COLOR = Color3.FromHexString('#1c2750');
const NIGHT_OVERVIEW_HEMISPHERIC = 0.24;

/** Vue 3D under an ambience's own low sun: a cool fill, so that the lit sides read as warm. */
const GOLDEN_SKY_COLOR = Color3.FromHexString('#a9b6ea');
const GOLDEN_GROUND_COLOR = Color3.FromHexString('#c98f6a');

/** The same evening indoors: what comes in by the bays is warm, and so is what the floor sends back. */
const GOLDEN_ROOM_COLOR = Color3.FromHexString('#ffdcb4');
const GOLDEN_BOUNCE_COLOR = Color3.FromHexString('#dcb48c');

export type LightingMode = 'overview' | 'plan' | 'walk';

/**
 * The scene's sky fill and sun for one loaded scene: neutral in the plan, its own bounce in
 * the visit, driven by the solar preview when one is set. The colours the lights had when
 * this was made are the preset every mode and a cleared solar preview restore.
 */
export class SceneLighting {
  private readonly baseSky: Color3;
  private readonly baseGround: Color3;
  private readonly baseSun: { direction: Vector3; diffuse: Color3 };
  private shadowsBeforeSuppression?: boolean;

  constructor(
    private readonly scene: Scene,
    readonly hemispheric: HemisphericLight,
    readonly sun: DirectionalLight,
  ) {
    this.baseSky = hemispheric.diffuse.clone();
    this.baseGround = hemispheric.groundColor.clone();
    this.baseSun = {
      direction: sun.direction.clone(),
      diffuse: sun.diffuse.clone(),
    };
  }

  apply(
    mode: LightingMode,
    level: Level,
    solar?: SolarPosition,
    architectural = false,
    immersive = false,
  ) {
    const { hemispheric, sun } = this;
    if (mode === 'plan') {
      hemispheric.diffuse = Color3.White();
      hemispheric.groundColor = Color3.White();
      hemispheric.intensity = 0.9;
      sun.intensity = 0;
      return;
    }
    hemispheric.diffuse = this.baseSky.clone();
    // Always the preset bounce, never the live one, which the visit replaces.
    const interior = mode === 'walk';
    const profile = activeRenderProfile(architectural, mode, immersive);
    hemispheric.groundColor = interior
      ? Color3.FromHexString(profile.walkGroundColor)
      : this.baseGround.clone();
    hemispheric.intensity = interior
      ? profile.walkHemisphericIntensity
      : profile.overviewHemisphericIntensity;
    sun.intensity = interior ? profile.walkSunIntensity : profile.sunIntensity;
    if (solar) {
      const daylight = solar.daylight && solar.altitudeDeg > 0;
      const { x, y, z } = solar.lightDirection;
      const direction = new Vector3(x, y, z).normalize();
      const centre = bounds(level.outline).center;
      sun.direction = direction;
      sun.position = new Vector3(
        centre[0],
        level.elevation + level.ceilingHeight / 2,
        centre[1],
      ).subtract(direction.scale(30));
      // Composed for Vue 3D: the visit keeps its own sun's strength.
      const ready =
        solar.sunlight && interior ? profile.walkSunIntensity : solar.sunlight?.intensity;
      sun.intensity = daylight
        ? (ready ?? 0.8 * Math.sqrt(Math.max(0, Math.sin((solar.altitudeDeg * Math.PI) / 180))))
        : 0;
      sun.diffuse = solar.sunlight
        ? Color3.FromHexString(solar.sunlight.color)
        : Color3.Lerp(
            Color3.FromHexString('#ffbd7a'),
            Color3.FromHexString('#fff5e6'),
            Math.max(0, Math.min(1, solar.altitudeDeg / 35)),
          );
      const night = 1 - twilight(solar.altitudeDeg);
      const nightFill = interior ? NIGHT_HEMISPHERIC_INTENSITY : NIGHT_OVERVIEW_HEMISPHERIC;
      hemispheric.intensity = nightFill + (0.35 - nightFill) * twilight(solar.altitudeDeg);
      if (interior && solar.sunlight) {
        hemispheric.diffuse = GOLDEN_ROOM_COLOR.clone();
        hemispheric.groundColor = GOLDEN_BOUNCE_COLOR.clone();
      }
      if (!interior) {
        if (solar.sunlight) {
          hemispheric.diffuse = GOLDEN_SKY_COLOR.clone();
          hemispheric.groundColor = GOLDEN_GROUND_COLOR.clone();
        } else {
          hemispheric.diffuse = Color3.Lerp(this.baseSky, NIGHT_SKY_COLOR, night);
          hemispheric.groundColor = Color3.Lerp(this.baseGround, NIGHT_GROUND_COLOR, night);
        }
        // The moon stands where the standard sun does, and rises late: dusk has neither.
        if (!daylight) {
          sun.direction = this.baseSun.direction.clone();
          sun.position = standardSunPosition(level);
          sun.diffuse = MOON_COLOR.clone();
          sun.intensity = MOON_INTENSITY * (1 - smoothstep(-12, -4, solar.altitudeDeg));
        }
      }
    } else {
      sun.direction = this.baseSun.direction.clone();
      sun.position = standardSunPosition(level);
      sun.diffuse = this.baseSun.diffuse.clone();
    }
  }

  /** Turns sun shadows off for readability, then gives back exactly the setting it found. */
  suppressShadows(suppressed: boolean) {
    if (suppressed) {
      this.shadowsBeforeSuppression ??= this.scene.shadowsEnabled;
      this.scene.shadowsEnabled = false;
    } else if (this.shadowsBeforeSuppression !== undefined) {
      this.scene.shadowsEnabled = this.shadowsBeforeSuppression;
      this.shadowsBeforeSuppression = undefined;
    }
  }
}

const SHADOW_FILTERING = ShadowGenerator.QUALITY_MEDIUM;

/**
 * « Basse » or a slow machine at the shadow tier: fewer PCF taps on the sun shadow. Returns
 * whether the filtering changed; the receivers relink once, so it is only set on a change.
 */
export function applyShadowTier(shadow: ShadowGenerator, tier: number): boolean {
  const quality = tier >= SHADOW_TIER ? ShadowGenerator.QUALITY_LOW : SHADOW_FILTERING;
  if (shadow.filteringQuality === quality) return false;
  shadow.filteringQuality = quality;
  return true;
}

/** Above the displayed level, which may change inside the scene. */
function standardSunPosition(level: Level) {
  const { center } = bounds(level.outline);
  return new Vector3(center[0] - 9, level.elevation + 16, center[1] + 12);
}

/** Builds the sky fill, the sun placed off the level's corner, and the sun's shadow map. */
export function createSceneLighting(scene: Scene, level: Level) {
  const hemispheric = new HemisphericLight('sky', new Vector3(0.3, 1, -0.1), scene);
  hemispheric.intensity = 0.9;
  hemispheric.diffuse = Color3.FromHexString('#f7f9fc');
  hemispheric.groundColor = Color3.FromHexString('#bfb5a4');
  const sun = new DirectionalLight('sunlight', new Vector3(0.5, -1, -0.45), scene);
  sun.position = standardSunPosition(level);
  sun.intensity = 1.3;
  sun.diffuse = Color3.FromHexString('#fff4db');
  sun.shadowMinZ = 0.1;
  sun.shadowMaxZ = 100;
  // 2048: the 1024 px trial (2026-11-13) left blotchy, banded shadows on the visit's
  // floors and walls, even on a fast desktop GPU.
  const shadow = new ShadowGenerator(2048, sun);
  shadow.usePercentageCloserFiltering = true;
  shadow.filteringQuality = SHADOW_FILTERING;
  shadow.bias = 0.001;
  shadow.normalBias = 0.025;
  shadow.setDarkness(0.2);
  return { lighting: new SceneLighting(scene, hemispheric, sun), shadow };
}

/** Ceiling lights: dark in the plan and when switched off, brighter in the visit. */
export function applyFixtureLights(
  scene: Scene,
  lights: readonly RoomLight[],
  mode: LightingMode,
  isLit: (id: string) => boolean,
  altitudeDeg?: number,
  progressOf?: OpeningProgressOf,
) {
  const night = altitudeDeg === undefined ? 0 : 1 - twilight(altitudeDeg);
  const visit =
    INTERIOR_FIXTURE_INTENSITY + (NIGHT_FIXTURE_INTENSITY - INTERIOR_FIXTURE_INTENSITY) * night;
  const overview =
    FIXTURE_LIGHT_INTENSITY + (NIGHT_OVERVIEW_FIXTURE_INTENSITY - FIXTURE_LIGHT_INTENSITY) * night;
  const intensity = mode === 'walk' ? visit : overview;
  for (const light of lights) {
    const lit = isLit(light.id);
    light.intensity = lit && mode !== 'plan' ? intensity * (light.strength ?? 1) : 0;
    light.setGlow(lit);
  }
  updateRoomLights(scene, lights, progressOf, night);
}
