import assert from 'node:assert/strict';
import type { ShowerParams } from '../src/furniture/model';
import test from 'node:test';
import { createFurniture, validateFurnitureList } from '../src/furniture/model';
import {
  showerOpening,
  showerPanelRects,
  showerSwingPanels,
} from '../src/furniture/categories/shower/panels';
import { measurementsFromForm } from '../src/furniture/measurements';
import { CATEGORY_MODELS } from '../src/furniture/categories/models';
import { showerForm } from '../src/furniture/categories/shower/form';
import { showerDiagram } from '../src/furniture/categories/shower/diagram';

const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);

test('a panel without a span covers its whole side, as before', () => {
  const shower = createFurniture({
    kind: 'shower',
    width: 1.2,
    depth: 0.9,
    params: { panels: ['left', 'front'] },
  });
  const [left, front] = showerPanelRects(shower);
  near(left.sizeZ, 0.9);
  near(left.z, 0);
  near(front.sizeX, 1.2);
  near(front.x, 0);
  near(showerOpening(shower, 'front'), 0);
  near(showerOpening(shower, 'back'), 1.2);
});

test('a 120 cm shower with an 80 cm front panel leaves 40 cm open', () => {
  const shower = createFurniture({
    kind: 'shower',
    width: 1.2,
    depth: 0.9,
    params: { panels: ['front'], panelSpans: { front: { length: 0.8 } } },
  });
  const [front] = showerPanelRects(shower);
  near(front.sizeX, 0.8);
  // Starts at the left edge (-0.6) and ends 40 cm short of the right edge.
  near(front.x - front.sizeX / 2, -0.6);
  near(front.x + front.sizeX / 2, 0.2);
  near(showerOpening(shower, 'front'), 0.4);
});

test('a front panel can start from the right, a side panel always starts at the back', () => {
  const shower = createFurniture({
    kind: 'shower',
    width: 1.2,
    depth: 0.9,
    params: {
      panels: ['front', 'left'],
      panelSpans: { front: { length: 0.8, from: 'right' }, left: { length: 0.5 } },
    },
  });
  const [front, left] = showerPanelRects(shower);
  near(front.x + front.sizeX / 2, 0.6);
  near(front.x - front.sizeX / 2, -0.2);
  near(left.z - left.sizeZ / 2, -0.45);
  near(left.z + left.sizeZ / 2, 0.05);
  near(showerOpening(shower, 'left'), 0.4);
});

test('a span longer than its side is clamped, so shrinking a shower never invalidates it', () => {
  const shower = createFurniture({
    kind: 'shower',
    width: 1.2,
    params: { panels: ['front'], panelSpans: { front: { length: 1.1 } } },
  });
  const shrunk = validateFurnitureList([{ ...shower, width: 0.7 }])[0];
  near(showerPanelRects(shrunk)[0].sizeX, 0.7);
});

test('spans are validated: only ticked sides, sane lengths, direction only on front and back', () => {
  const spans = (value: unknown, panels = ['front']) =>
    createFurniture({
      kind: 'shower',
      params: { panels: panels as never, panelSpans: value as never },
    });
  assert.throws(() => spans({ back: { length: 0.5 } }), /longueur/);
  assert.throws(() => spans({ front: { length: 0 } }), /longueur/);
  assert.throws(() => spans({ front: { length: Number.NaN } }), /longueur/);
  assert.throws(() => spans({ front: { length: 99 } }), /longueur/);
  assert.throws(() => spans({ left: { length: 0.5, from: 'right' } }, ['left']), /longueur/);
  assert.throws(() => spans({ top: { length: 0.5 } }), /longueur/);
  assert.throws(() =>
    createFurniture({
      kind: 'table',
      params: { panelSpans: { front: { length: 1 } } },
    }),
  );
  assert.doesNotThrow(() => spans({ front: { length: 0.5, from: 'right' } }));
});

test('the form reads a length per ticked side and ignores blanks and unticked sides', () => {
  const data = new FormData();
  data.set('width', '120');
  data.set('depth', '90');
  data.set('height', '200');
  data.set('showerTray', '6');
  data.set('showerPanelFront', 'on');
  data.set('showerPanelFrontLength', '80');
  data.set('showerPanelFrontFrom', 'right');
  data.set('showerPanelLeft', 'on');
  data.set('showerPanelLeftLength', '');
  data.set('showerPanelBackLength', '30');
  const read = measurementsFromForm(data, 'shower');
  assert.deepEqual((read.params as ShowerParams).panels, ['left', 'front']);
  assert.deepEqual((read.params as ShowerParams).panelSpans, {
    front: { length: 0.8, from: 'right' },
  });
  data.delete('showerPanelFrontLength');
  assert.equal((measurementsFromForm(data, 'shower').params as ShowerParams).panelSpans, undefined);
});

