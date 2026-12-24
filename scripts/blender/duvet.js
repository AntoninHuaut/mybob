// Psychoscript for Baku, run by build-meshes.mjs: drops an inflated duvet on a mattress.
// X runs across the bed, +Y towards its head; the mattress top is at z = 0.
import { jitter, lighten, mesh, object, settle } from './lib.js';

const {
  name,
  mattress,
  overhang,
  cell,
  pitch,
  thickness,
  slack,
  pressure,
  mass,
  frames,
  triangles,
  shading,
} = params;
const [width, length, height] = mattress;

await ba.session.reset({ width: 640, height: 480, fps: 24 });

const BEVEL = 0.04;
const support = object('mattress', mesh('mattress', ...block()));
const rounded = support.modifiers.new('bevel', 'BEVEL');
rounded.width = BEVEL;
rounded.segments = 4;
support.modifiers.new('collision', 'COLLISION');
support.collision.thickness_outer = 0.008;
support.collision.cloth_friction = 12;

function block() {
  const [x, y] = [width / 2, length / 2];
  // Longer towards the head, where the duvet stops before the pillows.
  const [head, bottom] = [y + 0.6, -height - 0.4];
  const corners = [
    [-x, -y],
    [x, -y],
    [x, head],
    [-x, head],
  ];
  const vertices = [bottom, 0].flatMap((z) => corners.map(([cx, cy]) => [cx, cy, z]));
  const sides = [0, 1, 2, 3].map((i) => [i, (i + 1) % 4, 4 + ((i + 1) % 4), 4 + i]);
  return [vertices, [[3, 2, 1, 0], [4, 5, 6, 7], ...sides]];
}

// Two layers sewn along their rim, cut round at the foot so the corners do not trail.
const cut = [width + 2 * overhang, length + overhang];
const nx = Math.round(cut[0] / cell);
const ny = Math.round(cut[1] / cell);
const uneven = jitter(0.006);
const round = overhang * 1.15;
const vertices = [];
const upper = new Set();
const faces = [];
// Stitched through every `pitch`, staggered: without stitches the duvet swells like a balloon.
const across = Math.round(pitch / cell);
const stitched = (i, j) => {
  if (i < 3 || j < 3 || i > nx - 3 || j > ny - 3) return false;
  const row = Math.round(j / across);
  return j % across === 0 && (i - Math.round(nx / 2) + (row % 2) * (across / 2)) % across === 0;
};
const known = new Map();
const key = (i, j, layer) => `${i},${j},${stitched(i, j) ? 1 : layer}`;
const at = (...point) => known.get(key(...point));
for (let j = 0; j <= ny; j++)
  for (let i = 0; i <= nx; i++) {
    let x = (i / nx - 0.5) * cut[0];
    let y = (j / ny) * cut[1] - length / 2 - overhang;
    const dx = Math.abs(x) - (cut[0] / 2 - round);
    const dy = -length / 2 - overhang + round - y;
    if (dx > 0 && dy > 0) {
      const pull = Math.max(dx, dy) / Math.hypot(dx, dy);
      x = Math.sign(x) * (cut[0] / 2 - round + dx * pull);
      y = -length / 2 - overhang + round - dy * pull;
    }
    const rim = i === 0 || j === 0 || i === nx || j === ny;
    const half = rim ? thickness * 0.2 : thickness / 2;
    for (const layer of stitched(i, j) ? [1] : [0, 1]) {
      const z = stitched(i, j) ? 0.03 : 0.05 + (2 * layer - 1) * half;
      const index = vertices.push([x + uneven(), y + uneven(), z + uneven() * 0.5]) - 1;
      known.set(key(i, j, layer), index);
      if (layer && !stitched(i, j)) upper.add(index);
    }
  }
for (let j = 0; j < ny; j++)
  for (let i = 0; i < nx; i++) {
    const ring = [
      [i, j],
      [i + 1, j],
      [i + 1, j + 1],
      [i, j + 1],
    ];
    faces.push(ring.map(([a, b]) => at(a, b, 1)));
    faces.push(ring.map(([a, b]) => at(a, b, 0)).reverse());
  }
const sew = ([a, b], [c, d]) => faces.push([at(a, b, 0), at(c, d, 0), at(c, d, 1), at(a, b, 1)]);
for (let i = 0; i < nx; i++) {
  sew([i, 0], [i + 1, 0]);
  sew([i + 1, ny], [i, ny]);
}
for (let j = 0; j < ny; j++) {
  sew([0, j + 1], [0, j]);
  sew([nx, j], [nx, j + 1]);
}

const fabric = object(name, mesh(name, vertices, faces));
// What lies flat on the bed stays there: the overhang alone falls, or it would drag the rest.
const HOLD = 0.12;
const held = vertices.flatMap(([x, y], i) =>
  !upper.has(i) && Math.abs(x) < width / 2 - HOLD && y > HOLD - length / 2 ? [i] : [],
);
fabric.vertex_groups.new({ name: 'held' }).add(held, 1, 'REPLACE');
const cloth = fabric.modifiers.new('cloth', 'CLOTH');
const settings = cloth.settings;
settings.vertex_group_mass = 'held';
settings.quality = 8;
settings.mass = mass;
settings.tension_stiffness = settings.compression_stiffness = 15;
settings.shear_stiffness = 5;
settings.bending_stiffness = 0.8;
settings.shrink_min = -slack;
settings.use_pressure = true;
settings.uniform_pressure_force = pressure;
settings.air_damping = 2;
cloth.collision_settings.collision_quality = 4;
cloth.collision_settings.distance_min = 0.008;

const settled = [...settle(fabric, cloth, frames).vertices].map(({ co }) => [co.x, co.y, co.z]);

// Its underside rests on the bed: only the upper layer and the sewn edge are ever seen.
const kept = new Map();
const shell = [];
const seen = faces.filter((face) => face.some((i) => upper.has(i)));
const outside = seen.map((face) =>
  face.map((i) => {
    if (!kept.has(i)) kept.set(i, shell.push(settled[i]) - 1);
    return kept.get(i);
  }),
);
const result = lighten(name, shell, outside, triangles, shading);
fs.write(`${name}.json`, JSON.stringify(result));
const reach = [0, 1, 2].map((axis) => {
  const values = shell.map((p) => p[axis]);
  return [Math.min(...values), Math.max(...values)];
});
return { triangles: result.indices.length / 3, reach };
