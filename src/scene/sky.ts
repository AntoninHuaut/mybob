import { Layer } from '@babylonjs/core/Layers/layer';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { twilight } from '../model/solar';
import type { Point2 } from '../model/types';
import { smoothstep } from './surfaceMaps';
import { triangulateRings } from './triangulate';

/**
 * The sky behind the windows of Visite, drawn inside the canvas (why: docs/EXTERIOR.md).
 * Layers skip the materials' tone mapping: the stops are the sRGB colours shown.
 */
export const SKY_STOPS: ReadonlyArray<readonly [offset: number, color: string]> = [
  [0, '#b9cddd'],
  [0.55, '#dbe3e5'],
  [1, '#e5e5dc'],
];

type SkyStops = typeof SKY_STOPS;

/** Vue 3D by day shows the house as a model on a table: a warm studio backdrop, no sky. */
export const BACKDROP_STOPS: SkyStops = [
  [0, '#e9ece6'],
  [0.55, '#f3f2ec'],
  [1, '#f7f6f1'],
];

const GOLDEN_STOPS: SkyStops = [
  [0, '#8ea6c4'],
  [0.55, '#dcc3ae'],
  [1, '#e5b48c'],
];
const NIGHT_STOPS: SkyStops = [
  [0, '#0c1430'],
  [0.55, '#1b2a50'],
  [1, '#2e4068'],
];

/** The background around a sun at this altitude: `high` by day, warm near the horizon, deep blue at night. */
export function skyStops(altitudeDeg?: number, high: SkyStops = SKY_STOPS): SkyStops {
  if (altitudeDeg === undefined) return high;
  const golden = 1 - smoothstep(8, 17, altitudeDeg);
  const day = twilight(altitudeDeg);
  return high.map(([offset, color], i) => {
    const near = mixHex(color, GOLDEN_STOPS[i][1], golden);
    return [offset, mixHex(NIGHT_STOPS[i][1], near, day)] as const;
  });
}

/** How far the night has come, from 0 (day, or the standard light) to 1. */
export function nightShare(altitudeDeg?: number): number {
  return altitudeDeg === undefined ? 0 : 1 - twilight(altitudeDeg);
}

/** Dark enough for stars, and for the interface to take its night colours. */
export const isDarkSky = (altitudeDeg?: number) => nightShare(altitudeDeg) > 0.6;

/** What the night leaves of an unlit colour drawn against the sky: dim and blue, never black. */
export function nightTint(altitudeDeg?: number): Color3 {
  const day = altitudeDeg === undefined ? 1 : twilight(altitudeDeg);
  return Color3.Lerp(new Color3(0.2, 0.28, 0.47), Color3.White(), day);
}

/** The same for the cut face of Vue 3D's lowered walls: as light as the tops the moon lights beside it. */
export function cutTint(altitudeDeg?: number): Color3 {
  const day = altitudeDeg === undefined ? 1 : twilight(altitudeDeg);
  return Color3.Lerp(new Color3(0.6, 0.66, 0.84), Color3.White(), day);
}

/** Brightness of the sky seen through the windows in Visite: a pale daylight, short of white. */
export const WALK_SKY_GAIN = 1.06;

/** Rows of the gradient texture; linear filtering smooths between them. */
const SKY_ROWS = 64;

function rgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16)) as [
    number,
    number,
    number,
  ];
}

const mixHex = (from: string, to: string, k: number) =>
  Color3.Lerp(Color3.FromHexString(from), Color3.FromHexString(to), k).toHexString().toLowerCase();

/**
 * The gradient as an opaque one-column RGBA texture, in GL row order: row 0 is
 * the bottom of the screen (the horizon stop, offset 1), the last row its top
 * (the zenith stop, offset 0). The layer samples v = 0 at the bottom, and no
 * flip is asked for on upload.
 */
export function skyPixels(rows = SKY_ROWS, stops: SkyStops = SKY_STOPS): Uint8Array {
  const data = new Uint8Array(rows * 4);
  for (let row = 0; row < rows; row++) {
    const t = rows === 1 ? 0 : 1 - row / (rows - 1);
    const next = stops.findIndex(([offset]) => offset >= t);
    const [from, to] = next <= 0 ? [stops[0], stops[0]] : [stops[next - 1], stops[next]];
    const span = to[0] - from[0];
    const k = span > 0 ? (t - from[0]) / span : 0;
    const a = rgb(from[1]);
    const b = rgb(to[1]);
    for (let c = 0; c < 3; c++) data[row * 4 + c] = Math.round(a[c] + (b[c] - a[c]) * k);
    data[row * 4 + 3] = 255;
  }
  return data;
}

