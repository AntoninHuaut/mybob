import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { LAMP_NIGHT_COLOR, type RoomLight } from './roomLights';

const SIZE = 64;
const DIAMETER = 1.1;
const STRENGTH = 0.55;

/** A round glow of the lamps' colour, black before the edge of its square. */
export function haloPixels(size = SIZE): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const at = (v: number) => ((v + 0.5) / size) * 2 - 1;
      const fade = Math.max(0, 1 - Math.hypot(at(x), at(y)));
      const { r, g, b } = LAMP_NIGHT_COLOR.scale(255 * fade ** 2.6);
      data.set([r, g, b, 255], (y * size + x) * 4);
    }
  return data;
}

/**
 * The glow around the lit lamps seen in Vue 3D at night. Added light drawn on squares facing the
 * camera: a bloom would cost a full-screen pass and need a surface brighter than white.
 */
export class LampHalos {
  private material?: StandardMaterial;
  private halos: Mesh[] = [];

  constructor(private readonly scene: Scene) {}

  /** `night` from 0 (none) to 1. */
  update(lights: readonly RoomLight[], night: number): void {
    const lit = night > 0 ? lights.filter(({ intensity, seenAt }) => intensity > 0 && seenAt) : [];
    while (this.halos.length > lit.length) this.halos.pop()!.dispose();
    if (!lit.length) return;
    this.material ??= this.createMaterial();
    this.material.alpha = STRENGTH * night;
    lit.forEach((light, index) => {
      const halo = (this.halos[index] ??= this.createHalo());
      halo.position.copyFrom(light.seenAt!);
      halo.scaling.setAll(DIAMETER * Math.sqrt(light.strength ?? 1));
    });
  }

  private createHalo(): Mesh {
    const halo = CreatePlane('lamp-halo', { size: 1 }, this.scene);
    halo.billboardMode = Mesh.BILLBOARDMODE_ALL;
    halo.isPickable = false;
    halo.material = this.material!;
    return halo;
  }

  private createMaterial(): StandardMaterial {
    const material = new StandardMaterial('lamp-halo', this.scene);
    const texture = RawTexture.CreateRGBATexture(haloPixels(), SIZE, SIZE, this.scene, true, false);
    texture.name = 'lamp-halo';
    material.emissiveTexture = texture;
    material.diffuseColor = material.specularColor = Color3.Black();
    material.disableLighting = true;
    material.alphaMode = Constants.ALPHA_ADD;
    material.disableDepthWrite = true;
    material.backFaceCulling = false;
    return material;
  }
}
