import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import { MirrorTexture } from '@babylonjs/core/Materials/Textures/mirrorTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import { Matrix, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Ray } from '@babylonjs/core/Culling/ray';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { Layer } from '@babylonjs/core/Layers/layer';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import type { Scene } from '@babylonjs/core/scene';

/** Past this distance a mirror keeps the approximate reflection of its material. */
const RANGE = 7;
/** The glass floats this far in front of its piece, so the two never flicker. */
const LIFT = 0.002;
/** The piece's chamfered edge, left around the glass. */
const BEVEL = 0.004;
const RESOLUTION = 0.75;
const LINKED_AT_ONCE = 6;

/** A mirror's glass as the eye sees it, in world space. */
export interface MirrorFace {
  centre: Vector3;
  /** Unit vector from the glass towards the eye's side. */
  normal: Vector3;
  right: Vector3;
  width: number;
  height: number;
}

/** The larger upright face of a mirror piece turned to the eye; none for a flat or an edge-on one. */
export function mirrorFace(piece: AbstractMesh, eye: Vector3): MirrorFace | undefined {
  const { minimum, maximum } = piece.getBoundingInfo().boundingBox;
  const size = maximum.subtract(minimum);
  const thin = size.x < size.z ? 'x' : 'z';
  if (size.y <= size[thin]) return undefined;
  const world = piece.computeWorldMatrix();
  const local = Vector3.TransformCoordinates(eye, Matrix.Invert(world));
  const middle = Vector3.Center(minimum, maximum);
  const side = Math.sign(local[thin] - middle[thin]);
  if (Math.abs(local[thin] - middle[thin]) < size[thin] / 2 + 0.02) return undefined;
  const direction = thin === 'x' ? new Vector3(side, 0, 0) : new Vector3(0, 0, side);
  const normal = Vector3.TransformNormal(direction, world).normalize();
  const face = middle.add(direction.scale(size[thin] / 2 + LIFT));
  return {
    centre: Vector3.TransformCoordinates(face, world),
    normal,
    right: Vector3.Cross(Vector3.Up(), normal).normalize(),
    width: (thin === 'x' ? size.z : size.x) - 2 * BEVEL,
    height: size.y - 2 * BEVEL,
  };
}

const corners = ({ centre, right, width, height }: MirrorFace, share = 1) =>
  [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([x, y]) =>
    centre
      .add(right.scale((x * share * width) / 2))
      .addInPlaceFromFloats(0, (y * share * height) / 2, 0),
  );

type ScreenWindow = [left: number, bottom: number, right: number, top: number];

/** Where the glass stands on screen, from 0 to 1: a mirror shows its reflection at the same place. */
export function screenWindow(face: MirrorFace, transform: Matrix): ScreenWindow {
  const points = corners(face).map((point) => {
    const { x, y, z, w } = Vector4.TransformCoordinates(point, transform);
    return w > 0 && z > -w ? [x / w, y / w] : undefined;
  });
  // A corner behind the eye has no place on screen: the glass may then cover all of it.
  if (points.some((point) => !point)) return [0, 0, 1, 1];
  const span = (axis: 0 | 1) => {
    const values = points.map((point) => (point![axis] + 1) / 2);
    const margin = 0.005;
    return [
      Math.min(1, Math.max(0, Math.min(...values) - margin)),
      Math.min(1, Math.max(0, Math.max(...values) + margin)),
    ];
  };
  const [left, right] = span(0);
  const [bottom, top] = span(1);
  return [left, bottom, right, top];
}

/**
 * The room the glass can show: the planes from the eye's image behind the mirror through the
 * glass's four edges, and the glass itself. Six planes, as Babylon's frustum tests expect.
 */
export function reflectedVolume(face: MirrorFace, eye: Vector3): Plane[] {
  const depth = Vector3.Dot(eye.subtract(face.centre), face.normal);
  const image = eye.subtract(face.normal.scale(2 * depth));
  const glass = Plane.FromPositionAndNormal(face.centre, face.normal);
  const points = corners(face);
  const sides = points.map((point, i) => {
    const plane = Plane.FromPoints(image, point, points[(i + 1) % 4]);
    if (plane.dotCoordinate(face.centre) < 0) {
      plane.normal.scaleInPlace(-1);
      plane.d = -plane.d;
    }
    return plane;
  });
  return [...sides, glass, glass];
}

