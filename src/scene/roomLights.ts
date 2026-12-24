import { Constants } from '@babylonjs/core/Engines/constants';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { Material } from '@babylonjs/core/Materials/material';
import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { RegisterMaterialPlugin } from '@babylonjs/core/Materials/materialPluginManager';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import {
  OUTSIDE_ZONE,
  roomZones,
  WALL_ZONE,
  ZONE_COUNT,
  zoneAt,
  type RoomZones,
} from '../model/roomZones';
import {
  lightGap,
  lightPortals,
  type LightGap,
  type LightPortal,
  type OpeningProgress,
} from '../model/lightPortals';
import type { Level } from '../model/types';

const LAMP_COLOR = Color3.FromHexString('#ffefd6');
/** Warmer once it is the only light: beside a blue night, the day's near-white reads as cold. */
export const LAMP_NIGHT_COLOR = Color3.FromHexString('#ffb866');
/** A lamp further than this from an opening adds nothing visible behind it. */
const PORTAL_REACH = 8;
const ROWS = 5;

/** How far each opening of the level is open, by its id. */
export type OpeningProgressOf = (id: string) => OpeningProgress;
const CLOSED: OpeningProgressOf = () => ({ door: 0, shutter: 0 });

/** A lamp of the displayed level. It is no Babylon light: `RoomLightsPlugin` adds it. */
export interface RoomLight {
  id: string;
  position: Vector3;
  intensity: number;
  /** Next to a ceiling light's: a wall light is weaker. */
  strength?: number;
  /** Lights or puts out what is seen of the lamp itself. */
  setGlow(lit: boolean): void;
}

const installed = new WeakMap<Scene, RoomLights>();

/** Sends the lamps to the GPU, warmer as `night` nears 1; nothing is compiled again. */
export function updateRoomLights(
  scene: Scene,
  lights: readonly RoomLight[],
  progressOf?: OpeningProgressOf,
  night?: number,
): void {
  installed.get(scene)?.update(lights, progressOf, night);
}

/** A lamp in one of the zones it lights: its own, or one behind a gap. */
interface LampEntry {
  light: RoomLight;
  zone: number;
  gap?: LightGap;
}

/** The displayed level's lamps and the plan of the rooms each one fills. */
export class RoomLights {
  readonly zones: RoomZones;
  readonly plan: RawTexture;
  /**
   * One column per lamp entry: its place, its colour, then the ends and the heights of the gap
   * its light comes through, if any. Last row: first entry and number of entries of each zone.
   */
  table: RawTexture;
  private readonly portals: LightPortal[];
  private data = new Float32Array(0);

  constructor(
    private readonly scene: Scene,
    level: Level,
  ) {
    installed.get(scene)?.dispose();
    installed.set(scene, this);
    this.zones = roomZones(level);
    this.portals = lightPortals(level, this.zones);
    const { data, width, height } = this.zones;
    const nearest = Constants.TEXTURE_NEAREST_SAMPLINGMODE;
    this.plan = RawTexture.CreateRTexture(
      data,
      width,
      height,
      scene,
      false,
      false,
      nearest,
      Constants.TEXTURETYPE_UNSIGNED_BYTE,
    );
    this.plan.wrapU = this.plan.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
    this.table = this.createTable(ZONE_COUNT);
  }

  private createTable(columns: number) {
    this.data = new Float32Array(columns * ROWS * 4);
    return RawTexture.CreateRGBATexture(
      this.data,
      columns,
      ROWS,
      this.scene,
      false,
      false,
      Constants.TEXTURE_NEAREST_SAMPLINGMODE,
      Constants.TEXTURETYPE_FLOAT,
    );
  }

