/**
 * Procedural relief and roughness for the four surfaces the visit is made of.
 *
 * Everything here is generated, never loaded: the public build stays
 * self-contained, and a texture that is a function of a seed cannot drift from
 * the material it belongs to. The pixel data is computed once per session and
 * cached — a project switch rebuilds the scene and the materials, but the noise
 * is the same, so only the GPU upload is repeated.
 */

/** Plaster is a millimetre of relief, not a centimetre: 1 m per tile is plenty. */
const PLASTER_SIZE = 256;
/** The parquet tile is 4.8 × 3.2 m, so it needs the resolution to show its joints. */
const WOOD_SIZE = 512;
const CONCRETE_SIZE = 256;
const METAL_SIZE = 256;

/**
 * Exterior maps. The lawn albedo spans 16 m so its 4–8 m patches never repeat
 * within a plot's width; the detail map adds the grain at 0.73 m, a scale that
 * does not divide 16 m, so the two repeats never line up. Slates come in 0.2 m
 * courses of 0.3 m slates; the 1.2 m tile holds an even number of courses so the
 * stagger continues across the seam.
 */
export const LAWN_TILE = 16;
export const LAWN_DETAIL_TILE = 0.73;
export const SLATE_TILE = 1.2;
const LAWN_SIZE = 512;
const LAWN_DETAIL_SIZE = 256;
const SLATE_SIZE = 256;
const SLATE_COURSES = 6;
const SLATES_PER_COURSE = 4;

/** Plank layout of the parquet albedo, in texels of a 512 px tile. */
const WOOD_PLANK_WIDTH = 128;
const WOOD_PLANK_HEIGHT = 32;

/** A deterministic hash on the integer lattice, in [0, 1). */
export function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Value noise on a lattice that wraps every `periodX` × `periodY` cells, so the
 * tile is seamless: a visible seam on a wall is worse than no relief at all.
 */
function noise(x: number, y: number, periodX: number, periodY: number, seed: number): number {
  // Callers only ever pass 0 <= x < periodX, so the low cell needs no wrap and
  // the high one only wraps on the last cell. Two modulos per texel, not four.
  const xi = x | 0;
  const yi = y | 0;
  const xf = x - xi;
  const yf = y - yi;
  const x0 = xi;
  const x1 = xi + 1 === periodX ? 0 : xi + 1;
  const y0 = yi;
  const y1 = yi + 1 === periodY ? 0 : yi + 1;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const top = hash(x0, y0, seed) * (1 - u) + hash(x1, y0, seed) * u;
  const bottom = hash(x0, y1, seed) * (1 - u) + hash(x1, y1, seed) * u;
  return top * (1 - v) + bottom * v;
}

/**
 * Fractal sum of `noise`. Every octave doubles both periods, so the sum tiles
 * exactly like its first octave. The two periods are separate because wood grain
 * and brushed steel are stretched along one axis.
 */
export function fbm(
  x: number,
  y: number,
  periodX: number,
  periodY: number,
  octaves: number,
  seed: number,
): number {
  let sum = 0;
  let amplitude = 1;
  let total = 0;
  let px = periodX;
  let py = periodY;
  for (let octave = 0; octave < octaves; octave++) {
    sum += noise(x * px, y * py, px, py, seed + octave * 131) * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    px *= 2;
    py *= 2;
  }
  return sum / total;
}

/**
 * Tangent-space normal map from a height field, as RGBA bytes. The gradient is
 * central and wraps, so the map tiles with the height it came from.
 */
export function normalFromHeight(height: Float32Array, size: number, strength: number): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const length = Math.sqrt(dx * dx + dy * dy + 1);
      const offset = (y * size + x) * 4;
      data[offset] = Math.round((-dx / length / 2 + 0.5) * 255);
      data[offset + 1] = Math.round((-dy / length / 2 + 0.5) * 255);
      data[offset + 2] = Math.round((1 / length / 2 + 0.5) * 255);
      data[offset + 3] = 255;
    }
  }
  return data;
}

/** A single-channel field as RGBA bytes: the red channel is what the shader reads. */
export function greyFromField(field: Float32Array, size: number): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const value = Math.round(Math.max(0, Math.min(1, field[i])) * 255);
    data[i * 4] = value;
    data[i * 4 + 1] = value;
    data[i * 4 + 2] = value;
    data[i * 4 + 3] = 255;
  }
  return data;
}

function plasterHeight(size: number): Float32Array {
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      height[y * size + x] = fbm(u, v, 24, 24, 3, 11) * 0.7 + fbm(u, v, 96, 96, 2, 29) * 0.3;
    }
  }
  return height;
}

function plasterRoughness(size: number): Float32Array {
  const field = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Paint is never uniformly matte: a faint drift is enough to break the flatness.
      field[y * size + x] = 0.9 + fbm(x / size, y / size, 8, 8, 3, 41) * 0.1;
    }
  }
  return field;
}

/**
 * Parquet: a chamfered joint at every plank edge, and grain stretched along the
 * plank. The joint is four texels wide, which is a three-centimetre bevel — a
 * hairline would disappear at any distance.
 */
function woodHeight(size: number): Float32Array {
  const height = new Float32Array(size * size);
  const scale = size / 512;
  const plankWidth = WOOD_PLANK_WIDTH * scale;
  const plankHeight = WOOD_PLANK_HEIGHT * scale;
  const bevel = 4 * scale;
  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / plankHeight);
    const stagger = row % 2 ? plankWidth / 2 : 0;
    for (let x = 0; x < size; x++) {
      const acrossJoint = Math.min(y % plankHeight, plankHeight - (y % plankHeight));
      const along = (x - stagger + size * 2) % plankWidth;
      const alongJoint = Math.min(along, plankWidth - along);
      const joint = Math.min(acrossJoint, alongJoint);
      const groove = Math.min(1, joint / bevel);
      const grain =
        fbm(x / size, y / size, 2, 48, 3, 7) * 0.7 + fbm(x / size, y / size, 1, 12, 2, 19) * 0.3;
      height[y * size + x] = grain * groove;
    }
  }
  return height;
}

