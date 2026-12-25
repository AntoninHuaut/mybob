// Psychoscript for Baku, run by build-meshes.mjs: a tree's crown, lobes of leaves merged into one skin.
import bpy from 'bpy';
import { jitter, lighten, mesh, object } from './lib.js';

const {
  name,
  size: [width, height],
  lobes,
  cell,
  triangles,
  shading,
} = params;
const C = bpy.context;
const uneven = jitter(1);

/** One lobe: a ball whose surface swells and dips. */
function lobe([cx, cy, cz], radius, vertices, faces) {
  const [around, up] = [20, 12];
  const start = vertices.length;
  const turn = uneven() * 6;
  for (let row = 0; row <= up; row++)
    for (let i = 0; i < around; i++) {
      const [polar, angle] = [(row / up) * Math.PI, (i / around) * Math.PI * 2];
      const [x, y, z] = [
        Math.sin(polar) * Math.cos(angle),
        Math.sin(polar) * Math.sin(angle),
        Math.cos(polar),
      ];
      const reach =
        radius *
        (1 +
          0.1 * Math.sin(5 * x + turn) * Math.cos(4 * y - turn) +
          0.07 * Math.sin(8 * z + 6 * x));
      vertices.push([cx + x * reach, cy + y * reach, cz + z * reach * 0.86]);
    }
  for (let row = 0; row < up; row++)
    for (let i = 0; i < around; i++) {
      const [a, b] = [start + row * around + i, start + row * around + ((i + 1) % around)];
      faces.push([a, a + around, b + around, b]);
    }
}

const vertices = [];
const faces = [];
lobe([0, 0, height * 0.48], width * 0.25, vertices, faces);
for (let i = 0; i < lobes; i++) {
  // A spiral from the top down to a flattened underside.
  const z = 1 - (1.55 * (i + 0.5)) / lobes;
  const out = Math.sqrt(1 - z * z);
  const angle = i * 2.39996 + uneven() * 0.5;
  const radius = width * (0.15 + 0.07 * uneven() + 0.02 * out);
  const reach = width / 2 - radius * 0.9;
  lobe(
    [
      Math.cos(angle) * out * reach,
      Math.sin(angle) * out * reach,
      height * 0.45 + z * (height * 0.55 - radius * 0.8),
    ],
    radius,
    vertices,
    faces,
  );
}
const joined = object(`${name}-lobes`, mesh(`${name}-lobes`, vertices, faces));
const merge = joined.modifiers.new('merge', 'REMESH');
merge.mode = 'VOXEL';
merge.voxel_size = cell;
C.view_layer.update();
const skin = bpy.data.meshes.new_from_object(joined.evaluated_get(C.evaluated_depsgraph_get()));

const result = lighten(
  name,
  [...skin.vertices].map(({ co }) => [co.x, co.y, co.z]),
  [...skin.polygons].map((polygon) => [...polygon.vertices]),
  triangles,
  shading,
);
fs.write(`${name}.json`, JSON.stringify(result));
return { triangles: result.indices.length / 3 };
