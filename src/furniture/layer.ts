import type { Scene } from '@babylonjs/core/scene';
import { CreateLines } from '@babylonjs/core/Meshes/Builders/linesBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { drawOver } from '../scene/depthOffset';
import type { MapSource } from '../scene/mapSet';
import {
  FABRIC_TILE,
  fabricMapData,
  furnitureMaps,
  STONE_GAIN,
  WOOD_GAIN,
  uploadSurfaceMap,
} from '../scene/surfaceTextures';
import {
  CONTACT_ALPHA_WITHOUT_AO,
  CONTACT_ALPHA_WITH_AO,
  contactMaterial,
  contactHeight,
  contactShadow,
  hasContactShadow,
} from './contactShadow';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { piecesMaterial } from '../scene/materials';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import { Camera } from '@babylonjs/core/Cameras/camera';
import type { PickingInfo } from '@babylonjs/core/Collisions/pickingInfo';
import { PointerEventTypes, type PointerInfo } from '@babylonjs/core/Events/pointerEvents';
import type { Observer } from '@babylonjs/core/Misc/observable';
import { floorElevationAt, pointInPolygon } from '../model/geometry';
import type { Point2, ProjectSite, Room } from '../model/types';
import {
  footprintParts,
  visualSignature,
  type FurnitureItem,
  type FurnitureSurface,
  type ShowerFloorFinish,
} from './model';
import { wallLamps } from './categories/wall-light/model';
import type { RoomLight } from '../scene/roomLights';
import { furnitureDistances, type PlacementLevel, type SnapGuide, type SnapResult } from './checks';
import { FurnitureBatches, setDrawn } from './furnitureBatches';
import { PlanSymbolSheet } from './planSymbolSheet';
import { circulationBands, CIRCULATION_TIGHT } from './circulation';
import { constrainGroupDrag, groupMembers } from './groups';
import { buildPieceParts } from './pieceParts';
import { drawingMap, type Drawing } from './categories/drawing';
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
  /** Height of its highest part over its foot, for the symbol drawn over it in Plan. */
  top?: number;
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

/** Texels on a side of a drawn face: about a millimetre each on the outdoor unit's fan. */
const DRAWING_SIZE = 512;

/** Milliseconds without an edit before the pieces are drawn together: it takes a long image. */
const EDIT_PAUSE = 150;

/** How far the pointer moves before a pending drop searches its landing again. */
const DROP_RESEARCH = 0.05;

/**
 * The two halves of a billboard text label over the furniture — texture and material,
 * then the plane — so the circulation and dimension callouts share one size, font and
 * shape. The material half is undefined where no canvas exists (NullEngine tests).
 */
function billboardLabelMaterial(
  scene: Scene,
  name: string,
  text: string,
  background: string,
): StandardMaterial | undefined {
  if (typeof document === 'undefined') return undefined;
  const texture = new DynamicTexture(name, { width: 256, height: 64 }, scene, false);
  texture.hasAlpha = true;
  texture.drawText(text, null, 44, 'bold 32px sans-serif', '#ffffff', background, true);
  const material = new StandardMaterial(name, scene);
  material.diffuseTexture = texture;
  material.emissiveColor = Color3.White();
  material.disableLighting = true;
  material.backFaceCulling = false;
  return material;
}

function billboardLabelMesh(scene: Scene, name: string, material: StandardMaterial): Mesh {
  const mesh = CreatePlane(name, { width: 0.72, height: 0.18 }, scene);
  mesh.material = material;
  mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
  mesh.isPickable = false;
  return mesh;
}

function topOf(visual: Visual): number {
  return (visual.top ??= [...visual.finishes.keys()].reduce((top, mesh) => {
    const { maximum } = mesh.getBoundingInfo().boundingBox;
    return Math.max(top, maximum.y + mesh.position.y);
  }, 0));
}

const LAMP_GLOW = Color3.FromHexString('#f4dec0').toLinearSpace(true);