/**
 * Roughness of the parquet, plank by plank: a varnished board and a worn one do
 * not reflect the same way, and that variation is what stops the floor reading
 * as one uniform matte sheet.
 */
function woodRoughness(size: number): Float32Array {
  const field = new Float32Array(size * size);
  const scale = size / 512;
  const plankWidth = WOOD_PLANK_WIDTH * scale;
  const plankHeight = WOOD_PLANK_HEIGHT * scale;
  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / plankHeight);
    const stagger = row % 2 ? plankWidth / 2 : 0;
    for (let x = 0; x < size; x++) {
      const column = Math.floor((x - stagger + size * 2) / plankWidth);
      const plank = hash(row, column, 53);
      const grain = fbm(x / size, y / size, 2, 48, 2, 61);
      field[y * size + x] = 0.68 + plank * 0.24 + grain * 0.08;
    }
  }
  return field;
}

function concreteHeight(size: number): Float32Array {
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      height[y * size + x] = fbm(u, v, 16, 16, 4, 71) * 0.8 + fbm(u, v, 64, 64, 2, 83) * 0.2;
    }
  }
  return height;
}

function concreteRoughness(size: number): Float32Array {
  const field = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      field[y * size + x] = 0.88 + fbm(x / size, y / size, 16, 16, 3, 97) * 0.12;
    }
  }
  return field;
}

/** Brushed steel: the grain runs one way only, which is what makes it read as brushed. */
function metalHeight(size: number): Float32Array {
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      height[y * size + x] = fbm(x / size, y / size, 2, 128, 3, 101);
    }
  }
  return height;
}

function metalRoughness(size: number): Float32Array {
  const field = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      field[y * size + x] = 0.62 + fbm(x / size, y / size, 2, 128, 3, 113) * 0.38;
    }
  }
  return field;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Lawn colour, in sRGB bytes around the green the lawn always had: broad patches
 * of denser and sparser grass, drier yellowish zones, and a fine grain. One tile
 * covers `LAWN_TILE` metres.
 */
function lawnAlbedo(size: number): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const patch = fbm(u, v, 2, 2, 3, 131);
      const dry = smoothstep(0.52, 0.72, fbm(u, v, 3, 3, 2, 137));
      const grain = fbm(u, v, 64, 64, 2, 139);
      const shade = 1 + (patch - 0.5) * 0.36 + (grain - 0.5) * 0.16;
      const offset = (y * size + x) * 4;
      data[offset] = Math.round(Math.min(255, 143 * shade + dry * 16));
      data[offset + 1] = Math.round(Math.min(255, 160 * shade + dry * 3));
      data[offset + 2] = Math.round(Math.min(255, Math.max(0, 112 * shade - dry * 12)));
      data[offset + 3] = 255;
    }
  }
  return data;
}

/**
 * Babylon's detail map packs four channels: red is an albedo offset, green and
 * alpha the normal's Y and X, blue a roughness offset, all neutral at 0.5. Grass
 * clumps are a few centimetres across at `LAWN_DETAIL_TILE` metres per tile.
 */
function lawnDetail(size: number): Uint8Array {
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      height[y * size + x] = fbm(u, v, 24, 24, 3, 151) * 0.6 + fbm(u, v, 96, 96, 2, 157) * 0.4;
    }
  }
  const normal = normalFromHeight(height, size, 3);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const relief = height[i] - 0.5;
    data[i * 4] = Math.round(128 + relief * 90);
    data[i * 4 + 1] = normal[i * 4 + 1];
    // Clump tops catch the light and read slightly smoother than the hollows.
    data[i * 4 + 2] = Math.round(128 - relief * 50);
    data[i * 4 + 3] = normal[i * 4];
  }
  return data;
}

/** Which slate a texel of the slate tile belongs to, and where in it. */
function slateAt(x: number, y: number, size: number) {
  const courseHeight = size / SLATE_COURSES;
  const slateWidth = size / SLATES_PER_COURSE;
  const course = Math.floor(y / courseHeight);
  const stagger = course % 2 ? slateWidth / 2 : 0;
  const along = (x - stagger + size) % size;
  return {
    course,
    slate: Math.floor(along / slateWidth),
    /** 0 at the exposed butt (bottom edge of the course), 1 under the next course. */
    up: (y - course * courseHeight) / courseHeight,
    /** Texels to the nearest side joint. */
    joint: Math.min(along % slateWidth, slateWidth - (along % slateWidth)),
    courseHeight,
  };
}

/**
 * Slate relief, with the texture's v running up the slope: each course lies on
 * the one below, so the surface steps up at every butt and thins towards the
 * next one; a narrow groove separates the slates of a course, and each slate
 * sits at its own slight tilt.
 */
function slateHeight(size: number): Float32Array {
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const { course, slate, up, joint, courseHeight } = slateAt(x, y, size);
      // A two-texel bevel at the butt keeps the step from aliasing into stairs.
      const butt = Math.min(1, (up * courseHeight) / 2);
      const groove = Math.min(1, joint / 1.5);
      const tilt = (hash(course, slate, 167) - 0.5) * 0.12;
      const grain = fbm(x / size, y / size, 48, 48, 2, 173) * 0.06;
      height[y * size + x] = (0.6 - up * 0.3 + tilt + grain) * groove * butt;
    }
  }
  return height;
}

