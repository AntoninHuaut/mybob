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
  litZones,
  OUTSIDE_ZONE,
  roomZones,
  WALL_ZONE,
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
import {
  beamReaches,
  BESIDE_SURFACE,
  cellCorners,
  LAMP_CELLS,
  LAMP_RADIUS,
  lampCells,
  withinReach,
  type LampCells,
} from '../model/lampCells';
import type { Level, Point2 } from '../model/types';

const LAMP_COLOR = Color3.FromHexString('#ffefd6');
/** Warmer once it is the only light: beside a blue night, the day's near-white reads as cold. */
export const LAMP_NIGHT_COLOR = Color3.FromHexString('#ffb866');
/** A lamp further than this from an opening adds nothing visible behind it. */
const PORTAL_REACH = 8;
/**
 * A lamp fades out where it adds less than this to a surface: about one level of 255, against
 * daylight or against a dark room. Without an end, every lamp outside would light the whole plot.
 */
const FAINT = { day: 0.003, night: 0.001 };

/** The distance at which a lamp of this intensity is gone. */
export function lampReach(intensity: number, night: number): number {
  const faint = FAINT.day + (FAINT.night - FAINT.day) * night;
  return Math.sqrt(intensity / (Math.PI * faint));
}

/** Texels of an entry, one above the other. */
const ENTRY_ROWS = 4;
/** Entries side by side in the table, and zones side by side in the grid; powers of two. */
const ENTRY_COLUMNS = 256;
const ZONE_COLUMNS = 16;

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
  /** Where the lamp itself is seen in Vue 3D; none for a ceiling light, whose ceiling is not drawn. */
  seenAt?: Vector3;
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

/**
 * A gap as the shader reads it: one end and the direction along it, then its width, its heights
 * and the lamp's distance to it. The direction is chosen so that the lamp is on the positive side.
 */
export function gapTexels({ a, b, bottom, top }: LightGap, lamp: Point2) {
  const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const along: Point2 = [(b[0] - a[0]) / width, (b[1] - a[1]) / width];
  const toLamp = (lamp[1] - a[1]) * along[0] - (lamp[0] - a[0]) * along[1];
  return toLamp >= 0
    ? [
        [...a, ...along],
        [width, bottom, top, toLamp],
      ]
    : [
        [...b, -along[0], -along[1]],
        [width, bottom, top, -toLamp],
      ];
}

/** The displayed level's lamps and the plan of the rooms each one fills. */
export class RoomLights {
  readonly zones: RoomZones;
  readonly plan: RawTexture;
  /**
   * The lamp entries, `ENTRY_COLUMNS` side by side. Each stands on four texels: its place and
   * 1 / reach², negative when its light comes through a gap; its colour; that gap (`gapTexels`).
   */
  table: RawTexture;
  /** For each zone, a square of cells: the first entry of each and how many follow it. */
  readonly grid: RawTexture;
  readonly cells: LampCells;
  /** The corners of each cell, row after row: they are read on every frame a door moves. */
  private readonly corners: Point2[][];
  private readonly portals: LightPortal[];
  private data = new Float32Array(0);
  private readonly ranges: Float32Array;

  constructor(
    private readonly scene: Scene,
    level: Level,
  ) {
    installed.get(scene)?.dispose();
    installed.set(scene, this);
    this.zones = roomZones(level);
    this.portals = lightPortals(level, this.zones);
    const lit = litZones(this.zones);
    this.cells = lampCells(this.zones, lit);
    this.corners = Array.from({ length: LAMP_CELLS ** 2 }, (_, at) =>
      cellCorners(this.cells, at % LAMP_CELLS, Math.floor(at / LAMP_CELLS)),
    );
    const { width, height } = this.zones;
    const nearest = Constants.TEXTURE_NEAREST_SAMPLINGMODE;
    this.plan = RawTexture.CreateRTexture(
      lit,
      width,
      height,
      scene,
      false,
      false,
      nearest,
      Constants.TEXTURETYPE_UNSIGNED_BYTE,
    );
    this.plan.wrapU = this.plan.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
    this.table = this.createTable(1);
    const bands = Math.floor(Math.max(...this.cells.spans.keys()) / ZONE_COLUMNS) + 1;
    const [columns, rows] = [ZONE_COLUMNS * LAMP_CELLS, bands * LAMP_CELLS];
    this.ranges = new Float32Array(columns * rows * 4);
    this.grid = this.floatTexture(this.ranges, columns, rows);
  }

