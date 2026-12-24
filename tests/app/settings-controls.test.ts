import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import type { Point2 } from '../../src/model/types';
import { bootApp } from './harness';

let house: Awaited<ReturnType<typeof bootApp>>;
before(async () => {
  house = await bootApp();
  await house.install({ ...house.demo(), id: 'settings', name: 'Réglages' });
  house.app.viewer.setMode('plan');
  house.$('#tool-plan-edit').click();
});

const click = (at: Point2) => {
  for (const type of ['move', 'down', 'up', 'tap'] as const)
    house.app.viewer.planPointer?.(type, at, {
      type: `pointer${type}`,
      button: 0,
      clientX: 0,
      clientY: 0,
      shiftKey: true,
    } as PointerEvent);
};
const change = (selector: string, set: (field: HTMLInputElement) => void) => {
  const field = house.$(selector) as HTMLInputElement;
  set(field);
  field.dispatchEvent(new Event('change', { bubbles: true }));
};

test('a flue takes its own stack colour and gives it back', () => {
  house.$('#flue-tool').click();
  click(house.app.current.flues![0].position);
  const color = () => house.app.current.flues![0].stackColor;
  change('#flue-inspector [name="stackColor:own"]', (box) => (box.checked = true));
  change('#flue-inspector [name="stackColor"]', (field) => (field.value = '#363c42'));
  assert.equal(color(), '#363c42');
  change('#flue-inspector [name="stackColor:own"]', (box) => (box.checked = false));
  assert.equal(color(), undefined);
});

test('a refused flue placement keeps the selected flue and its settings', () => {
  house.$('#flue-tool').click();
  click(house.app.current.flues![0].position);
  const field = house.$('#flue-inspector [name="diameter"]');
  const before = house.app.current;
  click([-100, -100]);
  assert.equal(house.app.current, before);
  assert.equal(house.$('#flue-inspector').hidden, false);
  assert.equal(house.$('#flue-inspector [name="diameter"]'), field);
});

test('a second Delete after removing a flue leaves undo one step away', () => {
  house.$('#flue-tool').click();
  const [flue] = house.app.current.flues!;
  click(flue.position);
  house.press('Delete');
  assert.ok(house.$('#flue-inspector').hidden);
  house.press('Delete');
  house.press('z', { ctrlKey: true });
  assert.equal(house.app.current.flues?.[0]?.id, flue.id);
});

test('a click on a slope places the chosen vent, and Delete removes it', () => {
  house.$('#roof-tool').click();
  const vents = () => house.app.current.site!.roofs!.flatMap((roof) => roof.vents ?? []);
  if (!house.app.current.site?.roofs) house.$('[data-action="add-roof"]').click();
  const before = vents().length;
  house.$('[data-roof-place="outlet"]').click();
  const [roof] = house.app.current.site!.roofs!;
  const corners = roof.faces[0].map((i) => roof.vertices[i]);
  const middle = (axis: 0 | 2) => corners.reduce((sum, p) => sum + p[axis], 0) / corners.length;
  click([middle(0), middle(2)]);
  assert.equal(vents().at(-1)?.kind, 'outlet', house.$('#plan-hint').textContent!);
  house.press('Delete');
  assert.equal(vents().length, before);
});

test('Delete on another level cannot remove a light left behind', () => {
  house.$('#select-tool').click();
  const [ground, upper] = house.app.current.levels;
  click(ground.lights[0].position);
  assert.ok(!house.$('#light-inspector').hidden);
  house.view.loadLevel(upper.id);
  assert.ok(house.$('#light-inspector').hidden);
  house.press('Delete');
  assert.deepEqual(house.app.current.levels[0].lights, ground.lights);
});

test('leaving the roof tool does not reopen a previous wall selection', () => {
  const [wall] = house.app.viewer.level.walls;
  click([wall.start[0] * 0.9 + wall.end[0] * 0.1, wall.start[1] * 0.9 + wall.end[1] * 0.1]);
  assert.ok(!house.$('#plan-inspector').hidden);
  house.$('#roof-tool').click();
  assert.ok(!house.$('#roof-inspector').hidden);
  house.press('Escape');
  assert.ok(house.$('#roof-inspector').hidden);
  assert.ok(house.$('#plan-inspector').hidden);
});
