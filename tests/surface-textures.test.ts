import assert from 'node:assert/strict';
import test from 'node:test';
import { Constants } from '@babylonjs/core/Engines/constants';
import { createRoughnessTexture, redChannel, uploadSurfaceMap } from '../src/scene/surfaceTextures';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { worldScaleUvs } from '../src/scene/buildHouse';
import {
  fenceMeshData,
  furnitureMaps,
  hedgeMapData,
  greyFromField,
  normalFromHeight,
  createSurfaceTextures,
  planksDetailData,
  planksMapData,
  exteriorMaps,
  fabricMapData,
  surfaceMaps,
  type SurfaceMapData,
} from '../src/scene/surfaceTextures';

function channel(map: SurfaceMapData, x: number, y: number, c: number) {
  return map.data[(y * map.size + x) * 4 + c];
}

test('a flat height field gives a flat normal', () => {
  const size = 8;
  const flat = new Float32Array(size * size).fill(0.5);
  const map = normalFromHeight(flat, size, 4);
  for (let i = 0; i < size * size; i++) {
    assert.equal(map[i * 4], 128, 'no tilt in x');
    assert.equal(map[i * 4 + 1], 128, 'no tilt in y');
    assert.equal(map[i * 4 + 2], 255, 'the normal points straight out');
  }
});

test('a ramp tilts the normal against the slope', () => {
  const size = 8;
  const ramp = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) ramp[y * size + x] = x / size;
  const map = normalFromHeight(ramp, size, 4);
  const middle = (4 * size + 4) * 4;
  assert.ok(map[middle] < 128, 'a rising slope must lean the normal towards -x');
  assert.equal(map[middle + 1], 128, 'a ramp along x must not tilt y');
});

test('a grey field becomes an opaque grey texture', () => {
  const field = new Float32Array([0, 0.5, 1, 2]);
  const map = greyFromField(field, 2);
  assert.deepEqual(
    [...map],
    [0, 0, 0, 255, 128, 128, 128, 255, 255, 255, 255, 255, 255, 255, 255, 255],
  );
});

/** The seam is one texel wide in the periodic domain, so it must not stand out. */
function assertTiles(map: SurfaceMapData, name: string) {
  for (let y = 0; y < map.size; y++) {
    let interior = 0;
    for (let x = 0; x < map.size - 1; x++) {
      for (let c = 0; c < 3; c++) {
        interior = Math.max(interior, Math.abs(channel(map, x, y, c) - channel(map, x + 1, y, c)));
      }
    }
    for (let c = 0; c < 3; c++) {
      const seam = Math.abs(channel(map, 0, y, c) - channel(map, map.size - 1, y, c));
      assert.ok(
        seam <= interior * 1.5 + 2,
        `${name} must tile horizontally: seam ${seam} against an interior step of ${interior} at row ${y}`,
      );
    }
  }
  for (let x = 0; x < map.size; x++) {
    let interior = 0;
    for (let y = 0; y < map.size - 1; y++) {
      for (let c = 0; c < 3; c++) {
        interior = Math.max(interior, Math.abs(channel(map, x, y, c) - channel(map, x, y + 1, c)));
      }
    }
    for (let c = 0; c < 3; c++) {
      const seam = Math.abs(channel(map, x, 0, c) - channel(map, x, map.size - 1, c));
      assert.ok(
        seam <= interior * 1.5 + 2,
        `${name} must tile vertically: seam ${seam} against an interior step of ${interior} at column ${x}`,
      );
    }
  }
}

test('every generated map tiles without a seam', () => {
  const maps = { ...surfaceMaps.get(), ...exteriorMaps.get(), ...fabricMapData() };
  for (const [name, map] of Object.entries(maps)) assertTiles(map, name);
});

