import assert from 'node:assert/strict';
import { paramsFor } from '../src/furniture/model';
import test from 'node:test';
import { registerHooks } from 'node:module';
import {
  Window,
  HTMLInputElement as DOMInput,
  HTMLFormElement as DOMForm,
  HTMLSelectElement as DOMSelect,
  HTMLDetailsElement as DOMDetails,
  HTMLElement as DOMElement,
  HTMLButtonElement as DOMButton,
} from 'happy-dom';
import {
  createFurniture,
  FURNITURE_PRESETS,
  type DressingConfiguration,
  type FurnitureItem,
  type FurnitureSection,
} from '../src/furniture/model';
import { fixSelects } from './happyDomSelects';
import { CATALOGUE_FAMILIES, type Placeable } from '../src/furniture/catalogueEntries';

// Unit tests exercise the DOM controller; styles and WebGL are intentionally absent.
registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
    return nextLoad(url, context);
  },
});
const { FurniturePanel } = await import('../src/furniture/panel');

// Happy DOM rejects valid values on step="0.1" fields.
DOMForm.prototype.checkValidity = () => true;

fixSelects();

/** Types or picks a value the way a visitor does. */
function choose(window: Window, editor: DOMElement, name: string, value: string | boolean) {
  const form = editor.querySelector<DOMForm>('form')!;
  const field = form.elements.namedItem(name) as unknown as DOMInput;
  field.focus();
  if (typeof value === 'boolean') field.checked = value;
  else field.value = value;
  field.dispatchEvent(new window.Event('input', { bubbles: true }));
  field.dispatchEvent(new window.Event('change', { bubbles: true }));
}
const press = (window: Window, root: DOMElement, selector: string) =>
  root.querySelector(selector)!.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
const refusal = (editor: DOMElement) => editor.querySelector('.furniture-edit-status')?.textContent;

function setup(initialEditing = true, initial: FurnitureItem['kind'] | FurnitureItem = 'sofa') {
  const window = new Window({ url: 'http://localhost' });
  const names = [
    'document',
    'HTMLElement',
    'HTMLInputElement',
    'HTMLSelectElement',
    'HTMLTextAreaElement',
    'FormData',
    'localStorage',
  ] as const;
  const saved = new Map(
    names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]),
  );
  for (const name of names)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value: window[name],
    });
  const container = window.document.createElement('div');
  window.document.body.append(container);
  let items = [
    typeof initial === 'string'
      ? createFurniture({ kind: initial, id: 'sofa', position: [3, 3] })
      : initial,
  ];
  let sections: FurnitureSection[] = [];
  let selected: string | undefined = 'sofa';
  let chosen: string[] = [];
  let choosing = false;
  const placing: Placeable[] = [];
  const linking: (number | undefined)[] = [];
  let waiting: string | undefined;
  let rejectUpdates = false;
  const applied: FurnitureItem[][] = [];
  const appliedSections: FurnitureSection[][] = [];
  let checks: { itemId: string; severity: 'warning' | 'error'; message: string }[] = [];
  const inspecting: boolean[] = [];
  const previews: (FurnitureItem[] | undefined)[] = [];
  const steps: string[] = [];
  const panel = new FurniturePanel(container as unknown as HTMLElement, {
    getItems: () => structuredClone(items),
    getSections: () => structuredClone(sections),
    getSelectedId: () => selected,
    getLevel: () => ({
      id: 'test',
      name: 'Test',
      elevation: 0,
      ceilingHeight: 2.5,
      outline: [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ],
      walls: [],
      rooms: [],
      lights: [],
      spawn: { position: [3, 3], yaw: 0 },
    }),
    getPlateTargets: () => [
      { id: 'bay', post: 'shutter', room: 'Séjour', label: 'Baie vitrée', at: [0, 0], height: 1 },
      { id: 'window', post: 'shutter', room: 'Chambre', label: 'Fenêtre', at: [0, 0], height: 1 },
    ],
    getPlacing: () => waiting,
    getLinkingPost: () => linking.at(-1),
    onLinkPost: (_id, post) => {
      linking.push(post);
      panel.syncLinking();
    },
    onPlace: (chosen) => {
      placing.push(chosen);
      waiting = chosen.entry;
      panel.syncCatalogue();
    },
    onStopPlacing: () => {
      waiting = undefined;
      panel.syncCatalogue();
    },
    onApplyDraft: (snapshot, id, nextSections) => {
      if (rejectUpdates) return false;
      applied.push(structuredClone(snapshot));
      appliedSections.push(structuredClone(nextSections));
      items = structuredClone(snapshot);
      sections = structuredClone(nextSections);
      selected = id;
      return true;
    },
    onCommitLayout: (nextItems, nextSections) => {
      if (rejectUpdates) return false;
      items = structuredClone(nextItems);
      sections = structuredClone(nextSections);
      return true;
    },
    onChoose: (ids) => {
      chosen = ids.every((id) => chosen.includes(id))
        ? chosen.filter((id) => !ids.includes(id))
        : [...new Set([...chosen, ...ids])];
    },
    isChoosing: () => choosing,
    onChoosing: (on) => {
      choosing = on;
      if (!on) chosen = [];
    },
    onSelect: (id) => {
      [selected, chosen] = [id, []];
    },
    onUndo: () => steps.push('undo'),
    onRedo: () => steps.push('redo'),
    onInspect: (open) => inspecting.push(open),
    onPreview: (next) => previews.push(next),
    canUndo: () => false,
    canRedo: () => false,
    onEdit: (id) => panel.openEdit(id),
    getChosenIds: () => chosen,
    getChecks: () => checks,
    onToast: () => {},
    getLights: () => [],
    onEditLight: () => {},
  });
  if (initialEditing) panel.openEdit('sofa');
  const editor = window.document.querySelector<DOMElement>('.furniture-inspector')!;
  return {
    window,
    container,
    editor,
    inspecting,
    previews,
    steps,
    getItems: () => structuredClone(items),
    getSections: () => structuredClone(sections),
    setRejectUpdates: (reject: boolean) => {
      rejectUpdates = reject;
    },
    panel,
    placing,
    linking,
    applied,
    appliedSections,
    getSelectedId: () => selected,
    getChosenIds: () => chosen,
    setChecks: (next: typeof checks) => {
      checks = next;
    },
    setItems: (next: FurnitureItem[]) => {
      items = structuredClone(next);
    },
    setSections: (next: FurnitureSection[]) => {
      sections = structuredClone(next);
    },
    cleanup: () => {
      panel.dispose();
      window.close();
      for (const name of names) {
        const prior = saved.get(name);
        if (prior) Object.defineProperty(globalThis, name, prior);
        else Reflect.deleteProperty(globalThis, name);
      }
    },
  };
}

test('a change keeps the form, its controls and the focus in place', () => {
  const { window, editor, applied, cleanup } = setup();
  try {
    const form = editor.querySelector('form')!;
    const width = editor.querySelector('input[name=width]');
    choose(window, editor, 'width', '240');
    assert.equal(applied.at(-1)![0].width, 2.4);
    assert.equal(editor.querySelector('form'), form);
    assert.equal(editor.querySelector('input[name=width]'), width);
    assert.equal(window.document.activeElement, width);
  } finally {
    cleanup();
  }
});

test('a change made elsewhere shows in the open settings, without leaving the page', () => {
  const { window, editor, panel, getItems, setItems, cleanup } = setup();
  try {
    press(window, editor, '[data-inspect-page=placement]');
    setItems([{ ...getItems()[0], position: [4, 3] }]);
    panel.render();
    assert.equal(editor.querySelector<DOMInput>('input[name=x]')!.value, '400');
    assert.equal(editor.querySelector<DOMElement>('[data-page=placement]')!.hidden, false);
    setItems([]);
    panel.render();
    assert.ok(editor.hasAttribute('hidden'), 'a piece that is gone has no settings');
  } finally {
    cleanup();
  }
});

test('a corner sofa keeps the depths of its body and of its return apart', () => {
  const { window, editor, getItems, cleanup } = setup();
  try {
    for (const [name, value] of Object.entries({
      sofaShape: 'corner',
      width: '300',
      depth: '115',
      returnDepth: '236',
      returnWidth: '116',
      sofaSide: 'right',
    }))
      choose(window, editor, name, value);
    const [sofa] = getItems();
    assert.equal(sofa.depth, 2.36);
    assert.equal(paramsFor(sofa, 'sofa')?.seatDepth, 1.15);
    assert.equal(paramsFor(sofa, 'sofa')?.returnWidth, 1.16);
  } finally {
    cleanup();
  }
});

const card = (window: Window, kind: string) =>
  window.document.querySelector<DOMButton>(`[data-catalogue-entry=${kind}]`)!;
const shownCards = (window: Window) =>
  [...window.document.querySelectorAll<DOMElement>('[data-catalogue-entry]')]
    .filter((one) => !one.hidden && !one.closest('[data-catalogue-group]')!.hasAttribute('hidden'))
    .map((one) => one.dataset.catalogueEntry);

