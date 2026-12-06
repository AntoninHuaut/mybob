import { refreshFixtureLights } from '../scene/fixtureLights';
import type { Scene } from '@babylonjs/core/scene';
import { CreateLines } from '@babylonjs/core/Meshes/Builders/linesBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import earcut from 'earcut';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { furnitureMapData, surfaceMapData, type SurfaceMapData } from '../scene/surfaceTextures';
import { contactMaterial, contactShadow } from './contactShadow';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { beveledBox } from '../scene/beveledBox';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import { Camera } from '@babylonjs/core/Cameras/camera';
import { PointerEventTypes, type PointerInfo } from '@babylonjs/core/Events/pointerEvents';
import type { Observer } from '@babylonjs/core/Misc/observable';
import { floorElevationAt, pointInPolygon } from '../model/geometry';
import type { Level, Point2, Room } from '../model/types';
import {
  dressingBounds,
  dressingPlacements,
  footprintParts,
  televisionDimensions,
  type FurnitureItem,
  type FurnitureSurface,
} from './model';
import { furnitureDistances, type SnapGuide, type SnapResult } from './checks';
import { circulationBands, CIRCULATION_TIGHT } from './circulation';
import { constrainGroupDrag, groupMembers } from './groups';
import { showerPanelRects } from './showerPanels';
import { dropFurnitureInRoom } from './roomMove';
import { layoutLabels, type LabelRect } from '../ui/labelLayout';
import type { FurnitureViewState } from './viewState';

const revisions = new WeakMap<Scene, number>();
const overlayRevisions = new WeakMap<Scene, number>();
export const furnitureRevision = (scene: Scene): number => revisions.get(scene) ?? 0;
export const furnitureObstaclesRevision = (scene: Scene): number =>
  furnitureRevision(scene) + (overlayRevisions.get(scene) ?? 0);
const overlaysChanged = (scene: Scene) =>
  overlayRevisions.set(scene, (overlayRevisions.get(scene) ?? 0) + 1);
const changed = (scene: Scene) => revisions.set(scene, furnitureRevision(scene) + 1);

interface OverlayLine {
  name: string;
  points: Vector3[];
  color: Color3;
  label?: string;
}

export interface FurnitureOverlays {
  distances: boolean;
  clearances: boolean;
  openings: boolean;
}
interface Visual {
  root: TransformNode;
  signature: string;
  contact?: Mesh;
  finishes: Map<Mesh, PBRMaterial>;
  materials: PBRMaterial[];
}
interface Drag {
  id: string;
  offset: Point2;
  start: Point2;
  moved: boolean;
  active: boolean;
  floor: number;
  guide?: SnapGuide;
  /** The pointer is over a room the sweep cannot reach: where the release would land. */
  drop?: { room: Room; target: Point2; items?: FurnitureItem[] };
}

/** How far the pointer moves before a pending drop searches its landing again. */
const DROP_RESEARCH = 0.05;

/** Metres throughout. Furniture front is local +Z; yaw follows Babylon rotation.y. */
export class FurnitureLayer {
  onSelect?: (id: string | undefined) => void;
  onEdit?: (id: string) => void;
  onChange?: (items: FurnitureItem[], final: boolean) => void;
  onDragState?: (dragging: boolean) => void;
  onDragBlocked?: (reason: string) => void;
  /** The pointer entered another room where the piece can land on release. */
  onDropPreview?: (room: Room) => void;
  /** A drag released over another room landed the piece there. */
  onDroppedInRoom?: (room: Room) => void;
  snapPlacement?: (item: FurnitureItem, items: FurnitureItem[]) => SnapResult;
  private items: FurnitureItem[] = [];
  private visuals = new Map<string, Visual>();
  private planMaterials = new Map<PBRMaterial, StandardMaterial>();
  private contactMaterial?: StandardMaterial;
  private contactOwners = 0;
  private materialCache = new Map<string, { material: PBRMaterial; owners: number }>();
  /** One upload per map, shared by every material that uses it; freed with the layer. */
  private textures = new Map<string, RawTexture>();
  private ghosts = new Map<string, Visual>();
  private selected?: string;
  private mode: 'overview' | 'plan' | 'walk' = 'overview';
  private interactive = true;
  private overlays: FurnitureOverlays = { distances: false, clearances: false, openings: false };
  private overlayRoot?: TransformNode;
  private circulation = false;
  private circulationRoot?: TransformNode;
  private circulationMaterials: StandardMaterial[] = [];
  /** Label materials by text and colour, reused by the next redraw that shows them again. */
  private labelMaterials = new Map<string, StandardMaterial>();
  private overlaySignature?: string;
  private observer: Observer<PointerInfo>;
  private labelSignature = '';
  private labelRoot?: TransformNode;
  private labelObserver: Observer<Scene>;
  private drag?: Drag;
  private dragBlockReported = false;
  private disposed = false;
  private readonly release = () => this.finishDrag();
  private readonly cancel = () => this.finishDrag(false);