  update(lights: readonly RoomLight[], progressOf: OpeningProgressOf = CLOSED, night = 0): void {
    const color = Color3.Lerp(LAMP_COLOR, LAMP_NIGHT_COLOR, night);
    const own = lights
      .filter((light) => light.intensity > 0)
      .map((light): LampEntry => {
        const zone = zoneAt(this.zones, [light.position.x, light.position.z]);
        // A lamp drawn inside a wall would otherwise light every room.
        return { light, zone: zone === WALL_ZONE ? OUTSIDE_ZONE : zone };
      });
    const byZone = [...own, ...this.throughOpenings(own, progressOf)].sort(
      (a, b) => a.zone - b.zone,
    );
    // The wall zone's entries first: it takes every lamp once, and none through an opening.
    const entries = [...own, ...byZone];
    if (entries.length * ROWS * 4 > this.data.length) {
      this.table.dispose();
      this.table = this.createTable(entries.length);
    }
    const row = this.data.length / ROWS;
    this.data.fill(0);
    entries.forEach(({ light: { position, intensity }, gap }, index) => {
      const { r, g, b } = color.scale(intensity);
      this.data.set([position.x, position.y, position.z, 0], index * 4);
      this.data.set([r, g, b, 0], row + index * 4);
      if (!gap) return;
      this.data.set([...gap.a, ...gap.b], 2 * row + index * 4);
      this.data.set([gap.bottom, gap.top, 0, 1], 3 * row + index * 4);
    });
    this.data.set([0, own.length], (ROWS - 1) * row);
    byZone.forEach(({ zone }, index) => {
      const range = (ROWS - 1) * row + zone * 4;
      if (!this.data[range + 1]) this.data[range] = own.length + index;
      this.data[range + 1]++;
    });
    this.table.update(this.data);
  }

  /** Each lamp once more in every zone an opening of its own zone leads to. */
  private throughOpenings(own: readonly LampEntry[], progressOf: OpeningProgressOf): LampEntry[] {
    return this.portals.flatMap((portal) => {
      const gap = lightGap(portal, progressOf(portal.opening.id));
      if (!gap) return [];
      const [x, z] = [(gap.a[0] + gap.b[0]) / 2, (gap.a[1] + gap.b[1]) / 2];
      return own
        .filter(
          ({ light, zone }) =>
            portal.zones.includes(zone) &&
            Math.hypot(x - light.position.x, z - light.position.z) < PORTAL_REACH,
        )
        .map(({ light, zone }) => ({
          light,
          zone: portal.zones[portal.zones[0] === zone ? 1 : 0],
          gap,
        }));
    });
  }

  dispose(): void {
    this.plan.dispose();
    this.table.dispose();
  }
}

/** Past every index Babylon gives its own lights (`maxSimultaneousLights`). */
const LAMP = 31;

/** Radius of the lamp seen through a gap: it blurs the edge as the light gets further. */
const LAMP_RADIUS = 0.13;

/**
 * Lights a pixel with the lamps of its own zone, through Babylon's own point light code.
 * The pixel's zone is read a few centimetres in front of its surface, off the wall it covers.
 */
