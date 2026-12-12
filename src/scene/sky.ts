import { Layer } from '@babylonjs/core/Layers/layer';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';

/**
 * The sky behind Vue 3D (coupe and maison fermée) and the windows of Visite, drawn inside the
 * canvas as a background layer. It is a screen-space gradient, so it stays out
 * of a headset, where it would turn with the head, and out of the plan. It cannot be a CSS background: the canvas clears to a light grey with a
 * zero alpha, which the browser composites as premultiplied, so it adds that
 * grey to whatever is behind it and washes it out. Inside the canvas, the PNG
 * export captures it like the rest of the scene. Every stop stays at or below
 * 0.9, under the orbit bloom threshold, so the sky never blooms. Layers skip the
 * materials' tone mapping, so the stops are the sRGB colours shown.
 */
export const SKY_STOPS: ReadonlyArray<readonly [offset: number, color: string]> = [
  [0, '#b9cddd'],
  [0.55, '#dbe3e5'],
  [1, '#e5e5dc'],
];

/**
 * Brightness of the sky seen through the windows in Visite. The visit blooms
 * above 0.9 so that its view through the bay window glows; the sky's horizon
 * (luminance 0.88) crosses that at 1.06, its blue zenith (about 0.75) does not.
 */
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

/**
 * The gradient as an opaque one-column RGBA texture, in GL row order: row 0 is
 * the bottom of the screen (the horizon stop, offset 1), the last row its top
 * (the zenith stop, offset 0). The layer samples v = 0 at the bottom, and no
 * flip is asked for on upload.
 */
export function skyPixels(rows = SKY_ROWS): Uint8Array {
  const data = new Uint8Array(rows * 4);
  for (let row = 0; row < rows; row++) {
    const t = rows === 1 ? 0 : 1 - row / (rows - 1);
    const next = SKY_STOPS.findIndex(([offset]) => offset >= t);
    const [from, to] =
      next <= 0 ? [SKY_STOPS[0], SKY_STOPS[0]] : [SKY_STOPS[next - 1], SKY_STOPS[next]];
    const span = to[0] - from[0];
    const k = span > 0 ? (t - from[0]) / span : 0;
    const a = rgb(from[1]);
    const b = rgb(to[1]);
    for (let c = 0; c < 3; c++) data[row * 4 + c] = Math.round(a[c] + (b[c] - a[c]) * k);
    data[row * 4 + 3] = 255;
  }
  return data;
}

/**
 * A full-screen background layer showing the sky, disabled until the viewer
 * turns it on. Belongs to the scene and goes with it.
 */
export function createSkyLayer(scene: Scene): Layer {
  const texture = RawTexture.CreateRGBATexture(
    skyPixels(),
    1,
    SKY_ROWS,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  texture.name = 'sky-gradient';
  texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  const layer = new Layer('sky', null, scene, true);
  layer.texture = texture;
  layer.isEnabled = false;
  return layer;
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
  const smoothstep = (edge0: number, edge1: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  };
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
 * onto an empty void beyond the parcel while keeping Vue 3D cutaway floating.
 */
export function createWalkHorizon(
  scene: Scene,
  center: readonly [number, number],
  groundY: number,
): Mesh {
  const texture = RawTexture.CreateRGBATexture(
    horizonPixels(),
    HORIZON_SIZE,
    HORIZON_SIZE,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  texture.name = 'walk-horizon-gradient';
  texture.hasAlpha = true;
  texture.wrapU = Texture.CLAMP_ADDRESSMODE;
  texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  const material = new StandardMaterial('walk-horizon', scene);
  material.diffuseTexture = texture;
  material.useAlphaFromDiffuseTexture = true;
  material.diffuseColor = Color3.White();
  material.emissiveColor = Color3.White();
  material.specularColor = Color3.Black();
  material.disableLighting = true;
  material.fogEnabled = false;
  material.backFaceCulling = false;
  const disc = CreateDisc('walk-horizon', { radius: 220, tessellation: 48 }, scene);
  disc.position.set(center[0], groundY, center[1]);
  disc.rotation.x = Math.PI / 2;
  disc.material = material;
  disc.isPickable = false;
  disc.checkCollisions = false;
  disc.receiveShadows = false;
  disc.metadata = { kind: 'walk-horizon' };
  disc.freezeWorldMatrix();
  disc.setEnabled(false);
  return disc;
}