function slateRoughness(size: number): Float32Array {
  const field = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const { course, slate } = slateAt(x, y, size);
      field[y * size + x] =
        0.8 + hash(course, slate, 179) * 0.14 + fbm(x / size, y / size, 12, 12, 2, 181) * 0.06;
    }
  }
  return field;
}

export interface SurfaceMapData {
  size: number;
  data: Uint8Array;
  /** Albedo maps only: scale the linear colour by this so the map's average reproduces it. */
  gain?: number;
}

export interface SurfaceMaps {
  plasterNormal: SurfaceMapData;
  plasterRoughness: SurfaceMapData;
  woodNormal: SurfaceMapData;
  woodRoughness: SurfaceMapData;
  concreteNormal: SurfaceMapData;
  concreteRoughness: SurfaceMapData;
  metalNormal: SurfaceMapData;
  metalRoughness: SurfaceMapData;
  lawnAlbedo: SurfaceMapData;
  lawnDetail: SurfaceMapData;
  slateNormal: SurfaceMapData;
  slateRoughness: SurfaceMapData;
}

let cached: SurfaceMaps | undefined;

/**
 * The pixel data, computed once. Generating it costs a few hundred milliseconds
 * of noise, which a project switch must not pay again.
 */
export function surfaceMapData(): SurfaceMaps {
  if (cached) return cached;
  cached = {
    plasterNormal: {
      size: PLASTER_SIZE,
      data: normalFromHeight(plasterHeight(PLASTER_SIZE), PLASTER_SIZE, 1.2),
    },
    plasterRoughness: {
      size: PLASTER_SIZE,
      data: greyFromField(plasterRoughness(PLASTER_SIZE), PLASTER_SIZE),
    },
    woodNormal: {
      size: WOOD_SIZE,
      data: normalFromHeight(woodHeight(WOOD_SIZE), WOOD_SIZE, 6),
    },
    woodRoughness: {
      size: WOOD_SIZE,
      data: greyFromField(woodRoughness(WOOD_SIZE), WOOD_SIZE),
    },
    concreteNormal: {
      size: CONCRETE_SIZE,
      data: normalFromHeight(concreteHeight(CONCRETE_SIZE), CONCRETE_SIZE, 4),
    },
    concreteRoughness: {
      size: CONCRETE_SIZE,
      data: greyFromField(concreteRoughness(CONCRETE_SIZE), CONCRETE_SIZE),
    },
    metalNormal: {
      size: METAL_SIZE,
      data: normalFromHeight(metalHeight(METAL_SIZE), METAL_SIZE, 3),
    },
    metalRoughness: {
      size: METAL_SIZE,
      data: greyFromField(metalRoughness(METAL_SIZE), METAL_SIZE),
    },
    lawnAlbedo: { size: LAWN_SIZE, data: lawnAlbedo(LAWN_SIZE) },
    lawnDetail: { size: LAWN_DETAIL_SIZE, data: lawnDetail(LAWN_DETAIL_SIZE) },
    slateNormal: {
      size: SLATE_SIZE,
      data: normalFromHeight(slateHeight(SLATE_SIZE), SLATE_SIZE, 3),
    },
    slateRoughness: {
      size: SLATE_SIZE,
      data: greyFromField(slateRoughness(SLATE_SIZE), SLATE_SIZE),
    },
  };
  return cached;
}

/** Furniture maps tile once per metre, on the world-scale UVs of `beveledBox`. */
const FURNITURE_SIZE = 512;
const FURNITURE_WOOD_SIZE = 2048;

const wrap = (value: number) => value - Math.floor(value);

/**
 * Wood-effect laminate along U, after a printed walnut decor: a pale ground with long soft
 * darker bands made of denser fibres, fine dark fibres, light pore flecks and a few dark lines.
 * The height, for a faint pore relief, comes at half the albedo's resolution: it is barely seen.
 */
