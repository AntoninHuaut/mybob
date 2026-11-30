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
import { alongWall, wallLength, wallSections } from '../model/geometry';
import { stairLayout } from '../model/stairGeometry';

/** The cut face sits just under the clip plane so the two never z-fight. */
export const CAP_TOP_INSET = 0.018;
const CAP_THICKNESS = 0.008;

export interface PlanOpenings {
  readonly meshes: LinesMesh[];
  readonly wallCaps: Mesh[];
  setVisible(
    enabled: boolean,
    cutHeight?: number,
    options?: { markers?: boolean; wallIds?: ReadonlySet<string>; continuous?: boolean },
  ): void;
  dispose(): void;
}

const ARC_SEGMENTS = 12;
const DASH = 0.12;

/**
 * The conventional plan symbol of an opening, as polylines in plan coordinates: glazing lines
 * for windows and bays, leaf and swing arc for doors, a dashed line for a garage door.
 * `swing` 1 opens towards the wall's negative normal, as the 3D leaf does (`poseDoor`).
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
  switch (opening.kind) {
    case 'window':
      return [...frame(), [at(middle, -halfGap), at(middle, halfGap)]];
    case 'sliding':
      // The staggered leaf rails distinguish a sliding bay from an ordinary window.
      return [
        ...frame(),
        [at(start, -halfGap / 3), at(middle, -halfGap / 3)],
        [at(middle, halfGap / 3), at(end, halfGap / 3)],
        [at(middle, -halfGap), at(middle, halfGap)],
      ];
    case 'garage': {
      const dashes: Point2[][] = [];
      for (let a = start; a < end - 1e-9; a += 2 * DASH)
        dashes.push([at(a), at(Math.min(a + DASH, end))]);
      return dashes;
    }
    case 'passage':
      return [];
    case 'door': {
      const side = -(opening.swing ?? 1) * (wall.thickness / 2);
      const sign = Math.sign(side);
      const leaf = (hinge: number, toward: 1 | -1, radius: number): Point2[][] => {
        const arc: Point2[] = [];
        for (let i = 0; i <= ARC_SEGMENTS; i++) {
          const t = (i / ARC_SEGMENTS) * (Math.PI / 2);
          arc.push(at(hinge + toward * radius * Math.cos(t), side + sign * radius * Math.sin(t)));
        }
        return [[at(hinge, side), at(hinge, side + sign * radius)], arc];
      };
      const lines =
        opening.leaves === 2
          ? [...leaf(start, 1, opening.width / 2), ...leaf(end, -1, opening.width / 2)]
          : opening.hinge === 'end'
            ? leaf(end, -1, opening.width)
            : leaf(start, 1, opening.width);
      if (opening.glazed) lines.push([at(start), at(end)]);
      return lines;
    }
  }
}

/** Length of the arrow's barbs, along the walking line, in metres. */
const ARROW = 0.2;
/** How far behind the foot « Monte » stands, clear of the first tread. */
const FOOT_LABEL = 0.25;

/**
 * The conventional plan symbol of a flight: its walking line with an arrow pointing up the
 * climb, and where « Monte » stands behind the foot.
 */
export function stairMarker(stair: Stair): { lines: Point2[][]; label: Point2 } {
  const { line } = stairLayout(stair);
  const unit = (a: Point2, b: Point2): [Point2, number] => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [[(b[0] - a[0]) / length, (b[1] - a[1]) / length], length];
  };
  const tip = line[line.length - 1];
  const [d, length] = unit(line[line.length - 2], tip);
  const size = Math.min(ARROW, length / 2);
  const barb = (side: 1 | -1): Point2 => [
    tip[0] - d[0] * size - side * d[1] * size * 0.55,
    tip[1] - d[1] * size + side * d[0] * size * 0.55,
  ];
  const [first] = unit(line[0], line[1]);
  return {
    lines: [line, [barb(1), tip, barb(-1)]],
    label: [line[0][0] - first[0] * FOOT_LABEL, line[0][1] - first[1] * FOOT_LABEL],
  };
}

/** A polyline cut into dashes of `DASH` metres, the pattern running on across its corners. */
export function dashPolyline(points: Point2[]): Point2[][] {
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
      const drawing = phase < DASH;
      const step = Math.min(length - t, (drawing ? DASH : 2 * DASH) - phase);
      if (drawing) {
        if (!current) dashes.push((current = [at(t)]));
        current.push(at(t + step));
      }
      t += step;
      phase += step;
      if (phase >= DASH - 1e-9 && drawing) current = undefined;
      if (phase >= 2 * DASH - 1e-9) phase = 0;
    }
  }
  return dashes;
}

/** Architectural symbols supplement the real joinery, which remains untouched in 3D. */
export function buildPlanOpenings(scene: Scene, level: Level): PlanOpenings {
  const meshes: LinesMesh[] = [];
  const wallCaps: Mesh[] = [];
  const fullCaps: Mesh[] = [];
  const capSections: { mesh: Mesh; bottom: number; top: number }[] = [];
  const capMaterial = new StandardMaterial('plan-wall-cut', scene);
  capMaterial.disableLighting = true;
  capMaterial.emissiveColor = Color3.FromHexString('#adb4aa');
  capMaterial.diffuseColor = capMaterial.emissiveColor;
  capMaterial.specularColor = Color3.Black();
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
      const symbol = openingSymbol(wall, opening);
      if (!symbol.length) continue;
      const lines = symbol.map((line) => line.map(([x, z]) => new Vector3(x, 0, z)));
      const mesh = CreateLineSystem(`plan-opening:${opening.id}`, { lines }, scene);
      mesh.color = Color3.FromHexString('#0e7490');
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
    const dashes = headroom(level, room).lines.flatMap(dashPolyline);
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
  return {
    meshes,
    wallCaps,
    setVisible(enabled, cutHeight = 1.2, options = {}) {
      const height = Number.isFinite(cutHeight)
        ? Math.max(0.1, Math.min(level.ceilingHeight, cutHeight))
        : 1.2;
      for (const mesh of meshes) {
        mesh.position.y = level.elevation + height - 0.012;
        mesh.setEnabled(enabled && options.markers !== false);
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
      capMaterial.dispose();
    },
  };
}
