import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import {
  Window,
  HTMLButtonElement as DOMButton,
  HTMLElement as DOMElement,
  HTMLInputElement as DOMInput,
  HTMLSelectElement as DOMSelect,
} from 'happy-dom';
import { createFurniture, type FurnitureItem, type FurnitureSection } from '../src/furniture/model';
import type { SnapSettings } from '../src/furniture/arrangement';

registerHooks({
  load(url, context, next) {
    return url.endsWith('.css')
      ? { format: 'module', source: '', shortCircuit: true }
      : next(url, context);
  },
});
const { ArrangementPanel } = await import('../src/ui/arrangementPanel');

test('precise placement selects several items, preserves active controls and applies one snapshot', () => {
  const window = new Window({ url: 'http://localhost' });
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: window.document });
  const host = window.document.createElement('div');
  window.document.body.append(host);
  let ids: string[] = [];
  let items = [
    createFurniture({ id: 'a', position: [2, 2] }),
    createFurniture({ id: 'b', position: [5, 5] }),
  ];
  let sections: FurnitureSection[] = [];
  const applied: FurnitureItem[][] = [];
  const settings: SnapSettings[] = [];
  const panel = new ArrangementPanel(host as unknown as HTMLElement, {
    getItems: () => items,
    getSections: () => sections,
    getSelectedIds: () => ids,
    getLevel: () => ({
      id: 'level',
      name: 'Pièce',
      elevation: 0,
      ceilingHeight: 3,
      outline: [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ],
      walls: [],
      rooms: [],
      lights: [],
      spawn: { position: [2, 2], yaw: 0 },
    }),
    onSelection: (next) => {
      ids = next;
    },
    onApply: (next, nextSections) => {
      applied.push(next);
      items = next;
      if (nextSections) sections = nextSections;
      return true;
    },
    onSnapSettings: (next) => {
      settings.push(next);
    },
  });
  try {
    for (const input of host.querySelectorAll<DOMInput>('[data-arrangement-select]')) {
      input.checked = true;
      input.dispatchEvent(new window.Event('change', { bubbles: true }));
    }
    assert.deepEqual(ids, ['a', 'b']);
    const axis = host.querySelector<DOMSelect>('[data-arrangement-axis]')!;
    axis.value = 'z';
    panel.render();
    assert.equal(host.querySelector('[data-arrangement-axis]'), axis);
    assert.equal(axis.value, 'z');
    host
      .querySelector('[data-align]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(applied.length, 1);
    assert.equal(items[0].position[1], items[1].position[1]);
    assert.deepEqual(panel.snapSettings, { grid: false, gridSize: 0.1 });
    const grid = host.querySelector<DOMInput>('[data-snap-grid]')!;
    grid.checked = true;
    grid.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.deepEqual(settings.at(-1), { grid: true, gridSize: 0.1 });
    host.querySelector<DOMInput>('[data-grid-size]')!.value = '';
    grid.checked = false;
    grid.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.deepEqual(settings.at(-1), { grid: false, gridSize: 0.1 });
    host
      .querySelector('[data-clear-selection]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.deepEqual(ids, []);
  } finally {
    panel.dispose();
    window.close();
    if (prior) Object.defineProperty(globalThis, 'document', prior);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

test('precise placement bulk-assigns ticked items (including locked) and creates a new section in one step', () => {
  const window = new Window({ url: 'http://localhost' });
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: window.document });
  const host = window.document.createElement('div');
  window.document.body.append(host);
  let ids: string[] = [];
  let items = [
    createFurniture({ id: 'a', position: [2, 2], locked: true }),
    createFurniture({ id: 'b', position: [5, 5] }),
  ];
  let sections: FurnitureSection[] = [{ id: 's1', name: 'Salon' }];
  const commits: { items: FurnitureItem[]; sections?: FurnitureSection[] }[] = [];
  const panel = new ArrangementPanel(host as unknown as HTMLElement, {
    getItems: () => items,
    getSections: () => sections,
    getSelectedIds: () => ids,
    getLevel: () => ({
      id: 'level',
      name: 'Pièce',
      elevation: 0,
      ceilingHeight: 3,
      outline: [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ],
      walls: [],
      rooms: [],
      lights: [],
      spawn: { position: [2, 2], yaw: 0 },
    }),
    onSelection: (next) => {
      ids = next;
    },
    onApply: (next, nextSections) => {
      commits.push({ items: structuredClone(next), sections: structuredClone(nextSections) });
      items = next;
      if (nextSections) sections = nextSections;
      return true;
    },
    onSnapSettings: () => {},
  });
  try {
    const applyBtn = host.querySelector<DOMButton>('[data-assign-section]')!;
    assert.equal(applyBtn.disabled, true);

    // Tick only 1 locked item -> Appliquer becomes enabled.
    const firstBox = host.querySelector<DOMInput>('[data-arrangement-select="a"]')!;
    firstBox.checked = true;
    firstBox.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(applyBtn.disabled, false);

    // Assign to existing section s1.
    const sectionSelect = host.querySelector<DOMSelect>('[data-arrangement-section]')!;
    sectionSelect.value = 's1';
    sectionSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
    applyBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(commits.length, 1);
    assert.equal(items[0].sectionId, 's1');
    assert.equal(items[1].sectionId, undefined);

    // Create "+ Nouvelle section…" and apply to both items in 1 commit.
    const secondBox = host.querySelector<DOMInput>('[data-arrangement-select="b"]')!;
    secondBox.checked = true;
    secondBox.dispatchEvent(new window.Event('change', { bubbles: true }));
    sectionSelect.value = '__new__';
    sectionSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
    const newInput = host.querySelector<DOMInput>('[data-arrangement-new-section]')!;
    assert.equal((newInput.closest('label') as unknown as DOMElement).hidden, false);
    newInput.value = 'Coin TV';
    applyBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(commits.length, 2);
    assert.equal(sections.length, 2);
    const created = sections.find((s) => s.name === 'Coin TV')!;
    assert.equal(items[0].sectionId, created.id);
    assert.equal(items[1].sectionId, created.id);
  } finally {
    panel.dispose();
    window.close();
    if (prior) Object.defineProperty(globalThis, 'document', prior);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
