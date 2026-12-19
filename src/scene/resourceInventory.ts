import type { Scene } from '@babylonjs/core/scene';
import { Constants } from '@babylonjs/core/Engines/constants';
import {
  InternalTextureSource,
  type InternalTexture,
} from '@babylonjs/core/Materials/Textures/internalTexture';

type Allocation = Pick<InternalTexture, 'width' | 'height' | 'format' | 'type' | 'source'> &
  Partial<
    Pick<
      InternalTexture,
      | 'isCube'
      | 'generateMipMaps'
      | 'is3D'
      | 'is2DArray'
      | '_compression'
      | '_uploadedCompressedFormat'
    >
  >;

const channels = new Map<number, number>([
  [Constants.TEXTUREFORMAT_RGBA, 4],
  [Constants.TEXTUREFORMAT_RGB, 3],
  [Constants.TEXTUREFORMAT_RG, 2],
  [Constants.TEXTUREFORMAT_RED, 1],
]);
const componentBytes = new Map<number, number>([
  [Constants.TEXTURETYPE_UNSIGNED_BYTE, 1],
  [Constants.TEXTURETYPE_HALF_FLOAT, 2],
  [Constants.TEXTURETYPE_FLOAT, 4],
]);

export function textureInventory(textures: readonly Allocation[]) {
  const unique = new Set(textures);
  const totals = { textureBytes: 0, targetBytes: 0, unknown: 0, allocations: unique.size };
  for (const texture of unique) {
    let { width, height } = texture;
    const count = channels.get(texture.format);
    const bytes = componentBytes.get(texture.type);
    if (
      !count ||
      !bytes ||
      texture._compression ||
      texture._uploadedCompressedFormat != null ||
      texture.is3D ||
      texture.is2DArray ||
      width <= 0 ||
      height <= 0
    ) {
      totals.unknown++;
      continue;
    }
    let pixels = width * height;
    while (texture.generateMipMaps && (width > 1 || height > 1)) {
      width = Math.max(1, Math.floor(width / 2));
      height = Math.max(1, Math.floor(height / 2));
      pixels += width * height;
    }
    const target =
      texture.source === InternalTextureSource.RenderTarget ||
      texture.source === InternalTextureSource.MultiRenderTarget;
    totals[target ? 'targetBytes' : 'textureBytes'] +=
      pixels * count * bytes * (texture.isCube ? 6 : 1);
  }
  return totals;
}

export function resourceInventory(scene: Scene) {
  const engine = scene.getEngine();
  const active = scene.getActiveMeshes();
  let triangles = 0;
  let skipped = 0;
  for (let i = 0; i < active.length; i++) {
    const mesh = active.data[i];
    for (const part of mesh.subMeshes) {
      if (mesh.subMeshes.length > 1 && !part.isInFrustum(scene.frustumPlanes)) continue;
      const source = part.getRenderingMesh();
      if (
        source.isUnIndexed ||
        !part.indexCount ||
        part.getMaterial()?.fillMode !== Constants.MATERIAL_TriangleFillMode
      ) {
        skipped++;
        continue;
      }
      // Regular instances have their own active entry. Thin instances share one bounding box.
      triangles +=
        Math.floor(part.indexCount / 3) * (source.hasThinInstances ? source.thinInstanceCount : 1);
    }
  }
  return {
    width: engine.getRenderWidth(true),
    height: engine.getRenderHeight(true),
    triangles,
    skipped,
    ...textureInventory(engine.getLoadedTexturesCache()),
  };
}

export function inventoryLines(snapshot: ReturnType<typeof resourceInventory>) {
  const mib = (bytes: number) => (bytes / 1048576).toFixed(2);
  return [
    `  rendu       ${snapshot.width} × ${snapshot.height} · ≈ ${snapshot.triangles} triangles indexés actifs (vue principale, ${snapshot.skipped} sous-maillages exclus)`,
    `  mémoire     ≈ ${mib(snapshot.textureBytes)} Mio de textures + ${mib(snapshot.targetBytes)} Mio de cibles · ${snapshot.unknown} sur ${snapshot.allocations} allocations non estimées (hors MSAA et surcoût pilote)`,
  ];
}