function furnitureGrain(size: number): { albedo: Float32Array; height: Float32Array } {
  const albedo = new Float32Array(size * size);
  const half = size / 2;
  const height = new Float32Array(half * half);
  // The smooth layers vary over centimetres: drawn on a grid a quarter as fine, then
  // interpolated, which keeps the 0.5 mm map affordable in the start-up worker.
  const n = size / 4;
  const swayGrid = new Float32Array(n * n);
  const figureGrid = new Float32Array(n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = x / n,
        v0 = y / n;
      // The grain sways a few centimetres over the metre, so no line runs ruler-straight.
      const sway = (fbm(u, v0, 1, 2, 3, 191) - 0.5) * 0.05;
      swayGrid[y * n + x] = sway;
      figureGrid[y * n + x] = smoothstep(0.42, 0.78, fbm(u, wrap(v0 + sway), 1, 20, 2, 192));
    }
  const smooth = (grid: Float32Array, x: number, y: number) => {
    const gx = x / 4,
      gy = y / 4;
    const x0 = gx | 0,
      y0 = gy | 0,
      fx = gx - x0,
      fy = gy - y0;
    const x1 = (x0 + 1) % n,
      y1 = (y0 + 1) % n;
    const top = grid[y0 * n + x0] * (1 - fx) + grid[y0 * n + x1] * fx;
    return top * (1 - fy) + (grid[y1 * n + x0] * (1 - fx) + grid[y1 * n + x1] * fx) * fy;
  };
  // The fine lattices are sheared by ~0.6 cell per row, so fibre ends never line up in columns
  // across the board. Rows count per metre, not per texel: sizes hold at any resolution.
  const shear = (rows: number, cells: number) => Math.round((rows * 0.618) / cells);
  const linesShear = shear(600, 12),
    fibreShear = shear(2000, 40),
    poreShear = shear(2000, 80),
    darkShear = shear(1000, 5);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = wrap(y / size + smooth(swayGrid, x, y));
      const figure = smooth(figureGrid, x, y);
      const streak = fbm(u, v, 4, 128, 2, 193) - 0.5;
      const lines = noise(wrap(u + v * linesShear) * 12, v * 600, 12, 600, 198) - 0.5;
      const fibre = smoothstep(
        0.5,
        0.68,
        noise(wrap(u + v * fibreShear) * 40, v * 2000, 40, 2000, 194),
      );
      const pores = smoothstep(
        0.72,
        0.86,
        noise(wrap(u + v * poreShear) * 80, v * 2000, 80, 2000, 195),
      );
      const dark = smoothstep(
        0.8,
        0.95,
        noise(wrap(u + v * darkShear) * 5, v * 1000, 5, 1000, 197),
      );
      const i = y * size + x;
      albedo[i] = Math.min(
        1,
        1.01 -
          // Dark bands are drawn as denser, darker fibres, as on the print, not as a flat stain.
          figure * (0.07 + fibre * 0.14) +
          streak * 0.08 +
          lines * 0.1 -
          fibre * 0.18 +
          pores * 0.3 -
          dark * 0.2,
      );
      height[(y >> 1) * half + (x >> 1)] +=
        0.25 * (streak * 0.5 + lines * 0.3 - fibre * 0.3 - pores * 0.5 - dark * 0.4);
    }
  return { albedo, height };
}

/**
 * Second-nearest minus nearest distance to jittered points on a grid wrapping every `px` � `py`
 * cells: zero on the straight borders between cells, so it bends contours into angular kinks.
 */
function cellBorders(x: number, y: number, px: number, py: number, seed: number): number {
  const xi = Math.floor(x),
    yi = Math.floor(y);
  let f1 = Infinity,
    f2 = Infinity;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const cx = xi + dx,
        cy = yi + dy;
      const wx = (cx + px) % px,
        wy = (cy + py) % py;
      const ox = cx + hash(wx, wy, seed) - x,
        oy = cy + hash(wx, wy, seed + 1) - y;
      const d = ox * ox + oy * oy;
      if (d < f1) {
        f2 = f1;
        f1 = d;
      } else if (d < f2) f2 = d;
    }
  return Math.sqrt(f2) - Math.sqrt(f1);
}

/**
 * Slate laminate: one pale tone whose pattern is relief. Cleavage terraces run along the
 * diagonal and break off at ragged risers, in patches only, over a fine crumpled grain.
 */
function furnitureStone(size: number): { albedo: Float32Array; height: Float32Array } {
  const albedo = new Float32Array(size * size);
  const height = new Float32Array(size * size);
  const layers = 12;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size,
        v = y / size;
      const a = wrap(u + v),
        b = wrap(u - v);
      const layer =
        b +
        (fbm(a, b, 2, 1, 2, 199) - 0.5) * 0.3 +
        (fbm(a, b, 1, 6, 2, 206) - 0.5) * 0.15 +
        (fbm(a, b, 8, 4, 3, 200) - 0.5) * 0.06 +
        // Flakes elongated along the edge break it into straight runs with sharp kinks.
        cellBorders(a * 10, b * 24, 10, 24, 200) * 0.04 +
        cellBorders(a * 40, b * 20, 40, 20, 204) * 0.006 +
        (fbm(a, b, 48, 12, 2, 208) - 0.5) * 0.015;
      const t = wrap(layer) * layers;
      const k = Math.floor(t);
      const step = t - k;
      // Only some terraces break off, and only within patches, so risers come irregularly spaced.
      const live = hash(k, 0, 203) < 0.6 ? 1 : 0.15;
      // Each edge runs for a hand's width or two, then dies out into the flat stone.
      const run = smoothstep(0.25, 0.5, fbm(a, b, 6, 2, 2, 207));
      const patch = smoothstep(0.3, 0.55, fbm(u, v, 4, 4, 3, 202)) * live * run;
      // A sloping riser with a slight lip, so each edge has a lit and a shaded side.
      const lip = smoothstep(0.7, 1, step) * (1 - smoothstep(0.9, 1, step)) * 0.4;
      const riser = smoothstep(0.6, 1, step) - step + lip;
      const grain = fbm(u, v, 128, 128, 2, 201) - 0.5;
      const crumple = 1 - Math.abs(fbm(u, v, 32, 32, 3, 205) * 2 - 1);
      const i = y * size + x;
      height[i] = (riser * patch) / layers + crumple * 0.012 + grain * 0.008;
      albedo[i] = 0.93 + grain * 0.05;
    }
  // Printed decors carry their relief already lit: it keeps the cleavage readable under a room's
  // soft light, where the bump alone fades. Highlights stay low so edges never read as white veins.
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const lit = (at(x + 2, y) - at(x - 2, y)) * 0.4 - (at(x, y + 2) - at(x, y - 2)) * 0.3;
      albedo[y * size + x] += Math.max(-0.05, Math.min(0.025, lit * 2.5));
    }
  return { albedo, height };
}

/** A greyscale albedo with the gain that keeps the chosen colour its average. */
function tone(field: Float32Array, size: number): SurfaceMapData {
  const data = greyFromField(field, size);
  return { size, data, gain: averageGain(data) };
}

