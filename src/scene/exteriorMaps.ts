import { MapSet } from './mapSet';
import {
  averageGain,
  fbm,
  hash,
  normalFromHeight,
  smoothstep,
  type SurfaceMapData,
} from './surfaceMaps';

/**
 * Procedural maps of the ground, the roof and the render, free of Babylon like
 * `surfaceMaps.ts` so a worker can run them. Each constant is the span of one tile in metres.
 *
 * The lawn albedo spans 16 m so its patches never repeat within a plot's width; its detail map
 * adds the blades at a scale that does not divide 16 m, so the two repeats never line up.
 */
export const LAWN_TILE = 16;
export const LAWN_DETAIL_TILE = 0.73;
/** 23 × 33 cm slates with a triple lap: 11.5 cm of each course shows. */
export const SLATE_TILE = 2.76;
export const GRAVEL_TILE = 1.7;
export const RENDER_TILE = 0.8;
const LAWN_SIZE = 512;
const LAWN_DETAIL_SIZE = 512;
const SLATE_SIZE = 1024;
const SLATE_COURSES = 24;
const SLATES_PER_COURSE = 12;
const GRAVEL_SIZE = 1024;
const RENDER_SIZE = 512;

const byte = (value: number) => Math.max(0, Math.min(255, Math.round(value)));

/** A seeded sequence in [0, 1), for shapes scattered over a tile. */
function sequence(seed: number) {
  let n = 0;
  return () => hash(n++, 0, seed);
}

/** Lawn colour, in sRGB bytes: soft patches of denser and drier grass, and a fine grain. */
function lawnAlbedo(size: number): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const patch = fbm(u, v, 3, 3, 4, 131);
      const dry = smoothstep(0.5, 0.75, fbm(u, v, 5, 5, 3, 137));
      const grain = fbm(u, v, 128, 128, 2, 139);
      const shade = 1 + (patch - 0.5) * 0.3 + (grain - 0.5) * 0.1;
      const offset = (y * size + x) * 4;
      data[offset] = byte(132 * shade + dry * 10);
      data[offset + 1] = byte(164 * shade + dry * 3);
      data[offset + 2] = byte(98 * shade - dry * 4);
      data[offset + 3] = 255;
    }
  }
  return data;
}

/**
 * Grass blades lying every way over dark hollows, as a Babylon detail map: red is an albedo
 * offset, green and alpha the normal's Y and X, blue a roughness offset, all neutral at 0.5.
 */
function lawnDetail(size: number): Uint8Array {
  const texels = size * size;
  const height = new Float32Array(texels);
  const shade = new Float32Array(texels).fill(0.25);
  const next = sequence(151);
  const blades = 5200;
  for (let n = 0; n < blades; n++) {
    // Later blades lie on top, brighter: the hollows between them stay in shadow.
    const rank = n / blades;
    let x = next() * size;
    let y = next() * size;
    let angle = next() * Math.PI * 2;
    const bend = (next() - 0.5) * 0.05;
    const length = size * (0.05 + next() * 0.07);
    const width = size * (0.0022 + next() * 0.0016);
    const tone = 0.3 + rank * 0.4 + (next() - 0.5) * 0.3;
    for (let step = 0; step < length; step++) {
      const half = width * (1 - (step / length) ** 2);
      const reach = Math.ceil(half);
      for (let side = -reach; side <= reach; side++) {
        const px = (Math.round(x - Math.sin(angle) * side) + size * 2) % size;
        const py = (Math.round(y + Math.cos(angle) * side) + size * 2) % size;
        const i = py * size + px;
        height[i] = rank * 0.7 + 0.3 * (1 - Math.abs(side) / (reach + 1));
        shade[i] = tone * (0.75 + 0.35 * (step / length));
      }
      x += Math.cos(angle);
      y += Math.sin(angle);
      angle += bend;
    }
  }
  return detailMap(size, shade, height, 1.6, 210, 60);
}

