// Shared by the generator scripts, which Baku runs inside Blender.
import bpy from 'bpy';

const C = bpy.context;

export function mesh(name, vertices, faces) {
  const data = bpy.data.meshes.new(name);
  data.from_pydata(vertices, [], faces);
  data.update();
  return data;
}

export function object(name, data) {
  const created = bpy.data.objects.new(name, data);
  C.scene.collection.objects.link(created);
  return created;
}

/** A slight, repeatable irregularity, so that folds do not mirror each other. */
export function jitter(amount) {
  let seed = 7;
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * amount;
}

const evaluated = (source) =>
  bpy.data.meshes.new_from_object(source.evaluated_get(C.evaluated_depsgraph_get()));

/** Runs the cloth of `fabric` and returns the settled mesh; the simulated object is removed. */
export function settle(fabric, cloth, frames) {
  C.scene.frame_start = 1;
  C.scene.frame_end = cloth.point_cache.frame_end = frames;
  for (let frame = 1; frame <= frames; frame++) C.scene.frame_set(frame);
  const settled = evaluated(fabric);
  bpy.data.objects.remove(fabric, { do_unlink: true });
  return settled;
}

/** How deep each point lies under the average of its surroundings, in metres; 0 on a crest. */
function hollows(points, normals, faces, rings) {
  const around = points.map(() => new Set());
  for (const face of faces)
    face.forEach((from, i) => {
      const to = face[(i + 1) % face.length];
      around[from].add(to);
      around[to].add(from);
    });
  let level = points;
  for (let ring = 0; ring < rings; ring++)
    level = level.map((point, i) => {
      const near = [...around[i]].map((k) => level[k]);
      return point.map((v, axis) => near.reduce((sum, p) => sum + p[axis], v) / (near.length + 1));
    });
  return points.map((point, i) =>
    Math.max(
      0,
      point.reduce((sum, v, axis) => sum + (level[i][axis] - v) * normals[i][axis], 0),
    ),
  );
}

/**
 * Smooths and decimates a detailed shell. The folds the light mesh loses stay in its shading,
 * through the detailed mesh's normals. With `shading`, it also keeps how much of the light
 * reaches the bottom of each fold: 1 on a crest, less by `shading` per metre of depth.
 */
export function lighten(name, vertices, faces, triangles, shading = 0) {
  const detailed = object(`${name}-detailed`, mesh(`${name}-detailed`, vertices, faces));
  for (const polygon of detailed.data.polygons) polygon.use_smooth = true;
  const smooth = detailed.modifiers.new('smooth', 'SMOOTH');
  smooth.factor = 0.5;
  smooth.iterations = 2;

  const light = detailed.copy();
  light.data = detailed.data.copy();
  C.scene.collection.objects.link(light);
  const decimate = light.modifiers.new('decimate', 'DECIMATE');
  decimate.ratio = triangles / faces.reduce((sum, face) => sum + face.length - 2, 0);
  decimate.use_collapse_triangulate = true;
  const transfer = light.modifiers.new('normals', 'DATA_TRANSFER');
  transfer.object = detailed;
  transfer.use_object_transform = false;
  transfer.use_loop_data = true;
  transfer.data_types_loops = ['CUSTOM_NORMAL'];
  transfer.loop_mapping = 'POLYINTERP_NEAREST';
  C.view_layer.update();

  const result = evaluated(light);
  const sums = Array.from({ length: result.vertices.length }, () => [0, 0, 0]);
  for (const loop of result.loops) {
    const normal = result.corner_normals[loop.index].vector;
    for (let axis = 0; axis < 3; axis++) sums[loop.vertex_index][axis] += normal[axis];
  }
  const unit = (v) => v.map((value) => value / (Math.hypot(...v) || 1));
  const shade = () => {
    const folded = evaluated(detailed);
    const points = [...folded.vertices].map(({ co }) => [co.x, co.y, co.z]);
    const normals = [...folded.vertices].map(({ normal: n }) => [n.x, n.y, n.z]);
    const depth = hollows(points, normals, faces, 8);
    return [...result.vertices].map(({ co }) => {
      let [nearest, best] = [0, Infinity];
      points.forEach(([x, y, z], i) => {
        const gap = (x - co.x) ** 2 + (y - co.y) ** 2 + (z - co.z) ** 2;
        if (gap < best) [nearest, best] = [i, gap];
      });
      return Math.round(255 * Math.max(0.45, 1 - depth[nearest] * shading));
    });
  };
  return {
    ...(shading && { shades: shade() }),
    positions: [...result.vertices].flatMap(({ co }) =>
      [co.x, co.y, co.z].map((v) => Math.round(v * 1e4)),
    ),
    normals: sums.flatMap((sum) => unit(sum).map((v) => Math.round(v * 127))),
    indices: [...result.polygons].flatMap((polygon) => [...polygon.vertices]),
  };
}