  constructor(
    private scene: Scene,
    private level: Level,
  ) {
    this.observer = scene.onPointerObservable.add((event) => this.pointer(event));
    this.labelObserver = scene.onBeforeRenderObservable.add(() => this.scalePlanLabels());
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerup', this.release);
      window.addEventListener('pointercancel', this.cancel);
      window.addEventListener('blur', this.cancel);
    }
  }

  setItems(items: FurnitureItem[]): void {
    changed(this.scene);
    this.items = structuredClone(items);
    const ids = new Set(items.map((item) => item.id));
    for (const [id, visual] of this.visuals) {
      if (!ids.has(id)) {
        this.destroyVisual(visual);
        this.visuals.delete(id);
      }
    }
    for (const item of this.items) {
      const signature = JSON.stringify([
        item.kind,
        item.width,
        item.depth,
        item.height,
        item.color,
        item.surface,
        item.sofa,
        item.dressing,
        item.kitchen,
        item.showerTray,
        item.showerPanels,
        item.showerPanelSpans,
        item.tvDiagonalInches,
      ]);
      let visual = this.visuals.get(item.id);
      if (visual?.signature !== signature) {
        if (visual) this.destroyVisual(visual);
        visual = this.build(item, signature);
        this.visuals.set(item.id, visual);
      }
      this.applyViewMaterials(visual);
      if (visual.contact) visual.contact.position.y = 0.002 - (item.elevation ?? 0);
      this.pose(visual, item);
    }
    if (
      this.drag &&
      (!ids.has(this.drag.id) || groupMembers(this.items, this.drag.id).some((item) => item.locked))
    )
      this.finishDrag(false);
    if (this.selected && !ids.has(this.selected)) this.selected = undefined;
    this.drawOverlays();
    this.drawCirculation();
    refreshFixtureLights(this.scene);
  }

  select(id: string | undefined): void {
    this.selected = this.items.some((item) => item.id === id) ? id : undefined;
    this.drawOverlays();
  }

  setView({ mode, interactive }: FurnitureViewState): void {
    this.finishDrag(false);
    this.mode = mode;
    this.interactive = interactive && mode !== 'walk';
    for (const visual of this.visuals.values()) {
      visual.contact?.setEnabled(mode !== 'plan');
      this.applyViewMaterials(visual);
    }
    if (mode !== 'plan' && this.scene.activeCamera?.mode !== Camera.ORTHOGRAPHIC_CAMERA) {
      for (const material of this.planMaterials.values()) material.dispose();
      this.planMaterials.clear();
    }
    this.drawOverlays();
    this.drawCirculation();
  }

  setOverlays(overlays: FurnitureOverlays): void {
    this.overlays = { ...overlays };
    this.drawOverlays();
  }

  setCirculation(enabled: boolean): void {
    this.circulation = enabled;
    this.drawCirculation();
  }

  /** Passage strips are informative only; they never block a placement. */
  private drawCirculation(): void {
    this.circulationRoot?.dispose();
    this.circulationRoot = undefined;
    for (const material of this.circulationMaterials) material.dispose(false, true);
    this.circulationMaterials = [];
    if (!this.circulation || !this.interactive) return;
    this.circulationRoot = new TransformNode('furniture:circulation', this.scene);
    for (const band of circulationBands(this.items, this.level)) {
      const item = this.items.find((candidate) => candidate.id === band.itemId);
      if (!item) continue;
      const y = floorElevationAt(this.level, item.position) + 0.03;
      const tight = band.distance < CIRCULATION_TIGHT;
      const color = tight ? new Color3(0.8, 0.24, 0.18) : new Color3(0.91, 0.56, 0.15);
      const strip = CreatePlane(
        'furniture:circulation-strip',
        {
          width: Math.max(0.04, band.rect.maxX - band.rect.minX),
          height: Math.max(0.04, band.rect.maxZ - band.rect.minZ),
        },
        this.scene,
      );
      strip.parent = this.circulationRoot;
      strip.rotation.x = Math.PI / 2;
      strip.position.set(
        (band.rect.minX + band.rect.maxX) / 2,
        y,
        (band.rect.minZ + band.rect.maxZ) / 2,
      );
      strip.isPickable = false;
      const material = new StandardMaterial('furniture:circulation-strip', this.scene);
      material.emissiveColor = color;
      material.diffuseColor = color;
      material.alpha = 0.28;
      material.disableLighting = true;
      this.circulationMaterials.push(material);
      strip.material = material;
      if (typeof document === 'undefined') continue;
      const texture = new DynamicTexture(
        'furniture:circulation-label',
        { width: 256, height: 64 },
        this.scene,
        false,
      );
      texture.hasAlpha = true;
      texture.drawText(
        `${Math.round(band.distance * 100)} cm`,
        null,
        44,
        'bold 32px sans-serif',
        '#ffffff',
        tight ? '#8a2a20' : '#7a5510',
        true,
      );
      const labelMaterial = new StandardMaterial('furniture:circulation-label', this.scene);
      labelMaterial.diffuseTexture = texture;
      labelMaterial.emissiveColor = Color3.White();
      labelMaterial.disableLighting = true;
      labelMaterial.backFaceCulling = false;
      this.circulationMaterials.push(labelMaterial);
      const label = CreatePlane(
        'furniture:circulation-label',
        { width: 0.72, height: 0.18 },
        this.scene,
      );
      label.parent = this.circulationRoot;
      label.position.set(
        (band.rect.minX + band.rect.maxX) / 2,
        y + 0.1,
        (band.rect.minZ + band.rect.maxZ) / 2,
      );
      label.material = labelMaterial;
      label.billboardMode = Mesh.BILLBOARDMODE_ALL;
      label.isPickable = false;
      label.metadata = { kind: 'furniture-overlay', measurementKind: 'gap', priority: 170 };
    }
  }

  /** Pixel obstacles for room labels in Plan: selected footprint and distance tags. */
  getLabelObstacles(
    project: (point: Point2, height?: number) => { x: number; y: number },
  ): LabelRect[] {
    const result: LabelRect[] = [];
    const selected = this.items.find((item) => item.id === this.selected);
    if (selected) {
      const points = footprintParts(selected)
        .flat()
        .map((p) => project(p));
      const minX = Math.min(...points.map((p) => p.x)),
        minY = Math.min(...points.map((p) => p.y));
      result.push({
        x: minX - 6,
        y: minY - 6,
        width: Math.max(...points.map((p) => p.x)) - minX + 12,
        height: Math.max(...points.map((p) => p.y)) - minY + 12,
      });
    }
    for (const mesh of this.overlayRoot?.getChildMeshes() ?? []) {
      if (mesh.name !== 'furniture:dimension-label' || !mesh.isVisible) continue;
      const p = mesh.getAbsolutePosition();
      const screen = project([p.x, p.z], p.y - this.level.elevation);
      result.push({ x: screen.x - 48, y: screen.y - 12, width: 96, height: 24 });
    }
    return result;
  }

  private scalePlanLabels(): void {
    if (this.mode !== 'plan') return;
    const camera = this.scene.activeCamera;
    if (!camera || !this.overlayRoot) return;
    const engine = this.scene.getEngine();
    const renderWidth = engine.getRenderWidth(),
      renderHeight = engine.getRenderHeight();
    const width = engine.getRenderingCanvas()?.clientWidth || renderWidth;
    const height = engine.getRenderingCanvas()?.clientHeight || renderHeight;
    if (width <= 0 || height <= 0) return;
    const signature = [
      width,
      height,
      camera.orthoTop,
      camera.orthoBottom,
      ...camera.getViewMatrix().m,
    ].join(',');
    if (signature === this.labelSignature && this.labelRoot === this.overlayRoot) return;
    overlaysChanged(this.scene);
    this.labelSignature = signature;
    this.labelRoot = this.overlayRoot;
    const span = Math.abs((camera.orthoTop ?? 1) - (camera.orthoBottom ?? -1));
    const meshes = this.overlayRoot
      .getChildMeshes()
      .filter((mesh) => mesh.name === 'furniture:dimension-label');
    const parentMatrix = this.overlayRoot.computeWorldMatrix(true);
    const inverseParent = Matrix.Invert(parentMatrix);
    const viewport = camera.viewport.toGlobal(renderWidth, renderHeight);
    const transform = camera.getViewMatrix().multiply(camera.getProjectionMatrix());
    const anchors = meshes.map((mesh) => {
      const anchor = Vector3.TransformCoordinates(
        Vector3.FromArray(mesh.metadata.anchor),
        parentMatrix,
      );
      return Vector3.Project(anchor, Matrix.IdentityReadOnly, transform, viewport);
    });
    const placements = layoutLabels(
      meshes.map((mesh, index) => ({
        id: String(index),
        x: (anchors[index].x * width) / renderWidth,
        y: (anchors[index].y * height) / renderHeight,
        width: 96,
        height: 24,
        priority: mesh.metadata.priority,
      })),
      [],
      { width, height },
    );
    for (const [index, mesh] of meshes.entries()) {
      const placement = placements[index],
        anchor = anchors[index];
      mesh.scaling.setAll((24 * span) / (height * 0.18));
      mesh.isVisible = placement.visible && anchor.z > 0 && anchor.z < 1;
      if (!mesh.isVisible) continue;
      const world = Vector3.Unproject(
        new Vector3(
          (placement.x * renderWidth) / width,
          (placement.y * renderHeight) / height,
          anchor.z,
        ),
        renderWidth,
        renderHeight,
        Matrix.IdentityReadOnly,
        camera.getViewMatrix(),
        camera.getProjectionMatrix(),
      );
      mesh.position.copyFrom(Vector3.TransformCoordinates(world, inverseParent));
      mesh.computeWorldMatrix(true);
    }
  }

  private build(item: FurnitureItem, signature: string): Visual {
    const root = new TransformNode(`furniture:${item.id}`, this.scene);
    root.metadata = { kind: 'furniture', id: item.id };
    const materials: PBRMaterial[] = [];
    const material = (name: string, color: Color3, surface?: FurnitureSurface) => {
      const key = JSON.stringify([name, color.r, color.g, color.b, surface ?? null]);
      const cached = this.materialCache.get(key);
      if (cached) {
        if (materials.includes(cached.material)) return cached.material;
        cached.owners++;
        materials.push(cached.material);
        return cached.material;
      }
      const mat = new PBRMaterial(`furniture:${item.id}:${name}`, this.scene);
      mat.albedoColor = color;
      const shared = (key: string, create: () => RawTexture) => {
        let texture = this.textures.get(key);
        if (!texture) this.textures.set(key, (texture = create()));
        return texture;
      };
      if (name === 'fabric' || name === 'feet') {
        mat.bumpTexture = shared(name, () => {
          const maps = surfaceMapData();
          const map = name === 'fabric' ? maps.plasterNormal : maps.woodNormal;
          const texture = RawTexture.CreateRGBATexture(
            map.data,
            map.size,
            map.size,
            this.scene,
            true,
          );
          texture.uScale = texture.vScale = name === 'fabric' ? 12 : 1;
          return texture;
        });
      }
      // Trilinear and anisotropic, like the house surfaces: seen at a grazing angle the grain
      // would otherwise blur away in the distance while aliasing into stripes up close.
      const upload = (key: string, map: SurfaceMapData, level = 1) =>
        shared(key, () => {
          const texture = RawTexture.CreateRGBATexture(
            map.data,
            map.size,
            map.size,
            this.scene,
            true,
            false,
            Texture.TRILINEAR_SAMPLINGMODE,
          );
          texture.anisotropicFilteringLevel = 8;
          texture.level = level;
          return texture;
        });
      if (surface === 'wood' || surface === 'stone') {
        const maps = furnitureMapData();
        mat.albedoTexture = upload(
          `${surface}:albedo`,
          surface === 'wood' ? maps.woodAlbedo : maps.stoneAlbedo,
        );
        mat.bumpTexture = upload(
          `${surface}:normal`,
          surface === 'wood' ? maps.woodNormal : maps.stoneNormal,
          surface === 'wood' ? 0.35 : 0.3,
        );
      }
      mat.metallic = name === 'handles' ? 0.9 : 0;
      mat.roughness =
        (
          { finish: 0.6, fabric: 0.95, feet: 0.55, linen: 0.9, handles: 0.35 } as Record<
            string,
            number
          >
        )[name] ?? 0.35;
      if (surface) mat.roughness = { wood: 0.72, stone: 0.78, gloss: 0.12 }[surface];
      if (surface === 'gloss') mat.clearCoat.isEnabled = true;
      materials.push(mat);
      this.materialCache.set(key, { material: mat, owners: 1 });
      return mat;
    };
    const baseColor = Color3.FromHexString(
      /^#[\da-f]{6}$/i.test(item.color) ? item.color : '#c4b39f',
    );
    const roles = {
      get main() {
        return material('finish', baseColor, item.surface);
      },
      get soft() {
        return material('fabric', baseColor.scale(1.13));
      },
      get wood() {
        return material('feet', new Color3(0.37, 0.28, 0.21));
      },
      get pale() {
        return material('linen', new Color3(0.91, 0.9, 0.85));
      },
      get metal() {
        return material('handles', new Color3(0.25, 0.27, 0.28));
      },
    };
    const w = item.width,
      d = item.depth,
      h = item.height;
    let part = 0;
    const box = (
      width: number,
      height: number,
      depth: number,
      x: number,
      y: number,
      z: number,
      mat = roles.main,
      parent: TransformNode = root,
    ) => {
      const mesh = beveledBox(
        `furniture:${item.id}:part:${part++}`,
        Math.max(0.005, width),
        Math.max(0.005, height),
        Math.max(0.005, depth),
        Math.min(0.004, width / 5, height / 5, depth / 5),
        this.scene,
      );
      mesh.parent = parent;
      mesh.position.set(x, y, z);
      mesh.material = mat;
      mesh.checkCollisions = true;
      mesh.receiveShadows = true;
      mesh.metadata = { kind: 'furniture', id: item.id };
      return mesh;
    };
    const legs = (top: number, thickness = Math.min(w, d) * 0.08) => {
      for (const x of [-1, 1])
        for (const z of [-1, 1])
          box(
            thickness,
            top,
            thickness,
            x * (w / 2 - thickness),
            top / 2,
            z * (d / 2 - thickness),
            roles.wood,
          );
    };
    if (item.kind === 'sofa' && item.sofa) {
      const { side, seatDepth, returnWidth, shape } = item.sofa;
      const sideSign = side === 'left' ? -1 : 1;
      const rowZ = -d / 2 + seatDepth / 2;
      const returnDepth = d - seatDepth;
      const returnX = sideSign * (w / 2 - returnWidth / 2);
      const returnZ = seatDepth / 2;
      const regionalLegs = (width: number, depth: number, x: number, z: number) => {
        const t = Math.min(width, depth, h) * 0.08;
        for (const sx of [-1, 1])
          for (const sz of [-1, 1])
            box(
              t,
              h * 0.12,
              t,
              x + sx * (width / 2 - t),
              h * 0.06,
              z + sz * (depth / 2 - t),
              roles.wood,
            );
      };
      regionalLegs(w, seatDepth, 0, rowZ);
      regionalLegs(returnWidth, returnDepth, returnX, returnZ);
      const join = -d / 2 + seatDepth;
      const outline = (inset: number): Point2[] =>
        [
          [-w / 2 + inset, -d / 2 + inset],
          [w / 2 - inset, -d / 2 + inset],
          [w / 2 - inset, join - inset],
          [-w / 2 + returnWidth - inset, join - inset],
          [-w / 2 + returnWidth - inset, d / 2 - inset],
          [-w / 2 + inset, d / 2 - inset],
        ].map(([x, z]) => [side === 'left' ? x : -x, z] as Point2);
      // One closed prism per upholstery layer: no internal seam or empty slit at the elbow.
      const upholstery = (
        name: string,
        polygon: Point2[],
        bottom: number,
        thickness: number,
        mat: PBRMaterial,
      ) => {
        const positions: number[] = [],
          indices: number[] = [],
          count = polygon.length;
        for (const y of [bottom, bottom + thickness])
          for (const [x, z] of polygon) positions.push(x, y, z);
        const caps = earcut(polygon.flat());
        const capNormals: number[] = [];
        VertexData.ComputeNormals(
          polygon.flatMap(([x, z]) => [x, 0, z]),
          caps,
          capNormals,
        );
        if (capNormals[1] < 0)
          for (let i = 0; i < caps.length; i += 3)
            [caps[i + 1], caps[i + 2]] = [caps[i + 2], caps[i + 1]];
        for (let i = 0; i < caps.length; i += 3) {
          indices.push(caps[i] + count, caps[i + 1] + count, caps[i + 2] + count);
          indices.push(caps[i], caps[i + 2], caps[i + 1]);
        }
        const signedArea = polygon.reduce((area, p, i) => {
          const q = polygon[(i + 1) % count];
          return area + p[0] * q[1] - q[0] * p[1];
        }, 0);
        for (let i = 0; i < count; i++) {
          const a = polygon[i],
            b = polygon[(i + 1) % count],
            start = positions.length / 3;
          positions.push(
            a[0],
            bottom,
            a[1],
            b[0],
            bottom,
            b[1],
            b[0],
            bottom + thickness,
            b[1],
            a[0],
            bottom + thickness,
            a[1],
          );
          const faces = signedArea > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
          indices.push(...faces.map((index) => start + index));
        }
        const normals: number[] = [];
        VertexData.ComputeNormals(positions, indices, normals);
        const data = new VertexData();
        data.positions = positions;
        data.indices = indices;
        data.normals = normals;
        data.uvs = positions.flatMap((_, i) => {
          if (i % 3 !== 0) return [];
          const x = positions[i],
            y = positions[i + 1],
            z = positions[i + 2];
          return Math.abs(normals[i]) > 0.5
            ? [z, y]
            : Math.abs(normals[i + 1]) > 0.5
              ? [x, z]
              : [x, y];
        });
        const mesh = new Mesh(`furniture:${item.id}:${name}`, this.scene);
        data.applyToMesh(mesh);
        mesh.parent = root;
        mesh.material = mat;
        mesh.checkCollisions = true;
        mesh.receiveShadows = true;
        mesh.metadata = { kind: 'furniture', id: item.id };
      };
      upholstery('continuous-base', outline(0), h * 0.12, h * 0.28, roles.main);
      upholstery(
        'continuous-seat',
        outline(Math.min(0.015, seatDepth * 0.02, returnWidth * 0.02, returnDepth * 0.02)),
        h * 0.4,
        h * 0.16,
        roles.soft,
      );
      box(w, h * 0.6, seatDepth * 0.18, 0, h * 0.7, -d / 2 + seatDepth * 0.09);
      const arm = Math.min(w * 0.08, returnWidth * 0.15);
      for (const sx of [-1, 1]) {
        if (shape === 'corner' && sx === sideSign) continue;
        box(
          arm,
          h * 0.37,
          seatDepth * 0.83,
          sx * (w / 2 - arm / 2),
          h * 0.585,
          rowZ + seatDepth * 0.085,
        );
      }
      if (shape === 'corner')
        box(
          arm,
          h * 0.6,
          d - seatDepth * 0.18,
          sideSign * (w / 2 - arm / 2),
          h * 0.7,
          seatDepth * 0.09,
        );
    } else if (item.kind === 'sofa') {
      legs(h * 0.12);
      box(w, h * 0.28, d, 0, h * 0.26, 0);
      box(w * 0.84, h * 0.16, d * 0.77, 0, h * 0.48, d * 0.06, roles.soft);
      box(w, h * 0.6, d * 0.18, 0, h * 0.7, -d * 0.41);
      for (const side of [-1, 1])
        box(w * 0.08, h * 0.37, d * 0.83, side * w * 0.46, h * 0.585, d * 0.085);
      // A discreet seam makes the seating direction legible from above.
      box(w * 0.012, h * 0.004, d * 0.7, 0, h * 0.563, d * 0.07);
    } else if (item.kind === 'bed') {
      const legT = Math.min(w, d) * 0.08;
      for (const sx of [-1, 1])
        for (const z of [-d * 0.45 + legT, d / 2 - legT])
          box(legT, h * 0.12, legT, sx * (w / 2 - legT), h * 0.06, z, roles.wood);
      box(w, h, d * 0.05, 0, h / 2, -d * 0.475);
      box(w, h * 0.28, d * 0.95, 0, h * 0.26, d * 0.025);
      box(w * 0.96, h * 0.27, d * 0.93, 0, h * 0.535, d * 0.025, roles.pale);
      box(w * 0.94, h * 0.035, d * 0.58, 0, h * 0.6875, d * 0.17, roles.soft);
      for (const side of [-1, 1])
        box(w * 0.38, h * 0.12, d * 0.17, side * w * 0.23, h * 0.73, -d * 0.3, roles.pale);
    } else if (
      item.kind === 'table' ||
      item.kind === 'desk' ||
      item.kind === 'coffee-table' ||
      item.kind === 'side-table'
    ) {
      const top = Math.min(h * 0.1, 0.07);
      legs(h - top);
      box(w, top, d, 0, h - top / 2, 0);
      if (item.kind === 'desk') box(w * 0.3, h * 0.27, d * 0.8, w * 0.32, h * 0.78, 0);
    } else if (item.kind === 'chair') {
      legs(h * 0.44);
      box(w, h * 0.09, d, 0, h * 0.485, 0);
      box(w, h * 0.47, d * 0.1, 0, h * 0.765, -d * 0.45);
    } else if (item.kind === 'stool') {
      // Counter stool: thin black legs and footrest, a seat and a low back in the item's finish.
      const frame = material('frame', new Color3(0.05, 0.05, 0.05));
      const seat = h * 0.64;
      const bar = Math.min(w, d) * 0.05;
      for (const x of [-1, 1])
        for (const z of [-1, 1])
          box(bar, seat, bar, x * (w / 2 - bar), seat / 2, z * (d / 2 - bar), frame);
      for (const z of [-1, 1]) box(w - 2 * bar, bar, bar, 0, h * 0.28, z * (d / 2 - bar), frame);
      for (const x of [-1, 1]) box(bar, bar, d - 2 * bar, x * (w / 2 - bar), h * 0.28, 0, frame);
      box(w, h * 0.07, d, 0, seat + h * 0.035, 0);
      box(w * 0.9, h - seat - h * 0.07, d * 0.1, 0, (h + seat + h * 0.07) / 2, -d * 0.45);
    } else if (item.kind === 'ottoman') {
      legs(h * 0.12);
      box(w, h * 0.63, d, 0, h * 0.435, 0);
      box(w, h * 0.25, d, 0, h * 0.875, 0, roles.soft);
    } else if (item.kind === 'bookcase') {
      const panel = Math.min(w, d, h) * 0.06;
      for (const sx of [-1, 1]) box(panel, h, d, sx * (w / 2 - panel / 2), h / 2, 0);
      box(w - 2 * panel, h, panel, 0, h / 2, -d / 2 + panel / 2);
      for (let shelf = 0; shelf <= 4; shelf++)
        box(w - 2 * panel, panel, d - panel, 0, panel / 2 + (shelf * (h - panel)) / 4, panel / 2);
    } else if (item.kind === 'tv-stand') {
      const panel = Math.min(w, d, h) * 0.08;
      const innerH = h * 0.88 - 2 * panel;
      const bodyY = h * 0.56;
      const doorGap = Math.min(0.002, innerH * 0.05);
      const handleD = Math.min(0.015, panel * 0.5);
      const doorW = w / 3 - 1.5 * panel - 2 * doorGap;
      const doorH = innerH - 2 * doorGap;
      legs(h * 0.12);
      for (const y of [h * 0.12 + panel / 2, h - panel / 2]) box(w, panel, d, 0, y, 0);
      for (const sx of [-1, 1]) box(panel, innerH, d, sx * (w / 2 - panel / 2), bodyY, 0);
      box(w - 2 * panel, innerH, panel, 0, bodyY, -d / 2 + panel / 2);
      for (const sx of [-1, 1]) box(panel, innerH, d - panel, (sx * w) / 6, bodyY, panel / 2);
      box(w / 3 - panel, panel, d - panel, 0, bodyY, panel / 2);
      for (const sx of [-1, 1]) {
        const cx = sx * (w / 3 - panel / 4);
        box(doorW, doorH, panel, cx, bodyY, d / 2 - handleD - panel / 2);
        box(
          Math.min(w * 0.08, doorW * 0.5),
          Math.min(0.018, panel * 0.6),
          handleD,
          cx,
          h * 0.7,
          d / 2 - handleD / 2,
          roles.metal,
        );
      }
    } else if (item.kind === 'tv') {
      const frame = material('screen-frame', new Color3(0.055, 0.06, 0.065));
      const screen = material('screen', new Color3(0.1, 0.14, 0.18));
      screen.reflectivityColor = new Color3(0.25, 0.28, 0.3);
      if (item.tvDiagonalInches !== undefined) {
        const display = televisionDimensions(item.tvDiagonalInches);
        // The quoted diagonal describes the visible 16:9 screen, excluding frame and feet.
        const baseHeight = Math.min(0.06, Math.max(0, h - display.screenHeight));
        const screenBottom = Math.min(0.07, Math.max(0, h - display.screenHeight));
        const footHeight = Math.min(0.015, h * 0.1);
        box(w * 0.45, footHeight, d, 0, footHeight / 2, 0, frame);
        box(
          w * 0.08,
          Math.max(0.005, baseHeight - footHeight),
          d * 0.18,
          0,
          Math.max(footHeight, baseHeight / 2 + footHeight / 2),
          0,
          frame,
        );
        box(w, h - baseHeight, d * 0.2, 0, baseHeight + (h - baseHeight) / 2, -d * 0.1, frame);
        box(
          display.screenWidth,
          display.screenHeight,
          d * 0.015,
          0,
          screenBottom + display.screenHeight / 2,
          d * 0.0075,
          screen,
        );
      } else {
        // Preserve the appearance of imported TVs entered directly in metres.
        box(w * 0.45, h * 0.035, d, 0, h * 0.0175, 0, frame);
        box(w * 0.08, h * 0.09, d * 0.18, 0, h * 0.08, 0, frame);
        box(w, h * 0.9, d * 0.2, 0, h * 0.55, -d * 0.1, frame);
        box(w * 0.96, h * 0.84, d * 0.015, 0, h * 0.55, d * 0.0075, screen);
      }
    } else if (item.kind === 'wardrobe' || item.kind === 'cabinet') {
      box(w, h, d * 0.95, 0, h / 2, -d * 0.025);
      for (const side of [-1, 1]) {
        box(w * 0.492, h * 0.97, d * 0.015, side * w * 0.25, h * 0.5, d * 0.46);
        box(
          Math.min(0.025, w * 0.03),
          Math.min(0.2, h * 0.2),
          Math.min(0.025, d * 0.025),
          side * w * 0.055,
          h * 0.56,
          d * 0.485,
          roles.metal,
        );
      }
    } else if (item.kind === 'kitchen' && item.kitchen) {
      const k = item.kitchen;
      const plinthHeight = 0.1;
      const bounds = dressingBounds(k.runDepth, k.runs);
      const top = material('worktop', Color3.FromHexString(k.worktopColor), k.worktopSurface);
      const appliance = () => {
        const finish = material('appliance', new Color3(0.12, 0.13, 0.14));
        finish.zOffset = -1;
        return finish;
      };
      dressingPlacements(k.runDepth, k.runs).forEach((placement, index) => {
        const [dx, dz] = placement.direction;
        const run = new TransformNode(`furniture:${item.id}:run`, this.scene);
        run.parent = root;
        run.position.set(
          placement.start[0] - bounds.centerX,
          0,
          placement.start[1] - bounds.centerZ,
        );
        run.rotation.y = Math.atan2(-dz, dx);
        const part = (
          start: number,
          length: number,
          bottom: number,
          height: number,
          depth: number,
          mat = roles.main,
        ) =>
          box(length, height, depth, start + length / 2, bottom + height / 2, depth / 2, mat, run);
        const slots = k.slots
          .filter((slot) => slot.run === index)
          .sort((a, b) => a.offset - b.offset);
        const columns = slots.filter((slot) => slot.kind === 'oven' || slot.kind === 'fridge');
        // Keep hob/sink surfaces 5 mm proud of the worktop so they never Z-fight from afar.
        const surfaceLift = 0.005;
        const hasSurfaceSlot = slots.some((slot) => slot.kind === 'sink' || slot.kind === 'hob');
        const worktopTop =
          hasSurfaceSlot && k.worktopHeight + surfaceLift > h
            ? Math.max(plinthHeight + 0.05, h - surfaceLift)
            : k.worktopHeight;
        // One straight recessed base per run, including under tall columns.
        // Recess all edges so an exposed island has no floating underside either.
        const recess = Math.min(0.04, k.runDepth / 4, placement.length / 4);
        const prevTurn = index > 0 ? k.runs[index - 1].turn : undefined;
        // The corner square belongs to the previous run: drawn twice, its surfaces would flicker.
        const corner = prevTurn ? Math.min(k.runDepth, placement.length) : 0;
        const prevHasCornerColumn =
          prevTurn === 'right' &&
          k.wallUnits !== undefined &&
          k.slots.some(
            (slot) =>
              slot.run === index - 1 &&
              (slot.kind === 'oven' || slot.kind === 'fridge') &&
              slot.offset + slot.width > k.runs[index - 1].length - k.wallUnits!.depth + 1e-6,
          );
        // Wall units are shallower than base cabinets, so after an inside turn they meet at wall-unit depth.
        const wallCorner =
          prevTurn === 'right' && k.wallUnits && !prevHasCornerColumn
            ? Math.min(k.wallUnits.depth, placement.length)
            : corner;
        // After a corner the plinth starts flush against the previous one, avoiding corner Z-fighting.
        const plinthStart = corner ? corner - recess : recess;
        box(
          placement.length - recess - plinthStart,
          plinthHeight,
          k.runDepth - 2 * recess,
          (plinthStart + placement.length - recess) / 2,
          plinthHeight / 2,
          k.runDepth / 2,
          roles.main,
          run,
        );
        let baseStart = corner;
        let wallStart = wallCorner;
        for (const column of [...columns, { offset: placement.length, width: 0 }]) {
          const baseLength = column.offset - baseStart;
          if (baseLength > 0) {
            part(baseStart, baseLength, plinthHeight, worktopTop - 0.04 - plinthHeight, k.runDepth);
            part(baseStart, baseLength, worktopTop - 0.04, 0.04, k.runDepth, top);
          }
          if (k.wallUnits) {
            const wallLength = column.offset - wallStart;
            if (wallLength > 0)
              part(
                wallStart,
                wallLength,
                k.wallUnits.bottom,
                k.wallUnits.height,
                k.wallUnits.depth,
              );
          }
          if (column.width > 0) {
            if ('kind' in column && column.kind === 'oven') {
              const scale = Math.min(1, h / 1.8);
              // The cabinet ends behind the appliance fronts, never in their visible plane.
              part(column.offset, column.width, plinthHeight, h - plinthHeight, k.runDepth - 0.012);
              const front = (
                left: number,
                width: number,
                base: number,
                height: number,
                mat = roles.main,
              ) =>
                box(
                  width,
                  height,
                  0.012,
                  left + width / 2,
                  base + height / 2,
                  k.runDepth - 0.006,
                  mat,
                  run,
                );
              const openings = [{ bottom: 0.775 * scale, height: 0.55 * scale }];
              if (column.microwave) openings.push({ bottom: 1.35 * scale, height: 0.4 * scale });
              let bottom = plinthHeight;
              for (const opening of openings) {
                front(column.offset, column.width, bottom, opening.bottom - bottom);
                for (const left of [column.offset, column.offset + column.width * 0.925])
                  front(left, column.width * 0.075, opening.bottom, opening.height);
                front(
                  column.offset + column.width * 0.075,
                  column.width * 0.85,
                  opening.bottom,
                  opening.height,
                  roles.metal,
                );
                bottom = opening.bottom + opening.height;
              }
              front(column.offset, column.width, bottom, h - bottom);
            } else part(column.offset, column.width, plinthHeight, h - plinthHeight, k.runDepth);
          }
          baseStart = Math.max(baseStart, column.offset + column.width);
          wallStart = Math.max(wallStart, column.offset + column.width);
        }
        for (const slot of slots) {
          if (slot.kind !== 'sink' && slot.kind !== 'hob') continue;
          box(
            slot.width * 0.85,
            surfaceLift,
            k.runDepth * 0.7,
            slot.offset + slot.width / 2,
            worktopTop + surfaceLift / 2,
            k.runDepth / 2,
            appliance(),
            run,
          );
          const tapHeight = Math.min(0.25, h - worktopTop - surfaceLift);
          if (slot.kind === 'sink' && tapHeight > 0) {
            box(
              0.025,
              tapHeight,
              0.025,
              slot.offset + slot.width / 2,
              worktopTop + surfaceLift + tapHeight / 2,
              k.runDepth * 0.15,
              roles.metal,
              run,
            );
          }
        }
      });
    } else if (item.kind === 'dressing') {
      const panel = Math.min(w, d, h) * 0.05;
      const runDepth = item.dressing?.runDepth ?? d;
      const runs = item.dressing?.runs ?? [{ length: w }];
      const bounds = dressingBounds(runDepth, runs);
      // One open carcass per run, turned to follow the chain without redrawing inside corners.
      dressingPlacements(runDepth, runs).forEach((placement, index) => {
        const prevTurn = index > 0 ? runs[index - 1].turn : undefined;
        const corner = prevTurn === 'right' ? Math.min(runDepth, placement.length) : 0;
        const length = placement.length - corner;
        if (length <= 1e-4) return;
        const [dx, dz] = placement.direction;
        const rx = -dz,
          rz = dx;
        const startX = placement.start[0] - bounds.centerX;
        const startZ = placement.start[1] - bounds.centerZ;
        const run = new TransformNode(`furniture:${item.id}:run`, this.scene);
        run.parent = root;
        run.position.set(
          startX + dx * (corner + length / 2) + (rx * runDepth) / 2,
          0,
          startZ + dz * (corner + length / 2) + (rz * runDepth) / 2,
        );
        run.rotation.y = Math.atan2(-dz, dx);
        const depth = runDepth;
        const part = (
          width: number,
          height: number,
          thickness: number,
          x: number,
          y: number,
          z: number,
          mat = roles.main,
        ) => box(width, height, thickness, x, y, z, mat, run);
        const side = Math.min(panel, length / 3);
        const innerLen = length - 2 * side;
        for (const sx of [-1, 1]) part(side, h, depth, sx * (length / 2 - side / 2), h / 2, 0);
        part(innerLen, h, panel, 0, h / 2, -depth / 2 + panel / 2);
        part(innerLen, panel, depth - panel, 0, h - panel / 2, panel / 2);
        part(innerLen, panel, depth - panel, 0, panel / 2, panel / 2);
        part(innerLen, 0.025, 0.025, 0, h * 0.88, 0, roles.metal);
        part(innerLen, panel, depth - panel, 0, h * 0.55, panel / 2);
      });
    } else if (item.kind === 'toilet') {
      box(w * 0.5, h * 0.3, d * 0.35, 0, h * 0.15, -d * 0.1);
      box(w, h * 0.22, d * 0.6, 0, h * 0.41, d * 0.1);
      box(w * 0.98, h * 0.05, d * 0.55, 0, h * 0.545, d * 0.12, roles.pale);
      box(w, h * 0.42, d * 0.24, 0, h * 0.72, -d * 0.36);
      box(w * 0.2, h * 0.02, d * 0.06, 0, h * 0.94, -d * 0.36, roles.metal);
    } else if (item.kind === 'shower') {
      const tray = item.showerTray ?? 0.06;
      const glass = material('glass', new Color3(0.72, 0.84, 0.88));
      glass.alpha = 0.32;
      glass.backFaceCulling = false;
      if (tray > 0) box(w, tray, d, 0, tray / 2, 0, roles.pale);
      box(w * 0.12, 0.004, w * 0.12, 0, tray + 0.002, 0, roles.metal);
      const panelBottom = tray > 0 ? Math.min(h - 0.005, tray + 0.001) : 0;
      const panelHeight = h - panelBottom;
      const panelY = panelBottom + panelHeight / 2;
      const rects = showerPanelRects(item);
      const horizontal = rects.filter((rect) => rect.side === 'front' || rect.side === 'back');
      for (const rect of rects) {
        if (rect.side === 'left' || rect.side === 'right') {
          let zMin = rect.z - rect.sizeZ / 2;
          let zMax = rect.z + rect.sizeZ / 2;
          for (const hRect of horizontal) {
            const touchesX =
              hRect.x - hRect.sizeX / 2 < rect.x + rect.sizeX / 2 - 1e-6 &&
              hRect.x + hRect.sizeX / 2 > rect.x - rect.sizeX / 2 + 1e-6;
            if (!touchesX) continue;
            if (hRect.side === 'back') zMin = Math.max(zMin, hRect.z + hRect.sizeZ / 2 + 0.001);
            else zMax = Math.min(zMax, hRect.z - hRect.sizeZ / 2 - 0.001);
          }
          if (zMax - zMin > 1e-4)
            box(rect.sizeX, panelHeight, zMax - zMin, rect.x, panelY, (zMin + zMax) / 2, glass);
        } else {
          box(rect.sizeX, panelHeight, rect.sizeZ, rect.x, panelY, rect.z, glass);
        }
      }
      box(0.04, h * 0.5, 0.04, 0, h * 0.65, -d / 2 + 0.05, roles.metal);
      box(w * 0.22, 0.03, w * 0.22, 0, h * 0.92, -d / 2 + 0.15, roles.metal);
    } else if (item.kind === 'bathtub') {
      box(w * 0.9, h * 0.12, d * 0.8, 0, h * 0.06, 0, roles.pale);
      box(w, h, d * 0.1, 0, h / 2, -d * 0.45);
      box(w, h, d * 0.1, 0, h / 2, d * 0.45);
      for (const sx of [-1, 1]) box(w * 0.05, h, d * 0.8, sx * w * 0.475, h / 2, 0);
      box(0.04, h * 0.18, 0.04, 0, h * 0.91, -d * 0.42, roles.metal);
    } else if (
      item.kind === 'wood-stove' ||
      item.kind === 'pellet-stove' ||
      item.kind === 'fireplace'
    ) {
      const fireplace = item.kind === 'fireplace';
      const glass = material('firebox', new Color3(0.06, 0.065, 0.07));
      const base = fireplace ? h * 0.12 : h * 0.18;
      if (fireplace) box(w, base, d, 0, base / 2, 0);
      else legs(base, w * 0.08);
      box(w * 0.98, h - base, d * 0.96, 0, (h + base) / 2, 0, fireplace ? roles.main : roles.metal);
      box(w * 0.7, h * 0.42, d * 0.045, 0, h * 0.58, d * 0.4675, glass);
      box(w * 0.18, h * 0.025, d * 0.04, w * 0.19, h * 0.39, d * 0.48, roles.metal);
      if (item.kind === 'pellet-stove')
        box(w * 0.52, h * 0.045, d * 0.03, 0, h * 0.89, d * 0.48, glass);
    } else if (item.kind === 'vanity') {
      box(w, h * 0.82, d * 0.95, 0, h * 0.41, -d * 0.025);
      for (const side of [-1, 1]) {
        box(w * 0.48, h * 0.76, d * 0.02, side * w * 0.245, h * 0.41, d * 0.46);
        box(
          Math.min(0.02, w * 0.03),
          Math.min(0.16, h * 0.18),
          Math.min(0.02, d * 0.03),
          side * w * 0.06,
          h * 0.5,
          d * 0.475,
          roles.metal,
        );
      }
      box(w * 0.72, h * 0.1, d * 0.66, 0, h * 0.87, d * 0.02, roles.pale);
      box(0.035, h * 0.12, 0.035, 0, h * 0.93, -d * 0.18, roles.metal);
    } else box(w, h, d, 0, h / 2, 0);
    // Bake child transforms (including dressing runs) while the piece root is
    // still identity, then retain one collidable triangle mesh per finish.
    const parts = root.getChildMeshes() as Mesh[];
    const used = materials.filter((mat) => parts.some((mesh) => mesh.material === mat));
    for (const mat of materials) if (!used.includes(mat)) this.releaseMaterial(mat);
    for (const mat of used) {
      const group = parts.filter((mesh) => mesh.material === mat);
      if (group.length < 2) continue;
      const name = group.find((mesh) => mesh.name.includes(':continuous-'))?.name ?? group[0].name;
      const merged = Mesh.MergeMeshes(group, true, true);
      if (!merged) throw new Error('Furniture part merge failed');
      merged.parent = root;
      merged.name = name;
      merged.metadata = { kind: 'furniture', id: item.id };
      merged.checkCollisions = true;
      merged.receiveShadows = true;
    }
    let contact: Mesh | undefined;
    if (signature !== 'ghost') {
      this.contactMaterial ??= contactMaterial(this.scene);
      contact = contactShadow(item, root, this.contactMaterial);
      contact.setEnabled(this.mode !== 'plan');
      this.contactOwners++;
    }
    const finishes = new Map(
      (root.getChildMeshes() as Mesh[])
        .filter((mesh) => mesh.metadata?.kind === 'furniture')
        .map((mesh) => [mesh, mesh.material as PBRMaterial]),
    );
    return { root, signature, materials: used, contact, finishes };
  }

  private pointer(event: PointerInfo): void {
    if (!this.interactive || this.disposed) return;
    if (event.type === PointerEventTypes.POINTERDOUBLETAP) {
      const mesh = event.pickInfo?.pickedMesh;
      if (mesh?.metadata?.kind === 'furniture') this.onEdit?.(mesh.metadata.id);
      return;
    }
    if (event.type === PointerEventTypes.POINTERUP) {
      this.finishDrag();
      return;
    }
    if (event.type === PointerEventTypes.POINTERDOWN && event.event.button === 0) {
      this.finishDrag(false);
      this.dragBlockReported = false;
      const picked = event.pickInfo?.pickedMesh;
      const id =
        picked?.metadata?.kind === 'furniture' ? (picked.metadata.id as string) : undefined;
      const item = this.items.find((candidate) => candidate.id === id);
      if (!item) {
        this.select(undefined);
        this.onSelect?.(undefined);
        return;
      }
      this.select(item.id);
      this.onSelect?.(item.id);
      const floor = floorElevationAt(this.level, item.position);
      const point = this.groundPoint(floor);
      if (!point) return;
      const locked = groupMembers(this.items, item.id).some((member) => member.locked);
      this.drag = {
        id: item.id,
        offset: [item.position[0] - point.x, item.position[1] - point.z],
        start: [item.position[0], item.position[1]],
        moved: false,
        active: !locked,
        floor,
      };
      if (!locked) this.onDragState?.(true);
    } else if (event.type === PointerEventTypes.POINTERMOVE && this.drag) {
      const item = this.items.find((candidate) => candidate.id === this.drag!.id);
      const point = this.groundPoint(this.drag.floor);
      if (!item || !point) return;
      const position: Point2 = [point.x + this.drag.offset[0], point.z + this.drag.offset[1]];
      if (
        !this.drag.moved &&
        Math.hypot(position[0] - this.drag.start[0], position[1] - this.drag.start[1]) < 0.015
      )
        return;
      const locked = groupMembers(this.items, item.id).find((member) => member.locked);
      if (locked) {
        this.reportBlockedDrag(
          `« ${locked.name} » est verrouillé. Déverrouillez-le pour déplacer cet ensemble.`,
        );
        this.finishDrag(false);
        return;
      }
      let constrained = constrainGroupDrag(this.items, item.id, position, this.level);
      // The sweep stays the rule while the pointer is in a room the piece can reach. Over a
      // room behind a wall, the piece waits at the wall and a ghost shows where it would land.
      const reached = constrained.find((member) => member.id === item.id)!.position;
      const pointerRoom = this.level.rooms.find((room) => pointInPolygon(position, room.polygon));
      if (pointerRoom && !pointInPolygon(reached, pointerRoom.polygon)) {
        this.previewDrop(item.id, pointerRoom, position);
        this.drag.guide = undefined;
        if (Math.hypot(reached[0] - item.position[0], reached[1] - item.position[1]) >= 0.00001)
          this.applyDrag(constrained, item.id);
        return;
      }
      this.clearDrop();
      const beforeSnap = constrained.find((member) => member.id === item.id)!;
      const movedBeforeSnap =
        Math.hypot(
          beforeSnap.position[0] - item.position[0],
          beforeSnap.position[1] - item.position[1],
        ) >= 0.00001;
      if (this.snapPlacement) {
        const candidate = constrained.find((member) => member.id === item.id)!;
        const snapped = this.snapPlacement(
          structuredClone(candidate),
          structuredClone(constrained),
        );
        this.drag.guide = snapped.guide;
        constrained = constrainGroupDrag(constrained, item.id, snapped.item.position, this.level);
      }
      const anchor = constrained.find((member) => member.id === item.id)!;
      if (
        Math.hypot(anchor.position[0] - item.position[0], anchor.position[1] - item.position[1]) <
        0.00001
      ) {
        if (Math.hypot(position[0] - item.position[0], position[1] - item.position[1]) >= 0.015)
          this.reportBlockedDrag(
            movedBeforeSnap
              ? 'Accrochage actif : déplacez davantage le pointeur ou maintenez Alt pour suspendre l’aimantation.'
              : 'Déplacement arrêté par le bâtiment ou un meuble lié. Vérifiez les murs, le contour et la hauteur des membres de l’ensemble.',
          );
        return;
      }
      this.applyDrag(constrained, item.id);
    }
  }

  private applyDrag(items: FurnitureItem[], id: string) {
    this.drag!.moved = true;
    this.items = items;
    for (const member of groupMembers(this.items, id)) {
      const visual = this.visuals.get(member.id);
      if (visual) this.placeVisual(visual, member);
    }
    this.drawOverlays();
    refreshFixtureLights(this.scene);
    this.onChange?.(structuredClone(this.items), false);
  }

  private placeVisual(visual: Visual, item: FurnitureItem) {
    changed(this.scene);
    this.pose(visual, item);
  }

  /** A piece only moves here: its frozen world matrices are thawed, moved and frozen again. */
  private pose(visual: Visual, item: FurnitureItem) {
    const nodes: TransformNode[] = [];
    const walk = (node: TransformNode) => {
      nodes.push(node);
      for (const child of node.getChildren()) if (child instanceof TransformNode) walk(child);
    };
    walk(visual.root);
    for (const node of nodes) node.unfreezeWorldMatrix();
    visual.root.position.set(
      item.position[0],
      floorElevationAt(this.level, item.position) + (item.elevation ?? 0),
      item.position[1],
    );
    visual.root.rotation.y = item.rotation;
    // Parents first: each child's frozen matrix is computed from its parent's.
    for (const node of nodes) node.freezeWorldMatrix();
  }

  /** Search (throttled) where a release over `room` would land, and show it as a ghost. */
  private previewDrop(id: string, room: Room, target: Point2) {
    const drag = this.drag!;
    const previous = drag.drop;
    if (
      previous?.room.id === room.id &&
      Math.hypot(target[0] - previous.target[0], target[1] - previous.target[1]) < DROP_RESEARCH
    )
      return;
    const result = dropFurnitureInRoom(this.items, this.level, id, room.id, target);
    drag.drop = { room, target, items: result.ok ? result.items : undefined };
    if (!result.ok) {
      this.clearGhosts();
      // Said once per room entered, not on every pointer move.
      if (previous?.room.id !== room.id || previous.items) this.onDragBlocked?.(result.reason);
      return;
    }
    if (previous?.room.id !== room.id || !previous.items) this.onDropPreview?.(room);
    const memberIds = new Set(groupMembers(result.items, id).map((member) => member.id));
    for (const [ghostId, ghost] of this.ghosts)
      if (!memberIds.has(ghostId)) {
        this.destroyVisual(ghost);
        this.ghosts.delete(ghostId);
      }
    for (const member of result.items.filter((candidate) => memberIds.has(candidate.id))) {
      let ghost = this.ghosts.get(member.id);
      if (!ghost) {
        ghost = this.build(member, 'ghost');
        ghost.root.name = `furniture-ghost:${member.id}`;
        for (const mesh of ghost.root.getChildMeshes()) {
          mesh.isPickable = false;
          mesh.metadata = undefined;
          mesh.visibility = 0.55;
        }
        for (const material of ghost.materials)
          material.clipPlane =
            this.mode === 'plan' || this.scene.activeCamera?.mode === Camera.ORTHOGRAPHIC_CAMERA
              ? new Plane(0, 1, 0, -10000)
              : null;
        this.ghosts.set(member.id, ghost);
      }
      this.placeVisual(ghost, member);
    }
  }

  private clearDrop() {
    if (this.drag) this.drag.drop = undefined;
    this.clearGhosts();
  }

  private clearGhosts() {
    for (const ghost of this.ghosts.values()) this.destroyVisual(ghost);
    this.ghosts.clear();
  }

  private reportBlockedDrag(reason: string) {
    if (this.dragBlockReported) return;
    this.dragBlockReported = true;
    this.onDragBlocked?.(reason);
  }

  private groundPoint(y: number): Vector3 | undefined {
    if (!this.scene.activeCamera) return undefined;
    // The horizontal plane avoids jumps to the top of the dragged object or an intervening wall.
    const ray = this.scene.createPickingRay(
      this.scene.pointerX,
      this.scene.pointerY,
      null,
      this.scene.activeCamera,
    );
    if (Math.abs(ray.direction.y) < 1e-7) return undefined;
    const t = (y - ray.origin.y) / ray.direction.y;
    if (t < 0) return undefined;
    return ray.origin.add(ray.direction.scale(t));
  }

  /** `land` is false when the drag is interrupted (blur, cancel, mode change): no drop. */
  private finishDrag(land = true): void {
    if (!this.drag) return;
    const { id, drop, active } = this.drag;
    let moved = this.drag.moved;
    this.drag = undefined;
    this.clearGhosts();
    if (land && drop?.items) {
      this.items = drop.items;
      for (const member of groupMembers(this.items, id)) {
        const visual = this.visuals.get(member.id);
        if (visual) this.placeVisual(visual, member);
      }
      refreshFixtureLights(this.scene);
      this.drawOverlays();
      moved = true;
    }
    if (active) this.onDragState?.(false);
    if (moved) this.onChange?.(structuredClone(this.items), true);
    if (land && drop?.items) this.onDroppedInRoom?.(drop.room);
  }

  private drawOverlays(): void {
    const item = this.items.find((candidate) => candidate.id === this.selected);
    if (!item || !this.interactive) {
      if (this.overlayRoot) overlaysChanged(this.scene);
      this.clearOverlays();
      return;
    }
    const lines: OverlayLine[] = [];
    const y = floorElevationAt(this.level, item.position) + 0.035;
    const c = Math.cos(item.rotation),
      s = Math.sin(item.rotation);
    const point = (x: number, z: number) =>
      new Vector3(item.position[0] + x * c + z * s, y, item.position[1] - x * s + z * c);
    const line = (
      name: string,
      points: Vector3[],
      color = new Color3(0.12, 0.58, 0.45),
      label?: string,
    ) => lines.push({ name, points, color, label });
    const rectangle = (
      name: string,
      left: number,
      right: number,
      back: number,
      front: number,
      color?: Color3,
    ) =>
      line(
        name,
        [
          point(left, back),
          point(right, back),
          point(right, front),
          point(left, front),
          point(left, back),
        ],
        color,
      );
    const magnet = this.drag?.guide;
    if (magnet && this.drag?.moved)
      line(
        'furniture:snap-guide',
        [magnet.from, magnet.to].map(([x, z]) => new Vector3(x, y, z)),
        new Color3(0.93, 0.62, 0.16),
      );
    const hw = item.width / 2,
      hd = item.depth / 2;
    rectangle('furniture:selection', -hw, hw, -hd, hd);
    for (const member of groupMembers(this.items, item.id)) {
      if (member.id === item.id) continue;
      const memberY = floorElevationAt(this.level, member.position) + 0.04;
      for (const footprint of footprintParts(member)) {
        line(
          `furniture:group-selection:${member.id}`,
          [...footprint, footprint[0]].map(([x, z]) => new Vector3(x, memberY, z)),
          new Color3(0.2, 0.68, 0.55),
        );
      }
    }
    if (this.overlays.clearances && item.clearances) {
      const gap = item.clearances;
      rectangle(
        'furniture:clearance',
        -hw - gap.left,
        hw + gap.right,
        -hd - gap.back,
        hd + gap.front,
        new Color3(0.2, 0.6, 0.82),
      );
    }
    if (this.overlays.openings && item.opening) {
      const reach = item.opening.reach;
      const color = new Color3(0.91, 0.56, 0.15);
      // A conservative envelope covers the whole frontage, matching placement warnings.
      rectangle('furniture:opening', -hw, hw, hd, hd + reach, color);
    }
    if (this.overlays.distances)
      for (const distance of furnitureDistances(item, this.level, this.items)) {
        if (distance.distance <= 0.02) continue;
        line(
          'furniture:wall-distance',
          [
            new Vector3(distance.from[0], y, distance.from[1]),
            new Vector3(distance.to[0], y, distance.to[1]),
          ],
          undefined,
          `${distance.distance.toFixed(2).replace('.', ',')} m`,
        );
      }
    // Selection, commits and view changes often redraw the same overlays: keep their meshes.
    const signature = JSON.stringify(
      lines.map(({ name, points, color, label }) => [
        name,
        label,
        color.toHexString(),
        points.map((p) => [p.x, p.y, p.z]),
      ]),
    );
    if (this.overlayRoot && signature === this.overlaySignature) return;
    overlaysChanged(this.scene);
    this.overlayRoot?.dispose();
    this.overlaySignature = signature;
    const root = (this.overlayRoot = new TransformNode('furniture:overlays', this.scene));
    const previous = this.labelMaterials;
    this.labelMaterials = new Map();
    for (const { name, points, color, label } of lines) {
      const mesh = CreateLines(name, { points }, this.scene);
      mesh.parent = root;
      mesh.color = color;
      mesh.isPickable = false;
      const measurementKind = name === 'furniture:wall-distance' ? 'gap' : undefined;
      const labelText = label && measurementKind ? `Écart ${label}` : label;
      mesh.metadata = { kind: 'furniture-overlay', label, labelText, measurementKind };
      mesh.renderingGroupId = 2;
      if (label && labelText)
        this.label(
          labelText,
          points[0].add(points[points.length - 1]).scale(0.5),
          root,
          name === 'furniture:wall-distance' ? 200 - Number.parseFloat(label) : 100,
          '#165347',
          measurementKind,
          previous,
        );
    }
    for (const material of previous.values()) material.dispose(false, true);
  }

  private label(
    text: string,
    position: Vector3,
    root: TransformNode,
    priority: number,
    background: string,
    measurementKind: 'gap' | undefined,
    previous: Map<string, StandardMaterial>,
  ): void {
    // NullEngine tests and server-side validation have no canvas implementation.
    if (typeof document === 'undefined') return;
    const key = `${background} ${text}`;
    let material = previous.get(key) ?? this.labelMaterials.get(key);
    previous.delete(key);
    if (!material) {
      const texture = new DynamicTexture(
        'furniture:dimension-label',
        { width: 256, height: 64 },
        this.scene,
        false,
      );
      texture.hasAlpha = true;
      texture.drawText(text, null, 44, 'bold 32px sans-serif', '#ffffff', background, true);
      material = new StandardMaterial('furniture:dimension-label', this.scene);
      material.diffuseTexture = texture;
      material.emissiveColor = Color3.White();
      material.disableLighting = true;
      material.backFaceCulling = false;
    }
    this.labelMaterials.set(key, material);
    const label = CreatePlane(
      'furniture:dimension-label',
      { width: 0.72, height: 0.18 },
      this.scene,
    );
    label.parent = root;
    label.position.copyFrom(position);
    label.position.y += 0.16;
    label.material = material;
    label.billboardMode = Mesh.BILLBOARDMODE_ALL;
    label.isPickable = false;
    label.metadata = {
      kind: 'furniture-overlay',
      label: text,
      measurementKind,
      anchor: label.position.asArray(),
      priority,
    };
    label.renderingGroupId = 2;
  }

  private clearOverlays(): void {
    this.overlayRoot?.dispose();
    this.overlayRoot = undefined;
    this.overlaySignature = undefined;
    for (const material of this.labelMaterials.values()) material.dispose(false, true);
    this.labelMaterials.clear();
  }

  private destroyVisual(visual: Visual): void {
    visual.root.dispose();
    if (visual.contact && --this.contactOwners === 0) {
      this.contactMaterial?.dispose(false, true);
      this.contactMaterial = undefined;
    }
    for (const material of visual.materials) this.releaseMaterial(material);
  }

  /** Plan keeps its neutral, pre-PBR palette; 3D uses the physical finish. */
  private applyViewMaterials(visual: Visual): void {
    const plan =
      this.mode === 'plan' || this.scene.activeCamera?.mode === Camera.ORTHOGRAPHIC_CAMERA;
    for (const [mesh, finish] of visual.finishes) {
      let material: PBRMaterial | StandardMaterial = finish;
      if (plan) {
        let flat = this.planMaterials.get(finish);
        if (!flat) {
          flat = new StandardMaterial(`${finish.name}:plan`, this.scene);
          flat.diffuseColor = finish.albedoColor.clone();
          flat.specularColor = finish.name.endsWith(':screen')
            ? new Color3(0.25, 0.28, 0.3)
            : new Color3(0.08, 0.08, 0.08);
          flat.alpha = finish.alpha;
          flat.backFaceCulling = finish.backFaceCulling;
          this.planMaterials.set(finish, flat);
        }
        material = flat;
      }
      material.clipPlane = plan ? new Plane(0, 1, 0, -10000) : null;
      mesh.material = material;
    }
  }

  private releaseMaterial(material: PBRMaterial): void {
    for (const [key, entry] of this.materialCache) {
      if (entry.material !== material) continue;
      if (--entry.owners === 0) {
        this.planMaterials.get(material)?.dispose();
        this.planMaterials.delete(material);
        material.dispose(false, false);
        this.materialCache.delete(key);
      }
      return;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.finishDrag(false);
    this.disposed = true;
    this.scene.onPointerObservable.remove(this.observer);
    this.scene.onBeforeRenderObservable.remove(this.labelObserver);
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerup', this.release);
      window.removeEventListener('pointercancel', this.cancel);
      window.removeEventListener('blur', this.cancel);
    }
    this.clearOverlays();
    this.circulationRoot?.dispose();
    this.circulationRoot = undefined;
    for (const material of this.circulationMaterials) material.dispose(false, true);
    this.circulationMaterials = [];
    for (const visual of this.visuals.values()) this.destroyVisual(visual);
    this.visuals.clear();
    for (const texture of this.textures.values()) texture.dispose();
    this.textures.clear();
  }
}