/** The albedo is sampled as sRGB: the factor that brings its linear average back to 1. */
function averageGain(data: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    const c = data[i] / 255;
    sum += c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }
  return data.length / 4 / sum;
}

/** Alternating yarns cross every 2 mm in a seamless 16 cm tile. */
export function fabricNormalData(): SurfaceMapData {
  const size = 256;
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const warp = Math.cos((Math.PI * 80 * x) / size);
      const weft = Math.cos((Math.PI * 80 * y) / size);
      const over = 0.5 + 0.5 * warp * weft;
      height[y * size + x] = over * warp * warp + (1 - over) * weft * weft;
    }
  }
  return { size, data: normalFromHeight(height, size, 0.32) };
}

export interface FurnitureMaps {
  woodAlbedo: SurfaceMapData;
  woodNormal: SurfaceMapData;
  stoneAlbedo: SurfaceMapData;
  stoneNormal: SurfaceMapData;
}

let furnitureCached: FurnitureMaps | undefined;

/** Furniture surface maps, computed on first use only: most projects never pick a material. */
export function furnitureMapData(): FurnitureMaps {
  if (furnitureCached) return furnitureCached;
  const size = FURNITURE_SIZE;
  const woodSize = FURNITURE_WOOD_SIZE;
  const grain = furnitureGrain(woodSize);
  const stone = furnitureStone(size);
  furnitureCached = {
    woodAlbedo: tone(grain.albedo, woodSize),
    woodNormal: { size: woodSize / 2, data: normalFromHeight(grain.height, woodSize / 2, 0.5) },
    stoneAlbedo: tone(stone.albedo, size),
    stoneNormal: { size, data: normalFromHeight(stone.height, size, 28) },
  };
  return furnitureCached;
}

/** Maps generated elsewhere (`surfaceMaps.worker.ts`), adopted as this session's cache. */
export function adoptMaps(maps: { surface?: SurfaceMaps; furniture?: FurnitureMaps }): void {
  cached ??= maps.surface;
  furnitureCached ??= maps.furniture;
}

/** Room-finish plank grid: 2 × 6 staggered boards (1/3 offset) so rows wrap seamlessly. */
export const PLANKS_COLUMNS = 2;
export const PLANKS_ROWS = 6;
/** Real-world span (metres) of the matte porcelain micro-glaze detail map. */
export const PLANKS_DETAIL_TILE = [0.37, 0.37] as const;
export const PLANKS_SIZE = 2048;
const OAK_NOISE_SIZE = 512;
const OAK_RING_LUT_SIZE = 2048;
const OAK_PHASE_LUT_SIZE = 256;
const PLANK_DETAIL_SIZE = 256;

interface OakGrainTables {
  swayY: Float32Array;
  swayZ: Float32Array;
  ringAzim: Float32Array;
  ringCrinkle: Float32Array;
  macro: Float32Array;
  poreEw: Float32Array;
  poreBase: Float32Array;
  cellMod: Float32Array;
  baseMicro: Float32Array;
  flecks: Float32Array;
  ringLut: Float32Array;
  ringStrength: Float32Array;
  ringBand: Float32Array;
  phaseBoundary: Float32Array;
  phaseEarlywood: Float32Array;
  phasePaleArch: Float32Array;
  phaseLatewood: Float32Array;
}

let oakTablesCached: OakGrainTables | undefined;
let plankDetailCached: SurfaceMapData | undefined;

/**
 * Precomputed periodic lookup tables for slicing virtual 3D ring-porous oak logs:
 * irregular multi-year radial growth rings, early-wood open vessel pores, cellular
 * ring boundaries, medullary flecks and dry stoneware micro-grain.
 */
