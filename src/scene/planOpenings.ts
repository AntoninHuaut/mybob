import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateLineSystem } from '@babylonjs/core/Meshes/Builders/linesBuilder';
import type { LinesMesh } from '@babylonjs/core/Meshes/linesMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Scene } from '@babylonjs/core/scene';
import type { Level, Opening, Point2, Stair, Wall } from '../model/types';
import { headroom } from '../model/ceiling';
import {
  alongWall,
  cornerNotches,
  facingInside,
  wallLength,
  wallSections,
} from '../model/geometry';
import { stairLayout } from '../model/stairGeometry';
import { polygonMesh } from './buildHouse';

/** The cut face sits just under the clip plane so the two never z-fight. */
export const CAP_TOP_INSET = 0.018;
const CAP_THICKNESS = 0.008;

export interface PlanOpenings {
  readonly meshes: LinesMesh[];
  readonly wallCaps: Mesh[];
  /** Dims the unlit cut faces of the 3D view with the sky; the plan's poché keeps its ink. */
  setCutawayTint(tint: Color3): void;
  setVisible(
    enabled: boolean,
    cutHeight?: number,
    options?: {
      markers?: boolean;
      wallIds?: ReadonlySet<string>;
      continuous?: boolean;
      poche?: boolean;
    },
  ): void;
  dispose(): void;
}

const ARC_SEGMENTS = 12;
/** Length of an arrow's barbs, along its shaft, in metres. */
const ARROW = 0.2;
/** How far from the wall's face a bay's sliding arrow runs. */
const ARROW_CLEARANCE = 0.12;
const DASH = 0.12;
export const ARC_DASH = 0.08;
export const PLAN_POCHE_COLOR = '#26312d';
export const CUTAWAY_CAP_COLOR = '#adb4aa';

/** An arrowhead at `tip`, its barbs trailing back along the way from `from`. */
function arrowHead(from: Point2, tip: Point2, size: number): Point2[] {
  const length = Math.hypot(tip[0] - from[0], tip[1] - from[1]);
  const d: Point2 = [(tip[0] - from[0]) / length, (tip[1] - from[1]) / length];
  const barb = (side: 1 | -1): Point2 => [
    tip[0] - d[0] * size - side * d[1] * size * 0.55,
    tip[1] - d[1] * size + side * d[0] * size * 0.55,
  ];
  return [barb(1), tip, barb(-1)];
}

/**
 * The conventional plan symbol of an opening, as polylines in plan coordinates: glazing
 * lines for windows and bays, leaf and swing arc for doors and casement windows, an arrow
 * beside a bay's moving leaf, a dashed line for a garage door. `swing` 1 opens towards the
 * wall's negative normal, as the 3D leaf does (`poseDoor`): for a window or a bay, give the
 * opening `facingInside` returns.
 */