test('a click in the catalogue puts the piece on the pointer, a second one takes it back', () => {
  const { window, panel, placing, inspecting, cleanup } = setup(false);
  try {
    panel.openAdd();
    assert.deepEqual(inspecting, [true]);
    card(window, 'chair').click();
    assert.equal(placing.length, 1);
    assert.equal(placing[0].item!.kind, 'chair');
    assert.equal(placing[0].item!.clearances, undefined, 'no imposed passage');
    assert.equal(card(window, 'chair').getAttribute('aria-pressed'), 'true');
    card(window, 'chair').click();
    assert.equal(card(window, 'chair').getAttribute('aria-pressed'), 'false');
    assert.equal(inspecting.length, 1, 'the catalogue stays open');
  } finally {
    cleanup();
  }
});

test('the catalogue is searched without accents, in every family', () => {
  const { window, panel, cleanup } = setup(false);
  try {
    panel.openAdd();
    const search = window.document.querySelector<DOMInput>('.furniture-catalogue input')!;
    const type = (text: string) => {
      search.value = text;
      search.dispatchEvent(new window.Event('input', { bubbles: true }));
    };
    press(window, window.document.body, '[data-catalogue-family="Salle de bain"]');
    assert.ok(shownCards(window).includes('shower') && !shownCards(window).includes('sofa'));
    type('canape');
    assert.deepEqual(shownCards(window), ['sofa']);
    type('zzz');
    type('prise');
    assert.deepEqual(shownCards(window), ['socket', 'socket-double', 'rj45', 'tv-socket']);
    type('zzz');
    assert.match(
      window.document.querySelector('[data-catalogue-empty]')!.textContent!,
      /Rien à ce nom/,
    );
    const escape = () =>
      search.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    escape();
    assert.ok(shownCards(window).length >= Object.keys(FURNITURE_PRESETS).length);
    escape();
    assert.ok(window.document.querySelector<DOMElement>('.furniture-catalogue')!.hidden);
  } finally {
    cleanup();
  }
});

test('single selection stays compact and a double-click opens the dimensional editor', () => {
  const { window, container, editor, cleanup } = setup(false);
  try {
    assert.equal(container.querySelector('.furniture-edit-form'), null);
    container
      .querySelector('[data-furniture-select]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(container.querySelector('.furniture-edit-form'), null);
    container
      .querySelector('[data-furniture-select]')!
      .dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true }));
    assert.equal(container.querySelector('.furniture-edit-form'), null);
    assert.ok(!editor.hasAttribute('hidden'));
    assert.ok(editor.querySelector('.furniture-edit-form'));
    assert.ok(editor.querySelector('input[name=width]'));
  } finally {
    cleanup();
  }
});

test('the catalogue shows every kind, each card once, under a family', () => {
  const { window, panel, cleanup } = setup();
  try {
    panel.openAdd();
    const groups = [...window.document.querySelectorAll('[data-catalogue-group]')];
    assert.ok(groups.length > 1);
    for (const group of groups) assert.ok(group.getAttribute('aria-label'));
    const entries = CATALOGUE_FAMILIES.flatMap((family) => family.entries);
    assert.deepEqual(
      shownCards(window),
      entries.map(({ id }) => id),
    );
    assert.equal(new Set(entries.map(({ id }) => id)).size, entries.length);
    assert.deepEqual(
      [...new Set(entries.flatMap(({ piece }) => piece?.kind ?? []))].sort(),
      Object.keys(FURNITURE_PRESETS).sort(),
    );
  } finally {
    cleanup();
  }
});

test('a refused value leaves the house as it was and says why under its field', () => {
  const { window, editor, getItems, applied, setRejectUpdates, cleanup } = setup();
  try {
    const width = () => editor.querySelector<DOMInput>('input[name=width]')!;
    const before = width().value;
    // Wider than the 10 m level.
    choose(window, editor, 'width', '1900');
    assert.match(refusal(editor)!, /« 1900 » refusé\. .+/);
    assert.ok(
      width().closest('.furniture-field-grid')!.nextElementSibling!.matches('[role=alert]'),
    );
    assert.equal(width().value, before);
    assert.equal(applied.length, 0);
    choose(window, editor, 'width', '230');
    assert.equal(refusal(editor), undefined);
    assert.equal(getItems()[0].width, 2.3);
    setRejectUpdates(true);
    choose(window, editor, 'width', '240');
    assert.match(refusal(editor)!, /refusé/);
    assert.equal(width().value, '230');
  } finally {
    cleanup();
  }
});

test('« Revenir au départ » undoes everything since the panel opened, in one step', () => {
  const { window, editor, getItems, applied, cleanup } = setup();
  try {
    const footer = () => editor.querySelector<DOMElement>('[data-inspect-footer]')!;
    const before = getItems();
    assert.equal(footer().hidden, true);
    choose(window, editor, 'width', '240');
    choose(window, editor, 'color', '#d02828');
    assert.equal(footer().hidden, false);
    press(window, editor, '[data-inspect-action=reset]');
    assert.deepEqual(getItems(), before);
    assert.equal(applied.length, 3);
    assert.equal(footer().hidden, true);
  } finally {
    cleanup();
  }
});

test('selecting another piece brings its settings', () => {
  const { window, editor, panel, getItems, setItems, container, cleanup } = setup();
  try {
    setItems([...getItems(), createFurniture({ kind: 'chair', id: 'chair', position: [6, 6] })]);
    panel.render();
    press(window, container, '[data-furniture-select=chair]');
    assert.equal(editor.querySelector('h2')!.textContent, 'Chaise');
    assert.equal(editor.querySelector('[data-sofa-fields]'), null, 'only its own fields');
  } finally {
    cleanup();
  }
});

test('a picked colour shows in the house before it is applied', () => {
  const { window, editor, previews, applied, cleanup } = setup();
  try {
    const color = editor.querySelector<DOMInput>('input[name=color]')!;
    const stored = color.value;
    const send = (type: string, value: string) => {
      color.value = value;
      color.dispatchEvent(new window.Event(type, { bubbles: true }));
    };
    send('input', '#d02828');
    assert.equal(previews.at(-1)![0].color, '#d02828');
    assert.equal(applied.length, 0);
    send('input', stored);
    send('change', stored);
    assert.equal(previews.at(-1), undefined, 'back on the saved layout');
    assert.equal(applied.length, 0);
  } finally {
    cleanup();
  }
});

test('Ctrl Z in a field undoes the piece once nothing is being typed; Escape goes back', () => {
  const { window, editor, steps, cleanup } = setup();
  try {
    const key = (key: string, ctrlKey = false) =>
      editor
        .querySelector('input[name=width]')!
        .dispatchEvent(new window.KeyboardEvent('keydown', { key, ctrlKey, bubbles: true }));
    const width = editor.querySelector<DOMInput>('input[name=width]')!;
    const before = width.value;
    width.value = '2';
    key('z', true);
    assert.deepEqual(steps, []);
    key('Escape');
    assert.equal(width.value, before);
    key('z', true);
    assert.deepEqual(steps, ['undo']);
    key('Escape');
    assert.ok(editor.hasAttribute('hidden'));
  } finally {
    cleanup();
  }
});

test('a value typed back after a change is a change, and the others keep their exact metres', () => {
  const sofa = createFurniture({
    kind: 'sofa',
    id: 'sofa',
    position: [3.00004, 3],
    width: 2.10004,
  });
  const { window, editor, getItems, cleanup } = setup(true, sofa);
  try {
    choose(window, editor, 'width', '240');
    choose(window, editor, 'width', '210');
    choose(window, editor, 'name', 'Canapé du salon');
    const { width, depth, position } = getItems()[0];
    assert.equal(width, 2.1);
    assert.equal(depth, sofa.depth);
    assert.deepEqual(position, sofa.position);
  } finally {
    cleanup();
  }
});

test('a change next to rounded values keeps their exact metres', () => {
  const upholstery = {
    seats: 2,
    seatHeight: 0.45037,
    backHeight: 0.64037,
    armHeight: 0.62037,
    armWidth: 0.22037,
    headrests: true,
  };
  const corner = createFurniture({
    kind: 'sofa',
    id: 'sofa',
    position: [3, 3],
    depth: 1.8,
    clearances: { front: 0.60037, back: 0, left: 0.10037, right: 0 },
    opening: { kind: 'drawer', reach: 0.40037 },
    params: { seatDepth: 0.9, returnWidth: 0.9, upholstery },
  });
  const sofa = setup(true, corner);
  try {
    choose(sofa.window, sofa.editor, 'sofaSeats', '3');
    choose(sofa.window, sofa.editor, 'left', '20');
    choose(sofa.window, sofa.editor, 'openingKind', 'hinged');
    const saved = sofa.getItems()[0];
    assert.deepEqual(paramsFor(saved, 'sofa')!.upholstery, { ...upholstery, seats: 3 });
    assert.deepEqual(saved.clearances, { front: 0.60037, back: 0, left: 0.2, right: 0 });
    assert.deepEqual(saved.opening, { kind: 'hinged', reach: 0.40037 });
  } finally {
    sofa.cleanup();
  }
  const slot = { kind: 'sink' as const, run: 0, offset: 0.12345, width: 0.60012 };
  const kitchen = setup(
    true,
    createFurniture({ kind: 'kitchen', id: 'sofa', position: [3, 3], params: { slots: [slot] } }),
  );
  try {
    choose(kitchen.window, kitchen.editor, 'kitchenKind0', 'hob');
    assert.deepEqual(paramsFor(kitchen.getItems()[0], 'kitchen')!.slots, [
      { ...slot, kind: 'hob' },
    ]);
  } finally {
    kitchen.cleanup();
  }
});