  private createTable(bands: number) {
    this.data = new Float32Array(ENTRY_COLUMNS * ENTRY_ROWS * bands * 4);
    return this.floatTexture(this.data, ENTRY_COLUMNS, ENTRY_ROWS * bands);
  }

  private floatTexture(data: Float32Array, width: number, height: number) {
    return RawTexture.CreateRGBATexture(
      data,
      width,
      height,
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
        // A lamp drawn inside a wall lights no room.
        return { light, zone: zone === WALL_ZONE ? OUTSIDE_ZONE : zone };
      });
    const zones = new Map<number, LampEntry[]>();
    for (const entry of [...own, ...this.throughOpenings(own, progressOf)]) {
      const entries = zones.get(entry.zone);
      if (entries) entries.push(entry);
      else zones.set(entry.zone, [entry]);
    }
    this.ranges.fill(0);
    const written: LampEntry[] = [];
    for (const [zone, entries] of zones) this.fillCells(zone, entries, written, night);
    const bands = Math.ceil(written.length / ENTRY_COLUMNS);
    const row = ENTRY_COLUMNS * 4;
    if (bands * ENTRY_ROWS * row > this.data.length) {
      this.table.dispose();
      this.table = this.createTable(bands);
    }
    written.forEach(({ light: { position, intensity }, gap }, index) => {
      const { r, g, b } = color.scale(intensity);
      const at = Math.floor(index / ENTRY_COLUMNS) * ENTRY_ROWS * row + (index % ENTRY_COLUMNS) * 4;
      const fade = (gap ? -1 : 1) / lampReach(intensity, night) ** 2;
      this.data.set([position.x, position.y, position.z, fade], at);
      this.data.set([r, g, b, 0], at + row);
      if (!gap) return;
      const [line, extent] = gapTexels(gap, [position.x, position.z]);
      this.data.set(line, at + 2 * row);
      this.data.set(extent, at + 3 * row);
    });
    this.table.update(this.data);
    this.grid.update(this.ranges);
  }

  /** Gives each cell of a zone the entries that can light it; equal neighbours share them. */
  private fillCells(
    zone: number,
    entries: readonly LampEntry[],
    written: LampEntry[],
    night: number,
  ) {
    const span = this.cells.spans.get(zone);
    if (!span) return;
    const reaches = entries.map(({ light: { position, intensity }, gap }) => {
      const lamp: Point2 = [position.x, position.z];
      const beam = gap && beamReaches(lamp, gap);
      const reach = lampReach(intensity, night);
      return (corners: Point2[]) => withinReach(lamp, reach, corners) && (beam?.(corners) ?? true);
    });
    const firsts = new Map<string, number>();
    const [left, top] = [zone % ZONE_COLUMNS, Math.floor(zone / ZONE_COLUMNS)];
    for (let row = span[1]; row <= span[3]; row++)
      for (let column = span[0]; column <= span[2]; column++) {
        const corners = this.corners[row * LAMP_CELLS + column];
        const kept: number[] = [];
        for (let index = 0; index < reaches.length; index++)
          if (reaches[index](corners)) kept.push(index);
        if (!kept.length) continue;
        const key = kept.join();
        let first = firsts.get(key);
        if (first === undefined) {
          firsts.set(key, (first = written.length));
          written.push(...kept.map((index) => entries[index]));
        }
        const at =
          (top * LAMP_CELLS + row) * ZONE_COLUMNS * LAMP_CELLS + left * LAMP_CELLS + column;
        this.ranges[at * 4] = first;
        this.ranges[at * 4 + 1] = kept.length;
      }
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
    this.grid.dispose();
  }
}

/** Past every index Babylon gives its own lights (`maxSimultaneousLights`). */
const LAMP = 31;

