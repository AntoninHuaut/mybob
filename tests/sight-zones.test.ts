import assert from 'node:assert/strict';
import test from 'node:test';
import { OUTSIDE_ZONE, WALL_ZONE, zoneAt } from '../src/model/roomZones';
import { sightZones, zonesUnder } from '../src/model/sightZones';
import type { Level, Opening, Point2, Wall } from '../src/model/types';

const rect = (x0: number, z0: number, x1: number, z1: number): Point2[] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];
const door: Opening = { id: 'door', kind: 'door', offset: 1, width: 0.8, height: 2 };
/** Two rooms, west and east of a partition at x = 3. */
function level(partition: Partial<Wall> = {}, more: Wall[] = []): Level {
  const wall = (id: string, start: Point2, end: Point2, openings?: Opening[]): Wall => ({
    id,
    start,
    end,
    thickness: 0.2,
    exterior: true,
    openings,
  });
  return {
    id: 'l',
    name: 'L',
    elevation: 3,
    ceilingHeight: 2.5,
    outline: rect(0, 0, 6, 4),
    walls: [
      wall('north', [0, 0.1], [6, 0.1]),
      wall('south', [0, 3.9], [6, 3.9]),
      wall('west', [0.1, 0], [0.1, 4]),
      wall(
        'east',
        [5.9, 0],
        [5.9, 4],
        [{ id: 'window', kind: 'window', offset: 1.5, width: 1, height: 1, sill: 1 }],
      ),
      { id: 'partition', start: [3, 0.2], end: [3, 3.8], thickness: 0.1, ...partition },
      ...more,
    ],
    rooms: [],
    lights: [],
    spawn: { position: [1, 1], yaw: 0 },
  };
}
const sides = (plan: Level) => {
  const { zones, links } = sightZones(plan);
  const [west, east] = [zoneAt(zones, [1, 2]), zoneAt(zones, [5, 2])];
  return { zones, links, west, east };
};

test('a full wall parts two spaces, whatever the rooms drawn on them', () => {
  const { zones, west, east } = sides(level());
  assert.notEqual(west, east);
  assert.ok(west > OUTSIDE_ZONE && east > OUTSIDE_ZONE);
  assert.equal(zoneAt(zones, [3, 2]), WALL_ZONE);
  assert.equal(zoneAt(zones, [-0.2, 2]), OUTSIDE_ZONE);
});

test('the eye passes over a wall under the ceiling and through a gap light ignores', () => {
  for (const partition of [{ height: 2.1 }, { end: [3, 3.7] as Point2 }]) {
    const { west, east } = sides(level(partition));
    assert.equal(west, east);
  }
});

test('an opening links its two spaces at its place in the world', () => {
  const { links, west, east } = sides(level({ openings: [door] }));
  const found = links.find((link) => link.id === 'door')!;
  assert.deepEqual(new Set(found.zones), new Set([west, east]));
  assert.deepEqual([found.bottom, found.top, found.closable], [3, 5, true]);
  assert.deepEqual(
    links
      .find((link) => link.id === 'window')!
      .zones.slice()
      .sort(),
    [OUTSIDE_ZONE, east].sort(),
  );
});

test('only a solid leaf hides what is behind it', () => {
  const closable = (opening: Partial<Opening>) =>
    sides(level({ openings: [{ ...door, ...opening }] })).links.find((l) => l.id === 'door')!
      .closable;
  assert.equal(closable({ kind: 'garage' }), true);
  for (const opening of [
    { glazed: true },
    { leafDesign: 'glazed-strip' },
    { kind: 'sliding' },
    { kind: 'passage' },
  ] as Partial<Opening>[])
    assert.equal(closable(opening), false);
});

test('an opening leads through the lining wall that stands against its own', () => {
  const lining: Wall = {
    id: 'lining',
    start: [3.1, 0.2],
    end: [3.1, 3.8],
    thickness: 0.1,
    openings: [{ ...door, id: 'lining-door' }],
  };
  const { links, west, east } = sides(level({ openings: [door] }, [lining]));
  const found = links.find((link) => link.id === 'door')!;
  assert.deepEqual(new Set(found.zones), new Set([west, east]));
});

test('two rooms parted by a wall that ends against a door see each other round its frame', () => {
  const across: Wall = { id: 'across', start: [3.05, 1.6], end: [5.8, 1.6], thickness: 0.1 };
  const { zones, links } = sightZones(level({ openings: [door] }, [across]));
  const pair = [zoneAt(zones, [5, 1]), zoneAt(zones, [5, 3])].sort();
  const around = links.filter(
    (l) => l.id === 'door' && l.zones.slice().sort().join() === pair.join(),
  );
  assert.deepEqual(
    around.map((link) => link.closable),
    [false],
  );
});

test('a box stands in the spaces it covers or nearly touches', () => {
  const { zones, west, east } = sides(level());
  assert.deepEqual([...zonesUnder(zones, [1, 1], [2, 2])], [west]);
  assert.deepEqual([...zonesUnder(zones, [2.5, 1], [3.5, 2])].sort(), [west, east].sort());
  assert.ok(zonesUnder(zones, [-9, 1], [1, 2]).has(OUTSIDE_ZONE));
});