/**
 * Moves the near plane of `projection` onto `plane` (view space, positive on the kept side).
 * It replaces a clip plane, which would compile every material of the house a second time.
 */
export function obliqueProjection(projection: Matrix, plane: Plane, halfZ: boolean): Matrix {
  const { x, y, z } = plane.normal;
  const corner = Vector3.TransformCoordinates(
    new Vector3(Math.sign(x), Math.sign(y), 1),
    Matrix.Invert(projection),
  );
  const reach = x * corner.x + y * corner.y + z * corner.z + plane.d;
  const m = projection.toArray().slice();
  const w = [m[3], m[7], m[11], m[15]];
  const farW = corner.x * w[0] + corner.y * w[1] + corner.z * w[2] + w[3];
  const scale = ((halfZ ? 1 : 2) * farW) / reach;
  [x, y, z, plane.d].forEach((value, i) => {
    m[i * 4 + 2] = value * scale - (halfZ ? 0 : w[i]);
  });
  return Matrix.FromArray(m);
}

/**
 * The visit's real reflections. The nearest mirror in sight gets one, drawn again each image:
 * a single glass and a single texture serve them all, and nothing is drawn without a mirror.
 */
export class MirrorReflection {
  private mirrors: AbstractMesh[] = [];
  private stale = true;
  private glass?: Mesh;
  private texture?: MirrorTexture;
  private volume: Plane[] = [];
  private window: ScreenWindow = [0, 0, 1, 1];
  private face?: MirrorFace;
  private shown?: AbstractMesh;

  constructor(
    private readonly scene: Scene,
    private readonly sky?: Layer,
  ) {
    const changed = () => (this.stale = true);
    scene.onNewMeshAddedObservable.add(changed);
    scene.onMeshRemovedObservable.add(changed);
    // The visit's step moves the camera inside the image, after `step`.
    scene.onBeforeRenderTargetsRenderObservable.add(() => {
      if (this.glass?.isEnabled() && scene.activeCamera) this.aim(scene.activeCamera);
    });
  }

  /** Before each image: `eye` is the visit's camera, or nothing where no mirror reflects. */
  step(eye?: Camera): void {
    const found = eye && this.nearest(eye);
    if (!found) {
      this.glass?.setEnabled(false);
      this.shown = undefined;
      return;
    }
    const { glass, texture } = this.create();
    const { face, piece } = found;
    glass.position.copyFrom(face.centre);
    glass.rotation.y = Math.atan2(-face.normal.x, -face.normal.z);
    glass.scaling.set(face.width, face.height, 1);
    glass.computeWorldMatrix(true);
    // Babylon mirrors about a plane whose normal points away from the eye's side.
    texture.mirrorPlane = Plane.FromPositionAndNormal(face.centre, face.normal.negate());
    this.face = face;
    this.aim(eye);
    // The material's own reflection stays until every shader of the reflected room is linked.
    if (this.shown !== piece && !texture.isReadyForRendering()) {
      glass.setEnabled(false);
      return;
    }
    this.shown = piece;
    glass.setEnabled(true);
  }

  /** What to draw and where, for the eye's exact place. */
  private aim(eye: Camera): void {
    if (!this.face) return;
    this.volume = reflectedVolume(this.face, eye.globalPosition);
    this.window = screenWindow(this.face, eye.getTransformationMatrix());
  }

  private nearest(eye: Camera): { face: MirrorFace; piece: AbstractMesh } | undefined {
    if (this.stale) {
      this.mirrors = this.scene.meshes.filter((mesh) => mesh.metadata?.mirror);
      this.stale = false;
    }
    if (!this.mirrors.length) return undefined;
    const from = eye.globalPosition;
    return this.mirrors
      .filter((piece) => piece.isEnabled() && eye.isInFrustum(piece))
      .map((piece) => ({ piece, face: mirrorFace(piece, from) }))
      .filter((found): found is { piece: AbstractMesh; face: MirrorFace } => !!found.face)
      .map((found) => ({ ...found, distance: Vector3.Distance(from, found.face.centre) }))
      .filter(({ distance }) => distance <= RANGE)
      .sort((a, b) => a.distance - b.distance)
      .find(({ face }) => this.inSight(face, from));
  }

