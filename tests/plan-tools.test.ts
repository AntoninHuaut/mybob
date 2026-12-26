import assert from 'node:assert/strict';
import test from 'node:test';
import { PlanToolRegistry, type PlanToolDriver } from '../src/app/planTools';
import type { PlanTool } from '../src/ui/planHint';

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

test('arming a tool puts the others down first, and only then takes over', () => {
  const log: string[] = [];
  let armed: PlanTool | undefined = 'roof';
  const driver = (name: string, tools: PlanTool[]): PlanToolDriver => ({
    ...fake(name, { active: '' }).driver,
    tools,
    button: `#${name}-tool`,
    arm: (tool) => {
      log.push(`arm ${tool}`);
      armed = tool;
    },
    putDown: () => {
      log.push(`put down ${name}`);
      if (armed && tools.includes(armed)) armed = undefined;
    },
    armed: () => (armed && armed !== 'select' && tools.includes(armed) ? armed : undefined),
  });
  const registry = new PlanToolRegistry();
  assert.equal(registry.current(), 'select', 'before any tool is declared');
  registry.register(driver('selection', ['select', 'door']), driver('roof', ['roof']));
  assert.equal(registry.current(), 'roof');
  registry.arm('door');
  assert.deepEqual(log, ['put down roof', 'arm door']);
  assert.equal(registry.current(), 'door');
  assert.deepEqual(registry.buttons(), [
    { button: '#selection-tool', pressed: true },
    { button: '#roof-tool', pressed: false },
  ]);
  registry.arm('select');
  assert.equal(registry.current(), 'select');
});

test('a tool that takes the next click ends the others like it, and leaves the bar’s tool armed', () => {
  const ended: string[] = [];
  const active = new Set(['measure', 'wall']);
  const borrower = (name: string): PlanToolDriver => ({
    ...fake(name, { active: '' }).driver,
    isActive: () => active.has(name),
    end: () => {
      ended.push(name);
      active.delete(name);
    },
  });
  const wall = { ...fake('wall', { active: '' }).driver, isActive: () => active.has('wall') };
  const registry = new PlanToolRegistry();
  registry.register(borrower('measure'), borrower('placing'), wall);
  assert.equal(registry.active()?.name, 'measure');

  assert.equal(registry.take('placing'), true);
  active.add('placing');
  assert.deepEqual(ended, ['measure']);
  assert.equal(registry.active()?.name, 'placing');
  assert.equal(registry.take('placing'), false, 'taken again, it goes on');

  assert.equal(registry.take(), true);
  assert.equal(registry.active()?.name, 'wall');
  assert.equal(registry.take(), false);
});

test('the help is the active tool’s, or that of Sélection while the active one has none', () => {
  const state = { active: 'roof' };
  const help = (text: string) => ({ hint: () => ({ text, keys: [] }) });
  const registry = new PlanToolRegistry();
  registry.register(
    fake('passage', state).driver,
    fake('selection', state, { tools: ['select'], ...help('select') }).driver,
    fake('roof', state, help('roof')).driver,
  );
  assert.equal(registry.hint()?.text, 'roof');
  state.active = 'passage';
  assert.equal(registry.hint()?.text, 'select');
});