/**
 * Lights a pixel with the lamps of its own zone, through Babylon's own point light code.
 * The pixel's zone is read a few centimetres in front of its surface, off the wall it covers.
 * Each test comes before the reads and the light it can save. `highp int`: a phone's default
 * integers stop at 32,767 entries. A lamp in the very plane of a gap shines on neither side.
 */
const LAMP_LOOP = `#ifdef ROOMLIGHTS
{
vec2 roomPoint=vPositionW.xz+normalW.xz*${BESIDE_SURFACE};
int roomZone=int(texture2D(roomPlanSampler,(roomPoint-vRoomPlan.xy)*vRoomPlan.zw).r*255.+.5);
ivec2 roomCell=clamp(ivec2(floor((roomPoint-vRoomCells.xy)*vRoomCells.zw)),0,${LAMP_CELLS - 1});
vec2 roomRange=texelFetch(roomGridSampler,roomCell+${LAMP_CELLS}*ivec2(roomZone%${ZONE_COLUMNS},roomZone/${ZONE_COLUMNS}),0).xy;
for (highp int lamp=int(roomRange.x); lamp<int(roomRange.x+roomRange.y); lamp++) {
highp ivec2 lampAt=ivec2(lamp%${ENTRY_COLUMNS},lamp/${ENTRY_COLUMNS}*${ENTRY_ROWS});
RoomLamp light${LAMP};
light${LAMP}.vLightData=texelFetch(roomLightSampler,lampAt,0);
vec3 toLamp=light${LAMP}.vLightData.xyz-vPositionW;
float lampFade=dot(toLamp,toLamp)*abs(light${LAMP}.vLightData.w);
if (lampFade>=1.) continue;
#if !defined(SS_TRANSLUCENCY) && !defined(CLEARCOAT) && !defined(SHEEN)
if (dot(toLamp,normalW)<=0.) continue;
#endif
float lampSeen=(1.-lampFade*lampFade)*(1.-lampFade*lampFade);
if (light${LAMP}.vLightData.w<0.) {
vec4 gapLine=texelFetch(roomLightSampler,lampAt+ivec2(0,2),0);
float gapToPixel=dot(vPositionW.xz-gapLine.xy,vec2(-gapLine.w,gapLine.z));
if (gapToPixel>=0.) continue;
vec4 gapExtent=texelFetch(roomLightSampler,lampAt+ivec2(0,3),0);
if (gapExtent.w<=0.) continue;
float gapAt=gapToPixel/(gapToPixel-gapExtent.w);
vec3 gapHit=mix(vPositionW,light${LAMP}.vLightData.xyz,gapAt);
float gapSoft=max(0.01,${LAMP_RADIUS}*gapAt);
vec2 gapPoint=vec2(dot(gapHit.xz-gapLine.xy,gapLine.zw),gapHit.y);
vec2 gapOverlap=min(gapPoint+gapSoft,gapExtent.xz)-max(gapPoint-gapSoft,vec2(0.,gapExtent.y));
if (min(gapOverlap.x,gapOverlap.y)<=0.) continue;
lampSeen*=gapOverlap.x*gapOverlap.y/(4.*gapSoft*gapSoft);
}
light${LAMP}.vLightDiffuse=texelFetch(roomLightSampler,lampAt+ivec2(0,1),0)*lampSeen;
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
    samplers.push('roomPlanSampler', 'roomGridSampler', 'roomLightSampler');
  }
  override getUniforms() {
    return {
      ubo: [
        { name: 'vRoomPlan', size: 4, type: 'vec4' },
        { name: 'vRoomCells', size: 4, type: 'vec4' },
      ],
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
    const { cells } = lights;
    uniforms.updateFloat4(
      'vRoomCells',
      cells.origin[0],
      cells.origin[1],
      1 / cells.size[0],
      1 / cells.size[1],
    );
    uniforms.setTexture('roomPlanSampler', lights.plan);
    uniforms.setTexture('roomGridSampler', lights.grid);
    uniforms.setTexture('roomLightSampler', lights.table);
  }
  override getCustomCode(shaderType: string) {
    return shaderType === 'fragment'
      ? {
          CUSTOM_FRAGMENT_DEFINITIONS: `#ifdef ROOMLIGHTS
uniform sampler2D roomPlanSampler;
uniform highp sampler2D roomGridSampler;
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