const LAMP_LOOP = `#ifdef ROOMLIGHTS
{
float roomLightZone=floor(texture2D(roomPlanSampler,(vPositionW.xz+normalW.xz*0.06-vRoomPlan.xy)*vRoomPlan.zw).r*255.+.5);
vec4 roomRange=texelFetch(roomLightSampler,ivec2(int(roomLightZone),${ROWS - 1}),0);
for (int lamp=int(roomRange.x); lamp<int(roomRange.x+roomRange.y); lamp++) {
RoomLamp light${LAMP};
light${LAMP}.vLightData=texelFetch(roomLightSampler,ivec2(lamp,0),0);
light${LAMP}.vLightDiffuse=texelFetch(roomLightSampler,ivec2(lamp,1),0);
vec4 gapHeights=texelFetch(roomLightSampler,ivec2(lamp,3),0);
if (gapHeights.w>0.5) {
vec4 gap=texelFetch(roomLightSampler,ivec2(lamp,2),0);
float gapWidth=length(gap.zw-gap.xy);
vec2 gapAlong=(gap.zw-gap.xy)/gapWidth;
vec2 gapNormal=vec2(-gapAlong.y,gapAlong.x);
float gapToPixel=dot(vPositionW.xz-gap.xy,gapNormal);
float gapToLamp=dot(light${LAMP}.vLightData.xz-gap.xy,gapNormal);
if (gapToPixel*gapToLamp>=0.) continue;
float gapAt=gapToPixel/(gapToPixel-gapToLamp);
vec3 gapHit=mix(vPositionW,light${LAMP}.vLightData.xyz,gapAt);
float gapHitAlong=dot(gapHit.xz-gap.xy,gapAlong);
float gapSoft=max(0.01,${LAMP_RADIUS}*gapAt);
vec2 gapPoint=vec2(gapHitAlong,gapHit.y);
vec2 gapOverlap=min(gapPoint+gapSoft,vec2(gapWidth,gapHeights.y))-max(gapPoint-gapSoft,vec2(0.,gapHeights.x));
float gapSeen=max(gapOverlap.x,0.)*max(gapOverlap.y,0.)/(4.*gapSoft*gapSoft);
if (gapSeen<=0.) continue;
light${LAMP}.vLightDiffuse*=gapSeen;
}
light${LAMP}.vLightSpecular=vec4(0.,0.,0.,0.00001);
light${LAMP}.vLightFalloff=vec4(0.);
#include<lightFragment>[${LAMP}..${LAMP + 1}]
}
}
#endif`;

class RoomLightsPlugin extends MaterialPluginBase {
  constructor(material: Material) {
    super(
      material,
      'RoomLights',
      200,
      { ROOMLIGHTS: false, [`LIGHT${LAMP}`]: false, [`POINTLIGHT${LAMP}`]: false },
      true,
      true,
      true,
    );
  }
  override getClassName() {
    return 'RoomLightsPlugin';
  }
  override prepareDefines(defines: MaterialDefines, scene: Scene) {
    const on = installed.has(scene);
    for (const name of ['ROOMLIGHTS', `LIGHT${LAMP}`, `POINTLIGHT${LAMP}`]) defines[name] = on;
  }
  override getSamplers(samplers: string[]) {
    samplers.push('roomPlanSampler', 'roomLightSampler');
  }
  override getUniforms() {
    return {
      ubo: [{ name: 'vRoomPlan', size: 4, type: 'vec4' }],
    };
  }
  override bindForSubMesh(uniforms: UniformBuffer, scene: Scene, _engine: AbstractEngine) {
    const lights = installed.get(scene);
    if (!lights) return;
    const { origin, step, width, height } = lights.zones;
    uniforms.updateFloat4(
      'vRoomPlan',
      origin[0],
      origin[1],
      1 / (width * step),
      1 / (height * step),
    );
    uniforms.setTexture('roomPlanSampler', lights.plan);
    uniforms.setTexture('roomLightSampler', lights.table);
  }
  override getCustomCode(shaderType: string) {
    return shaderType === 'fragment'
      ? {
          CUSTOM_FRAGMENT_DEFINITIONS: `#ifdef ROOMLIGHTS
uniform sampler2D roomPlanSampler;
uniform highp sampler2D roomLightSampler;
struct RoomLamp { vec4 vLightData; vec4 vLightDiffuse; vec4 vLightSpecular; vec4 vLightFalloff; };
#endif`,
          // Within the first light, the sky's: the accumulators are declared, not yet summed up.
          CUSTOM_LIGHT0_COLOR: LAMP_LOOP,
        }
      : null;
  }
}

/** Every lit material of the application is PBR; to be called before any is created. */
export function installRoomLights(): void {
  RegisterMaterialPlugin('RoomLights', (material) =>
    material instanceof PBRMaterial ? new RoomLightsPlugin(material) : null,
  );
}