/** Metres throughout. Furniture front is local +Z; yaw follows Babylon rotation.y. */
export class FurnitureLayer {
  /** `more`: Maj was held, the piece joins those already chosen. */
  onSelect?: (id: string | undefined, more?: boolean) => void;
  onEdit?: (id: string) => void;
  onChange?: (items: FurnitureItem[], final: boolean) => void;
  onDragState?: (dragging: boolean) => void;
  onDragBlocked?: (reason: string) => void;
  /** The pointer entered another room where the piece can land on release. */
  onDropPreview?: (room: Room) => void;
  /** A drag released over another room landed the piece there. */
  onDroppedInRoom?: (room: Room) => void;
  snapPlacement?: (item: FurnitureItem, items: FurnitureItem[]) => SnapResult;
  /** The house answers this press itself (a linked switch in Vue 3D): nothing is selected. */
  claims?: (hit: PickingInfo | null) => boolean;
  /** The wall lights now standing, each time a piece changes or moves. */
  onLamps?: (lamps: readonly RoomLight[]) => void;
  private items: FurnitureItem[] = [];
  private chosen: readonly string[] = [];
  /** Each press adds a piece to those chosen together, as with Maj. */
  choosing = false;
  private visuals = new Map<string, Visual>();
  private planMaterials = new Map<PBRMaterial, StandardMaterial>();
  private contactMaterial?: StandardMaterial;
  private contactOwners = 0;
  private planSymbols?: PlanSymbolSheet;
  private readonly batches = new FurnitureBatches();
  private editedAt = -Infinity;
  private materialCache = new Map<string, { material: PBRMaterial; owners: number }>();
  /** One upload per map, shared by every material that uses it; freed with the layer. */
  private textures = new Map<string, RawTexture>();
  private ghosts = new Map<string, Visual>();
  private selected?: string;
  private mode: 'overview' | 'plan' | 'walk' = 'overview';
  private interactive = true;
  private pointerLocked = false;
  private occlusionActive = true;
  private planColors = false;
  private overlays: FurnitureOverlays = { distances: false, clearances: false, openings: false };
  private overlayRoot?: TransformNode;
  private circulation = false;
  private circulationRoot?: TransformNode;
  private circulationMaterials: StandardMaterial[] = [];
  /** Label materials by text and colour, reused by the next redraw that shows them again. */
  private labelMaterials = new Map<string, StandardMaterial>();
  private overlaySignature?: string;
  private observer?: Observer<PointerInfo>;
  private labelSignature = '';
  private labelRoot?: TransformNode;
  private frameObserver?: Observer<Scene>;
  private drag?: Drag;
  private dragBlockReported = false;
  private disposed = false;
  private readonly release = () => this.finishDrag();
  private readonly cancel = () => this.finishDrag(false);

  constructor(
    private scene: Scene,
    private level: PlacementLevel,
    private site?: ProjectSite,
  ) {
    this.listen();
  }