export function openingSymbol(wall: Wall, opening: Opening): Point2[][] {
  const start = opening.offset,
    end = start + opening.width,
    middle = (start + end) / 2;
  const halfGap = Math.max(0.025, Math.min(0.05, wall.thickness * 0.22));
  const at = (along: number, normal = 0) => alongWall(wall, along, normal);
  const frame = (): Point2[][] => [
    [at(start, -halfGap), at(end, -halfGap)],
    [at(start, halfGap), at(end, halfGap)],
    [at(start, -halfGap), at(start, halfGap)],
    [at(end, -halfGap), at(end, halfGap)],
  ];
  const side = -(opening.swing ?? 1) * (wall.thickness / 2);
  /** A leaf open at a right angle from its jamb, and the arc it sweeps. */
  const leaf = (hinge: number, toward: 1 | -1, radius: number): Point2[][] => {
    const sign = Math.sign(side);
    const arc: Point2[] = [];
    for (let i = 0; i <= ARC_SEGMENTS; i++) {
      const t = (i / ARC_SEGMENTS) * (Math.PI / 2);
      arc.push(at(hinge + toward * radius * Math.cos(t), side + sign * radius * Math.sin(t)));
    }
    return [[at(hinge, side), at(hinge, side + sign * radius)], arc];
  };
  const oneLeaf = () =>
    opening.hinge === 'end' ? leaf(end, -1, opening.width) : leaf(start, 1, opening.width);
  switch (opening.kind) {
    case 'window':
      return [...frame(), ...oneLeaf()];
    case 'sliding': {
      // The moving leaf rests on the hinge side and slides towards the other.
      const toward = opening.hinge === 'end' ? -1 : 1;
      const half = opening.width / 2;
      const centre = middle - (toward * half) / 2;
      const rail = (from: number, to: number, normal: number): Point2[] => [
        at(from, normal),
        at(to, normal),
      ];
      const moving: [number, number] = toward === 1 ? [start, middle] : [middle, end];
      const fixed: [number, number] = toward === 1 ? [middle, end] : [start, middle];
      const clear = side + Math.sign(side) * ARROW_CLEARANCE;
      const [tail, tip] = [
        at(centre - toward * half * 0.25, clear),
        at(centre + toward * half * 0.25, clear),
      ];
      // The staggered leaf rails distinguish a sliding bay from an ordinary window.
      return [
        ...frame(),
        rail(...moving, -halfGap / 3),
        rail(...fixed, halfGap / 3),
        [at(middle, -halfGap), at(middle, halfGap)],
        [tail, tip],
        arrowHead(tail, tip, Math.min(ARROW, half / 4)),
      ];
    }
    case 'garage': {
      const dashes: Point2[][] = [];
      for (let a = start; a < end - 1e-9; a += 2 * DASH)
        dashes.push([at(a), at(Math.min(a + DASH, end))]);
      return dashes;
    }
    case 'passage':
      return [];
    case 'door': {
      const lines =
        opening.leaves === 2
          ? [...leaf(start, 1, opening.width / 2), ...leaf(end, -1, opening.width / 2)]
          : oneLeaf();
      if (opening.glazed) lines.push([at(start), at(end)]);
      return lines;
    }
  }
}

/** How far behind the foot « Monte » stands, clear of the first tread. */
const FOOT_LABEL = 0.25;

/**
 * The conventional plan symbol of a flight: its walking line with an arrow pointing up the
 * climb, and where « Monte » stands behind the foot.
 */
export function stairMarker(stair: Stair): { lines: Point2[][]; label: Point2 } {
  const { line } = stairLayout(stair);
  const lengthOf = (a: Point2, b: Point2) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [beforeTip, tip] = line.slice(-2);
  const [foot, next] = line;
  const first = lengthOf(foot, next);
  return {
    lines: [line, arrowHead(beforeTip, tip, Math.min(ARROW, lengthOf(beforeTip, tip) / 2))],
    label: [
      foot[0] - ((next[0] - foot[0]) / first) * FOOT_LABEL,
      foot[1] - ((next[1] - foot[1]) / first) * FOOT_LABEL,
    ],
  };
}

/** A polyline cut into dashes of `dashLength` metres, the pattern running on across its corners. */
export function dashPolyline(points: Point2[], dashLength = DASH): Point2[][] {
  const dashes: Point2[][] = [];
  let current: Point2[] | undefined;
  // Distance travelled within the current dash-and-space period.
  let phase = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [points[i], points[i + 1]];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const at = (t: number): Point2 => [
      a[0] + ((b[0] - a[0]) * t) / length,
      a[1] + ((b[1] - a[1]) * t) / length,
    ];
    let t = 0;
    while (t < length - 1e-9) {
      const drawing = phase < dashLength;
      const step = Math.min(length - t, (drawing ? dashLength : 2 * dashLength) - phase);
      if (drawing) {
        if (!current) dashes.push((current = [at(t)]));
        current.push(at(t + step));
      }
      t += step;
      phase += step;
      if (phase >= dashLength - 1e-9 && drawing) current = undefined;
      if (phase >= 2 * dashLength - 1e-9) phase = 0;
    }
  }
  return dashes;
}

