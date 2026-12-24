// Psychoscript for Baku, run by build-meshes.mjs: two rectangles sewn together and inflated.
import { jitter, lighten, mesh, object, settle } from './lib.js';

const {
  name,
  size: [width, length],
  cell,
  slack,
  pressure,
  triangles,
  shading,
} = params;

await ba.session.reset({ width: 640, height: 480, fps: 24 });

const nx = Math.round(width / cell);
const ny = Math.round(length / cell);
const uneven = jitter(0.003);
const vertices = [];
const known = new Map();
const vertex = (i, j, side) => {
  const rim = i === 0 || j === 0 || i === nx || j === ny;
  const key = `${i},${j},${rim ? 0 : side}`;
  if (!known.has(key)) {
    const [x, y] = [(i / nx - 0.5) * width, (j / ny - 0.5) * length];
    known.set(
      key,
      vertices.push([x + uneven(), y + uneven(), rim ? 0 : side * 0.006 + uneven()]) - 1,
    );
  }
  return known.get(key);
};
const faces = [];
for (let i = 0; i < nx; i++)
  for (let j = 0; j < ny; j++) {
    const ring = [
      [i, j],
      [i + 1, j],
      [i + 1, j + 1],
      [i, j + 1],
    ];
    faces.push(ring.map(([a, b]) => vertex(a, b, 1)));
    faces.push(ring.map(([a, b]) => vertex(a, b, -1)).reverse());
  }

const fabric = object(name, mesh(name, vertices, faces));
const cloth = fabric.modifiers.new('cloth', 'CLOTH');
const settings = cloth.settings;
settings.quality = 10;
settings.mass = 0.3;
settings.tension_stiffness = settings.compression_stiffness = 15;
settings.shear_stiffness = 5;
settings.bending_stiffness = 0.3;
settings.shrink_min = -slack;
settings.use_pressure = true;
settings.uniform_pressure_force = pressure;
settings.air_damping = 3;
settings.effector_weights.gravity = 0;
cloth.collision_settings.use_collision = false;

const settled = [...settle(fabric, cloth, 60).vertices].map(({ co }) => [co.x, co.y, co.z]);
// The underside flattens under the pillow's own weight.
const plump = settled.map(([x, y, z]) => [x, y, z < 0 ? z * 0.45 : z]);
const result = lighten(name, plump, faces, triangles, shading);
fs.write(`${name}.json`, JSON.stringify(result));
return { triangles: result.indices.length / 3 };