/** A clamped, filtered 2D RGBA texture from generated pixels; the sky never repeats. */
function clampTexture(
  name: string,
  pixels: Uint8Array,
  width: number,
  height: number,
  scene: Scene,
): RawTexture {
  const texture = RawTexture.CreateRGBATexture(
    pixels,
    width,
    height,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  texture.name = name;
  texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  return texture;
}

/**
 * A full-screen background layer showing the sky, disabled until the viewer
 * turns it on. Belongs to the scene and goes with it.
 */
export function createSkyLayer(scene: Scene): Layer {
  const texture = clampTexture('sky-gradient', skyPixels(), 1, SKY_ROWS, scene);
  const layer = new Layer('sky', null, scene, true);
  layer.texture = texture;
  layer.isEnabled = false;
  return layer;
}

/** Repaints the gradient for a sun at this altitude; plain `high` without one. */
export function paintSky(layer: Layer, altitudeDeg?: number, high = SKY_STOPS): void {
  (layer.texture as RawTexture | null)?.update(skyPixels(SKY_ROWS, skyStops(altitudeDeg, high)));
}

const HORIZON_SIZE = 64;

/**
 * Radial outdoor ground fade for Visite windows: muted meadow near the house blending into
 * soft mist and sky horizon before reaching transparent edges, avoiding a sharp disc rim.
 */
export function horizonPixels(size = HORIZON_SIZE): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  const meadow = rgb('#9aa888');
  const mist = rgb('#cfd8d4');
  const horizon = rgb('#e5e5dc');
  const mix = (a: [number, number, number], b: [number, number, number], k: number, c: number) =>
    Math.round(a[c] + (b[c] - a[c]) * k);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = ((x + 0.5) / size) * 2 - 1;
      const ny = ((y + 0.5) / size) * 2 - 1;
      const r = Math.hypot(nx, ny);
      const idx = (y * size + x) * 4;
      if (r <= 0.62) {
        const k = smoothstep(0.28, 0.62, r);
        for (let c = 0; c < 3; c++) data[idx + c] = mix(meadow, mist, k, c);
      } else {
        const k = smoothstep(0.62, 0.85, r);
        for (let c = 0; c < 3; c++) data[idx + c] = mix(mist, horizon, k, c);
      }
      const fade = 1 - smoothstep(0.65, 0.98, r);
      data[idx + 3] = Math.round(255 * fade);
    }
  }
  return data;
}

/**
 * Lightweight unlit ground horizon disc visible only in Visite so windows never look out
 * onto an empty void beyond the parcel while keeping Vue 3D cutaway floating. The house
 * footprint is cut out as a hole so lowered rooms (such as garages) are never covered.
 */
export function createWalkHorizon(
  scene: Scene,
  center: readonly [number, number],
  groundY: number,
  cutout?: readonly Point2[],
): Mesh {
  const texture = clampTexture(
    'walk-horizon-gradient',
    horizonPixels(),
    HORIZON_SIZE,
    HORIZON_SIZE,
    scene,
  );
  texture.hasAlpha = true;
  const material = new StandardMaterial('walk-horizon', scene);
  material.diffuseTexture = texture;
  material.useAlphaFromDiffuseTexture = true;
  material.diffuseColor = Color3.White();
  material.emissiveColor = Color3.White();
  material.specularColor = Color3.Black();
  material.disableLighting = true;
  material.fogEnabled = false;
  material.backFaceCulling = false;
  const rawHole =
    cutout &&
    cutout.length >= 4 &&
    cutout[0][0] === cutout[cutout.length - 1][0] &&
    cutout[0][1] === cutout[cutout.length - 1][1]
      ? cutout.slice(0, -1)
      : (cutout ?? []);
  const maxCutout = rawHole.reduce(
    (max, [x, z]) => Math.max(max, Math.hypot(x - center[0], z - center[1])),
    0,
  );
  const radius = Math.max(220, maxCutout + 160);
  const segments = 48;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const outline: Point2[] = [];
  const hole: Point2[] = [];
  const pushVertex = (point: Point2) => {
    const [lx, lz] = point;
    positions.push(lx, 0, lz);
    normals.push(0, 1, 0);
    uvs.push(0.5 + lx / (2 * radius), 0.5 + lz / (2 * radius));
  };
  for (let i = 0; i < segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    const point: Point2 = [radius * Math.cos(angle), radius * Math.sin(angle)];
    outline.push(point);
    pushVertex(point);
  }
  if (rawHole.length >= 3)
    for (const [x, z] of rawHole) {
      const point: Point2 = [x - center[0], z - center[1]];
      hole.push(point);
      pushVertex(point);
    }
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.uvs = uvs;
  data.indices = triangulateRings(hole.length >= 3 ? [outline, hole] : [outline]);
  const disc = new Mesh('walk-horizon', scene);
  data.applyToMesh(disc);
  disc.position.set(center[0], groundY, center[1]);
  disc.material = material;
  disc.isPickable = false;
  disc.checkCollisions = false;
  disc.receiveShadows = false;
  disc.metadata = { kind: 'walk-horizon' };
  disc.freezeWorldMatrix();
  disc.setEnabled(false);
  return disc;
}