/** Packs a tone and a relief into Babylon's detail layout, centred so the mean stays neutral. */
function detailMap(
  size: number,
  shade: Float32Array,
  height: Float32Array,
  relief: number,
  contrast: number,
  roughness: number,
): Uint8Array {
  let mean = 0;
  for (const value of shade) mean += value;
  mean /= shade.length;
  const normal = normalFromHeight(height, size, relief);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const delta = shade[i] - mean;
    data[i * 4] = byte(128 + delta * contrast);
    data[i * 4 + 1] = normal[i * 4 + 1];
    data[i * 4 + 2] = byte(128 - delta * roughness);
    data[i * 4 + 3] = normal[i * 4];
  }
  return data;
}

/**
 * Slate roof, with the texture's v running up the slope: each course lies on the one below, so
 * the surface steps up at every butt and thins towards the next one. Every slate has its own
 * tone, tilt and slightly uneven butt, which is what makes a roof read as laid by hand.
 */
function slate(size: number): { albedo: Uint8Array; height: Float32Array } {
  const albedo = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  const courseHeight = size / SLATE_COURSES;
  const slateWidth = size / SLATES_PER_COURSE;
  for (let y = 0; y < size; y++) {
    const course = Math.floor(y / courseHeight);
    const stagger = course % 2 ? slateWidth / 2 : 0;
    /** 0 at the exposed butt (bottom edge of the course), 1 under the next course. */
    const up = y / courseHeight - course;
    for (let x = 0; x < size; x++) {
      const along = (x - stagger + size) % size;
      const piece = Math.floor(along / slateWidth);
      const inside = along - piece * slateWidth;
      const joint = Math.min(inside, slateWidth - inside);
      const u = x / size;
      const v = y / size;
      const grain = fbm(u, v, 96, 192, 2, 173) - 0.5;
      // A two-texel bevel at the butt keeps the step from aliasing into stairs.
      const butt = Math.min(1, (up * courseHeight) / 2);
      const groove = Math.min(1, joint / 1.6);
      const tilt = (hash(course, piece, 167) - 0.5) * 0.16;
      const i = y * size + x;
      height[i] = (0.62 - up * 0.3 + tilt + grain * 0.12) * groove * butt;
      const own = hash(course, piece, 179);
      const weathered = fbm(u, v, 4, 4, 3, 181) - 0.5;
      const tone =
        (0.76 + own * 0.12 + weathered * 0.12 + grain * 0.1) *
        (0.55 + 0.45 * groove) *
        // The next course throws its shadow on the top of this one.
        (1 - 0.35 * smoothstep(0.82, 1, up));
      // A few slates lean to green or violet, as they come out of the quarry.
      const hue = (hash(course, piece, 187) - 0.5) * 0.05;
      albedo[i * 4] = byte(255 * tone * (1 + hue));
      albedo[i * 4 + 1] = byte(255 * tone);
      albedo[i * 4 + 2] = byte(255 * tone * (1 + hue * 0.6));
      albedo[i * 4 + 3] = 255;
    }
  }
  return { albedo, height };
}

