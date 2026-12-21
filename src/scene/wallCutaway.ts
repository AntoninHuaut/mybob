import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import type { Scene } from '@babylonjs/core/scene';
import { Material } from '@babylonjs/core/Materials/material';
import { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Level, Point2 } from '../model/types';
import { wallFacesCamera, wallHidesInterior, wallJoins } from './navigation';
import { CAP_TOP_INSET } from './planOpenings';

export type WallDisplay = 'auto' | 'full' | 'low';

/**
 * Cut under the lowest sill in the projects (0,90 m) so windows disappear whole
 * instead of being sliced. Bays and doors start at the floor and are cut anyway;
 * the continuous cut face fills them.
 */
export const AUTO_CUT_HEIGHT = 0.85;

/**
 * A clone wearing its original's own textures: only `clipPlane` differs, and
 * `RawTexture.clone` drops `uScale`/`vScale`, so cloned surface maps lost their tiling.
 */
function cloneSharingTextures(original: Material): Material | undefined {
  // Babylon clones a detail map by fetching its name as a URL: keep it out of the clone.
  const detail = original instanceof PBRMaterial ? original.detailMap.texture : null;
  if (detail) (original as PBRMaterial).detailMap.texture = null;
  const clone = original.clone(`wall-cutaway:${original.name}`) ?? undefined;
  if (detail) {
    (original as PBRMaterial).detailMap.texture = detail;
    if (clone) (clone as PBRMaterial).detailMap.texture = detail;
  }
  if (clone) shareTextures(original, clone);
  return clone;
}

function shareTextures(original: Material, clone: Material) {
  // Texture slots are private backing fields (`_bumpTexture`), hence the loose record.
  const source = original as unknown as Record<string, unknown>,
    target = clone as unknown as Record<string, unknown>;
  const copies = new Set<BaseTexture>();
  for (const key of Object.keys(target)) {
    const texture = target[key];
    if (!(texture instanceof BaseTexture) || texture === source[key]) continue;
    target[key] = source[key];
    copies.add(texture);
  }
  for (const texture of copies) texture.dispose();
  clone.markAsDirty(Material.TextureDirtyFlag);
}

/** Clip selected walls locally; floors, furniture and shared source materials stay intact. */
export function buildWallCutaway(scene: Scene, level: Level) {
  const originals = new Map<AbstractMesh, { material: Material | null; pickable: boolean }>();
  const shellClones = new Map<Material, Material>();
  const trimClones = new Map<Material, Material>();
  const shellPlane = new Plane(0, 1, 0, -(level.elevation + AUTO_CUT_HEIGHT));
  const trimPlane = new Plane(0, 1, 0, -(level.elevation + AUTO_CUT_HEIGHT - CAP_TOP_INSET));
  const groups = level.walls.map((wall) => {
    // Wall sections and exterior renders carry the cut face; joinery stops under it.
    const meshes = [
      ...(scene.getTransformNodeByName(`wall:${wall.id}`)?.getChildMeshes() ?? []).map((mesh) => ({
        mesh,
        shell: mesh.name.startsWith(`wall:${wall.id}:`),
      })),
      ...scene.meshes
        .filter(
          (mesh) => mesh.metadata?.exteriorKind === 'facade' && mesh.metadata.wallId === wall.id,
        )
        .map((mesh) => ({ mesh, shell: true })),
    ];
    for (const { mesh } of meshes)
      originals.set(mesh, { material: mesh.material, pickable: mesh.isPickable });
    return { wall, meshes };
  });
  return {
    apply(mode: WallDisplay, camera: Point2, height = AUTO_CUT_HEIGHT): ReadonlySet<string> {
      const selected = new Set<string>();
      shellPlane.d = -(level.elevation + height);
      trimPlane.d = -(level.elevation + height - CAP_TOP_INSET);
      // Facades first: a short return only follows a facade that is actually lowered.
      const facing = new Set(
        mode === 'auto'
          ? level.walls
              .filter((wall) => wall.exterior && wallFacesCamera(level, wall, camera))
              .map((wall) => wall.id)
          : [],
      );
      for (const { wall, meshes } of groups) {
        const clipped =
          mode === 'low' ||
          (mode === 'auto' &&
            !!wall.exterior &&
            (facing.has(wall.id) ||
              wallHidesInterior(
                level,
                wall,
                camera,
                level.walls.some((other) => facing.has(other.id) && wallJoins(wall, other)),
              )));
        if (clipped) selected.add(wall.id);
        for (const { mesh, shell } of meshes) {
          const original = originals.get(mesh)!;
          if (!clipped || !original.material) {
            mesh.material = original.material;
            mesh.isPickable = original.pickable;
            continue;
          }
          const plane = shell ? shellPlane : trimPlane;
          const cache = shell ? shellClones : trimClones;
          let material = cache.get(original.material);
          if (!material) {
            material = cloneSharingTextures(original.material);
            if (material) cache.set(original.material, material);
          }
          if (material) {
            material.clipPlane = plane;
            mesh.material = material;
            mesh.isPickable = false;
          }
        }
      }
      return selected;
    },
    /**
     * Under a section plane (the plan, an explicit cut), walls already wearing a clone keep it,
     * cut exactly at that plane like the originals: swapping materials back would make Babylon
     * rebuild their defines on every Plan ↔ Vue 3D switch (#371). Other walls stay original.
     */
    holdForSection(section: Plane) {
      for (const plane of [shellPlane, trimPlane]) {
        plane.normal.copyFrom(section.normal);
        plane.d = section.d;
      }
      for (const [mesh, original] of originals) mesh.isPickable = original.pickable;
    },
    dispose() {
      for (const [mesh, original] of originals) {
        if (mesh.isDisposed()) continue;
        mesh.material = original.material;
        mesh.isPickable = original.pickable;
      }
      for (const material of [...shellClones.values(), ...trimClones.values()])
        material.dispose(false, false);
      shellClones.clear();
      trimClones.clear();
    },
  };
}

export type WallCutaway = ReturnType<typeof buildWallCutaway>;
