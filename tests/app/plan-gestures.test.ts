import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import type { Point2 } from '../../src/model/types';
import { bootApp } from './harness';

let house: Awaited<ReturnType<typeof bootApp>>;
before(async () => {
  house = await bootApp();
  await house.install({ ...house.demo(), id: 'gestures', name: 'Gestes' });
  house.app.viewer.setMode('plan');
  house.$('#tool-plan-edit').click();
});

const pointer = (
  type: 'down' | 'move' | 'up' | 'tap',
  at: Point2,
  shiftKey = false,
  { button = 0, pointerId = 1 } = {},
) =>
  house.app.viewer.planPointer?.(type, at, {
    type: `pointer${type}`,
    button,
    pointerId,
    clientX: at[0] * 100,
    clientY: at[1] * 100,
    shiftKey,
  } as PointerEvent);
const click = (at: Point2) => {
  for (const type of ['move', 'down', 'up', 'tap'] as const) pointer(type, at);
};
const cancel = (pointerId = 1) =>
  house
    .$('#scene')
    .dispatchEvent(Object.assign(new Event('pointercancel', { bubbles: true }), { pointerId }));
const drag = (from: Point2, to: Point2, { shift = false, cancelled = false } = {}) => {
  pointer('down', from);
  pointer('move', to, shift);
  // Babylon follows the browser's cancellation with a `pointerup` like any other.
  if (cancelled) cancel();
  pointer('up', to, shift);
};

const roofs = () => house.app.current.site!.roofs!;
const vent = () => roofs().flatMap((roof) => roof.vents ?? [])[0];
/** Each element a Plan drag moves: how to select it, and where it stands. */
const elements: Record<string, { select(): Point2; position(): Point2 }> = {
  wall: {
    select() {
      house.$('#select-tool').click();
      const [{ start, end }] = house.app.viewer.level.walls;
      const at: Point2 = [start[0] * 0.9 + end[0] * 0.1, start[1] * 0.9 + end[1] * 0.1];
      click(at);
      return at;
    },
    position: () => house.app.viewer.level.walls[0].start,
  },
  light: {
    select() {
      house.$('#select-tool').click();
      const { position } = house.app.viewer.level.lights[0];
      click(position);
      return position;
    },
    position: () => house.app.viewer.level.lights[0].position,
  },
  'roof vent': {
    select() {
      house.$('#roof-tool').click();
      if (!house.app.current.site?.roofs) house.$('[data-action="add-roof"]').click();
      if (!vent()) {
        house.$('[data-roof-place="outlet"]').click();
        const corners = roofs()[0].faces[0].map((i) => roofs()[0].vertices[i]);
        const middle = (axis: 0 | 2) =>
          corners.reduce((sum, p) => sum + p[axis], 0) / corners.length;
        click([middle(0), middle(2)]);
      }
      click(vent().center);
      return vent().center;
    },
    position: () => vent().center,
  },
  'corner of the plot': {
    select() {
      house.$('#tool-site-edit').click();
      house.$('#site-select').click();
      const [corner] = house.app.current.site!.boundary!;
      click(corner);
      return corner;
    },
    position: () => house.app.current.site!.boundary![0],
  },
};

for (const [name, { select, position }] of Object.entries(elements))
  test(`a drag of a ${name} moves it, and one the browser cancels changes nothing`, () => {
    const from = select();
    const before = house.app.current;
    const to: Point2 = [from[0] - 0.2, from[1] - 0.2];
    drag(from, to, { cancelled: true });
    assert.equal(house.app.current, before);
    const start = position();
    drag(from, to);
    assert.notDeepEqual(position(), start, house.$('#plan-hint').textContent!);
  });

test('a second finger or the right button leaves the drag to the pointer that began it', () => {
  if (house.$('#plan-edit-bar').hidden) house.$('#tool-plan-edit').click();
  const { select, position } = elements.light;
  const from = select();
  const to: Point2 = [from[0] - 0.2, from[1]];
  pointer('down', from);
  pointer('move', to);
  const before = house.app.current;
  pointer('down', [from[0] + 1, from[1]], false, { pointerId: 2 });
  cancel(2);
  pointer('up', from, false, { pointerId: 2 });
  pointer('up', to, false, { button: 2 });
  assert.equal(house.app.current, before);
  pointer('up', to);
  assert.ok(Math.abs(position()[0] - to[0]) < 0.05);
});

for (const [name, change] of Object.entries({
  'another tool': () => house.$('#roof-tool').click(),
  Mesurer: () => house.$('#tool-measure').click(),
}))
  test(`${name} chosen during a drag gives it up, and the camera back`, () => {
    if (house.$('#plan-edit-bar').hidden) house.$('#tool-plan-edit').click();
    const from = elements.wall.select();
    const { viewer } = house.app;
    const attach = viewer.orbit.attachControl;
    let attached = 0;
    viewer.orbit.attachControl = () => void attached++;
    const before = house.app.current;
    pointer('down', from);
    pointer('move', [from[0] - 0.2, from[1] - 0.2]);
    change();
    viewer.orbit.attachControl = attach;
    pointer('up', [from[0] - 0.2, from[1] - 0.2]);
    if (viewer.measureMode) house.$('#tool-measure').click();
    assert.equal(house.app.current, before);
    assert.equal(attached, 1);
  });

test('Shift frees a roof element from the 5 cm grid', () => {
  if (house.$('#plan-edit-bar').hidden) house.$('#tool-plan-edit').click();
  const from = elements['roof vent'].select();
  drag(from, [from[0] + 0.013, from[1]], { shift: true });
  assert.ok(Math.abs(vent().center[0] - from[0] - 0.013) < 1e-6);
});
