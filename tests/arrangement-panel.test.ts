import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import {
  Window,
  HTMLElement as DOMElement,
  HTMLInputElement as DOMInput,
  HTMLSelectElement as DOMSelect,
} from 'happy-dom';
import { createFurniture, type FurnitureItem, type FurnitureSection } from '../src/furniture/model';

registerHooks({
  load(url, context, next) {
    return url.endsWith('.css')
      ? { format: 'module', source: '', shortCircuit: true }
      : next(url, context);
  },
});
const { ArrangementPanel } = await import('../src/ui/arrangementPanel');

test('actions show from two pieces on, and aligning is one step', () => {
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
  });
  try {
    const pane = host.querySelector<DOMElement>('.arrangement-panel')!;
    assert.equal(pane.hidden, true);
    ids = ['a', 'b'];
    panel.render();
    assert.equal(pane.hidden, false);
    assert.match(pane.textContent!, /2 meubles sélectionnés/);
    host
      .querySelector('[data-align="z:center"]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(applied.length, 1);
    assert.deepEqual(
      items.map((item) => item.position),
      [
        [2, 2],
        [5, 2],
      ],
    );
    host
      .querySelector('[data-clear-selection]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.deepEqual(ids, []);
    assert.equal(pane.hidden, true);
  } finally {
    panel.dispose();
    window.close();
    if (prior) Object.defineProperty(globalThis, 'document', prior);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

test('choosing a section moves every chosen piece at once, locked ones too, and a new one waits for its name', () => {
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
  });
  try {
    ids = ['a', 'b'];
    panel.render();
    const select = host.querySelector<DOMSelect>('[data-arrangement-section]')!;
    const pick = (value: string) => {
      select.value = value;
      select.dispatchEvent(new window.Event('change', { bubbles: true }));
    };
    pick('s1');
    assert.equal(commits.length, 1);
    assert.deepEqual(
      items.map((item) => item.sectionId),
      ['s1', 's1'],
    );

    pick('__new__');
    assert.equal(commits.length, 1);
    const name = host.querySelector<DOMInput>('[data-arrangement-new-section]')!;
    const form = name.closest('form') as unknown as DOMElement;
    assert.equal(form.hidden, false);
    name.value = 'Salon';
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(commits.length, 1, 'duplicate section name is refused');
    assert.equal(form.hidden, false);
    assert.equal(window.document.activeElement, name);
    assert.ok(host.querySelector('[data-arrangement-status]')!.textContent!.length > 0);
    name.value = 'Coin TV';
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(commits.length, 2);
    const created = sections.find((s) => s.name === 'Coin TV')!;
    assert.deepEqual(
      items.map((item) => item.sectionId),
      [created.id, created.id],
    );
    assert.equal(form.hidden, true);
    assert.equal(window.document.activeElement, select);
  } finally {
    panel.dispose();
    window.close();
    if (prior) Object.defineProperty(globalThis, 'document', prior);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
