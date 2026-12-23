import type { PickingInfo } from '@babylonjs/core/Collisions/pickingInfo';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { WallPlateParams } from '../furniture/model';
import { postAt } from '../furniture/categories/wall-plate/controls';
import { isControlPost, type ControlPost } from '../furniture/categories/wall-plate/model';

/** What a wall plate's meshes carry in `metadata.plate`. */
export interface PlateMetadata extends WallPlateParams {
  width: number;
}
export interface AimedPost {
  post: ControlPost;
  targets: readonly string[];
}

/** The switch or shutter control under the hit; none on a socket or anything else. */
export function aimedPost(hit: PickingInfo | null | undefined): AimedPost | undefined {
  const plate = hit?.pickedMesh?.metadata?.plate as PlateMetadata | undefined;
  if (!plate || !hit!.pickedPoint) return undefined;
  let root = hit!.pickedMesh!.parent ?? hit!.pickedMesh!;
  while (root.parent) root = root.parent;
  const local = Vector3.TransformCoordinates(
    hit!.pickedPoint,
    Matrix.Invert(root.getWorldMatrix()),
  );
  const index = postAt(plate.posts, plate.width, local.x);
  const post = plate.posts[index];
  return isControlPost(post) ? { post, targets: plate.targets?.[index] ?? [] } : undefined;
}