function oakGrainTables(): OakGrainTables {
  if (oakTablesCached) return oakTablesCached;
  const size = OAK_NOISE_SIZE;
  const len = size * size;
  const swayY = new Float32Array(len);
  const swayZ = new Float32Array(len);
  const ringAzim = new Float32Array(len);
  const ringCrinkle = new Float32Array(len);
  const macro = new Float32Array(len);
  const poreEw = new Float32Array(len);
  const poreBase = new Float32Array(len);
  const cellMod = new Float32Array(len);
  const baseMicro = new Float32Array(len);
  const flecks = new Float32Array(len);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      swayY[idx] =
        (fbm(u, v, 2, 2, 3, 601) - 0.5) * 0.014 +
        (fbm(u, v, 5, 4, 2, 603) - 0.5) * 0.0038 +
        (fbm(u, v, 64, 180, 1, 605) - 0.5) * 0.00085;
      // Small longitudinal Z breath so cathedral flames stay open rather than closing into ovals.
      swayZ[idx] =
        (fbm(u, v, 2, 2, 2, 609) - 0.5) * 0.0026 + (fbm(u, v, 5, 4, 2, 611) - 0.5) * 0.001;
      ringAzim[idx] = (fbm(u, v, 2, 6, 3, 621) - 0.5) * 0.0046;
      ringCrinkle[idx] = (fbm(u, v, 48, 220, 1, 623) - 0.5) * 0.00055;
      macro[idx] = (fbm(u, v, 2, 2, 2, 697) - 0.5) * 0.026;

      const ch1 = (1 - Math.abs(fbm(u, v, 16, 210, 1, 653) * 2 - 1)) ** 5;
      const ch2 = (1 - Math.abs(fbm(u, v, 28, 330, 1, 657) * 2 - 1)) ** 4.5;
      const dash1 = Math.max(0, Math.min(1, (fbm(u, v, 95, 240, 1, 661) - 0.36) / 0.64));
      const dash2 = Math.max(0, Math.min(1, (fbm(u, v, 190, 360, 1, 667) - 0.42) / 0.58));
      poreEw[idx] = ch1 * dash1 * 1.1 + ch2 * dash2 * 0.65;
      poreBase[idx] = ch1 * dash1 * 0.38 + ch2 * dash2 * 0.44;
      cellMod[idx] = 0.4 + fbm(u, v, 80, 260, 1, 671);

      const fineRidges = (1 - Math.abs(fbm(u, v, 24, 280, 1, 673) * 2 - 1)) ** 3.5 - 0.22;
      const dryGrit = fbm(u, v, 320, 340, 1, 683) - 0.5 + (fbm(u, v, 160, 360, 1, 689) - 0.5);
      baseMicro[idx] = -fineRidges * 0.045 + dryGrit * 0.05;
      flecks[idx] =
        Math.max(0, Math.min(1, (fbm(u, v, 55, 220, 1, 679) - 0.67) / 0.33)) ** 1.4 * 0.085;
    }
  }

  // Monotonic radial growth history over 0..0.50 m (~122 annual rings of uneven width).
  const ringLut = new Float32Array(OAK_RING_LUT_SIZE);
  const ringStrength = new Float32Array(OAK_RING_LUT_SIZE);
  const ringBand = new Float32Array(OAK_RING_LUT_SIZE);
  let cumulative = 0;
  for (let i = 0; i < OAK_RING_LUT_SIZE; i++) {
    const rNorm = i / OAK_RING_LUT_SIZE;
    const rate =
      1 + (fbm(rNorm, 0, 18, 1, 1, 701) - 0.5) * 0.8 + (fbm(rNorm, 0, 48, 1, 1, 709) - 0.5) * 0.42;
    cumulative += Math.max(0.42, rate);
    ringLut[i] = cumulative;
    // Multi-year radial heartwood bands preserve subtle ring legibility under mipmapping.
    ringBand[i] = (fbm(rNorm, 0, 10, 1, 2, 719) - 0.5) * 0.048;
  }
  const totalRings = 0.5 / 0.0041;
  const normScale = totalRings / cumulative;
  for (let i = 0; i < OAK_RING_LUT_SIZE; i++) {
    ringLut[i] *= normScale;
    ringStrength[i] = 0.6 + 0.48 * hash(Math.floor(ringLut[i]), 0, 733);
  }

  const phaseBoundary = new Float32Array(OAK_PHASE_LUT_SIZE);
  const phaseEarlywood = new Float32Array(OAK_PHASE_LUT_SIZE);
  const phasePaleArch = new Float32Array(OAK_PHASE_LUT_SIZE);
  const phaseLatewood = new Float32Array(OAK_PHASE_LUT_SIZE);
  for (let i = 0; i < OAK_PHASE_LUT_SIZE; i++) {
    const phase = i / OAK_PHASE_LUT_SIZE;
    const d = phase < 0.5 ? phase : 1 - phase;
    phaseBoundary[i] = Math.exp(-((d / 0.075) ** 2));
    phaseEarlywood[i] = Math.exp(-(((phase - 0.12) / 0.13) ** 2));
    phasePaleArch[i] = Math.exp(-(((phase - 0.34) / 0.15) ** 2));
    phaseLatewood[i] = Math.max(0, Math.min(1, (phase - 0.35) / 0.6));
  }

  oakTablesCached = {
    swayY,
    swayZ,
    ringAzim,
    ringCrinkle,
    macro,
    poreEw,
    poreBase,
    cellMod,
    baseMicro,
    flecks,
    ringLut,
    ringStrength,
    ringBand,
    phaseBoundary,
    phaseEarlywood,
    phasePaleArch,
    phaseLatewood,
  };
  return oakTablesCached;
}

/**
 * Fine matte porcelain stoneware micro-glaze detail map (Babylon RGBA layout:
 * R albedo, G/A normal, B roughness), adding sub-millimetre ceramic tactility
 * without overriding or smearing the per-plank oak grain across joints.
 */
export function planksDetailData(): SurfaceMapData {
  if (plankDetailCached) return plankDetailCached;
  const size = PLANK_DETAIL_SIZE;
  const field = new Float32Array(size * size);
  const height = new Float32Array(size * size);
  let sum = 0;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const glaze =
        (fbm(u, v, 32, 32, 2, 401) - 0.5) * 0.55 + (fbm(u, v, 128, 128, 1, 409) - 0.5) * 0.45;
      field[y * size + x] = glaze;
      height[y * size + x] = 0.5 + glaze * 0.5;
      sum += glaze;
    }
  }
  const mean = sum / field.length;
  const normal = normalFromHeight(height, size, 1.1);
  const data = new Uint8Array(size * size * 4);
  const clampByte = (value: number) => Math.max(0, Math.min(255, Math.round(value)));
  for (let i = 0; i < size * size; i++) {
    const delta = field[i] - mean;
    data[i * 4] = clampByte(128 + delta * 80);
    data[i * 4 + 1] = normal[i * 4 + 1];
    data[i * 4 + 2] = clampByte(128 - delta * 45);
    data[i * 4 + 3] = normal[i * 4];
  }
  plankDetailCached = { size, data };
  return plankDetailCached;
}

/** Bilinear reads of several periodic fields at one point: the cell is resolved once for all. */
class PeriodicCell {
  private a = 0;
  private b = 0;
  private c = 0;
  private d = 0;
  private tx = 0;
  private ty = 0;

  constructor(private readonly size: number) {}