/** Architectural symbols supplement the real joinery, which remains untouched in 3D. */
export function buildPlanOpenings(
  scene: Scene,
  level: Level,
  /** Which floor voids are hatches, drawn crossed out: a stairwell shows its flight below. */
  hatches: number[] = [],
): PlanOpenings {
  const meshes: LinesMesh[] = [];
  const wallCaps: Mesh[] = [];
  const fullCaps: Mesh[] = [];
  const capSections: { mesh: Mesh; bottom: number; top: number }[] = [];
  const openingFills: { mesh: Mesh; bottom: number; top: number }[] = [];
  const capMaterial = new StandardMaterial('plan-wall-cut', scene);
  capMaterial.disableLighting = true;
  capMaterial.emissiveColor = Color3.FromHexString(PLAN_POCHE_COLOR);
  capMaterial.diffuseColor = capMaterial.emissiveColor;
  capMaterial.specularColor = Color3.Black();
  const openingFillMaterial = new StandardMaterial('plan-opening-fill', scene);
  openingFillMaterial.disableLighting = true;
  openingFillMaterial.emissiveColor = Color3.White();
  openingFillMaterial.diffuseColor = Color3.White();
  openingFillMaterial.specularColor = Color3.Black();
  for (const wall of level.walls) {
    for (const [index, section] of wallSections(
      wall,
      wall.height ?? level.ceilingHeight,
    ).entries()) {
      if (section.end - section.start <= 0.00001 || section.top - section.bottom <= 0.00001)
        continue;
      const mesh = CreateBox(
        `plan-wall-cap:${wall.id}:${index}`,
        {
          width: section.end - section.start,
          height: 0.008,
          depth: wall.thickness,
        },
        scene,
      );
      const [x, z] = alongWall(wall, (section.start + section.end) / 2);
      mesh.position.set(x, level.elevation, z);
      mesh.rotation.y = -Math.atan2(wall.end[1] - wall.start[1], wall.end[0] - wall.start[0]);
      mesh.material = capMaterial;
      mesh.isPickable = false;
      mesh.checkCollisions = false;
      mesh.metadata = { kind: 'plan-wall-cap', wallId: wall.id };
      mesh.setEnabled(false);
      // Existing wall geometry supplies adjusted sill/lintel datums for lowered floors.
      const source = scene.getMeshByName(`wall:${wall.id}:${index}`);
      source?.computeWorldMatrix(true);
      const box = source?.getBoundingInfo().boundingBox;
      capSections.push({
        mesh,
        bottom: box ? box.minimumWorld.y - level.elevation : section.bottom,
        top: box ? box.maximumWorld.y - level.elevation : section.top,
      });
      wallCaps.push(mesh);
    }
    // One continuous face per wall: the automatic cutaway fills openings instead of
    // leaving a notch where a bay or a door crosses the plane.
    const full = CreateBox(
      `plan-wall-cap-full:${wall.id}`,
      { width: wallLength(wall), height: CAP_THICKNESS, depth: wall.thickness },
      scene,
    );
    const [fullX, fullZ] = alongWall(wall, wallLength(wall) / 2);
    full.position.set(fullX, level.elevation, fullZ);
    full.rotation.y = -Math.atan2(wall.end[1] - wall.start[1], wall.end[0] - wall.start[0]);
    full.material = capMaterial;
    full.isPickable = false;
    full.checkCollisions = false;
    full.metadata = { kind: 'plan-wall-cap', wallId: wall.id };
    full.setEnabled(false);
    fullCaps.push(full);
    wallCaps.push(full);
    for (const opening of wall.openings ?? []) {
      const symbol = openingSymbol(wall, facingInside(level, wall, opening));
      if (!symbol.length) continue;
      // Door swing arcs read crisply as dashed curves while pure openingSymbol geometry stays intact.
      const drawn =
        opening.kind === 'door'
          ? symbol.flatMap((line, lineIndex) =>
              lineIndex === 1 || (opening.leaves === 2 && lineIndex === 3)
                ? dashPolyline(line, ARC_DASH)
                : [line],
            )
          : symbol;
      const lines = drawn.map((line) => line.map(([x, z]) => new Vector3(x, 0, z)));
      const mesh = CreateLineSystem(`plan-opening:${opening.id}`, { lines }, scene);
      mesh.color = Color3.FromHexString('#26312d');
      mesh.isPickable = false;
      mesh.checkCollisions = false;
      mesh.metadata = {
        kind: 'plan-opening',
        id: opening.id,
        openingKind: opening.kind,
        wallId: wall.id,
      };
      mesh.setEnabled(false);
      meshes.push(mesh);
      if (opening.kind === 'window' || opening.kind === 'sliding') {
        const fill = CreateBox(
          `plan-opening-fill:${opening.id}`,
          { width: opening.width, height: CAP_THICKNESS, depth: wall.thickness },
          scene,
        );
        const [ox, oz] = alongWall(wall, opening.offset + opening.width / 2);
        fill.position.set(ox, level.elevation, oz);
        fill.rotation.y = -Math.atan2(wall.end[1] - wall.start[1], wall.end[0] - wall.start[0]);
        fill.material = openingFillMaterial;
        fill.isPickable = false;
        fill.checkCollisions = false;
        fill.metadata = { kind: 'plan-opening-fill', id: opening.id, wallId: wall.id };
        fill.setEnabled(false);
        const bottom = opening.sill ?? (opening.kind === 'window' ? 0.9 : 0);
        openingFills.push({ mesh: fill, bottom, top: bottom + opening.height });
      }
    }
  }
  for (const stair of level.stairs ?? []) {
    const lines = stairMarker(stair).lines.map((line) =>
      line.map(([x, z]) => new Vector3(x, 0, z)),
    );
    const mesh = CreateLineSystem(`plan-stair:${stair.id}`, { lines }, scene);
    mesh.color = Color3.FromHexString('#1f3a2b');
    mesh.isPickable = false;
    mesh.checkCollisions = false;
    mesh.metadata = { kind: 'plan-stair', id: stair.id };
    mesh.setEnabled(false);
    meshes.push(mesh);
  }
  // Under sloping ceilings, a dashed line marks where the ceiling crosses 1.80 m.
  for (const room of level.rooms) {
    const dashes = headroom(level, room).lines.flatMap((line) => dashPolyline(line));
    if (!dashes.length) continue;
    const lines = dashes.map((line) => line.map(([x, z]) => new Vector3(x, 0, z)));
    const mesh = CreateLineSystem(`plan-headroom:${room.id}`, { lines }, scene);
    mesh.color = Color3.FromHexString('#64748b');
    mesh.isPickable = false;
    mesh.checkCollisions = false;
    mesh.metadata = { kind: 'plan-headroom', id: room.id };
    mesh.setEnabled(false);
    meshes.push(mesh);
  }
  // A hatch is a hole without a flight: its outline crossed out, as plans draw a void.
  for (const index of hatches) {
    const polygon = level.floorVoids?.[index];
    if (!polygon) continue;
    const [a, b, c, d] = polygon;
    const lines = [
      [...polygon, polygon[0]],
      [a, c],
      [b, d],
    ].map((line) => line.map(([x, z]) => new Vector3(x, 0, z)));
    const mesh = CreateLineSystem(`plan-hatch:${index}`, { lines }, scene);
    mesh.color = Color3.FromHexString('#26312d');
    mesh.isPickable = false;
    mesh.checkCollisions = false;
    mesh.metadata = { kind: 'plan-hatch', index };
    mesh.setEnabled(false);
    meshes.push(mesh);
  }
  // A room boundary has no wall to draw: a dashed line shows where one room ends.
  for (const boundary of level.roomBoundaries ?? []) {
    const lines = dashPolyline([boundary.start, boundary.end]).map((line) =>
      line.map(([x, z]) => new Vector3(x, 0, z)),
    );
    const mesh = CreateLineSystem(`plan-boundary:${boundary.id}`, { lines }, scene);
    mesh.color = Color3.FromHexString('#475569');
    mesh.isPickable = false;
    mesh.checkCollisions = false;
    mesh.metadata = { kind: 'plan-boundary', id: boundary.id };
    mesh.setEnabled(false);
    meshes.push(mesh);
  }
  const cornerCaps = cornerNotches(level.walls).map(({ polygon, walls }, index) => {
    const mesh = polygonMesh(`plan-corner-cap:${index}`, polygon, 0, scene);
    mesh.material = capMaterial;
    mesh.isPickable = false;
    mesh.checkCollisions = false;
    mesh.metadata = { kind: 'plan-wall-cap' };
    mesh.setEnabled(false);
    wallCaps.push(mesh);
    const top = Math.min(...walls.map((wall) => wall.height ?? level.ceilingHeight));
    return { mesh, top, walls: walls.map((wall) => wall.id) };
  });
  let cutaway = false;
  let cutawayTint = Color3.White();
  const paintCaps = () => {
    const color = Color3.FromHexString(cutaway ? CUTAWAY_CAP_COLOR : PLAN_POCHE_COLOR);
    capMaterial.emissiveColor = cutaway ? color.multiply(cutawayTint) : color;
    capMaterial.diffuseColor = capMaterial.emissiveColor;
  };
  return {
    meshes,
    wallCaps,
    setCutawayTint(tint) {
      cutawayTint = tint;
      paintCaps();
    },
    setVisible(enabled, cutHeight = 1.2, options = {}) {
      const height = Number.isFinite(cutHeight)
        ? Math.max(0.1, Math.min(level.ceilingHeight, cutHeight))
        : 1.2;
      const planStyle = options.markers !== false;
      const poche = planStyle && options.poche !== false;
      cutaway = !poche;
      paintCaps();
      for (const mesh of meshes) {
        mesh.position.y = level.elevation + height - 0.012;
        mesh.setEnabled(enabled && planStyle);
      }
      const continuous = options.continuous === true;
      for (const { mesh, bottom, top } of capSections) {
        mesh.position.y = level.elevation + height - CAP_TOP_INSET - CAP_THICKNESS / 2;
        mesh.setEnabled(
          enabled &&
            !continuous &&
            bottom <= height &&
            height < top &&
            (!options.wallIds || options.wallIds.has(mesh.metadata.wallId)),
        );
      }
      for (const { mesh, top, walls } of cornerCaps) {
        mesh.position.y = level.elevation + height - CAP_TOP_INSET;
        mesh.setEnabled(
          enabled &&
            (continuous || height < top) &&
            walls.every((id) => !options.wallIds || options.wallIds.has(id)),
        );
      }
      for (const { mesh, bottom, top } of openingFills) {
        mesh.position.y = level.elevation + height - CAP_TOP_INSET - CAP_THICKNESS / 2;
        mesh.setEnabled(enabled && poche && !continuous && bottom <= height && height < top);
      }
      for (const mesh of fullCaps) {
        mesh.position.y = level.elevation + height - CAP_TOP_INSET - CAP_THICKNESS / 2;
        mesh.setEnabled(
          enabled && continuous && (!options.wallIds || options.wallIds.has(mesh.metadata.wallId)),
        );
      }
    },
    dispose() {
      for (const mesh of meshes) mesh.dispose(false, true);
      for (const mesh of wallCaps) mesh.dispose();
      for (const { mesh } of openingFills) mesh.dispose();
      capMaterial.dispose();
      openingFillMaterial.dispose();
    },
  };
}
