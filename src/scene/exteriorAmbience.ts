import { twilight } from '../model/solar';
import type { Scene } from '@babylonjs/core/scene';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { createInteriorEnvironment, environmentData } from './interiorAmbience';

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
  // The same sky by night: dim, and blue.
  const [red, green, blue] = [0.09, 0.14, 0.28].map((night) => night + (1 - night) * phase);
  return [
    red * (0.62 - 0.36 * zenith - 0.36 * ground) + lobe,
    green * (0.65 - 0.32 * zenith - 0.41 * ground) + lobe * 0.95,
    blue * (0.69 - 0.27 * zenith - 0.49 * ground) + lobe * 0.86,
  ];
}

// Keep only the last sky's CPU data. The GPU texture still belongs to each scene.
let sky: { sun: Vector3; data: ReturnType<typeof environmentData> } | undefined;

export function skyData(lightDirection: Vector3) {
  const sun = lightDirection.normalizeToNew().negate();
  if (!sky?.sun.equals(sun))
    sky = { sun, data: environmentData((x, y, z) => exteriorRadiance(x, y, z, sun)) };
  return sky.data;
}

export function createExteriorEnvironment(scene: Scene, lightDirection: Vector3) {
  const texture = createInteriorEnvironment(scene, skyData(lightDirection));
  if (texture) texture.name = 'exterior-sky';
  return texture;
}