test('the relief maps carry relief and the roughness maps stay near one', () => {
  const maps = surfaceMaps.get();
  for (const name of ['plasterNormal', 'concreteNormal', 'metalNormal'] as const) {
    const map = maps[name];
    let min = 255;
    let max = 0;
    for (let i = 0; i < map.size * map.size; i++) {
      const value = map.data[i * 4];
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    assert.ok(max - min > 8, `${name} must actually tilt, got a range of ${max - min}`);
  }
  for (const name of ['plasterRoughness', 'concreteRoughness', 'metalRoughness'] as const) {
    const map = maps[name];
    let min = 255;
    let max = 0;
    for (let i = 0; i < map.size * map.size; i++) {
      const value = map.data[i * 4];
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    assert.ok(min > 100, `${name} multiplies the material roughness, so it must stay near one`);
    assert.ok(max - min > 4, `${name} must vary, otherwise it is a constant`);
  }
});

test('box UVs are rewritten in metres, whatever the face', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const mesh = MeshBuilder.CreateBox('wall', { width: 4, height: 2.5, depth: 0.2 }, scene);
    worldScaleUvs(mesh);
    const uvs = mesh.getVerticesData(VertexBuffer.UVKind)!;
    const normals = mesh.getVerticesData(VertexBuffer.NormalKind)!;
    let largeFaceU = 0;
    let largeFaceV = 0;
    for (let i = 0; i < normals.length / 3; i++) {
      if (Math.abs(normals[i * 3 + 2]) < 0.5) continue;
      largeFaceU = Math.max(largeFaceU, Math.abs(uvs[i * 2]));
      largeFaceV = Math.max(largeFaceV, Math.abs(uvs[i * 2 + 1]));
    }
    assert.equal(largeFaceU, 2, 'a 4 m wall spans four one-metre tiles, so u reaches 2');
    assert.equal(largeFaceV, 1.25, 'a 2.5 m wall spans two and a half tiles, so v reaches 1.25');
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('the maps reach the GPU as tiling textures', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const textures = createSurfaceTextures(scene);
    const expected: [keyof typeof textures, number][] = [
      ['plasterNormal', 256],
      ['plasterRoughness', 256],
      ['concreteNormal', 256],
      ['concreteRoughness', 256],
      ['metalNormal', 256],
      ['metalRoughness', 256],
    ];
    for (const [name, size] of expected) {
      const texture = textures[name];
      assert.equal(texture.getSize().width, size, `${name} must be ${size} px`);
      assert.equal(texture.wrapU, Texture.WRAP_ADDRESSMODE, `${name} must tile`);
      assert.equal(texture.wrapV, Texture.WRAP_ADDRESSMODE, `${name} must tile`);
    }
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('slates step up at every course butt, are separated by a groove, and vary in tone', () => {
  const { slateNormal: map, slateAlbedo } = exteriorMaps.get();
  /** Groups of strong tilts along a line, merging neighbours closer than 5 texels. */
  const clusters = (tilt: number[]) => {
    const strong = tilt.flatMap((value, index) => (Math.abs(value) > 40 ? [index] : []));
    return strong.filter((index, k) => k === 0 || index - strong[k - 1] > 5).length;
  };
  // One cluster per 11.5 cm course butt, plus the butt cut by the seam if it falls on row 0.
  const up = Array.from({ length: map.size }, (_, y) => channel(map, 20, y, 1) - 128);
  const butts = clusters(up);
  assert.ok(butts === 24 || butts === 25, `24 course butts per tile, got ${butts}`);
  // One cluster per joint, twelve 23 cm slates per course.
  const across = Array.from({ length: map.size }, (_, x) => channel(map, x, 25, 0) - 128);
  const joints = clusters(across);
  assert.ok(joints === 12 || joints === 13, `twelve joints per course, got ${joints}`);
  // The middle of each slate of one course: no two neighbours alike, none standing out.
  const px = map.size / 12;
  const tones = Array.from({ length: 12 }, (_, i) =>
    channel(slateAlbedo, Math.round((i + 0.5) * px), 15, 1),
  );
  assert.ok(new Set(tones).size > 6, `slate tones ${tones}`);
  assert.ok(Math.max(...tones) - Math.min(...tones) < 90, `slate tones ${tones}`);
});

test('roof, drive and fabric keep the chosen colour as their average', () => {
  const { slateAlbedo, gravelAlbedo } = exteriorMaps.get();
  for (const map of [slateAlbedo, gravelAlbedo, fabricMapData().albedo]) {
    let sum = 0;
    for (let i = 0; i < map.data.length; i += 4) {
      const c = map.data[i + 1] / 255;
      sum += c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }
    const average = (sum / (map.data.length / 4)) * map.gain!;
    assert.ok(Math.abs(average - 1) < 0.02, `average ${average}`);
  }
});

test('the lawn varies over metres and its detail map stays neutral on average', () => {
  const { lawnAlbedo, lawnDetail } = exteriorMaps.get();
  // Mean green over 2 m squares: broad patches make them differ visibly.
  const square = lawnAlbedo.size / 8;
  const means: number[] = [];
  for (let sy = 0; sy < 8; sy++)
    for (let sx = 0; sx < 8; sx++) {
      let sum = 0;
      for (let y = sy * square; y < (sy + 1) * square; y++)
        for (let x = sx * square; x < (sx + 1) * square; x++) sum += channel(lawnAlbedo, x, y, 1);
      means.push(sum / square / square);
    }
  assert.ok(Math.max(...means) - Math.min(...means) > 15, 'patches over several metres');
  const overall = means.reduce((a, b) => a + b, 0) / means.length;
  assert.ok(Math.abs(overall - 160) < 12, `the lawn keeps its green on average, got ${overall}`);
  for (const c of [0, 2]) {
    let sum = 0;
    for (let i = 0; i < lawnDetail.size * lawnDetail.size; i++) sum += lawnDetail.data[i * 4 + c];
    const mean = sum / lawnDetail.size / lawnDetail.size;
    assert.ok(Math.abs(mean - 128) < 8, `detail channel ${c} is neutral on average, got ${mean}`);
  }
});

test('the fence mesh is mostly open, with wires that meet across the tile seam', () => {
  const { size, data } = fenceMeshData();
  let open = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] === 0) open++;
  const ratio = open / (size * size);
  assert.ok(ratio > 0.6 && ratio < 0.9, `open share ${ratio}`);
  // A wire at the first column and row: repeated tiles keep an unbroken grid.
  for (let y = 0; y < size; y++) assert.equal(data[y * size * 4 + 3], 255);
  for (let x = 0; x < size; x++) assert.equal(data[x * 4 + 3], 255);
});

test('the hedge reads as foliage: soft greens its shape can show through, and leaf detail neutral on average', () => {
  const { albedo, detail } = hedgeMapData();
  let low = 255,
    high = 0,
    green = 0;
  const texels = albedo.size * albedo.size;
  for (let i = 0; i < texels; i++) {
    const [r, g, b] = [albedo.data[i * 4], albedo.data[i * 4 + 1], albedo.data[i * 4 + 2]];
    low = Math.min(low, g);
    high = Math.max(high, g);
    if (g > r && g > b) green++;
  }
  assert.ok(high - low > 15, `green spread ${low}..${high}`);
  assert.equal(green, texels, 'every texel stays green');
  // A detail map must not shift the hedge's mean colour, only modulate it.
  let sum = 0;
  let sharpEdges = 0;
  for (let y = 0; y < detail.size; y++) {
    for (let x = 0; x < detail.size; x++) {
      const i = y * detail.size + x;
      const v = detail.data[i * 4];
      sum += v;
      const right = detail.data[(y * detail.size + ((x + 1) % detail.size)) * 4];
      if (Math.abs(v - right) >= 24) sharpEdges++;
    }
  }
  const mean = sum / (detail.size * detail.size);
  assert.ok(Math.abs(mean - 128) < 12, `detail mean ${mean}`);
  assert.ok(
    sharpEdges > detail.size * 6,
    `expected crisp overlapping leaf edges, got ${sharpEdges}`,
  );
});

test('the furniture wood grain runs straight along U instead of curling into rings', () => {
  const { size, data } = furnitureMaps.get().woodAlbedo;
  let along = 0,
    across = 0;
  for (let y = 0; y < size - 1; y++)
    for (let x = 0; x < size - 1; x++) {
      const at = (y * size + x) * 4;
      along += Math.abs(data[at] - data[at + 4]);
      across += Math.abs(data[at] - data[at + size * 4]);
    }
  assert.ok(along * 6 < across, `grain change along ${along}, across ${across}`);
});

test('furniture wood and stone keep the chosen colour as their average', () => {
  const maps = furnitureMaps.get();
  for (const [name, map] of [
    ['wood', maps.woodAlbedo],
    ['stone', maps.stoneAlbedo],
  ] as const) {
    let sum = 0;
    for (let i = 0; i < map.size * map.size; i++) {
      // Albedo maps are sampled as sRGB: decode each texel to linear before averaging.
      const c = map.data[i * 4] / 255;
      sum += c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }
    const average = (sum / (map.size * map.size)) * (map.gain ?? 1);
    assert.ok(Math.abs(average - 1) < 0.02, `${name} average ${average}`);
    assert.ok((map.gain ?? 1) < 1.3, `${name} gain ${map.gain} would blow out pale colours`);
  }
});

test('furniture wood grain is contrasted enough to read as a laminate decor', () => {
  const { woodAlbedo: map } = furnitureMaps.get();
  const texels = map.size * map.size;
  let sum = 0,
    squares = 0;
  for (let i = 0; i < texels; i++) {
    sum += map.data[i * 4];
    squares += map.data[i * 4] ** 2;
  }
  const mean = sum / texels;
  // Wood-effect laminates vary by roughly a tenth of their tone; below a few percent it reads as plain paint.
  const spread = Math.sqrt(squares / texels - mean ** 2) / mean;
  assert.ok(spread > 0.065 && spread < 0.14, `wood grain spread ${spread}`);
});

test('furniture wood and stone maps tile seamlessly', () => {
  for (const [name, map] of Object.entries(furnitureMaps.get())) assertTiles(map, name);
});

test('furniture stone keeps an even tone and shows its pattern as cleaved relief', () => {
  const { stoneAlbedo, stoneNormal } = furnitureMaps.get();
  const texels = stoneAlbedo.size * stoneAlbedo.size;
  let sum = 0,
    squares = 0;
  for (let i = 0; i < texels; i++) {
    sum += stoneAlbedo.data[i * 4];
    squares += stoneAlbedo.data[i * 4] ** 2;
  }
  const spread = Math.sqrt(squares / texels - (sum / texels) ** 2);
  // A light slate decor reads as one pale tone: no dark clouds that look like dirt.
  assert.ok(spread > 2 && spread < 6, `stone tone spread ${spread}`);
  // Cleavage edges tilt the normal well away from flat on part of the tile.
  let tilted = 0;
  for (let i = 0; i < stoneNormal.size * stoneNormal.size; i++)
    if (Math.abs(stoneNormal.data[i * 4] - 128) + Math.abs(stoneNormal.data[i * 4 + 1] - 128) > 40)
      tilted++;
  const share = tilted / (stoneNormal.size * stoneNormal.size);
  assert.ok(share > 0.01 && share < 0.2, `stone cleavage share ${share}`);
});

test('room planks tile seamlessly with longitudinal grain, subtle tone and matte relief', () => {
  const maps = planksMapData({ color: '#cfae8a', length: 1.2, width: 0.23 });
  assertTiles(maps.albedo, 'planksAlbedo');
  assertTiles(maps.normal, 'planksNormal');
  assertTiles(maps.roughness, 'planksRoughness');

  const { size, data } = maps.albedo;
  // Grain runs along U (plank length), so interior variation across V is much higher than along U.
  let along = 0,
    across = 0;
  const yStart = Math.round(size * 0.02),
    yEnd = Math.round(size * 0.14);
  const xStart = Math.round(size * 0.12),
    xEnd = Math.round(size * 0.52);
  for (let y = yStart; y < yEnd; y++)
    for (let x = xStart; x < xEnd; x++) {
      const at = (y * size + x) * 4;
      along += Math.abs(data[at] - data[at + 4]);
      across += Math.abs(data[at] - data[at + size * 4]);
    }
  assert.ok(along * 2.2 < across, `plank grain along ${along}, across ${across}`);

  // Mean colour stays close to the authored hex instead of drifting dark.
  let sumR = 0,
    sumG = 0,
    sumB = 0;
  const texels = size * size;
  for (let i = 0; i < texels; i++) {
    sumR += data[i * 4];
    sumG += data[i * 4 + 1];
    sumB += data[i * 4 + 2];
  }
  assert.ok(Math.abs(sumR / texels - 0xcf) < 12, `mean R ${sumR / texels}`);
  assert.ok(Math.abs(sumG / texels - 0xae) < 12, `mean G ${sumG / texels}`);
  assert.ok(Math.abs(sumB / texels - 0x8a) < 12, `mean B ${sumB / texels}`);

  // Relief tilts and roughness stays matte with variation.
  let minN = 255,
    maxN = 0,
    minR = 255,
    maxR = 0;
  for (let i = 0; i < texels; i++) {
    const n = maps.normal.data[i * 4];
    const r = maps.roughness.data[i * 4];
    if (n < minN) minN = n;
    if (n > maxN) maxN = n;
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
  }
  assert.ok(maxN - minN > 8, `planksNormal tilt range ${maxN - minN}`);
  assert.ok(minR > 160, `planksRoughness stays matte, min ${minR}`);
  assert.ok(maxR - minR > 4, `planksRoughness varies, range ${maxR - minR}`);

  const detail = planksDetailData();
  assertTiles(detail, 'planksDetail');
  for (const c of [0, 2]) {
    let sum = 0;
    for (let i = 0; i < detail.size * detail.size; i++) sum += detail.data[i * 4 + c];
    const mean = sum / (detail.size * detail.size);
    assert.ok(Math.abs(mean - 128) < 6, `planksDetail channel ${c} stays neutral, got ${mean}`);
  }
});

test('a roughness map takes one byte per texel, holding the channel Babylon reads', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const map = {
    size: 2,
    data: new Uint8Array([10, 1, 2, 3, 20, 1, 2, 3, 30, 1, 2, 3, 40, 1, 2, 3]),
  };
  assert.deepEqual([...redChannel(map)], [10, 20, 30, 40]);
  assert.equal(createRoughnessTexture(scene, 2, map).textureFormat, Constants.TEXTUREFORMAT_R);
  assert.equal(
    createSurfaceTextures(scene).plasterRoughness.textureFormat,
    Constants.TEXTUREFORMAT_R,
  );
  scene.dispose();
  engine.dispose();
});

test('a late map holds the view back, then fills its texture unless it was released', async () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const map = { size: 2, data: new Uint8Array(16).fill(7) };
    const pending = Promise.resolve(map);
    const uploads: unknown[] = [];
    const update = engine.updateRawTexture.bind(engine);
    const late = { size: 2, pending };
    uploadSurfaceMap(scene, 'colour', late);
    uploadSurfaceMap(scene, 'roughness', late, true);
    uploadSurfaceMap(scene, 'released', late).dispose();
    engine.updateRawTexture = (...args: Parameters<typeof update>) => {
      uploads.push(args[1]);
      update(...args);
    };
    assert.equal(scene.getWaitingItemsCount(), 2);
    await pending;
    await Promise.resolve();
    assert.deepEqual(uploads, [map.data, redChannel(map)]);
    assert.equal(scene.getWaitingItemsCount(), 0);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});
