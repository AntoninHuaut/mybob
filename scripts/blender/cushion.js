// Psychoscript for Baku, run by build-cushions.mjs: simulates one box cushion in Blender.
// Its fabric is cut larger than its seams, inflated so that it puckers, then decimated.
const {
  name,
  size: [width, length, height],
  cell,
  slack,
  pressure,
  crown,
  triangles,
} = params;
const CORNER = 0.045;
const FRAMES = 60;

await ba.session.reset({ width: 640, height: 480, fps: 24 });

function mesh(meshName, vertices, faces) {
  const data = bpy.data.meshes.new(meshName);
  data.from_pydata(vertices, [], faces);
  data.update();
  return data;
}
function object(objectName, data) {
  const created = bpy.data.objects.new(objectName, data);
  C.scene.collection.objects.link(created);
  return created;
}

const nx = Math.round(width / cell);
const ny = Math.round(length / cell);
const nz = Math.max(4, Math.round(height / cell));
const known = new Map();
const vertices = [];
const faces = [];
const pinned = new Set();

function vertex(i, j, k) {
  const key = `${i},${j},${k}`;
  if (known.has(key)) return known.get(key);
  let x = (i / nx - 0.5) * width;
  let y = (j / ny - 0.5) * length;
  // Rounds the four vertical corners.
  const dx = Math.abs(x) - (width / 2 - CORNER);
  const dy = Math.abs(y) - (length / 2 - CORNER);
  if (dx > 0 && dy > 0) {
    const pull = Math.max(dx, dy) / Math.hypot(dx, dy);
    x = Math.sign(x) * (width / 2 - CORNER + dx * pull);
    y = Math.sign(y) * (length / 2 - CORNER + dy * pull);
  }
  const index = vertices.length;
  vertices.push([x, y, (k / nz - 0.5) * height]);
  known.set(key, index);
  const topSeam = k === nz && (i === 0 || i === nx || j === 0 || j === ny);
  if (topSeam || k === 0) pinned.add(index);
  return index;
}
const quad = (...corners) => faces.push(corners.map((corner) => vertex(...corner)));

for (let i = 0; i < nx; i++)
  for (let j = 0; j < ny; j++) {
    quad([i, j, nz], [i + 1, j, nz], [i + 1, j + 1, nz], [i, j + 1, nz]);
    quad([i, j, 0], [i, j + 1, 0], [i + 1, j + 1, 0], [i + 1, j, 0]);
  }
for (let k = 0; k < nz; k++) {
  for (let i = 0; i < nx; i++) {
    quad([i, 0, k], [i + 1, 0, k], [i + 1, 0, k + 1], [i, 0, k + 1]);
    quad([i, ny, k], [i, ny, k + 1], [i + 1, ny, k + 1], [i + 1, ny, k]);
  }
  for (let j = 0; j < ny; j++) {
    quad([0, j, k], [0, j, k + 1], [0, j + 1, k + 1], [0, j + 1, k]);
    quad([nx, j, k], [nx, j + 1, k], [nx, j + 1, k + 1], [nx, j, k + 1]);
  }
}

// A slight, repeatable irregularity, so the puckers do not mirror each other.
let seed = 7;
const jitter = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.002;
const uneven = vertices.map((point, i) => (pinned.has(i) ? point : point.map((v) => v + jitter())));

const fabric = object(name, mesh(name, uneven, faces));
fabric.vertex_groups.new({ name: 'seams' }).add([...pinned], 1, 'REPLACE');
const cloth = fabric.modifiers.new('cloth', 'CLOTH');
const settings = cloth.settings;
settings.quality = 10;
settings.mass = 0.35;
settings.tension_stiffness = settings.compression_stiffness = 18;
settings.shear_stiffness = 6;
settings.bending_stiffness = 0.6;
settings.vertex_group_mass = 'seams';
settings.shrink_min = -slack;
settings.use_pressure = true;
settings.uniform_pressure_force = pressure;
settings.air_damping = 2;
settings.effector_weights.gravity = 0;
cloth.collision_settings.use_collision = false;
C.scene.frame_start = 1;
C.scene.frame_end = cloth.point_cache.frame_end = FRAMES;
for (let frame = 1; frame <= FRAMES; frame++) C.scene.frame_set(frame);

const evaluated = (source) =>
  bpy.data.meshes.new_from_object(source.evaluated_get(C.evaluated_depsgraph_get()));
const inflated = evaluated(fabric);
const settled = [...inflated.vertices].map(({ co }) => [co.x, co.y, co.z]);
bpy.data.objects.remove(fabric, { do_unlink: true });

// The flat face against the frame only needs its outline: a fan closes it for few triangles.
const kept = new Map();
const shellVertices = [];
const shellFaces = [];
const rim = new Map();
for (const polygon of inflated.polygons) {
  const corners = [...polygon.vertices];
  if (corners.every((i) => settled[i][2] < -height / 2 + 1e-4)) {
    corners.forEach((from, i) => {
      const to = corners[(i + 1) % corners.length];
      if (!rim.delete(`${to},${from}`)) rim.set(`${from},${to}`, [from, to]);
    });
    continue;
  }
  shellFaces.push(
    corners.map((i) => {
      if (!kept.has(i)) {
        kept.set(i, shellVertices.length);
        const [x, y, z] = settled[i];
        shellVertices.push([x, y, z > height / 2 ? height / 2 + (z - height / 2) * crown : z]);
      }
      return kept.get(i);
    }),
  );
}
const middle = shellVertices.push([0, 0, -height / 2]) - 1;
for (const [from, to] of rim.values()) shellFaces.push([kept.get(from), kept.get(to), middle]);
const detailed = object(`${name}-detailed`, mesh(`${name}-detailed`, shellVertices, shellFaces));
for (const polygon of detailed.data.polygons) polygon.use_smooth = true;
const smooth = detailed.modifiers.new('smooth', 'SMOOTH');
smooth.factor = 0.5;
smooth.iterations = 2;

const light = detailed.copy();
light.data = detailed.data.copy();
C.scene.collection.objects.link(light);
const decimate = light.modifiers.new('decimate', 'DECIMATE');
decimate.ratio = triangles / (shellFaces.length * 2);
decimate.use_collapse_triangulate = true;
// The folds the light mesh lost stay in its shading, through the detailed mesh's normals.
const shading = light.modifiers.new('normals', 'DATA_TRANSFER');
shading.object = detailed;
shading.use_object_transform = false;
shading.use_loop_data = true;
shading.data_types_loops = ['CUSTOM_NORMAL'];
shading.loop_mapping = 'POLYINTERP_NEAREST';
C.view_layer.update();

const result = evaluated(light);
const sums = Array.from({ length: result.vertices.length }, () => [0, 0, 0]);
for (const loop of result.loops) {
  const normal = result.corner_normals[loop.index].vector;
  for (let axis = 0; axis < 3; axis++) sums[loop.vertex_index][axis] += normal[axis];
}
const unit = (v) => v.map((value) => value / (Math.hypot(...v) || 1));
fs.write(
  `${name}.json`,
  JSON.stringify({
    positions: [...result.vertices].flatMap(({ co }) =>
      [co.x, co.y, co.z].map((v) => Math.round(v * 1e4)),
    ),
    normals: sums.flatMap((sum) => unit(sum).map((v) => Math.round(v * 127))),
    indices: [...result.polygons].flatMap((polygon) => [...polygon.vertices]),
  }),
);
return { triangles: result.polygons.length, vertices: result.vertices.length };
