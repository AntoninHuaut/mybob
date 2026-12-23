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
import { OUTSIDE_ZONE, roomZones, WALL_ZONE, zoneAt, type RoomZones } from '../model/roomZones';
import type { Level } from '../model/types';

const LAMP_COLOR = Color3.FromHexString('#ffefd6');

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

/** Sends the lamps and their intensities to the GPU; nothing is compiled again. */
export function updateRoomLights(scene: Scene, lights: readonly RoomLight[]): void {
  installed.get(scene)?.update(lights);
}

/** The displayed level's lamps and the plan of the rooms each one fills. */
export class RoomLights {
  readonly zones: RoomZones;
  readonly plan: RawTexture;
  /** One column per lamp: its place and zone, then its colour. */
  table: RawTexture;
  /** Lamps written to the table: those switched off are left out. */
  count = 0;
  private data = new Float32Array(0);

  constructor(
    private readonly scene: Scene,
    level: Level,
  ) {
    installed.get(scene)?.dispose();
    installed.set(scene, this);
    this.zones = roomZones(level);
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
    this.table = this.createTable(1);
  }

  private createTable(columns: number) {
    this.data = new Float32Array(columns * 2 * 4);
    return RawTexture.CreateRGBATexture(
      this.data,
      columns,
      2,
      this.scene,
      false,
      false,
      Constants.TEXTURE_NEAREST_SAMPLINGMODE,
      Constants.TEXTURETYPE_FLOAT,
    );
  }

  update(lights: readonly RoomLight[]): void {
    if (lights.length * 8 > this.data.length) {
      this.table.dispose();
      this.table = this.createTable(lights.length);
    }
    const lit = lights.filter((light) => light.intensity > 0);
    const second = this.data.length / 2;
    lit.forEach(({ position: { x, y, z }, intensity }, index) => {
      // A lamp drawn inside a wall would otherwise light every room.
      const zone = zoneAt(this.zones, [x, z]);
      this.data.set([x, y, z, zone === WALL_ZONE ? OUTSIDE_ZONE : zone], index * 4);
      const { r, g, b } = LAMP_COLOR.scale(intensity);
      this.data.set([r, g, b, 0], second + index * 4);
    });
    this.count = lit.length;
    this.table.update(this.data);
  }

  dispose(): void {
    this.plan.dispose();
    this.table.dispose();
  }
}

/** Past every index Babylon gives its own lights (`maxSimultaneousLights`). */
const LAMP = 31;

/**
 * Lights a pixel with the lamps of its own room, through Babylon's own point light code.
 * The pixel's room is read a few centimetres in front of its surface, off the wall it covers.
 */
const LAMP_LOOP = `#ifdef ROOMLIGHTS
{
float roomLightZone=floor(texture2D(roomPlanSampler,(vPositionW.xz+normalW.xz*0.06-vRoomPlan.xy)*vRoomPlan.zw).r*255.+.5);
for (int lamp=0; lamp<int(roomLightCount); lamp++) {
RoomLamp light${LAMP};
light${LAMP}.vLightData=texelFetch(roomLightSampler,ivec2(lamp,0),0);
if (roomLightZone!=${WALL_ZONE}. && roomLightZone!=light${LAMP}.vLightData.w) continue;
light${LAMP}.vLightData.w=0.;
light${LAMP}.vLightDiffuse=texelFetch(roomLightSampler,ivec2(lamp,1),0);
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
      ubo: [
        { name: 'vRoomPlan', size: 4, type: 'vec4' },
        { name: 'roomLightCount', size: 1, type: 'float' },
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
    uniforms.updateFloat('roomLightCount', lights.count);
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
