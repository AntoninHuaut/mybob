import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultGroutColor } from '../src/model/paint';
import { tilesMapData, TILES_GRID } from '../src/scene/tileMaps';

const anthracite = { color: '#4a4b4d', length: 0.6, width: 0.6 } as const;

test('the default grout follows the tile colour: a shade lighter on dark tiles, darker on pale ones', () => {
  assert.equal(defaultGroutColor('#4a4b4d'), '#595a5b');
  assert.equal(defaultGroutColor('#ffffff'), '#dbdbdb');
});

const byte = (hex: string, channel: number) =>
  parseInt(hex.slice(1 + 2 * channel, 3 + 2 * channel), 16);

/** Pixel of the map at a point given in metres within its period. */
function at(
  map: { size: number; data: Uint8Array },
  period: readonly [number, number],
  x: number,
  z: number,
) {
  const px = Math.floor((x / period[0]) * map.size);
  const py = Math.floor((z / period[1]) * map.size);
  const i = (py * map.size + px) * 4;
  return [...map.data.slice(i, i + 4)];
}

function mean(map: { size: number; data: Uint8Array }, channel: number) {
  let sum = 0;
  for (let i = channel; i < map.data.length; i += 4) sum += map.data[i];
  return sum / (map.data.length / 4) / 255;
}

function spread(map: { size: number; data: Uint8Array }, period: readonly [number, number]) {
  // Luminance spread inside one tile, away from its joints.
  const values: number[] = [];
  for (let x = 0.1; x < 0.5; x += 0.01)
    for (let z = 0.1; z < 0.5; z += 0.01) values.push(at(map, period, x, z)[0]);
  return Math.max(...values) - Math.min(...values);
}

test('the tile maps span a grid of tiles at their real size, the joints in the grout colour', () => {
  const maps = tilesMapData({ ...anthracite, groutColor: '#202122' });
  assert.deepEqual(maps.period, [TILES_GRID * 0.6, TILES_GRID * 0.6]);
  const joint = at(maps.albedo, maps.period, 0.6, 0.3);
  assert.deepEqual(joint.slice(0, 3), [0x20, 0x21, 0x22]);
  const tile = at(maps.albedo, maps.period, 0.3, 0.3);
  assert.ok(Math.abs(tile[0] - byte(anthracite.color, 0)) < 20, 'the tile keeps its colour');
});

test('joints are recessed: the normal tilts at a tile edge and stays flat in its middle', () => {
  const maps = tilesMapData(anthracite);
  const flat = at(maps.normal, maps.period, 0.3, 0.3);
  const edge = at(maps.normal, maps.period, 0.6 - 0.004, 0.3);
  assert.ok(Math.abs(flat[0] - 128) < 12, 'flat inside the tile');
  assert.ok(Math.abs(edge[0] - 128) > 20, 'bevelled toward the joint');
});

test('a mineral tile is matte and grained where a satin one keeps its sheen', () => {
  const satin = tilesMapData(anthracite);
  const mineral = tilesMapData({ ...anthracite, surface: 'mineral' });
  assert.ok(mean(mineral.roughness, 1) > 0.7, 'matte');
  assert.ok(mean(satin.roughness, 1) < 0.55, 'satin keeps the former sheen');
  assert.ok(mean(mineral.roughness, 1) > mean(satin.roughness, 1) + 0.2);
  assert.ok(spread(mineral.albedo, mineral.period) > 2 * spread(satin.albedo, satin.period));
  assert.ok(mineral.detail, 'mineral grain at real-world scale');
  assert.equal(satin.detail, undefined);
});
