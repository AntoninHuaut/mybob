import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { Wall } from '../model/types';
import { alongWall } from '../model/geometry';
import { SHUTTER_RAIL, shutterFoot, TrimBuilder, type OpeningTrim } from './exteriorDetails';

const SLAT = 0.045;
const JOINT = 0.005;
/** How far the clickable zone stands out of the wall, past its paint, render and surround. */
const ZONE_CLEARANCE = 0.05;

/** The roller shutter of one window, bay or French window, toggled like a door from the wall above it. */
export interface ShutterInstance {
  id: string;
  curtain: Mesh;
  /** Never drawn, only picked: the wall above the opening, on both faces. */
  zone?: Mesh;
  /** 0 raised, 1 lowered. */
  progress: number;
  target: number;
  top: number;
  travel: number;
  /** Vertex positions of the lowered curtain. */
  lowered: Float32Array;
}

export function rollerShutter(
  wall: Wall,
  wallTop: number,
  at: (along: number, up: number, out: number) => [number, number, number],
  trim: OpeningTrim,
  color: string,
  scene: Scene,
): ShutterInstance {
  const { opening, start, end, top, reveal } = trim;
  const id = `shutter:${opening.id}`;
  const sill = shutterFoot(trim);
  const width: [number, number] = [start + SHUTTER_RAIL, end - SHUTTER_RAIL];
  const slats = new TrimBuilder();
  const shade = Color3.FromHexString(color).scale(0.72).toHexString();
  // Within the depth of the fixed last slat, so the two never share a face.
  for (let up = sill; up < top; up += SLAT) {
    const joint = Math.min(top, up + SLAT - JOINT);
    slats.box(at, width, [up, joint], [0.005 - reveal, 0.017 - reveal], color);
    const recess: [number, number] = [0.009 - reveal, 0.013 - reveal];
    slats.box(at, width, [joint, Math.min(top, up + SLAT)], recess, shade);
  }
  const curtain = slats.build(`shutter-curtain:${opening.id}`, scene, true)!;
  const shutter: ShutterInstance = {
    id,
    curtain,
    progress: 0,
    target: 0,
    top,
    travel: top - sill,
    lowered: Float32Array.from(curtain.getVerticesData(VertexBuffer.PositionKind)!),
  };
  if (wallTop - top > 0.02) {
    const zone = CreateBox(
      `shutter-zone:${opening.id}`,
      {
        width: end - start,
        height: wallTop - top,
        depth: wall.thickness + 2 * ZONE_CLEARANCE,
      },
      scene,
    );
    const [x, z] = alongWall(wall, (start + end) / 2, 0);
    zone.position.set(x, (top + wallTop) / 2, z);
    zone.rotation.y = -Math.atan2(wall.end[1] - wall.start[1], wall.end[0] - wall.start[0]);
    // No camera draws layer 0, but picking ignores layers.
    zone.layerMask = 0;
    shutter.zone = zone;
  }
  return shutter;
}

/** Slides the slats down from the lintel; those still rolled up are flattened against it. */
export function poseShutter(shutter: ShutterInstance) {
  const { curtain, lowered, top, travel, progress } = shutter;
  const raised = (1 - progress) * travel;
  const positions = lowered.slice();
  for (let i = 1; i < positions.length; i += 3) positions[i] = Math.min(top, positions[i] + raised);
  curtain.updateVerticesData(VertexBuffer.PositionKind, positions, true);
  // The matrix is frozen: nothing else moves the new bounds into the world.
  const world = curtain.getWorldMatrix();
  curtain.getBoundingInfo().update(world);
  for (const part of curtain.subMeshes) part.updateBoundingInfo(world);
  curtain.isVisible = progress > 0.001;
  // Babylon caches collision vertices per world matrix: only the lowered pose may collide.
  curtain.checkCollisions = progress > 0.999;
}
