import assert from 'node:assert/strict';
import test from 'node:test';
import type { Level, Wall } from '../src/model/types';
import { beveledBoxFacets, carryEnds } from '../src/scene/beveledBox';
import { continuesAt, joinedEnd, WALL_BEVEL } from '../src/scene/buildHouse';

const wall = (id: string, start: Wall['start'], end: Wall['end'], rest?: Partial<Wall>): Wall => ({
  id,
  start,
  end,
  thickness: 0.1,
  ...rest,
});

test('a wall goes on only into another of the same line, thickness and height', () => {
  const first = wall('a', [0, 0], [2, 0]);
  const level = { ceilingHeight: 2.5, rooms: [], walls: [] } as unknown as Level;
  const goesOn = (other: Wall) => continuesAt(first, 'end', { ...level, walls: [first, other] });
  assert.ok(goesOn(wall('b', [2, 0], [5, 0])));
  assert.ok(goesOn(wall('b', [5, 0], [2, 0])), 'whichever way it was drawn');
  assert.ok(!goesOn(wall('b', [2, 0], [2, 3])), 'a corner');
  assert.ok(!goesOn(wall('b', [2, 0], [5, 0], { thickness: 0.2 })));
  assert.ok(!goesOn(wall('b', [2, 0], [5, 0], { height: 1 })));
  assert.ok(!goesOn(wall('b', [3, 0], [5, 0])), 'a gap');
  assert.ok(goesOn(wall('b', [2, 0], [5, 0], { height: 2.5 })), 'the ceiling height, spelt out');
  assert.ok(goesOn(wall('b', [2, 0], [5, 0], { exterior: true })), 'a façade into a partition');
  const passage = { id: 'p', kind: 'passage', width: 1, height: 2 } as const;
  const opened = (offset: number) =>
    goesOn(wall('b', [2, 0], [5, 0], { openings: [{ ...passage, offset }] }));
  assert.ok(opened(1));
  assert.ok(!opened(0), 'its opening starts at the corner');
});

test('a wall piece closes the groove beside another, and keeps its free ends chamfered', () => {
  const piece = (start: number, end: number, bottom: number, top: number) => ({
    start,
    end,
    bottom,
    from: top,
    to: top,
  });
  // A full-height jamb, the lintel over a door, then the wall beyond.
  const [jamb, lintel, beyond] = [piece(0, 1, 0, 2.5), piece(1, 2, 2.1, 2.5), piece(2, 4, 0, 2.5)];
  const pieces = [jamb, lintel, beyond];
  const joined = (of: typeof jamb, end: 'start' | 'end', among = pieces) =>
    joinedEnd(of, end, among, 0.1);
  assert.equal(joined(lintel, 'start'), WALL_BEVEL, 'over the jamb’s chamfer');
  assert.equal(joined(lintel, 'end'), WALL_BEVEL);
  const thin = piece(0.99, 1, 0, 2.5);
  assert.ok(joined(lintel, 'start', [thin, lintel])! < 0.0025, 'no further than a thin one’s');
  assert.equal(joined(jamb, 'end'), undefined, 'the door’s edge catches the light');
  assert.equal(joined(jamb, 'start'), undefined);
  assert.equal(joined(piece(4, 5, 0, 2.5), 'start'), 0, 'two equal pieces just meet');
});

test('a carried end is flat and reaches past the box; the other keeps its chamfer', () => {
  const [width, reach] = [2, 0.004];
  const facets = carryEnds(beveledBoxFacets(width, 1, 0.1, 0.004), width, 0.004, [
    reach,
    undefined,
  ]);
  const points = facets.flatMap(({ points }) => points);
  const left = points.filter(([x]) => x < 0);
  assert.ok(left.every(([x]) => Math.abs(x + width / 2 + reach) < 1e-9));
  const end = facets.filter(({ points }) => points.every(([x]) => x < 0));
  assert.ok(end.length > 1 && end.every(({ normal }) => normal[0] === -1), 'shaded as one face');
  const right = new Set(points.filter(([x]) => x > 0).map(([x]) => x.toFixed(4)));
  assert.deepEqual([...right].sort(), ['0.9960', '1.0000']);
});