/** Compacted crushed stone: graded angular chips, from fines to 4 cm, bedded in their own dust. */
function gravel(size: number): { albedo: Uint8Array; height: Float32Array } {
  const height = new Float32Array(size * size);
  const tone = new Float32Array(size * size);
  const warmth = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const dust = fbm(x / size, y / size, 170, 170, 2, 223);
      height[i] = dust * 0.18;
      tone[i] = 0.7 + (dust - 0.5) * 0.3;
    }
  const next = sequence(227);
  // Small chips first: the large ones stand proud of them.
  for (const { count, min, max } of [
    { count: 15000, min: 2, max: 4 },
    { count: 3400, min: 4, max: 8 },
    { count: 420, min: 8, max: 13 },
  ])
    for (let n = 0; n < count; n++) {
      const cx = Math.floor(next() * size);
      const cy = Math.floor(next() * size);
      const radius = min + next() * (max - min);
      const flat = 0.6 + next() * 0.4;
      const turn = next() * Math.PI;
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      const facet = next() * Math.PI * 2;
      const shade = 0.72 + next() * 0.24;
      const hue = next() - 0.5;
      const reach = Math.ceil(radius);
      for (let dy = -reach; dy <= reach; dy++)
        for (let dx = -reach; dx <= reach; dx++) {
          const lx = Math.abs(dx * cos + dy * sin) / radius;
          const ly = Math.abs(dy * cos - dx * sin) / (radius * flat);
          // Between a square and an octagon: crushed stone has corners, pebbles do not.
          const edge = Math.max(lx, ly, (lx + ly) * 0.72);
          if (edge >= 1) continue;
          const i = ((cy + dy + size) % size) * size + ((cx + dx + size) % size);
          const slope = (dx * Math.cos(facet) + dy * Math.sin(facet)) / radius;
          height[i] = 0.2 + (radius / 13) * 0.6 * Math.min(1, (1 - edge) * 3) + slope * 0.08;
          tone[i] = shade * (0.72 + 0.28 * Math.min(1, (1 - edge) * 3)) + slope * 0.05;
          warmth[i] = hue;
        }
    }
  const albedo = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    albedo[i * 4] = byte(255 * tone[i] * (1 + warmth[i] * 0.05));
    albedo[i * 4 + 1] = byte(255 * tone[i]);
    albedo[i * 4 + 2] = byte(255 * tone[i] * (1 - warmth[i] * 0.12));
    albedo[i * 4 + 3] = 255;
  }
  return { albedo, height };
}

/** Scraped render: a tight sandy face, torn into small pits where the scraper pulled a grain. */
function renderHeight(size: number): Float32Array {
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const sand = fbm(u, v, 110, 110, 2, 233);
      const pits = smoothstep(0.6, 0.78, fbm(u, v, 56, 56, 2, 239));
      height[y * size + x] = sand * 0.55 - pits * 0.6;
    }
  return height;
}

export interface ExteriorMaps {
  lawnAlbedo: SurfaceMapData;
  lawnDetail: SurfaceMapData;
  slateAlbedo: SurfaceMapData;
  slateNormal: SurfaceMapData;
  gravelAlbedo: SurfaceMapData;
  gravelNormal: SurfaceMapData;
  renderNormal: SurfaceMapData;
}

/** `gain` of the slate and gravel albedos, known before their pixels are. */
export const SLATE_GAIN = 1.732;
export const GRAVEL_GAIN = 1.935;

function generateExteriorMaps(): ExteriorMaps {
  const tinted = (size: number, data: Uint8Array) => ({ size, data, gain: averageGain(data) });
  const slates = slate(SLATE_SIZE);
  const stones = gravel(GRAVEL_SIZE);
  return {
    lawnAlbedo: { size: LAWN_SIZE, data: lawnAlbedo(LAWN_SIZE) },
    lawnDetail: { size: LAWN_DETAIL_SIZE, data: lawnDetail(LAWN_DETAIL_SIZE) },
    slateAlbedo: tinted(SLATE_SIZE, slates.albedo),
    slateNormal: { size: SLATE_SIZE, data: normalFromHeight(slates.height, SLATE_SIZE, 1.6) },
    gravelAlbedo: tinted(GRAVEL_SIZE, stones.albedo),
    gravelNormal: { size: GRAVEL_SIZE, data: normalFromHeight(stones.height, GRAVEL_SIZE, 2.2) },
    renderNormal: {
      size: RENDER_SIZE,
      data: normalFromHeight(renderHeight(RENDER_SIZE), RENDER_SIZE, 1.6),
    },
  };
}

export const exteriorMaps = new MapSet<ExteriorMaps>(generateExteriorMaps, {
  lawnAlbedo: LAWN_SIZE,
  lawnDetail: LAWN_DETAIL_SIZE,
  slateAlbedo: SLATE_SIZE,
  slateNormal: SLATE_SIZE,
  gravelAlbedo: GRAVEL_SIZE,
  gravelNormal: GRAVEL_SIZE,
  renderNormal: RENDER_SIZE,
});
