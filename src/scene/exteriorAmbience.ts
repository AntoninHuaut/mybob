import { twilight } from './solar';
import type { Scene } from '@babylonjs/core/scene';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { createInteriorEnvironment } from './interiorAmbience';

/** Incoming sky direction; the directional light points in the opposite direction. */
export function exteriorRadiance(
  x: number,
  y: number,
  z: number,
  sun: { x: number; y: number; z: number },
): [number, number, number] {
  const length = Math.hypot(x, y, z) || 1;
  const ny = y / length;
  const zenith = Math.max(0, ny);
  const ground = Math.max(0, -ny);
  const dot = Math.max(0, (x * sun.x + y * sun.y + z * sun.z) / length);
  const phase = twilight((Math.asin(Math.min(1, Math.max(-1, sun.y))) * 180) / Math.PI);
  const lobe = sun.y > 0 ? 6 * Math.max(0, 2 * phase - 1) * Math.pow(dot, 256) : 0;
  const daylight = 0.08 + 0.92 * phase;
  return [
    daylight * (0.62 - 0.36 * zenith - 0.36 * ground) + lobe,
    daylight * (0.65 - 0.32 * zenith - 0.41 * ground) + lobe * 0.95,
    daylight * (0.69 - 0.27 * zenith - 0.49 * ground) + lobe * 0.86,
  ];
}
export function createExteriorEnvironment(scene: Scene, lightDirection: Vector3) {
  const sun = lightDirection.normalizeToNew().negate();
  const texture = createInteriorEnvironment(scene, (x, y, z) => exteriorRadiance(x, y, z, sun));
  if (texture) texture.name = 'exterior-sky';
  return texture;
}