const dailyWalk = (span: Record<string, unknown>, side = 'left') =>
  createFurniture({
    kind: 'shower',
    width: 0.9,
    depth: 1.6,
    params: { panels: [side as never], panelSpans: { [side]: { length: 1.1, ...span } } },
  });

test('a swing panel hangs at the free end of a fixed panel and opens 90° into the shower', () => {
  // Left panel from the back: fixed 1.10 m, then a 30 cm flap toward the entrance.
  const [flap] = showerSwingPanels(dailyWalk({ swing: 0.3 }));
  assert.equal(flap.side, 'left');
  near(flap.hingeX, -0.45 + 0.01);
  near(flap.hingeZ, -0.8 + 1.1);
  near(flap.length, 0.3);
  // Closed it continues the panel (+z); open it points to +x, into the shower.
  const open = rotateY([0, 1], flap.openAngle);
  near(open[0], 1);
  near(open[1], 0);
  const [right] = showerSwingPanels(dailyWalk({ swing: 0.3 }, 'right'));
  const rightOpen = rotateY([0, 1], right.openAngle);
  near(rightOpen[0], -1);
  const [front] = showerSwingPanels(dailyWalk({ length: 0.5, swing: 0.3, from: 'right' }, 'front'));
  near(front.hingeX, 0.45 - 0.5);
  const frontOpen = rotateY([-1, 0], front.openAngle);
  near(frontOpen[1], -1);
});

test('a swing panel is clamped to the side left free, and needs a span', () => {
  const [flap] = showerSwingPanels(dailyWalk({ length: 1.5, swing: 0.3 }));
  near(flap.length, 0.1);
  assert.deepEqual(showerSwingPanels(dailyWalk({ length: 1.6, swing: 0.3 })), []);
  assert.throws(() => dailyWalk({ swing: 0.01 }), /volet/i);
  assert.throws(() => dailyWalk({ swing: 3 }), /volet/i);
});

/** Babylon's rotation about y, applied to an (x, z) direction. */
function rotateY([x, z]: [number, number], angle: number): [number, number] {
  return [x * Math.cos(angle) + z * Math.sin(angle), -x * Math.sin(angle) + z * Math.cos(angle)];
}

test('a swing flap counts near a window, at its closed place along the panel', () => {
  const shower = dailyWalk({ swing: 0.3 });
  const glass = CATEGORY_MODELS.shower.windowVolumes!(shower).filter(
    (v) => v.bottom === (shower.params as ShowerParams).tray,
  );
  const zs = glass.map(
    (v) => Math.max(...v.polygon.map((p) => p[1])) - Math.min(...v.polygon.map((p) => p[1])),
  );
  assert.deepEqual(
    zs.map((z) => Math.round(z * 100)),
    [110, 30],
  );
});

test('the form reads a swing flap after a ticked short panel, and keeps its exact width', () => {
  const data = new FormData();
  data.set('showerPanelLeft', 'on');
  data.set('showerPanelLeftLength', '110');
  data.set('showerPanelLeftSwing', '30');
  data.set('showerPanelRightSwing', '30');
  const read = measurementsFromForm(data, 'shower').params as ShowerParams;
  assert.deepEqual(read.panelSpans, { left: { length: 1.1, swing: 0.3 } });
  const shower = dailyWalk({ swing: 0.30004 });
  const next = structuredClone(shower);
  (next.params as ShowerParams).panelSpans!.left!.swing = 0.3;
  showerForm.keepExact!(next, shower, () => true, { elements: { namedItem: () => null } } as never);
  assert.equal((next.params as ShowerParams).panelSpans!.left!.swing, 0.30004);
});

test('the popup diagram draws a swing flap open into the shower at the end of its panel', () => {
  const svg = showerDiagram(90, 160, ['left'], { left: { length: 1.1, swing: 0.3 } });
  assert.match(svg, /data-swing="left"/);
  assert.doesNotMatch(showerDiagram(90, 160, ['left'], { left: { length: 1.1 } }), /data-swing/);
});