  at(u: number, v: number): void {
    const size = this.size;
    const fx = wrap(u) * size;
    const fy = wrap(v) * size;
    const x0 = fx | 0;
    const y0 = fy | 0;
    const x1 = x0 + 1 === size ? 0 : x0 + 1;
    const y1 = y0 + 1 === size ? 0 : y0 + 1;
    this.a = y0 * size + x0;
    this.b = y0 * size + x1;
    this.c = y1 * size + x0;
    this.d = y1 * size + x1;
    this.tx = fx - x0;
    this.ty = fy - y0;
  }

  sample(field: Float32Array): number {
    const { tx, ty } = this;
    const top = field[this.a] * (1 - tx) + field[this.b] * tx;
    const bottom = field[this.c] * (1 - tx) + field[this.d] * tx;
    return top * (1 - ty) + bottom * ty;
  }
}

export interface PlanksMaps {
  albedo: SurfaceMapData;
  normal: SurfaceMapData;
  roughness: SurfaceMapData;
  period: readonly [number, number];
}

/** Distinct BDL-style board cuts mixing off-center cathedral flames, edge arches and calm rift oak. */
const PLANK_CUTS: readonly { crownV: number; z0: number; tiltZ: number }[] = [
  { crownV: 0.26, z0: 0.058, tiltZ: 0.0115 },
  { crownV: -0.28, z0: 0.072, tiltZ: -0.0075 },
  { crownV: 0.74, z0: 0.062, tiltZ: -0.011 },
  { crownV: 0.04, z0: 0.068, tiltZ: 0.0095 },
  { crownV: 1.26, z0: 0.078, tiltZ: 0.0065 },
  { crownV: 0.46, z0: 0.056, tiltZ: -0.012 },
  { crownV: 0.95, z0: 0.07, tiltZ: 0.009 },
  { crownV: 0.22, z0: 0.064, tiltZ: -0.0105 },
  { crownV: -0.32, z0: 0.082, tiltZ: 0.007 },
  { crownV: 0.68, z0: 0.059, tiltZ: 0.0115 },
  { crownV: 0.08, z0: 0.072, tiltZ: -0.009 },
  { crownV: 0.8, z0: 0.063, tiltZ: -0.0108 },
];

/**
 * Seamless albedo, relief and roughness maps for wood-effect floor planks at real dimensions.
 * Each plank slices a virtual 3D ring-porous oak trunk at its own radial/tangential plane,
 * while wrapping `u` modulo the tile before indexing keeps every staggered plank whole.
 */
