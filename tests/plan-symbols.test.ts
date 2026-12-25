import assert from 'node:assert/strict';
import test from 'node:test';
import { createFurniture, type FurnitureKind } from '../src/furniture/model';
import { planSymbolLines, planSymbolRects } from '../src/furniture/planSymbols';
import { overallDimensionPolylines } from '../src/scene/dimensions';
import { computeScaleBar } from '../src/ui/scaleBar';

const ALL_KINDS: FurnitureKind[] = [
  'sofa',
  'table',
  'chair',
  'stool',
  'bed',
  'wardrobe',
  'dressing',
  'kitchen',
  'desk',
  'cabinet',
  'custom',
  'tv-stand',
  'tv',
  'coffee-table',
  'bookcase',
  'ottoman',
  'side-table',
  'toilet',
  'shower',
  'bathtub',
  'vanity',
  'wood-stove',
  'pellet-stove',
  'fireplace',
  'washing-machine',
  'dryer',
  'heat-pump',
  'heat-pump-outdoor',
  'water-softener',
  'electrical-panel',
  'wall-plate',
  'wall-light',
  'fiat-500e',
  'ford-fiesta',
  'tree',
  'conifer',
  'shrub',
  'vegetable-bed',
  'garden-shed',
  'flower-bed',
];

test('every furniture kind generates a non-empty architectural 2D plan symbol and fill rects', () => {
  for (const kind of ALL_KINDS) {
    const piece = createFurniture({ id: `test-${kind}`, kind });
    const rects = planSymbolRects(piece);
    const lines = planSymbolLines(piece);
    // Round plants have none: a square would hide what stands under them.
    const round = ['tree', 'conifer', 'shrub', 'flower-bed'].includes(kind);
    assert.equal(rects.length === 0, round, `${kind}: fill rects`);
    assert.ok(lines.length >= 2, `${kind}: expected detail lines in addition to outer contour`);
    // A wall plate is 1 cm deep: its symbols stand out from the wall to stay readable.
    const overhang = kind === 'wall-plate' ? 0.07 : 0.05;
    for (const poly of lines) {
      assert.ok(poly.length >= 2, `${kind}: degenerate polyline`);
      for (const [x, z] of poly) {
        assert.ok(Number.isFinite(x) && Number.isFinite(z));
        assert.ok(
          Math.abs(x) <= piece.width / 2 + 0.05 && Math.abs(z) <= piece.depth / 2 + overhang,
          `${kind}: polyline point (${x}, ${z}) exceeds footprint (${piece.width}x${piece.depth})`,
        );
      }
    }
  }
});

test('L-shaped sofa, multi-run dressing, kitchen slots and shower panels emit accurate plan details', () => {
  const sofaL = createFurniture({
    id: 'sofa-l',
    kind: 'sofa',
    params: { shape: 'corner', side: 'right', seatDepth: 0.9, returnWidth: 0.95 },
  });
  assert.equal(planSymbolRects(sofaL).length, 2);
  assert.ok(planSymbolLines(sofaL).length >= 3);

  const dressingL = createFurniture({
    id: 'dress-l',
    kind: 'dressing',
    params: { runDepth: 0.6, runs: [{ length: 2.4, turn: 'left' }, { length: 1.6 }] },
  });
  assert.equal(planSymbolRects(dressingL).length, 2);
  assert.ok(planSymbolLines(dressingL).length > 6);

  const kitchen = createFurniture({
    id: 'k-slots',
    kind: 'kitchen',
    params: {
      runDepth: 0.6,
      runs: [{ length: 3.0 }],
      worktopHeight: 0.9,
      worktopColor: '#b58d62',
      slots: [
        { run: 0, offset: 0.1, width: 0.8, kind: 'sink' },
        { run: 0, offset: 1.0, width: 0.6, kind: 'hob' },
        { run: 0, offset: 1.7, width: 0.6, kind: 'oven' },
        { run: 0, offset: 2.35, width: 0.6, kind: 'fridge' },
      ],
    },
  });
  assert.ok(planSymbolLines(kitchen).length >= 12);

  const shower = createFurniture({
    id: 'sh',
    kind: 'shower',
    params: { tray: 0.05, panels: ['back', 'left', 'front'] },
  });
  assert.equal(planSymbolLines(shower).length, 7);
  // A short panel is drawn at its length, from its own end.
  const short = createFurniture({
    id: 'sh-short',
    kind: 'shower',
    width: 1.2,
    depth: 0.9,
    params: { tray: 0, panels: ['front'], panelSpans: { front: { length: 0.8, from: 'right' } } },
  });
  const [from, to] = planSymbolLines(short).at(-1)!;
  assert.ok(Math.abs(from[0] + 0.2) < 1e-9 && Math.abs(to[0] - 0.6) < 1e-9, `${from} → ${to}`);
});

test('overallDimensionPolylines adds witness legs, overshoots and 45-degree endpoint ticks', () => {
  const polylines = overallDimensionPolylines([
    [0, 0],
    [8, 0],
    [8, 5],
    [0, 5],
  ]);
  const nearLines = (actual: number[][], expected: number[][]) => {
    assert.equal(actual.length, expected.length);
    for (let i = 0; i < actual.length; i++) {
      assert.ok(Math.abs(actual[i][0] - expected[i][0]) < 1e-9);
      assert.ok(Math.abs(actual[i][1] - expected[i][1]) < 1e-9);
    }
  };
  assert.equal(polylines.length, 10);
  // Width horizontal line sits at z = 5.6; its 45° ticks span [5.5, 5.7].
  nearLines(polylines[0], [
    [-0.12, 5.6],
    [8.12, 5.6],
  ]);
  nearLines(polylines[3], [
    [-0.1, 5.5],
    [0.1, 5.7],
  ]);
  nearLines(polylines[4], [
    [7.9, 5.5],
    [8.1, 5.7],
  ]);
  // Depth vertical line sits at x = 8.6; its 45° ticks span [8.5, 8.7].
  nearLines(polylines[5], [
    [8.6, -0.12],
    [8.6, 5.12],
  ]);
  nearLines(polylines[8], [
    [8.5, -0.1],
    [8.7, 0.1],
  ]);
  nearLines(polylines[9], [
    [8.5, 4.9],
    [8.7, 5.1],
  ]);
});

test('computeScaleBar picks clean metric steps inside pixel bounds and rejects invalid scales', () => {
  assert.equal(computeScaleBar(0), undefined);
  assert.equal(computeScaleBar(-10), undefined);
  assert.equal(computeScaleBar(Number.NaN), undefined);

  const zoomedOut = computeScaleBar(20); // 5 m -> 100 px
  assert.deepEqual(zoomedOut, { meters: 5, pixels: 100, label: '5 m' });

  const medium = computeScaleBar(52); // 2 m -> 104 px
  assert.deepEqual(medium, { meters: 2, pixels: 104, label: '2 m' });

  const zoomedIn = computeScaleBar(480); // 0.2 m -> 96 px -> "20 cm"
  assert.deepEqual(zoomedIn, { meters: 0.2, pixels: 96, label: '20 cm' });
});