test('typing drawer heights sets their number, and another number shares them out again', () => {
  const { window, editor, getItems, cleanup } = setup(true, detailedKitchen());
  try {
    const front = () => paramsFor(getItems()[0], 'kitchen')!.fronts![0];
    choose(window, editor, 'kitchenFrontHeights0', '30 ; 20 ; 15');
    assert.deepEqual([front().drawers, front().heights], [3, [0.3, 0.2, 0.15]]);
    choose(window, editor, 'kitchenFrontDrawers0', '4');
    assert.deepEqual([front().drawers, front().heights], [4, undefined]);
    const remove = editor.querySelector<DOMButton>('[data-kitchen-front-remove]')!;
    remove.focus();
    remove.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(paramsFor(getItems()[0], 'kitchen')!.fronts!.length, 1);
    assert.ok(editor.contains(window.document.activeElement), 'focus stays in the settings');
  } finally {
    cleanup();
  }
});

test('renaming a plate keeps its links to what the level lacks for now', () => {
  const params = { posts: ['shutter' as const], targets: [['gone', 'window']] };
  const plate = createFurniture({ kind: 'wall-plate', id: 'sofa', position: [3, 3], params });
  const { window, editor, getItems, cleanup } = setup(true, plate);
  try {
    choose(window, editor, 'name', 'Volets de la chambre');
    assert.deepEqual(getItems()[0].params, params);
  } finally {
    cleanup();
  }
});

test('frames that no longer fit are refused after earlier changes, never dropped', () => {
  const params = {
    runDepth: 0.6,
    runs: [{ length: 1.8 }],
    bays: [{ run: 0, offset: 0, width: 1.80004, shelves: [1.00004], rails: [], drawers: [] }],
  };
  params.runs[0].length = 1.80004;
  const dressing = createFurniture({ kind: 'dressing', id: 'sofa', position: [3, 3], params });
  const { window, editor, getItems, cleanup } = setup(true, dressing);
  try {
    choose(window, editor, 'bayRails0', '190');
    choose(window, editor, 'dressingRunLength0', '150');
    assert.match(refusal(editor)!, /caissons du dressing/);
    const saved = paramsFor(getItems()[0], 'dressing')!;
    assert.deepEqual(saved, { ...params, bays: [{ ...params.bays[0], rails: [1.9] }] });
    assert.equal(editor.querySelectorAll('[data-bay]').length, 1);
  } finally {
    cleanup();
  }
});