export function planksMapData(finish: {
  color: string;
  length: number;
  width: number;
}): PlanksMaps {
  const size = PLANKS_SIZE;
  const period = [PLANKS_COLUMNS * finish.length, PLANKS_ROWS * finish.width] as const;
  const oak = oakGrainTables();
  const baseR = parseInt(finish.color.slice(1, 3), 16);
  const baseG = parseInt(finish.color.slice(3, 5), 16);
  const baseB = parseInt(finish.color.slice(5, 7), 16);
  // Tone-on-tone warm taupe ceramic grout, softer than dark parquet bevels.
  const groutR = (baseR * 0.56 + 196 * 0.44) * 0.84;
  const groutG = (baseG * 0.56 + 188 * 0.44) * 0.84;
  const groutB = (baseB * 0.56 + 176 * 0.44) * 0.84;

  const plankCount = PLANKS_ROWS * PLANKS_COLUMNS;
  const plankPxU = size / PLANKS_COLUMNS;
  const plankPxV = size / PLANKS_ROWS;
  const jointHalfU = Math.max(1.6, (0.0022 / finish.length) * plankPxU * 0.5);
  const jointHalfV = Math.max(1.6, (0.0022 / finish.width) * plankPxV * 0.5);
  const bevelPx = 3.5;

  const planks = Array.from({ length: plankCount }, (_, index) => {
    const row = Math.floor(index / PLANKS_COLUMNS);
    const col = index % PLANKS_COLUMNS;
    const cut = PLANK_CUTS[index % PLANK_CUTS.length];
    return {
      ...cut,
      tone: 0.978 + hash(row, col, 331) * 0.044,
      warmth: (hash(row, col, 337) - 0.5) * 0.012,
      ox: hash(row, col, 341),
      oy: hash(row, col, 343),
      flipU: hash(row, col, 349) > 0.5,
      rough: 0.83 + hash(row, col, 359) * 0.05,
    };
  });

  const texels = size * size;
  const shadeField = new Float32Array(texels);
  const plankIndexField = new Uint8Array(texels);
  const shadeSum = new Float64Array(plankCount);
  const shadeCount = new Uint32Array(plankCount);
  const invTwoPi = 1 / (2 * Math.PI);
  const ringMaxIdx = OAK_RING_LUT_SIZE - 1;
  const cell = new PeriodicCell(OAK_NOISE_SIZE);

  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size;
    const row = Math.floor(v * PLANKS_ROWS);
    const localV = wrap(v * PLANKS_ROWS);
    const stagger = ((row % 3) + 0.5) / (3 * PLANKS_COLUMNS);
    const rowOffset = y * size;
    for (let x = 0; x < size; x++) {
      const uShifted = wrap((x + 0.5) / size - stagger);
      const col = Math.floor(uShifted * PLANKS_COLUMNS);
      const localU0 = wrap(uShifted * PLANKS_COLUMNS);
      const pIdx = row * PLANKS_COLUMNS + col;
      const plank = planks[pIdx];
      const localU = plank.flipU ? 1 - localU0 : localU0;

      const nu = localU * 0.92 + plank.ox;
      const nv = localV * 0.88 + plank.oy;
      cell.at(nu, nv);
      const swayY = cell.sample(oak.swayY);
      const swayZ = cell.sample(oak.swayZ);
      const crinkle = cell.sample(oak.ringCrinkle);
      const macro = cell.sample(oak.macro);

      const xM = localU * finish.length;
      const yM = (localV - plank.crownV) * finish.width;
      const yy = yM + swayY;
      const zz = plank.z0 + (xM - finish.length * 0.46) * plank.tiltZ + swayZ;
      const rM = Math.sqrt(yy * yy + zz * zz);
      const theta = Math.atan2(yy, zz) * invTwoPi + 0.5;
      cell.at(nu, theta);
      const azim = cell.sample(oak.ringAzim);
      const rWarped = Math.max(0, Math.min(0.499, rM + azim + crinkle));

      const rf = (rWarped / 0.5) * ringMaxIdx;
      const ri = rf | 0;
      const rt = rf - ri;
      const riNext = ri < ringMaxIdx ? ri + 1 : ringMaxIdx;
      const rc = oak.ringLut[ri] * (1 - rt) + oak.ringLut[riNext] * rt;
      const phase = rc - Math.floor(rc);
      const rStr = oak.ringStrength[ri];
      const rBand = oak.ringBand[ri];

      const radialness = Math.abs(yy) / Math.max(rM, 1e-3);
      const pi = (phase * OAK_PHASE_LUT_SIZE) & (OAK_PHASE_LUT_SIZE - 1);
      const boundary = oak.phaseBoundary[pi];
      const earlywood = oak.phaseEarlywood[pi];
      const paleArch = oak.phasePaleArch[pi];
      const latewood = oak.phaseLatewood[pi];

      const vFlow = nv + (swayY / Math.max(0.1, finish.width)) * 0.88;
      cell.at(nu, vFlow);
      const poreEw = cell.sample(oak.poreEw);
      const poreBase = cell.sample(oak.poreBase);
      const cellMod = cell.sample(oak.cellMod);
      const baseMicro = cell.sample(oak.baseMicro);
      const flecks = cell.sample(oak.flecks);

      const crownSoft = 0.55 + 0.45 * radialness;
      const ewFactor =
        (earlywood + 0.45 * boundary) * (0.45 + 0.55 * rStr) * (0.72 + 0.28 * radialness);
      const pores = poreBase + poreEw * ewFactor;

      const shade =
        macro +
        rBand +
        paleArch * rStr * 0.058 -
        latewood * 0.026 -
        boundary * rStr * cellMod * crownSoft * 0.08 -
        earlywood * rStr * crownSoft * 0.042 -
        pores * 0.2 +
        baseMicro +
        flecks * (0.4 + 0.6 * radialness);

      const idx = rowOffset + x;
      shadeField[idx] = shade;
      plankIndexField[idx] = pIdx;
      shadeSum[pIdx] += shade;
      shadeCount[pIdx]++;
    }
  }

  const shadeMean = Array.from({ length: plankCount }, (_, i) =>
    shadeCount[i] ? shadeSum[i] / shadeCount[i] : 0,
  );

  const albedo = new Uint8Array(texels * 4);
  const height = new Float32Array(texels);
  const rough = new Float32Array(texels);
  const clampByte = (value: number) => Math.max(0, Math.min(255, Math.round(value)));

  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size;
    const row = Math.floor(v * PLANKS_ROWS);
    const localV = wrap(v * PLANKS_ROWS);
    const distV = Math.min(localV, 1 - localV) * plankPxV;
    const groutV = 1 - smoothstep(jointHalfV * 0.65, jointHalfV * 1.35, distV);
    const grooveV = smoothstep(jointHalfV * 0.5, jointHalfV + bevelPx, distV);
    const stagger = ((row % 3) + 0.5) / (3 * PLANKS_COLUMNS);
    const rowOffset = y * size;

    for (let x = 0; x < size; x++) {
      const uShifted = wrap((x + 0.5) / size - stagger);
      const localU = wrap(uShifted * PLANKS_COLUMNS);
      const distU = Math.min(localU, 1 - localU) * plankPxU;
      const groutU = 1 - smoothstep(jointHalfU * 0.65, jointHalfU * 1.35, distU);
      const groutMix = groutU > groutV ? groutU : groutV;
      const grooveU = smoothstep(jointHalfU * 0.5, jointHalfU + bevelPx, distU);
      const groove = grooveU < grooveV ? grooveU : grooveV;

      const idx = rowOffset + x;
      const pIdx = plankIndexField[idx];
      const plank = planks[pIdx];
      const delta = (shadeField[idx] - shadeMean[pIdx]) * 1.18;

      const toneR = plank.tone + plank.warmth + delta * 0.94;
      const toneG = plank.tone + delta * 1.01;
      const toneB = plank.tone - plank.warmth + delta * 1.08;
      const r = baseR * toneR * (1 - groutMix) + groutR * groutMix;
      const g = baseG * toneG * (1 - groutMix) + groutG * groutMix;
      const b = baseB * toneB * (1 - groutMix) + groutB * groutMix;

      const offset = idx * 4;
      albedo[offset] = clampByte(r);
      albedo[offset + 1] = clampByte(g);
      albedo[offset + 2] = clampByte(b);
      albedo[offset + 3] = 255;

      // Zero at the joint centre so horizontal seams at y = 0 / size - 1 meet flatly.
      height[idx] = Math.max(0.05, 0.72 + delta * 0.9) * groove;
      rough[idx] = (plank.rough - delta * 0.12) * (1 - groutMix) + 0.96 * groutMix;
    }
  }

  return {
    albedo: { size, data: albedo },
    normal: { size, data: normalFromHeight(height, size, 1.25) },
    roughness: { size, data: greyFromField(rough, size) },
    period,
  };
}
