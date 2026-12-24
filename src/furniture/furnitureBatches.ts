import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';

const DRAWN_LAYERS = 0x0fffffff;

/**
 * Leaves a piece out of the image: it still answers the pointer and casts its shadow. At
 * `visibility` 0 Babylon would drop it from the shadow map too.
 */
export function setDrawn(mesh: Mesh, drawn: boolean): void {
  mesh.layerMask = drawn ? DRAWN_LAYERS : 0;
}

/**
 * Draws still pieces together, one mesh per material and world-space geometry. The pieces stay
 * in the scene undrawn: they answer the pointer and cast the shadows.
 */
export class FurnitureBatches {
  /** Whether the last pieces given are still drawn together. */
  drawn = false;
  private batches: Mesh[] = [];
  private batched: Mesh[] = [];
  private waiting: { batch: Mesh; group: Mesh[] }[] = [];

  /** `pieces` and their contact `shadows` must stand still until `clear`. */
  draw(pieces: Iterable<Mesh>, shadows: Mesh[]): void {
    this.clear();
    this.drawn = true;
    const groups = new Map<string, Mesh[]>();
    for (const mesh of pieces) {
      const { material } = mesh;
      // See-through faces are sorted by distance, a flap moves on its own.
      if (!material || material.needAlphaBlending() || mesh.metadata?.toggle) continue;
      const shaded = mesh.isVerticesDataPresent(VertexBuffer.ColorKind);
      const key = `${material.uniqueId}:${shaded}`;
      const group = groups.get(key);
      if (group) group.push(mesh);
      else groups.set(key, [mesh]);
    }
    for (const group of groups.values()) if (group.length > 1) this.join(group);
    // On the floor, so under everything else that is see-through.
    if (shadows.length > 1) this.join(shadows).alphaIndex = 0;
  }

  private join(group: Mesh[]): Mesh {
    const batch = Mesh.MergeMeshes(group, false, true)!;
    batch.name = 'furniture-batch';
    batch.metadata = { kind: 'furniture-batch' };
    batch.isPickable = false;
    batch.checkCollisions = false;
    batch.receiveShadows = group[0].receiveShadows;
    batch.useVertexColors = group[0].useVertexColors;
    batch.freezeWorldMatrix();
    batch.setEnabled(false);
    this.batches.push(batch);
    this.waiting.push({ batch, group });
    return batch;
  }

  /** Before each image: a batch takes over once its shaders are linked, so no piece blinks. */
  settle(): void {
    this.waiting = this.waiting.filter(({ batch, group }) => {
      if (!batch.isReady(true)) return true;
      batch.setEnabled(true);
      for (const mesh of group) setDrawn(mesh, false);
      this.batched.push(...group);
      return false;
    });
  }

  /** Every piece draws itself again. */
  clear(): void {
    for (const batch of this.batches) batch.dispose();
    for (const mesh of this.batched) if (!mesh.isDisposed()) setDrawn(mesh, true);
    this.drawn = false;
    this.batches = [];
    this.batched = [];
    this.waiting = [];
  }
}