  private listen() {
    const { scene } = this;
    this.observer = scene.onPointerObservable.add((event) => this.pointer(event));
    this.frameObserver = scene.onBeforeRenderObservable.add(() => {
      this.drawTogether();
      this.batches.settle();
      this.scalePlanLabels();
    });
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerup', this.release);
      window.addEventListener('pointercancel', this.cancel);
      window.addEventListener('blur', this.cancel);
    }
  }

  private stopListening() {
    this.scene.onPointerObservable.remove(this.observer ?? null);
    this.scene.onBeforeRenderObservable.remove(this.frameObserver ?? null);
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerup', this.release);
      window.removeEventListener('pointercancel', this.cancel);
      window.removeEventListener('blur', this.cancel);
    }
  }

  /** Hides the pieces and keeps them built, while the scene displays another level. */
  rest(): void {
    this.leave();
    this.selected = undefined;
    this.chosen = [];
    for (const { root } of this.visuals.values()) root.setEnabled(false);
    this.batches.clear();
    this.planSymbols?.dispose();
    this.planSymbols = undefined;
    changed(this.scene);
  }

  /** Back on its level after `rest`; `setItems` then rebuilds only what changed. */
  wake(level: PlacementLevel): void {
    this.level = level;
    this.interactive = true;
    this.listen();
    for (const { root } of this.visuals.values()) root.setEnabled(true);
    changed(this.scene);
  }

  /** What a hidden layer and a disposed one no longer do. */
  private leave() {
    this.finishDrag(false);
    this.clearGhosts();
    this.onLamps?.([]);
    this.stopListening();
    this.clearOverlays();
    this.interactive = false;
    this.drawCirculation();
  }

  setItems(items: FurnitureItem[]): void {
    changed(this.scene);
    this.batches.clear();
    if (this.visuals.size) this.editedAt = performance.now();
    this.items = structuredClone(items);
    const ids = new Set(items.map((item) => item.id));
    for (const [id, visual] of this.visuals) {
      if (!ids.has(id)) {
        this.destroyVisual(visual);
        this.visuals.delete(id);
      }
    }
    for (const item of this.items) {
      const signature = visualSignature(item);
      let visual = this.visuals.get(item.id);
      if (visual?.signature !== signature) {
        if (visual) this.destroyVisual(visual);
        visual = this.build(item, signature);
        this.visuals.set(item.id, visual);
      }
      this.applyViewMaterials(visual);
      if (hasContactShadow(item)) {
        if (!visual.contact && signature !== 'ghost') {
          this.contactMaterial ??= contactMaterial(this.scene, this.contactAlpha());
          visual.contact = contactShadow(item, visual.root, this.contactMaterial);
          this.contactOwners++;
        }
        if (visual.contact) {
          visual.contact.position.y = contactHeight(item, this.level, this.site);
          visual.contact.setEnabled(this.mode !== 'plan');
        }
      } else if (visual.contact) {
        visual.contact.dispose();
        visual.contact = undefined;
        if (--this.contactOwners === 0) {
          this.contactMaterial?.dispose(false, true);
          this.contactMaterial = undefined;
        }
      }
      this.pose(visual, item);
    }
    this.drawPlanSymbols();
    if (
      this.drag &&
      (!ids.has(this.drag.id) || groupMembers(this.items, this.drag.id).some((item) => item.locked))
    )
      this.finishDrag(false);
    if (this.selected && !ids.has(this.selected)) this.selected = undefined;
    this.drawOverlays();
    this.drawCirculation();
    this.tellLamps();
  }

  private tellLamps() {
    if (!this.onLamps) return;
    const items = new Map(this.items.map((item) => [item.id, item]));
    this.onLamps(
      wallLamps(this.items).map(({ id, position: [x, z] }) => {
        const { position, elevation = 0, height } = items.get(id)!;
        const y = floorElevationAt(this.level, position) + elevation + height / 2;
        const glass = this.visuals.get(id)!.materials.find(({ name }) => name.includes(':lamp:'))!;
        const light = new Vector3(x, y, z);
        return {
          id,
          position: light,
          // Just off the lamp: centred on it, the wall would cut the glow in half.
          seenAt: Vector3.Lerp(new Vector3(position[0], y, position[1]), light, 0.3),
          intensity: 0,
          strength: 0.5,
          setGlow: (lit) => void (glass.emissiveColor = lit ? LAMP_GLOW : Color3.Black()),
        };
      }),
    );
  }

  select(id: string | undefined): void {
    this.selected = this.items.some((item) => item.id === id) ? id : undefined;
    this.drawOverlays();
  }

  /** Outlines the pieces chosen together. */
  choose(ids: readonly string[]): void {
    this.chosen = ids;
    this.drawOverlays();
  }

  setView({
    mode,
    interactive,
    pointerLocked,
    occlusionActive,
    planColors,
  }: FurnitureViewState): void {
    this.finishDrag(false);
    if (mode !== this.mode || this.isOrthographic()) this.batches.clear();
    this.mode = mode;
    this.interactive = interactive && mode !== 'walk';
    this.pointerLocked = Boolean(pointerLocked);
    this.occlusionActive = occlusionActive ?? true;
    this.planColors = Boolean(planColors);
    if (this.contactMaterial) this.contactMaterial.alpha = this.contactAlpha();
    for (const visual of this.visuals.values()) {
      visual.contact?.setEnabled(mode !== 'plan');
      this.applyViewMaterials(visual);
    }
    this.drawPlanSymbols();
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
      const labelMaterial = billboardLabelMaterial(
        this.scene,
        'furniture:circulation-label',
        `${Math.round(band.distance * 100)} cm`,
        tight ? '#8a2a20' : '#7a5510',
      );
      if (!labelMaterial) continue;
      this.circulationMaterials.push(labelMaterial);
      const label = billboardLabelMesh(this.scene, 'furniture:circulation-label', labelMaterial);
      label.parent = this.circulationRoot;
      label.position.set(
        (band.rect.minX + band.rect.maxX) / 2,
        y + 0.1,
        (band.rect.minZ + band.rect.maxZ) / 2,
      );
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

  /** Shared tiled material (UVs in metres), released with its own maps. */
  private tileMaterial(owned: PBRMaterial[], finish: ShowerFloorFinish): PBRMaterial {
    const key = JSON.stringify([
      'tiles',
      finish.color,
      finish.length,
      finish.width,
      finish.surface ?? null,
      finish.groutColor ?? null,
    ]);
    const cached = this.materialCache.get(key);
    if (cached) {
      if (!owned.includes(cached.material)) {
        cached.owners++;
        owned.push(cached.material);
      }
      return cached.material;
    }
    const mat = piecesMaterial(this.scene, { ...finish, pattern: 'tiles' }, key, [1, 1]);
    // Flush tiled shower floors sit only a few millimetres above the room slab.
    drawOver(mat);
    mat.metadata = { ownsTextures: true };
    owned.push(mat);
    this.materialCache.set(key, { material: mat, owners: 1 });
    return mat;
  }

  /** Shared material of a drawn face, released with its own map. */
  private drawnMaterial(owned: PBRMaterial[], drawing: Drawing): PBRMaterial {
    const key = JSON.stringify(['drawing', drawing]);
    const cached = this.materialCache.get(key);
    if (cached) {
      if (!owned.includes(cached.material)) {
        cached.owners++;
        owned.push(cached.material);
      }
      return cached.material;
    }
    const mat = new PBRMaterial('furniture:drawing', this.scene);
    mat.albedoTexture = uploadSurfaceMap(
      this.scene,
      'furniture:drawing',
      drawingMap(drawing, DRAWING_SIZE),
    );
    mat.metallic = 0;
    mat.roughness = 0.6;
    mat.metadata = { ownsTextures: true, drawing: true };
    owned.push(mat);
    this.materialCache.set(key, { material: mat, owners: 1 });
    return mat;
  }

  /** Shared PBR material for this piece; `owned` collects the ones the piece must release. */
  private pieceMaterial(
    item: FurnitureItem,
    owned: PBRMaterial[],
    name: string,
    color: Color3,
    surface?: FurnitureSurface,
  ): PBRMaterial {
    const key = JSON.stringify([name, color.r, color.g, color.b, surface ?? null]);
    const cached = this.materialCache.get(key);
    if (cached) {
      if (owned.includes(cached.material)) return cached.material;
      cached.owners++;
      owned.push(cached.material);
      return cached.material;
    }
    const mat = new PBRMaterial(`furniture:${item.id}:${name}`, this.scene);
    // Piece colours are authored in sRGB; PBR albedoColor expects linear RGB.
    mat.albedoColor = color.toLinearSpace(true);
    const shared = (key: string, create: () => RawTexture) => {
      let texture = this.textures.get(key);
      if (!texture) this.textures.set(key, (texture = create()));
      return texture;
    };
    // Wrapped, trilinear and anisotropic like the house surfaces: furniture UVs are world-scale,
    // so a clamped map would smear on every face past its first metre.
    const upload = (key: string, map: MapSource, level = 1, scale = 1) =>
      shared(key, () => {
        const texture = uploadSurfaceMap(this.scene, `furniture:${key}`, map);
        texture.level = level;
        texture.uScale = texture.vScale = scale;
        return texture;
      });
    if (name === 'fabric' || name === 'upholstery') {
      const maps = fabricMapData();
      mat.albedoTexture = upload('fabric:albedo', maps.albedo, 1, 1 / FABRIC_TILE);
      mat.albedoColor.scaleInPlace(maps.albedo.gain ?? 1);
      mat.bumpTexture = upload('fabric:normal', maps.normal, 0.7, 1 / FABRIC_TILE);
    }
    if (name === 'feet') surface = 'wood';
    if (surface === 'wood' || surface === 'stone') {
      mat.albedoTexture = upload(
        `${surface}:albedo`,
        furnitureMaps.source(surface === 'wood' ? 'woodAlbedo' : 'stoneAlbedo'),
      );
      // The chosen colour is the surface's average, not its brightest texel.
      mat.albedoColor.scaleInPlace(surface === 'wood' ? WOOD_GAIN : STONE_GAIN);
      mat.bumpTexture = upload(
        `${surface}:normal`,
        furnitureMaps.source(surface === 'wood' ? 'woodNormal' : 'stoneNormal'),
        surface === 'wood' ? 0.35 : 0.3,
      );
    }
    mat.metallic = name === 'chrome' ? 1 : name === 'handles' ? 0.9 : 0;
    mat.roughness =
      (
        {
          finish: 0.6,
          fabric: 0.95,
          upholstery: 0.95,
          feet: 0.55,
          linen: 0.9,
          handles: 0.35,
          ceramic: 0.12,
          chrome: 0.16,
          vitro: 0.14,
          hose: 0.3,
          screen: 0.2,
          casing: 0.5,
          foliage: 0.95,
          matte: 0.95,
        } as Record<string, number>
      )[name] ?? 0.35;
    if (surface) mat.roughness = { wood: 0.72, stone: 0.78, gloss: 0.12, mirror: 0.05 }[surface];
    if (surface === 'gloss') mat.clearCoat.isEnabled = true;
    if (surface === 'mirror') {
      // Silvered glass: the colour only tints the reflection, or a dark piece would reflect nothing.
      mat.metallic = 1;
      mat.metadata = { planColor: mat.albedoColor.clone() };
      mat.albedoColor = Color3.Lerp(Color3.White(), mat.albedoColor, 0.15);
    }
    owned.push(mat);
    this.materialCache.set(key, { material: mat, owners: 1 });
    return mat;
  }

  private build(item: FurnitureItem, signature: string): Visual {
    const materials: PBRMaterial[] = [];
    const material = (name: string, color: Color3, surface?: FurnitureSurface) =>
      this.pieceMaterial(item, materials, name, color, surface);
    const tiles = (finish: ShowerFloorFinish) => this.tileMaterial(materials, finish);
    const root = buildPieceParts(item, this.scene, material, tiles, (drawing) =>
      this.drawnMaterial(materials, drawing),
    );
    // Bake child transforms (including dressing runs) while the piece root is
    // still identity, then retain one collidable triangle mesh per finish.
    // A part that moves on its own (a swing flap) keeps its mesh and pivot, thawed to move.
    for (const mesh of root.getChildMeshes()) {
      const toggle: (() => void) | undefined = mesh.metadata?.toggle;
      if (!toggle) continue;
      const pivot = mesh.parent as TransformNode;
      mesh.metadata.toggle = () => {
        for (const node of [pivot, mesh]) node.unfreezeWorldMatrix();
        toggle();
        for (const node of [pivot, mesh]) node.freezeWorldMatrix();
        changed(this.scene);
      };
    }
    const parts = (root.getChildMeshes() as Mesh[]).filter((mesh) => !mesh.metadata?.toggle);
    const all = root.getChildMeshes();
    const used = materials.filter((mat) => all.some((mesh) => mesh.material === mat));
    for (const mat of materials) if (!used.includes(mat)) this.releaseMaterial(mat);
    for (const mat of used) {
      const group = parts.filter((mesh) => mesh.material === mat);
      if (group.length < 2) continue;
      const name = group.find((mesh) => mesh.name.includes(':continuous-'))?.name ?? group[0].name;
      const { metadata } = group[0];
      // Merging wants the same attributes everywhere: parts without fold shades get white ones.
      if (group.some((mesh) => mesh.isVerticesDataPresent(VertexBuffer.ColorKind)))
        for (const mesh of group)
          if (!mesh.isVerticesDataPresent(VertexBuffer.ColorKind))
            mesh.setVerticesData(
              VertexBuffer.ColorKind,
              new Float32Array(mesh.getTotalVertices() * 4).fill(1),
            );
      const merged = Mesh.MergeMeshes(group, true, true);
      if (!merged) throw new Error('Furniture part merge failed');
      merged.parent = root;
      merged.name = name;
      merged.metadata = metadata;
      merged.checkCollisions = true;
      merged.receiveShadows = true;
    }
    let contact: Mesh | undefined;
    if (signature !== 'ghost' && hasContactShadow(item)) {
      this.contactMaterial ??= contactMaterial(this.scene, this.contactAlpha());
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
    // « Choisir plusieurs » asks for presses, and never drags.
    if (this.pointerLocked && !this.choosing) return;
    if (
      (event.type === PointerEventTypes.POINTERDOUBLETAP ||
        event.type === PointerEventTypes.POINTERDOWN) &&
      this.claims?.(event.pickInfo)
    )
      return;
    if (event.type === PointerEventTypes.POINTERDOUBLETAP) {
      const mesh = event.pickInfo?.pickedMesh;
      if (mesh?.metadata?.kind === 'furniture' && !this.choosing) this.onEdit?.(mesh.metadata.id);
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
      if (this.choosing && !item) return;
      if (!item) {
        this.select(undefined);
        this.onSelect?.(undefined);
        return;
      }
      if (event.event.shiftKey || this.choosing) {
        this.onSelect?.(item.id, true);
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
    if (!this.drag!.moved) this.batches.clear();
    this.editedAt = performance.now();
    this.drag!.moved = true;
    this.items = items;
    const moved = groupMembers(this.items, id);
    for (const member of moved) {
      const visual = this.visuals.get(member.id);
      if (visual) this.placeVisual(visual, member);
    }
    this.drawPlanSymbols();
    if (wallLamps(moved).length) this.tellLamps();
    this.drawOverlays();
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
    for (const member of result.items.filter((candidate) => memberIds.has(candidate.id)))
      this.showGhost(member);
  }

  private showGhost(item: FurnitureItem) {
    let ghost = this.ghosts.get(item.id);
    if (!ghost) {
      ghost = this.build(item, 'ghost');
      ghost.root.name = `furniture-ghost:${item.id}`;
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
      this.ghosts.set(item.id, ghost);
    }
    this.placeVisual(ghost, item);
  }

  /** A piece not added yet, see-through where it would stand. */
  setWaiting(item: FurnitureItem | undefined) {
    if (!item || !this.ghosts.has(item.id)) this.clearGhosts();
    if (item) this.showGhost(item);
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
      this.drawPlanSymbols();
      this.drawOverlays();
      moved = true;
    }
    if (active) this.onDragState?.(false);
    if (moved) this.onChange?.(structuredClone(this.items), true);
    if (land && drop?.items) this.onDroppedInRoom?.(drop.room);
  }

  private drawOverlays(): void {
    const chosen = this.items.filter(({ id }) => this.chosen.includes(id));
    const item = this.items.find((candidate) => candidate.id === this.selected) ?? chosen[0];
    if (!item || !this.interactive) {
      if (this.overlayRoot) overlaysChanged(this.scene);
      this.clearOverlays();
      return;
    }
    const marks: Partial<FurnitureOverlays> = chosen.length ? {} : this.overlays;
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
    const members = chosen.length ? chosen : groupMembers(this.items, item.id);
    for (const member of members) {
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
    if (marks.clearances && item.clearances) {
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
    if (marks.openings && item.opening) {
      const reach = item.opening.reach;
      const color = new Color3(0.91, 0.56, 0.15);
      // A conservative envelope covers the whole frontage, matching placement warnings.
      rectangle('furniture:opening', -hw, hw, hd, hd + reach, color);
    }
    if (marks.distances)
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
      material = billboardLabelMaterial(this.scene, 'furniture:dimension-label', text, background);
      if (!material) return;
    }
    this.labelMaterials.set(key, material);
    const label = billboardLabelMesh(this.scene, 'furniture:dimension-label', material);
    label.parent = root;
    label.position.copyFrom(position);
    label.position.y += 0.16;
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

  private contactAlpha(): number {
    return this.occlusionActive ? CONTACT_ALPHA_WITH_AO : CONTACT_ALPHA_WITHOUT_AO;
  }

  private isPlanMode(): boolean {
    return this.mode === 'plan' || this.scene.activeCamera?.mode === Camera.ORTHOGRAPHIC_CAMERA;
  }

  private showPlanSymbols(): boolean {
    return this.isPlanMode() && !this.planColors;
  }

  /**
   * Before an image of Vue 3D, which shows the whole house at once: the visit leaves out piece by
   * piece what it cannot see. A dragged piece keeps the others apart until it lands.
   */
  private drawTogether(): void {
    if (this.batches.drawn || this.mode !== 'overview' || this.drag?.moved) return;
    if (this.isOrthographic() || performance.now() - this.editedAt < EDIT_PAUSE) return;
    const visuals = [...this.visuals.values()];
    this.batches.draw(
      visuals.flatMap(({ finishes }) => [...finishes.keys()]),
      visuals.flatMap(({ contact }) => contact ?? []),
    );
  }

  /** The camera of the plan stays on while its view fades into another. */
  private isOrthographic(): boolean {
    return this.scene.activeCamera?.mode === Camera.ORTHOGRAPHIC_CAMERA;
  }

  private drawPlanSymbols(): void {
    // A piece its symbol covers whole is not drawn; it still answers a press.
    const show = (drawn: boolean) => {
      for (const { finishes } of this.visuals.values())
        for (const mesh of finishes.keys()) setDrawn(mesh, drawn);
    };
    if (!this.showPlanSymbols() || this.disposed) {
      if (this.planSymbols) show(true);
      this.planSymbols?.dispose();
      this.planSymbols = undefined;
      return;
    }
    show(false);
    this.planSymbols ??= new PlanSymbolSheet(this.scene);
    this.planSymbols.draw(
      this.items.flatMap((item) => {
        const visual = this.visuals.get(item.id);
        if (!visual || visual.signature === 'ghost') return [];
        const top = Math.max(topOf(visual), item.height, 0.05);
        return [{ item, height: visual.root.position.y + top + 0.015 }];
      }),
    );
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
          const color: Color3 = finish.metadata?.planColor ?? finish.albedoColor;
          flat.diffuseColor = color.toGammaSpace(true);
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
      // The plan stays flat: no shade in the folds of a duvet or a cushion.
      mesh.useVertexColors = !plan;
    }
  }

  private releaseMaterial(material: PBRMaterial): void {
    for (const [key, entry] of this.materialCache) {
      if (entry.material !== material) continue;
      if (--entry.owners === 0) {
        this.planMaterials.get(material)?.dispose();
        this.planMaterials.delete(material);
        material.dispose(false, !!material.metadata?.ownsTextures);
        this.materialCache.delete(key);
      }
      return;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.leave();
    this.disposed = true;
    for (const visual of this.visuals.values()) this.destroyVisual(visual);
    this.visuals.clear();
    this.batches.clear();
    this.planSymbols?.dispose();
    this.planSymbols = undefined;
    for (const texture of this.textures.values()) texture.dispose();
    this.textures.clear();
  }
}