test('a dressing is a chain of runs with derived overall dimensions', () => {
  const { window, editor, getItems, cleanup } = setup(true, 'dressing');
  try {
    const form = editor.querySelector<DOMForm>('form')!;
    const field = (name: string) => form.elements.namedItem(name) as unknown as DOMInput;
    assert.equal(field('dressingRunLength0').value, '180');
    assert.equal(field('dressingRunDepth').value, '60');
    assert.equal(field('width').value, '180');
    assert.equal(field('depth').value, '60');
    assert.ok(field('width').disabled, 'overall width follows the runs');
    assert.ok(field('depth').disabled, 'overall depth follows the runs');
    assert.equal(form.querySelector('[data-depth-label]')!.textContent, 'Profondeur hors tout');

    form
      .querySelector('[data-dressing-add]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(field('dressingRunLength1').value, '120');
    const turn = form.elements.namedItem('dressingRunTurn0') as unknown as DOMSelect;
    assert.equal(turn.value, 'right');
    assert.ok(!turn.disabled, 'the first run now carries a corner');
    assert.ok((form.elements.namedItem('dressingRunTurn1') as unknown as DOMSelect).disabled);
    assert.equal(field('depth').value, '120');

    const [saved] = getItems();
    assert.deepEqual(paramsFor(saved, 'dressing'), {
      runDepth: 0.6,
      runs: [{ length: 1.8, turn: 'right' }, { length: 1.2 }],
    });
    assert.equal(saved.width, 1.8);
    assert.equal(saved.depth, 1.2);
  } finally {
    cleanup();
  }
});

test('removing a run keeps the chain valid and the last run without a corner', () => {
  const { window, editor, cleanup } = setup(true, 'dressing');
  try {
    const form = editor.querySelector<DOMForm>('form')!;
    const add = form.querySelector('[data-dressing-add]')!;
    add.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    add.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.ok(form.elements.namedItem('dressingRunLength2'));
    form
      .querySelector('[data-dressing-remove="1"]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(form.elements.namedItem('dressingRunLength2'), null);
    assert.equal(
      (form.elements.namedItem('dressingRunTurn1') as unknown as DOMSelect).disabled,
      true,
    );
    assert.equal(form.querySelectorAll('[data-dressing-remove]').length, 2);
  } finally {
    cleanup();
  }
});

test('editing a dressing keeps untouched run lengths exact', () => {
  const { window, editor, panel, getItems, cleanup } = setup(true, 'dressing');
  try {
    panel.openEdit('sofa');
    const form = editor.querySelector<DOMForm>('form')!;
    const field = (name: string) => form.elements.namedItem(name) as unknown as DOMInput;
    assert.equal(field('dressingRunLength0').value, '180');
    form
      .querySelector('[data-dressing-add]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    field('dressingRunLength1').value = '90';
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    const saved = getItems()[0];
    assert.deepEqual(paramsFor(saved, 'dressing'), {
      runDepth: 0.6,
      runs: [{ length: 1.8, turn: 'right' }, { length: 0.9 }],
    });
    assert.equal(saved.width, 1.8);
    assert.equal(saved.depth, 0.9);
  } finally {
    cleanup();
  }
});

/** Opens a dressing in the edit dialog; `save` reads it back, or the refusal shown. */
function editDressing(params: DressingConfiguration) {
  const item = createFurniture({ kind: 'dressing', id: 'sofa', position: [3, 3], params });
  const { window, editor, getItems, cleanup } = setup(true, item);
  const form = editor.querySelector<DOMForm>('form')!;
  return {
    form,
    cleanup,
    field: (name: string) => form.elements.namedItem(name) as unknown as DOMInput,
    press: (selector: string) =>
      form
        .querySelector(selector)!
        .dispatchEvent(new window.MouseEvent('click', { bubbles: true })),
    save: () => {
      form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
      return paramsFor(getItems()[0], 'dressing')!;
    },
    text: () => editor.textContent!,
  };
}

test('the frames of a dressing are added, changed and removed', () => {
  const dressing = editDressing({ runDepth: 0.6, runs: [{ length: 2.4 }] });
  try {
    dressing.press('[data-bay-add]');
    dressing.field('bayWidth0').value = '100';
    dressing.press('[data-bay-add]');
    assert.equal(dressing.field('bayOffset1').value, '100');
    dressing.field('bayShelves0').value = '40 ; 80,5';
    dressing.field('bayRails0').value = '';
    dressing.field('bayDrawers0').value = '10-27 ; 28-45';
    dressing.field('bayShelfDepth0').value = '35';
    dressing.field('bayOpen1').checked = true;
    const [first, second] = dressing.save().bays!;
    assert.deepEqual(first, {
      run: 0,
      offset: 0,
      width: 1,
      shelfDepth: 0.35,
      shelves: [0.4, 0.805],
      rails: [],
      drawers: [
        { bottom: 0.1, height: 0.17 },
        { bottom: 0.28, height: 0.17 },
      ],
    });
    assert.deepEqual([second.offset, second.width, second.open], [1, 1.4, true]);
  } finally {
    dressing.cleanup();
  }
  const last = editDressing({
    runDepth: 0.6,
    runs: [{ length: 1.8 }],
    bays: [{ run: 0, offset: 0, width: 1, shelves: [], rails: [], drawers: [] }],
  });
  try {
    last.press('[data-bay-remove]');
    assert.equal(last.save().bays, undefined);
  } finally {
    last.cleanup();
  }
});

test('a frame added to full runs halves the widest, and an added run brings its own', () => {
  const dressing = editDressing({ runDepth: 0.6, runs: [{ length: 1.8 }] });
  try {
    for (const add of ['bay', 'bay', 'dressing']) dressing.press(`[data-${add}-add]`);
    assert.deepEqual(
      dressing.save().bays!.map(({ run, offset, width }) => [run, offset, width]),
      [
        [0, 0, 0.9],
        [0, 0.9, 0.9],
        [1, 0.6, 0.6],
      ],
    );
  } finally {
    dressing.cleanup();
  }
});

test('untouched frames keep their exact metres; frames that no longer fit are refused', () => {
  const bay = {
    run: 0,
    offset: 1.00012,
    width: 0.79988,
    shelves: [1.00004, 1.50004],
    rails: [1.90003],
    drawers: [{ bottom: 0.10004, height: 0.17003 }],
  };
  const params = { runDepth: 0.6, runs: [{ length: 1.8 }], bays: [bay] };
  for (const length of ['190', '150']) {
    const dressing = editDressing(params);
    try {
      dressing.field('dressingRunLength0').value = length;
      dressing.field('bayShelves0').value = '100 ; 160';
      const saved = dressing.save();
      if (length === '190') assert.deepEqual(saved.bays, [{ ...bay, shelves: [1.00004, 1.6] }]);
      else {
        assert.deepEqual(saved, params);
        assert.match(dressing.text(), /caissons du dressing/);
      }
    } finally {
      dressing.cleanup();
    }
  }
});

test('a shower asks for a tray height and the glass sides', () => {
  const { window, editor, getItems, cleanup } = setup(true, 'shower');
  try {
    const field = (name: string) => editor.querySelector<DOMInput>(`[name=${name}]`)!;
    assert.equal(field('showerTray').value, '6');
    assert.equal(field('showerPanelLeft').checked, true);
    assert.equal(field('showerPanelFront').checked, false);
    choose(window, editor, 'showerTray', '0');
    choose(window, editor, 'showerPanelFront', true);
    const shower = paramsFor(getItems()[0], 'shower');
    assert.equal(shower?.tray, 0);
    assert.deepEqual(shower?.panels, ['left', 'front']);
  } finally {
    cleanup();
  }
});

test('editing TV inches keeps the diagonal control visible and updates its dimensions', () => {
  const { window, editor: container, cleanup } = setup(true, 'tv');
  try {
    const inches = container.querySelector<DOMInput>('input[name=tvDiagonal]')!;
    assert.equal(inches.value, '55');
    inches.value = '65';
    inches.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.ok(!container.querySelector('[data-tv-fields]')!.hasAttribute('hidden'));
    assert.ok(!container.querySelector('[data-tv-fields]')!.hasAttribute('disabled'));
    const width = Number(container.querySelector<DOMInput>('input[name=width]')!.value);
    assert.ok(width > 145 && width < 147);
    assert.equal(inches.value, '65');
  } finally {
    cleanup();
  }
});

test('the settings replace the list until the visitor goes back', () => {
  const { window, container, editor, inspecting, cleanup } = setup();
  try {
    const parent = container.parentElement!;
    assert.ok(parent.hasAttribute('data-inspecting'));
    press(window, editor, '[data-inspect-page=advanced]');
    assert.equal(editor.querySelector('h2')!.textContent, 'Avancé');
    press(window, editor, '[data-inspect-action=back]');
    assert.equal(editor.querySelector('h2')!.textContent, 'Canapé');
    press(window, editor, '[data-inspect-action=back]');
    assert.ok(!parent.hasAttribute('data-inspecting'));
    assert.ok(editor.hasAttribute('hidden'));
    assert.deepEqual(inspecting, [true, false]);
  } finally {
    cleanup();
  }
});

test('row pencil opens the editor and only errors receive a list badge', () => {
  const { window, container, editor, cleanup } = setup(false);
  try {
    assert.equal(container.querySelector('.furniture-edit-selected'), null);
    container
      .querySelector('[data-furniture-edit-id]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.ok(!editor.hasAttribute('hidden'));
    assert.equal(container.querySelectorAll('.furniture-heading .eyebrow span').length, 0);
  } finally {
    cleanup();
  }
});

test('linking asks for a piece, then applies at once with what was typed', () => {
  const { window, editor, panel, getItems, setItems, applied, cleanup } = setup();
  try {
    assert.equal(editor.querySelector('.furniture-group-controls'), null, 'nothing to link to');
    setItems([...getItems(), createFurniture({ kind: 'chair', id: 'chair', position: [6, 6] })]);
    panel.render();
    press(window, editor, '[data-inspect-page=group]');
    const target = () => editor.querySelector<DOMSelect>('[data-link-target]')!;
    assert.equal(target().value, '');
    press(window, editor, '[data-furniture-action=link]');
    assert.match(refusal(editor)!, /Choisissez/);
    editor.querySelector<DOMInput>('input[name=width]')!.value = '240';
    target().value = 'chair';
    press(window, editor, '[data-furniture-action=link]');
    assert.equal(getItems()[0].width, 2.4);
    assert.ok(getItems()[0].groupId);
    assert.equal(getItems()[0].groupId, getItems()[1].groupId);
    assert.equal(editor.querySelectorAll('.furniture-group-members li').length, 2);
    press(window, editor, '[data-furniture-action=unlink]');
    assert.equal(getItems()[0].groupId, undefined);
    assert.equal(applied.length, 3);
  } finally {
    cleanup();
  }
});

test('duplicating and adding a television continue on the new piece', () => {
  for (const [kind, action, name] of [
    ['sofa', 'duplicate', 'Canapé (copie)'],
    ['tv-stand', 'add-tv', 'Téléviseur'],
  ] as const) {
    const { window, editor, getItems, getSelectedId, applied, cleanup } = setup(true, kind);
    try {
      press(window, editor, `[data-furniture-action=${action}]`);
      assert.equal(applied.length, 1);
      assert.equal(getItems().length, 2);
      assert.equal(editor.querySelector('h2')!.textContent, name);
      assert.equal(getSelectedId(), getItems()[1].id);
      assert.equal(editor.querySelector<DOMElement>('[data-inspect-footer]')!.hidden, true);
      if (action === 'add-tv') assert.equal(getItems()[0].groupId, getItems()[1].groupId);
    } finally {
      cleanup();
    }
  }
});

test('removing a piece closes its settings', () => {
  const { window, editor, getItems, applied, cleanup } = setup();
  try {
    press(window, editor, '[data-furniture-action=delete]');
    assert.equal(getItems().length, 0);
    assert.equal(applied.length, 1);
    assert.ok(editor.hasAttribute('hidden'));
  } finally {
    cleanup();
  }
});

test('a refused action says why and leaves the settings open', () => {
  const { window, setItems, panel, editor, applied, cleanup } = setup();
  try {
    setItems([{ ...createFurniture({ id: 'locked', position: [3, 3] }), locked: true }]);
    panel.openEdit('locked');
    editor
      .querySelector('[data-furniture-action=delete]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.ok(!editor.hasAttribute('hidden'));
    assert.match(editor.querySelector('.furniture-edit-status')!.textContent!, /verrouill/);
    assert.equal(applied.length, 0);
  } finally {
    cleanup();
  }
});

test('a value abandoned after a refused action is not saved', () => {
  const { window, setItems, panel, editor, getItems, cleanup } = setup();
  try {
    // The piece fills the level: no copy can stand next to it.
    setItems([
      createFurniture({ id: 'big', kind: 'custom', position: [5, 5], width: 9, depth: 9 }),
    ]);
    panel.openEdit('big');
    const width = () =>
      editor.querySelector<DOMForm>('form')!.elements.namedItem('width') as unknown as DOMInput;
    width().value = '950';
    editor
      .querySelector('[data-furniture-action=duplicate]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.match(editor.querySelector('.furniture-edit-status')!.textContent!, /Aucune place/);
    width().value = '900';
    const form = editor.querySelector<DOMForm>('form')!;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(getItems()[0].width, 9);
  } finally {
    cleanup();
  }
});

test('renaming an older bed or shower of any height keeps its look', () => {
  for (const kind of ['bed', 'shower'] as const)
    for (const height of kind === 'bed' ? [0.41, 0.57, 0.63] : [1.93, 2.07, 2.11]) {
      const legacy = createFurniture({ id: 'old', kind, height, position: [3, 3] });
      const opened = setup(false, legacy);
      try {
        opened.panel.openEdit('old');
        const form = opened.editor.querySelector<DOMForm>('form')!;
        (form.elements.namedItem('name') as unknown as DOMInput).value = 'Renommé';
        form.dispatchEvent(new opened.window.Event('submit', { bubbles: true, cancelable: true }));
        assert.deepEqual(opened.getItems()[0].params, legacy.params, `${kind} ${height}`);
      } finally {
        opened.cleanup();
      }
    }
});

test('a shower made lower than its column brings the column down', () => {
  const { window, editor, getItems, cleanup } = setup(true, 'shower');
  try {
    choose(window, editor, 'height', '180');
    assert.equal(paramsFor(getItems()[0], 'shower')?.column?.height, 1.8);
  } finally {
    cleanup();
  }
});

test('removing a kitchen run takes its equipment along and renumbers the rest', () => {
  const { window, editor, getItems, cleanup } = setup(
    true,
    createFurniture({
      id: 'sofa',
      kind: 'kitchen',
      position: [5, 5],
      params: {
        runDepth: 0.6,
        runs: [{ length: 2, turn: 'right' }, { length: 2.5, turn: 'right' }, { length: 2 }],
        worktopHeight: 0.9,
        worktopColor: '#b58d62',
        slots: [
          { kind: 'fridge', run: 0, offset: 0, width: 0.6 },
          { kind: 'sink', run: 1, offset: 0.8234, width: 0.6 },
          { kind: 'hob', run: 2, offset: 0.7, width: 0.6 },
        ],
      },
    }),
  );
  try {
    const form = editor.querySelector<DOMForm>('form')!;
    form
      .querySelector('[data-dressing-remove="0"]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.deepEqual(paramsFor(getItems()[0], 'kitchen')?.slots, [
      { kind: 'sink', run: 0, offset: 0.8234, width: 0.6 },
      { kind: 'hob', run: 1, offset: 0.7, width: 0.6 },
    ]);
  } finally {
    cleanup();
  }
});

/** Everything a kitchen can carry, in metres no rounded control can show. */
const detailedKitchen = () =>
  createFurniture({
    kind: 'kitchen',
    id: 'sofa',
    position: [3, 3],
    params: {
      runs: [{ length: 3, turn: 'right' }, { length: 2.4 }],
      worktopThickness: 0.03124,
      slots: [
        { kind: 'fridge', run: 0, offset: 0, width: 0.6, lowerDoor: 0.62756 },
        { kind: 'hob', run: 1, offset: 1, width: 0.6 },
      ],
      splashback: {
        heights: [0.15123, 0.12123],
        hob: { height: 0.55012, width: 0.80012 },
        thickness: 0.03012,
        color: '#a07050',
        surface: 'wood',
      },
      fronts: [
        {
          run: 0,
          offset: 1.23456,
          width: 0.80012,
          kind: 'drawers',
          drawers: 2,
          heights: [0.42312, 0.30012],
        },
        { run: 1, offset: 0.7, width: 0.60012, kind: 'door' },
      ],
    },
  });

test('a detailed kitchen is saved untouched', () => {
  const kitchen = detailedKitchen();
  const { window, editor, getItems, cleanup } = setup(true, kitchen);
  try {
    const form = editor.querySelector<DOMForm>('form')!;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.deepEqual(paramsFor(getItems()[0], 'kitchen'), paramsFor(kitchen, 'kitchen'));
  } finally {
    cleanup();
  }
});

test('removing a kitchen run takes its modules and splashback height along', () => {
  const kitchen = detailedKitchen();
  const { window, editor, getItems, cleanup } = setup(true, kitchen);
  try {
    const form = editor.querySelector<DOMForm>('form')!;
    form
      .querySelector('[data-dressing-remove="0"]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    const saved = paramsFor(getItems()[0], 'kitchen')!;
    assert.deepEqual(saved.splashback?.heights, [0.12123]);
    assert.deepEqual(saved.fronts, [{ run: 0, offset: 0.7, width: 0.60012, kind: 'door' }]);
  } finally {
    cleanup();
  }
});

test('modules on the back of an island stay out of a kitchen that is no longer one', () => {
  const door = { run: 0, offset: 0.1, width: 0.60012, kind: 'door' as const };
  const kitchen = createFurniture({
    kind: 'kitchen',
    id: 'sofa',
    position: [3, 3],
    params: {
      runs: [{ length: 2 }],
      island: { overhang: { start: 0, end: 0 }, panels: {}, legs: false },
      fronts: [{ ...door, back: true }, door],
    },
  });
  const { window, editor, getItems, cleanup } = setup(true, kitchen);
  try {
    const form = editor.querySelector<DOMForm>('form')!;
    const box = form.elements.namedItem('kitchenIsland') as unknown as DOMInput;
    box.checked = false;
    box.dispatchEvent(new window.Event('change', { bubbles: true }));
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.deepEqual(paramsFor(getItems()[0], 'kitchen')!.fronts, [door]);
  } finally {
    cleanup();
  }
});

test('a plain kitchen becomes an island with drawers from the dialog alone', () => {
  const { window, editor, getItems, cleanup } = setup(true, 'kitchen');
  try {
    const form = editor.querySelector<DOMForm>('form')!;
    const field = (name: string) => form.elements.namedItem(name) as unknown as DOMInput;
    const change = (name: string, apply: (input: DOMInput) => void) => {
      apply(field(name));
      field(name).dispatchEvent(new window.Event('change', { bubbles: true }));
    };
    change('kitchenSplashback', (input) => (input.checked = true));
    change('kitchenIsland', (input) => (input.checked = true));
    change('kitchenOverhangStart', (input) => (input.value = '80.5'));
    change('kitchenOverhangEnd', (input) => (input.value = '0'));
    change('kitchenPanelEnd', (input) => (input.value = 'worktop'));
    form
      .querySelector('[data-kitchen-front-add]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    change('kitchenFrontDrawers0', (input) => (input.value = '2'));
    change('kitchenFrontHeights0', (input) => (input.value = '40,5 ; 30'));
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    const saved = paramsFor(getItems()[0], 'kitchen')!;
    assert.equal(saved.splashback, undefined, 'an island has no wall to protect');
    assert.deepEqual(saved.island, {
      overhang: { start: 0.805, end: 0 },
      panels: { end: 'worktop' },
      legs: true,
    });
    assert.deepEqual(saved.fronts, [
      { run: 0, offset: 0.805, width: 0.6, kind: 'drawers', drawers: 2, heights: [0.405, 0.3] },
    ]);
  } finally {
    cleanup();
  }
});

test('desk and shelf settings are saved from the dialog', () => {
  for (const [kind, values, expected] of [
    ['desk', { deskBase: 'lift' }, { base: 'lift', drawers: true }],
    [
      'cube-shelf',
      { shelfColumns: '3', shelfRows: '4', shelfFilling: 'records' },
      { columns: 3, rows: 4, filling: 'records' },
    ],
  ] as const) {
    const { window, editor, getItems, cleanup } = setup(true, kind);
    try {
      const form = editor.querySelector<DOMForm>('form')!;
      for (const [name, value] of Object.entries(values))
        (form.elements.namedItem(name) as unknown as DOMInput).value = value;
      form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
      assert.deepEqual(getItems()[0].params, expected);
    } finally {
      cleanup();
    }
  }
});

test('renaming preserves precise geometry and absent optional spaces', () => {
  const { window, panel, editor, getItems, setItems, cleanup } = setup(true, 'tv');
  try {
    const original = createFurniture({
      kind: 'tv',
      id: 'sofa',
      position: [3.123456789, 3.987654321],
      rotation: Math.PI / 7,
    });
    setItems([original]);
    panel.openEdit(original.id);
    editor.querySelector<DOMInput>('input[name=name]')!.value = 'TV renommée';
    const form = editor.querySelector<DOMForm>('form')!;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    const next = getItems()[0];
    assert.equal(next.name, 'TV renommée');
    for (const key of ['width', 'depth', 'height', 'rotation', 'elevation'] as const)
      assert.equal(next[key], original[key]);
    assert.deepEqual(next.position, original.position);
    assert.equal(next.clearances, undefined);
  } finally {
    cleanup();
  }
});

test('a half-centimetre clearance stays valid and is saved exactly', () => {
  const { window, panel, editor, getItems, setItems, cleanup } = setup(true, 'cabinet');
  try {
    const original = createFurniture({
      kind: 'cabinet',
      id: 'sofa',
      position: [3, 3],
      clearances: { front: 0.125, back: 0, left: 0, right: 0 },
    });
    setItems([original]);
    panel.openEdit(original.id);
    const form = editor.querySelector<DOMForm>('form')!;
    const front = editor.querySelector<DOMInput>('input[name=front]')!;
    assert.equal(front.value, '12.5');
    // Happy DOM mis-validates every step="0.1" field, so the form itself is not
    // asserted here; the clearance fields are the ones the issue was about.
    for (const name of ['front', 'back', 'left', 'right', 'reach'])
      assert.equal(editor.querySelector<DOMInput>(`input[name=${name}]`)!.checkValidity(), true);
    editor.querySelector<DOMInput>('input[name=name]')!.value = 'Commode renommée';
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    const next = getItems()[0];
    assert.equal(next.name, 'Commode renommée');
    assert.equal(next.clearances?.front, 0.125);
  } finally {
    cleanup();
  }
});

for (const shape of ['corner', 'chaise'] as const) {
  test(`editing a straight sofa into ${shape} uses the displayed total and exact body depth`, () => {
    const { window, panel, editor, getItems, setItems, applied, cleanup } = setup();
    try {
      const original = createFurniture({
        kind: 'sofa',
        id: 'sofa',
        position: [3, 3],
        depth: 0.912345,
      });
      setItems([original]);
      panel.openEdit(original.id);
      const configuration = editor.querySelector<DOMSelect>('select[name=sofaShape]')!;
      configuration.value = shape;
      configuration.dispatchEvent(new window.Event('change', { bubbles: true }));
      assert.equal(applied.length, 1);
      assert.equal(paramsFor(getItems()[0], 'sofa')?.shape, shape);
      assert.equal(paramsFor(getItems()[0], 'sofa')?.seatDepth, original.depth);
      assert.equal(getItems()[0].depth, 1.8);
    } finally {
      cleanup();
    }
  });
}

test('editing an L sofa into a straight sofa preserves its exact body depth', () => {
  const { window, panel, editor, getItems, setItems, applied, cleanup } = setup();
  try {
    const original = createFurniture({
      kind: 'sofa',
      id: 'sofa',
      position: [3, 3],
      depth: 1.876543,
      params: { seatDepth: 0.912345, returnWidth: 0.876543 },
    });
    setItems([original]);
    panel.openEdit(original.id);
    const configuration = editor.querySelector<DOMSelect>('select[name=sofaShape]')!;
    configuration.value = 'straight';
    configuration.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(applied.length, 1);
    assert.equal(getItems()[0].params, undefined);
    assert.equal(getItems()[0].depth, paramsFor(original, 'sofa')!.seatDepth);
  } finally {
    cleanup();
  }
});

test('unlocking is applied at once and gives the geometry back', () => {
  const locked = createFurniture({ kind: 'sofa', id: 'sofa', position: [3, 3], locked: true });
  const { window, editor, getItems, cleanup } = setup(true, locked);
  try {
    const width = editor.querySelector<DOMInput>('input[name=width]')!;
    assert.equal(width.disabled, true);
    press(window, editor, '[data-inspect-action=unlock]');
    assert.equal(getItems()[0].locked, false);
    assert.equal(editor.querySelector('input[name=width]'), width);
    assert.equal(width.disabled, false);
    choose(window, editor, 'width', '240');
    assert.equal(getItems()[0].width, 2.4);
  } finally {
    cleanup();
  }
});

test('all diagnostics are available in one collapsed section and only errors mark furniture', () => {
  const { panel, container, setChecks, cleanup } = setup(false);
  try {
    setChecks(
      Array.from({ length: 8 }, (_, index) => ({
        itemId: 'sofa',
        severity: 'warning',
        message: `Point ${index + 1}`,
      })),
    );
    panel.render();
    assert.equal(container.querySelectorAll('.furniture-check').length, 8);
    assert.ok(!container.querySelector('.furniture-checks')!.hasAttribute('open'));
    assert.equal(container.querySelector('.furniture-alert-dot'), null);
    setChecks([{ itemId: 'sofa', severity: 'error', message: 'Chevauche un meuble' }]);
    panel.render();
    assert.ok(container.querySelector('.furniture-alert-dot'));
  } finally {
    cleanup();
  }
});

// Keyboard focus: the panel rebuilds its HTML, which used to drop focus on <body> (WCAG 2.4.3).
const focusedKey = (window: Window) =>
  window.document.activeElement?.getAttribute('data-furniture-select') ??
  window.document.activeElement?.getAttribute('data-furniture-edit-id') ??
  window.document.activeElement?.getAttribute('data-furniture-action') ??
  window.document.activeElement?.tagName;

test('the list goes by room, alike pieces share a row that opens on each of them', () => {
  const { window, container, panel, setItems, getChosenIds, cleanup } = setup(false);
  const chair = (id: string, name: string, x: number) =>
    createFurniture({ id, name, kind: 'chair', position: [x, 2] });
  try {
    setItems([
      chair('c1', 'Chaise 1', 2),
      chair('c2', 'Chaise 2', 3),
      chair('out', 'Tabouret', 99),
    ]);
    panel.render();
    const titles = [...container.querySelectorAll('.furniture-room h3')].map((h) => h.textContent);
    assert.deepEqual(titles, ['Hors des pièces3']);
    assert.match(container.querySelector('[data-furniture-group]')!.textContent!, /Chaise.*×2/);
    const members = () => container.querySelector<DOMElement>('.furniture-group-items')!.hidden;
    assert.equal(members(), true);
    press(window, container, '[data-furniture-group]');
    assert.equal(members(), false);
    press(window, container, '[data-furniture-group]');
    assert.equal(members(), true);

    press(window, container, '[data-furniture-action=choose]');
    press(window, container, '[data-furniture-group]');
    press(window, container, '[data-furniture-select=out]');
    assert.deepEqual(getChosenIds(), ['c1', 'c2', 'out']);
    assert.equal(container.querySelectorAll('.furniture-item.selected').length, 3);
    press(window, container, '[data-furniture-action=choose]');
    assert.deepEqual(getChosenIds(), []);
  } finally {
    cleanup();
  }
});

test('choosing a piece in the list keeps focus on its row', () => {
  const { window, container, cleanup } = setup(false);
  try {
    const row = container.querySelector<DOMElement>('[data-furniture-select=sofa]')!;
    row.focus();
    row.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(focusedKey(window), 'sofa');
  } finally {
    cleanup();
  }
});

test('Annuler and Rétablir hand focus to Ajouter when they become disabled', () => {
  const { window, container, cleanup } = setup(false);
  try {
    // Stub history is empty, so the buttons render disabled: focus must not fall to <body>.
    const undo = container.querySelector<DOMButton>('[data-furniture-action=undo]')!;
    assert.ok(undo.disabled);
    undo.removeAttribute('disabled');
    undo.focus();
    undo.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(focusedKey(window), 'add');
  } finally {
    cleanup();
  }
});

test('closing the catalogue returns focus to Ajouter, even though the panel was rebuilt', () => {
  const { window, container, panel, cleanup } = setup(false);
  try {
    container.querySelector<DOMElement>('[data-furniture-action=add]')!.focus();
    panel.openAdd();
    panel.render();
    press(window, window.document.body, '[data-catalogue-close]');
    assert.equal(focusedKey(window), 'add');
  } finally {
    cleanup();
  }
});

test('leaving the settings returns focus to the pencil that opened it', async () => {
  const { window, container, editor, cleanup } = setup(false);
  try {
    const pencil = container.querySelector<DOMElement>('[data-furniture-edit-id=sofa]')!;
    pencil.focus();
    pencil.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.ok(!editor.hasAttribute('hidden'));
    press(window, editor, '[data-inspect-action=back]');
    assert.equal(focusedKey(window), 'sofa');
    assert.equal(window.document.activeElement?.hasAttribute('data-furniture-edit-id'), true);
  } finally {
    cleanup();
  }
});

test('a shower panel length is a draft: exact when untouched, saved when edited', () => {
  const { window, editor, panel, setItems, applied, cleanup } = setup(false);
  try {
    setItems([
      createFurniture({
        kind: 'shower',
        id: 'sofa',
        position: [3, 3],
        width: 1.2,
        // Sub-millimetre value: the displayed 80.5 cm must not overwrite it when untouched.
        params: {
          panels: ['front', 'left'],
          panelSpans: { front: { length: 0.80449, from: 'right' } },
        },
      }),
    ]);
    panel.openEdit('sofa');
    const field = (name: string) => editor.querySelector<DOMInput>(`[name=${name}]`)!;
    assert.equal(field('showerPanelFrontLength').value, '80.4');
    assert.equal(field('showerPanelFrontFrom').value, 'right');
    assert.equal(field('showerPanelLeftLength').value, '');
    // Back is not ticked: its length row is hidden and its field disabled.
    assert.equal(editor.querySelector<DOMElement>('[data-shower-span=back]')!.hidden, true);
    assert.equal(field('showerPanelBackLength').disabled, true);
    const back = field('showerPanelBack');
    back.checked = true;
    back.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(editor.querySelector<DOMElement>('[data-shower-span=back]')!.hidden, false);
    assert.equal(field('showerPanelBackLength').disabled, false);
    back.checked = false;
    back.dispatchEvent(new window.Event('change', { bubbles: true }));

    const save = () => {
      const form = editor.querySelector<DOMForm>('form')!;
      form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    };
    save();
    assert.equal(refusal(editor), undefined);
    assert.deepEqual(paramsFor(applied.at(-1)![0], 'shower')?.panelSpans, {
      front: { length: 0.80449, from: 'right' },
    });

    panel.openEdit('sofa');
    field('showerPanelLeftLength').value = '55';
    field('showerPanelFrontFrom').value = 'left';
    save();
    assert.deepEqual(paramsFor(applied.at(-1)![0], 'shower')?.panelSpans, {
      front: { length: 0.80449 },
      left: { length: 0.55 },
    });
  } finally {
    cleanup();
  }
});

test('an untouched colour keeps its stored spelling', () => {
  const { window, editor, panel, getItems, setItems, cleanup } = setup(false);
  try {
    setItems([{ ...getItems()[0], color: '#A5A18A' }]);
    panel.openEdit('sofa');
    assert.equal(editor.querySelector<DOMInput>('input[name=color]')!.value, '#a5a18a');
    choose(window, editor, 'width', '240');
    assert.equal(getItems()[0].color, '#A5A18A');
    choose(window, editor, 'color', '#d02828');
    assert.equal(getItems()[0].color, '#d02828');
  } finally {
    cleanup();
  }
});

test('a kitchen saves runs, equipment and materials together', () => {
  const { window, editor, getItems, cleanup } = setup(true, 'kitchen');
  try {
    const form = editor.querySelector<DOMForm>('form')!;
    const field = (name: string) => form.elements.namedItem(name) as unknown as DOMInput;
    field('worktopHeight').value = '92';
    field('worktopColor').value = '#654321';
    field('surface').value = 'stone';
    field('worktopSurface').value = 'wood';
    form
      .querySelector('[data-dressing-add]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    field('dressingRunLength1').value = '210';
    form
      .querySelector('[data-kitchen-add]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    field('kitchenOffset0').value = '80';
    field('kitchenRun0').value = '2';
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    const saved = getItems()[0];
    assert.equal(paramsFor(saved, 'kitchen')?.worktopHeight, 0.92);
    assert.equal(paramsFor(saved, 'kitchen')?.worktopColor, '#654321');
    assert.equal(saved.surface, 'stone');
    assert.equal(paramsFor(saved, 'kitchen')?.worktopSurface, 'wood');
    assert.deepEqual(paramsFor(saved, 'kitchen')?.slots, [
      { kind: 'sink', run: 1, offset: 0.8, width: 0.6 },
    ]);
  } finally {
    cleanup();
  }
});

test('removing a kitchen slot preserves the exact measurements of the remaining slot', () => {
  const { window, editor, panel, setItems, getItems, cleanup } = setup(false, 'kitchen');
  try {
    const kitchen = createFurniture({
      kind: 'kitchen',
      id: 'sofa',
      position: [3, 3],
      params: {
        slots: [
          { kind: 'sink', run: 0, offset: 0.12345, width: 0.5 },
          { kind: 'sink', run: 0, offset: 1.23456, width: 0.51234 },
        ],
      },
    });
    setItems([kitchen]);
    panel.openEdit(kitchen.id);
    const form = editor.querySelector<DOMForm>('form')!;
    form
      .querySelector('[data-kitchen-remove="0"]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.deepEqual(paramsFor(getItems()[0], 'kitchen')?.slots, [
      paramsFor(kitchen, 'kitchen')!.slots[1],
    ]);
  } finally {
    cleanup();
  }
});

test('adding a kitchen run preserves the exact unedited first run', () => {
  const { window, editor, panel, setItems, getItems, cleanup } = setup(false, 'kitchen');
  try {
    const kitchen = createFurniture({
      kind: 'kitchen',
      id: 'sofa',
      position: [3, 3],
      params: {
        runs: [{ length: 3.23456 }],
        runDepth: 0.61234,
      },
    });
    setItems([kitchen]);
    panel.openEdit(kitchen.id);
    const form = editor.querySelector<DOMForm>('form')!;
    form
      .querySelector('[data-dressing-add]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(paramsFor(getItems()[0], 'kitchen')?.runs[0].length, 3.23456);
    assert.equal(paramsFor(getItems()[0], 'kitchen')?.runDepth, 0.61234);
  } finally {
    cleanup();
  }
});

test('the oven column microwave is optional', () => {
  const { window, editor, panel, setItems, getItems, cleanup } = setup(false, 'kitchen');
  try {
    const kitchen = createFurniture({
      kind: 'kitchen',
      id: 'sofa',
      position: [3, 3],
      params: {
        slots: [{ kind: 'oven', run: 0, offset: 0, width: 0.6 }],
      },
    });
    setItems([kitchen]);
    panel.openEdit(kitchen.id);
    const form = editor.querySelector<DOMForm>('form')!;
    const field = (name: string) => form.elements.namedItem(name) as unknown as DOMInput;
    assert.equal(field('kitchenKind0').value, 'oven');
    field('kitchenMicrowave0').checked = true;
    assert.equal(new window.FormData(form).has('kitchenMicrowave0'), true);
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(paramsFor(getItems()[0], 'kitchen')?.slots[0].microwave, true);
    panel.openEdit(kitchen.id);
    const kind = editor.querySelector<DOMSelect>('[name=kitchenKind0]')!;
    kind.value = 'fridge';
    kind.dispatchEvent(new window.Event('change', { bubbles: true }));
    const microwave = editor.querySelector<DOMInput>('[name=kitchenMicrowave0]')!;
    assert.equal(microwave.disabled, true);
    assert.equal(microwave.checked, false);
  } finally {
    cleanup();
  }
});

test('mutual overlaps collapse into one prioritized conflict row while keeping badges on both items', () => {
  const { panel, container, setItems, setChecks, cleanup } = setup(false);
  try {
    setItems([
      createFurniture({ id: 'a', name: 'Table', kind: 'table', position: [3, 3] }),
      createFurniture({ id: 'b', name: 'Canapé', kind: 'sofa', position: [3, 3] }),
    ]);
    setChecks([{ itemId: 'b', severity: 'warning', message: 'Très proche d’un vitrage' }]);
    panel.render();
    const warningsDetails = container.querySelector('.furniture-checks')!;
    assert.equal(warningsDetails.classList.contains('has-errors'), false);
    assert.equal(warningsDetails.querySelector('summary')!.textContent, '1 remarque');

    setChecks([
      { itemId: 'b', severity: 'warning', message: 'Très proche d’un vitrage' },
      { itemId: 'a', severity: 'error', message: 'Chevauche «\u202fCanapé\u202f».' },
      { itemId: 'b', severity: 'error', message: 'Chevauche «\u202fTable\u202f».' },
    ]);
    panel.render();
    const details = container.querySelector('.furniture-checks')!;
    assert.ok(details.classList.contains('has-errors'));
    assert.equal(details.querySelector('summary')!.textContent, '1 conflit · 1 remarque');
    const rows = details.querySelectorAll('.furniture-check');
    assert.equal(rows.length, 2);
    assert.ok(rows[0].classList.contains('error'));
    assert.match(rows[0].textContent ?? '', /Table ↔ Canapé - Se chevauchent/);
    assert.match(rows[1].textContent ?? '', /Canapé - Très proche d’un vitrage/);
    assert.ok(rows[1].classList.contains('warning'));
    assert.equal(container.querySelectorAll('.furniture-alert-dot').length, 2);
  } finally {
    cleanup();
  }
});

test('panel renders flat list when no sections exist and supports inline + Section create, reorder, rename, quick-add, collapse persistence and delete', () => {
  const {
    window,
    container,
    panel,
    getItems,
    getSections,
    setItems,
    setSections,
    placing,
    cleanup,
  } = setup(false);
  try {
    // Flat list when 0 sections exist.
    assert.equal(container.querySelectorAll('.furniture-section').length, 0);
    assert.equal(container.querySelectorAll('.furniture-item').length, 1);

    // Inline + Section create validates duplicate names and creates section.
    container
      .querySelector('[data-furniture-action="add-section"]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    const createForm = container.querySelector<DOMForm>('[data-section-create-form]')!;
    (createForm.elements.namedItem('sectionName') as unknown as DOMInput).value = 'Salon';
    createForm.reportValidity = () => true;
    createForm.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(getSections().length, 1);
    assert.equal(getSections()[0].name, 'Salon');

    // Second section + assign items; ungrouped item renders before sections.
    setSections([
      { id: 's1', name: 'Salon' },
      { id: 's2', name: 'Cuisine' },
    ]);
    setItems([
      createFurniture({ id: 'ungrouped', name: 'Lampe', kind: 'custom', position: [1, 1] }),
      createFurniture({
        id: 'sofa',
        name: 'Canapé',
        kind: 'sofa',
        position: [3, 3],
        sectionId: 's1',
      }),
    ]);
    panel.render();

    const groups = container.querySelectorAll('.furniture-section');
    assert.equal(groups.length, 2);
    assert.equal(groups[0].querySelector('.furniture-section-name')!.textContent, 'Salon');
    assert.equal(groups[0].querySelector('.furniture-section-count')!.textContent, '1');
    assert.equal(groups[1].querySelector('.furniture-section-count')!.textContent, '0');
    assert.match(groups[1].textContent ?? '', /Aucun meuble dans cette section/);
    // Ungrouped block appears before the first <details class="furniture-section">.
    const children = [...container.children];
    const ungroupedIndex = children.findIndex((el) => el.classList.contains('furniture-items'));
    const firstSectionIndex = children.findIndex((el) =>
      el.classList.contains('furniture-section'),
    );
    assert.ok(ungroupedIndex >= 0 && ungroupedIndex < firstSectionIndex);

    // Collapse first section and verify re-render preserves collapse state.
    const firstDetails = groups[0] as unknown as DOMDetails;
    firstDetails.open = false;
    firstDetails.dispatchEvent(new window.Event('toggle'));
    panel.render();
    assert.equal(
      (container.querySelectorAll('.furniture-section')[0] as unknown as DOMDetails).open,
      false,
    );

    // Reorder down on s1 swaps order and does not toggle open state.
    const moveUp = container.querySelector<DOMButton>(
      '[data-section-id="s1"] [data-section-action="move-up"]',
    )!;
    const moveDown = container.querySelector<DOMButton>(
      '[data-section-id="s1"] [data-section-action="move-down"]',
    )!;
    assert.equal(moveUp.disabled, true);
    assert.equal(moveDown.disabled, false);
    moveDown.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.deepEqual(
      getSections().map((s) => s.id),
      ['s2', 's1'],
    );
    assert.equal(
      (container.querySelector('[data-section-id="s1"]') as unknown as DOMDetails).open,
      false,
    );

    // Quick-add (+) opens the catalogue for that section.
    container
      .querySelector('[data-section-id="s2"] [data-section-action="add"]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    card(window, 'chair').click();
    assert.equal(placing.at(-1)!.item!.sectionId, 's2');
    setSections(getSections().filter((section) => section.id !== 's2'));
    panel.render();
    card(window, 'table').click();
    assert.equal(placing.at(-1)!.item!.sectionId, undefined, 'the section is gone');
    setSections([
      { id: 's2', name: 'Salle à manger' },
      { id: 's1', name: 'Salon' },
    ]);
    press(window, window.document.body, '[data-catalogue-close]');

    // Rename s1 via inline pencil form.
    container
      .querySelector('[data-section-id="s1"] [data-section-action="rename"]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    const renameForm = container.querySelector<DOMForm>('[data-section-rename-form="s1"]')!;
    (renameForm.elements.namedItem('sectionName') as unknown as DOMInput).value = 'Séjour';
    renameForm.reportValidity = () => true;
    renameForm.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(getSections().find((s) => s.id === 's1')!.name, 'Séjour');

    // Delete s1 ungroups its items without deleting furniture.
    container
      .querySelector('[data-section-id="s1"] [data-section-action="delete"]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.deepEqual(
      getSections().map((s) => s.id),
      ['s2'],
    );
    assert.equal(getItems().find((i) => i.id === 'sofa')!.sectionId, undefined);
    assert.equal(
      getItems().some((i) => i.id === 'sofa'),
      true,
    );
  } finally {
    cleanup();
  }
});

test('a new section is created once it has a name, on a locked piece too', () => {
  const { window, editor, panel, getItems, getSections, setItems, setSections, cleanup } =
    setup(false);
  try {
    setSections([{ id: 's1', name: 'Salon' }]);
    setItems([{ ...getItems()[0], locked: true, sectionId: 's1' }]);
    panel.openEdit('sofa');
    choose(window, editor, 'sectionId', '__new__');
    const name = editor.querySelector<DOMInput>('input[name=newSectionName]')!;
    assert.equal(name.disabled, false);
    assert.equal(refusal(editor), undefined);
    choose(window, editor, 'locked', true);
    assert.equal(getItems()[0].sectionId, 's1', 'nothing moves before the name');
    assert.equal(getSections().length, 1);

    choose(window, editor, 'sectionId', '__new__');
    choose(window, editor, 'newSectionName', 'Coin lecture');
    assert.equal(getSections().length, 2);
    assert.equal(getItems()[0].sectionId, getSections()[1].id);
    choose(window, editor, 'sectionId', '');
    assert.equal(getItems()[0].sectionId, undefined);
  } finally {
    cleanup();
  }
});
test('dimension inputs lower their minimum to 0.5 cm for custom pieces and keep 5 cm for other kinds', () => {
  const { editor, panel, setItems, cleanup } = setup(false);
  try {
    const thin = createFurniture({
      id: 'thin',
      kind: 'custom',
      name: 'Façade',
      position: [3, 3],
      width: 0.6,
      depth: 0.01,
      height: 0.76,
    });
    setItems([thin]);
    panel.openEdit('thin');
    const editForm = editor.querySelector<DOMForm>('form')!;
    for (const name of ['width', 'depth', 'height']) {
      assert.equal((editForm.elements.namedItem(name) as unknown as DOMInput).min, '0.5');
    }
    setItems([createFurniture({ id: 'table', kind: 'table', position: [3, 3] })]);
    panel.openEdit('table');
    for (const name of ['width', 'depth', 'height'])
      assert.equal(editor.querySelector<DOMInput>(`[name=${name}]`)!.min, '5');
  } finally {
    cleanup();
  }
});

test('the drawn plate takes, turns and gives up posts, each with its links', () => {
  const plate = createFurniture({
    kind: 'wall-plate',
    id: 'sofa',
    position: [3, 3],
    params: { posts: ['shutter', 'shutter'], targets: [['bay'], ['window']] },
  });
  const { window, editor, getItems, linking, cleanup } = setup(true, plate);
  const params = () => paramsFor(getItems()[0], 'wall-plate')!;
  const pressed = () =>
    [...editor.querySelectorAll('[data-plate-post]')].map((post) =>
      post.getAttribute('aria-pressed'),
    );
  try {
    assert.deepEqual(pressed(), ['true', 'false']);
    press(window, editor, '[data-plate-add]');
    assert.deepEqual(params().posts, ['shutter', 'shutter', 'shutter']);
    assert.equal(getItems()[0].width, 0.222, 'the width follows');
    assert.deepEqual(pressed(), ['false', 'false', 'true']);
    press(window, editor, '[data-plate-type=socket]');
    assert.deepEqual(params(), {
      posts: ['shutter', 'shutter', 'socket'],
      targets: [['bay'], ['window'], []],
    });

    press(window, editor, '[data-plate-post="0"]');
    press(window, editor, '[data-plate-remove]');
    assert.deepEqual(params(), { posts: ['shutter', 'socket'], targets: [['window'], []] });
    const row = (id: string) =>
      editor.querySelector<DOMElement>(`[data-plate-links] [data-linked-target=${id}]`)!;
    assert.deepEqual([row('bay').hidden, row('window').hidden], [true, false]);

    press(window, editor, '[data-plate-link]');
    assert.deepEqual(linking, [0]);
    const link = editor.querySelector('[data-plate-link]')!;
    assert.equal(link.textContent, 'Terminer');
    press(window, editor, '[data-plate-unlink=window]');
    assert.deepEqual(linking, [0, undefined], 'another setting ends the linking');
    assert.deepEqual(params(), { posts: ['shutter', 'socket'] });
  } finally {
    cleanup();
  }
});

test('a shutter control lists the level shutters by room and keeps the ticked ones', () => {
  const plate = createFurniture({
    kind: 'wall-plate',
    id: 'sofa',
    position: [3, 3],
    params: { posts: ['shutter', 'socket'], targets: [['gone'], []] },
  });
  const { window, editor, getItems, cleanup } = setup(true, plate);
  try {
    const boxes = () => [
      ...editor.querySelectorAll<DOMInput>('[data-plate-links] input[type=checkbox]'),
    ];
    // Happy DOM misreads the `selected` option of a parsed list: choose it as a user would.
    const post = editor.querySelector<DOMInput>('select[name=platePost1]')!;
    post.value = 'shutter';
    post.dispatchEvent(new window.Event('input', { bubbles: true }));
    const unlinked = () => editor.querySelector<DOMInput>('[data-plate-unlinked]')!.hidden;
    assert.deepEqual(
      [...editor.querySelectorAll('[data-plate-links] [role=group]')].map((group) =>
        group.textContent!.replace(/\s+/g, ' ').trim(),
      ),
      ['Séjour Baie vitrée', 'Chambre Fenêtre'],
    );
    assert.equal(unlinked(), false, 'a link to a deleted opening is no link');
    boxes()[1].checked = true;
    boxes()[1].dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(unlinked(), true);
    const form = editor.querySelector<DOMForm>('form')!;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.deepEqual(getItems()[0].params, {
      posts: ['shutter', 'socket'],
      targets: [['window'], []],
    });
  } finally {
    cleanup();
  }
});

test('another post changes: links to what the level lacks for now stay', () => {
  const plate = createFurniture({
    kind: 'wall-plate',
    id: 'sofa',
    position: [3, 3],
    params: { posts: ['shutter'], targets: [['bay', 'gone']] },
  });
  const { window, editor, getItems, linking, cleanup } = setup(true, plate);
  try {
    press(window, editor, '[data-plate-add]');
    const targets = () => paramsFor(getItems()[0], 'wall-plate')!.targets!;
    assert.deepEqual([...targets()[0]].sort(), ['bay', 'gone']);
    press(window, editor, '[data-plate-link]');
    const box = editor.querySelector<DOMInput>(
      '[data-plate-links]:not([hidden]) input[value=window]',
    )!;
    box.click();
    assert.deepEqual(targets()[1], ['window'], 'ticked while linking');
    box.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(linking.at(-1), undefined);
    assert.ok(!editor.hasAttribute('hidden'), 'Échap ends the linking first');
  } finally {
    cleanup();
  }
});

test('a post the level has nothing for keeps the links it had', () => {
  const params = { posts: ['switch' as const], targets: [['lamp']] };
  const plate = createFurniture({ kind: 'wall-plate', id: 'sofa', position: [3, 3], params });
  const { window, editor, getItems, cleanup } = setup(true, plate);
  try {
    // Happy DOM misreads the `selected` option of a parsed list: choose it as a user would.
    const post = editor.querySelector<DOMInput>('select[name=platePost1]')!;
    delete editor.querySelector<DOMInput>('[data-plate-links]')!.dataset.post;
    post.value = 'switch';
    post.dispatchEvent(new window.Event('input', { bubbles: true }));
    const form = editor.querySelector<DOMForm>('form')!;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.deepEqual(getItems()[0].params, params);
  } finally {
    cleanup();
  }
});

test('closing settings over an open catalogue keeps focus in the catalogue', () => {
  const { window, container, panel, editor, cleanup } = setup(false);
  try {
    press(window, container, '[data-furniture-action="add"]');
    const catalogue = container.parentElement!.querySelector<DOMElement>('.furniture-catalogue')!;
    panel.openEdit('sofa');
    assert.ok(!editor.hasAttribute('hidden'));
    press(window, editor, '[data-inspect-action="back"]');
    assert.ok(editor.hasAttribute('hidden'));
    assert.ok(catalogue.contains(window.document.activeElement));
  } finally {
    cleanup();
  }
});

test('closing the catalogue falls back to Ajouter when its outside opener is hidden', () => {
  const { window, container, panel, cleanup } = setup(false);
  try {
    const opener = window.document.createElement('button');
    window.document.body.append(opener);
    opener.focus();
    panel.openAdd();
    const catalogue = container.parentElement!.querySelector<DOMElement>('.furniture-catalogue')!;
    opener.hidden = true;
    press(window, catalogue, '[data-catalogue-close]');
    assert.equal(
      window.document.activeElement,
      container.querySelector('[data-furniture-action="add"]'),
    );
  } finally {
    cleanup();
  }
});

test('Escape while previewing a colour ends the preview and restores the saved colour', () => {
  const { window, editor, previews, getItems, cleanup } = setup(true);
  try {
    const color = editor.querySelector<DOMInput>('input[name="color"]')!;
    const saved = color.value;
    color.value = '#123456';
    color.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(previews.at(-1)?.[0].color, '#123456');
    color.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(previews.at(-1), undefined);
    assert.equal(color.value, saved);
    assert.equal(getItems()[0].color.toLowerCase(), saved);
  } finally {
    cleanup();
  }
});

test('plan pictures use theme tokens so they adapt to the night interface', async () => {
  const { PLAN_PICTURES } = await import('../src/furniture/planPictures');
  for (const [id, svg] of Object.entries(PLAN_PICTURES)) {
    assert.ok(svg.includes('var(--'), `${id} should use CSS theme tokens`);
    assert.ok(!svg.includes('#fff'), `${id} should not hard-code white fill`);
  }
});