  /** Walls and closed doors hide a mirror, glazing never; furniture too seldom does to be worth it. */
  private inSight(face: MirrorFace, eye: Vector3): boolean {
    return [face.centre, ...corners(face, 0.9)].some((point) => {
      const way = point.subtract(eye);
      const length = way.length();
      const ray = new Ray(eye, way.scale(1 / length), length - 0.03);
      const blocks = (mesh: AbstractMesh) =>
        mesh.isPickable &&
        mesh.isEnabled() &&
        mesh.isVisible &&
        mesh.metadata?.kind !== 'furniture' &&
        !mesh.material?.needAlphaBlending();
      return !this.scene.pickWithRay(ray, blocks, true)?.hit;
    });
  }

  private create(): { glass: Mesh; texture: MirrorTexture } {
    if (this.glass && this.texture) return { glass: this.glass, texture: this.texture };
    const { scene } = this;
    const texture = new MirrorTexture('mirror', { ratio: RESOLUTION }, scene, false);
    texture.noPrePassRenderer = true;
    // Not `renderListPredicate`: refilling the watched `renderList` re-prepares every material.
    let list: AbstractMesh[] = [];
    texture.getCustomRenderList = () =>
      (list = scene.meshes.filter(
        (mesh) =>
          mesh !== this.glass &&
          mesh.isEnabled() &&
          mesh.isVisible &&
          mesh.layerMask !== 0 &&
          mesh.metadata?.kind !== 'furniture-overlay' &&
          mesh.isInFrustum(this.volume),
      ));
    // Babylon stops at the first mesh that is not ready; a few at a time spares seconds of wait.
    texture.customIsReadyFunction = (mesh) => {
      if (mesh.isReady(true)) return true;
      let linking = 1;
      for (let i = list.indexOf(mesh) + 1; i < list.length && linking < LINKED_AT_ONCE; i++)
        if (!list[i].isReady(true)) linking++;
      return false;
    };
    // After Babylon's own observer, which has just set the mirrored view and its clip plane.
    texture.onBeforeRenderObservable.add(() => {
      scene.clipPlane = null;
      const view = scene.getViewMatrix();
      const plane = texture.mirrorPlane.transform(view);
      plane.normal.scaleInPlace(-1);
      plane.d = -plane.d;
      const halfZ = scene.getEngine().isNDCHalfZRange;
      scene.setTransformMatrix(view, obliqueProjection(scene.getProjectionMatrix(), plane, halfZ));
      const { width, height } = texture.getSize();
      const [x0, y0, x1, y1] = this.window;
      const [left, bottom] = [Math.floor(x0 * width), Math.floor(y0 * height)];
      scene
        .getEngine()
        .enableScissor(left, bottom, Math.ceil(x1 * width) - left, Math.ceil(y1 * height) - bottom);
    });
    texture.onAfterRenderObservable.add(() => scene.getEngine().disableScissor());
    this.sky?.renderTargetTextures.push(texture);

    const material = new StandardMaterial('mirror-glass', scene);
    material.disableLighting = true;
    material.diffuseColor = Color3.Black();
    material.specularColor = Color3.Black();
    material.reflectionTexture = texture;
    texture.level = 0.93;
    // The reflected image is already exposed and tone-mapped.
    material.imageProcessingConfiguration = new ImageProcessingConfiguration();
    material.imageProcessingConfiguration.isEnabled = false;
    const glass = CreatePlane('mirror-glass', { size: 1 }, scene);
    glass.material = material;
    glass.isPickable = false;
    glass.metadata = { kind: 'mirror-glass' };
    this.glass = glass;
    this.texture = texture;
    return { glass, texture };
  }
}
