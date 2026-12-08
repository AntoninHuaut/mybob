import assert from 'node:assert/strict';
import test from 'node:test';
import { PlanToolRegistry, type PlanToolDriver } from '../src/app/planTools';

function fake(name: string, state: { active: string }, options: Partial<PlanToolDriver> = {}) {
  const calls: string[] = [];
  const driver: PlanToolDriver = {
    name,
    pointer: (type) => {
      calls.push(`pointer:${type}`);
      return true;
    },
    sync: () => calls.push('sync'),
    render: () => calls.push('render'),
    isActive: () => state.active === name,
    ...options,
  };
  return { driver, calls };
}

test('pointer, sync and render reach the active tool through the registry', () => {
  const state = { active: 'wall' };
  const wall = fake('wall', state, { drawing: true });
  const selection = fake('selection', state, { renderWhenIdle: true });
  const registry = new PlanToolRegistry();
  registry.register(wall.driver, selection.driver);

  assert.equal(registry.active()?.name, 'wall');
  assert.equal(registry.pointer()?.('down', [0, 0], {} as PointerEvent), true);
  registry.sync();
  registry.render();
  assert.deepEqual(wall.calls, ['pointer:down', 'sync', 'render']);
  // A tool that keeps its overlay draws it while another tool is active; every tool syncs.
  assert.deepEqual(selection.calls, ['sync', 'render']);

  state.active = 'selection';
  wall.calls.length = 0;
  registry.render();
  assert.deepEqual(wall.calls, [], 'an idle tool does not draw');
  assert.equal(registry.pointer(), selection.driver.pointer);
});

test('no active tool means no pointer handler, and drawing tools are told apart', () => {
  const state = { active: '' };
  const registry = new PlanToolRegistry();
  registry.register(fake('roof', state, { drawing: true }).driver, fake('selection', state).driver);
  assert.equal(registry.pointer(), undefined);
  assert.equal(registry.drawingActive(), false);
  state.active = 'roof';
  assert.equal(registry.drawingActive(), true);
  assert.equal(registry.isActive('roof'), true);
  assert.equal(registry.isActive('selection'), false);
  state.active = 'selection';
  assert.equal(registry.drawingActive(), false);
});
