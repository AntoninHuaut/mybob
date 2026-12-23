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
  HTMLDialogElement as DOMDialog,
} from 'happy-dom';
import {
  createFurniture,
  FURNITURE_PRESETS,
  type DressingConfiguration,
  type FurnitureItem,
  type FurnitureSection,
} from '../src/furniture/model';

// Unit tests exercise the DOM controller; styles and WebGL are intentionally absent.
registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
    return nextLoad(url, context);
  },
});
const { FurniturePanel } = await import('../src/furniture/panel');

/** Checks a kind in the catalogue, without telling the panel yet. */
function pickKind(form: DOMForm, kind: FurnitureItem['kind']) {
  const card = form.querySelector(`input[name=kind][value=${kind}]`) as DOMInput;
  card.checked = true;
  return card;
}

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
  const added: FurnitureItem[] = [];
  const placing: FurnitureItem[] = [];
  let rejectUpdates = false;
  const applied: FurnitureItem[][] = [];
  const appliedSections: FurnitureSection[][] = [];
  let checks: { itemId: string; severity: 'warning' | 'error'; message: string }[] = [];
  const dialogStates: boolean[] = [];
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
      { id: 'bay', post: 'shutter', room: 'Séjour', label: 'Baie vitrée' },
      { id: 'window', post: 'shutter', room: 'Chambre', label: 'Fenêtre' },
    ],
    getAddPosition: () => [3, 3],
    onPlace: (item) => placing.push(item),
    onAdd: (item, _linkedTo, newSection) => {
      if (newSection) sections = [...sections, structuredClone(newSection)];
      added.push(item);
      items = [...items, structuredClone(item)];
    },
    onUpdate: (item) => {
      if (rejectUpdates) return false;
      items = items.map((old) => (old.id === item.id ? item : old));
      return undefined;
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
    onDelete: () => {},
    onDuplicate: () => {},
    onSelect: (id) => {
      selected = id;
    },
    onUndo: () => {},
    onRedo: () => {},
    canUndo: () => false,
    canRedo: () => false,
    onEdit: (id) => panel.openEdit(id),
    onDialogState: (open) => dialogStates.push(open),
    onOverlays: () => {},
    getChecks: () => checks,
    onToast: () => {},
    onLink: () => {},
    onUnlink: () => {},
  });
  if (initialEditing) panel.openEdit('sofa');
  const editor = window.document.querySelector('.furniture-edit-dialog')!;
  return {
    window,
    container,
    editor,
    dialogStates,
    getItems: () => structuredClone(items),
    getSections: () => structuredClone(sections),
    setRejectUpdates: (reject: boolean) => {
      rejectUpdates = reject;
    },
    panel,
    added,
    placing,
    applied,
    appliedSections,
    getSelectedId: () => selected,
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

test('clicking a native configuration control or summary does not rebuild the editing form', () => {
  const { window, editor: container, cleanup } = setup();
  try {
    const form = container.querySelector('form')!;
    const name = container.querySelector<DOMInput>('input[name=name]')!;
    name.value = 'Mon canapé en cours';
    const details = container.querySelector('details.furniture-advanced')!;
    details.setAttribute('open', '');
    const shape = container.querySelector('select[name=sofaShape]')!;
    shape.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(container.querySelector('form'), form);
    assert.equal(container.querySelector('details.furniture-advanced'), details);
    assert.ok(details.hasAttribute('open'));
    details
      .querySelector('summary')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(container.querySelector('form'), form);
    assert.equal(
      container.querySelector<DOMInput>('input[name=name]')!.value,
      'Mon canapé en cours',
    );
  } finally {
    cleanup();
  }
});

test('leaving the panel keeps unapplied input and open sections intact', async () => {
  const { window, editor: container, panel, cleanup } = setup();
  try {
    const name = container.querySelector<DOMInput>('input[name=name]')!;
    name.focus();
    name.value = 'Brouillon conservé';
    const details = container.querySelector('details.furniture-advanced')!;
    details.setAttribute('open', '');
    const outside = window.document.createElement('button');
    window.document.body.append(outside);
    outside.focus();
    await Promise.resolve();
    assert.equal(
      container.querySelector<DOMInput>('input[name=name]')!.value,
      'Brouillon conservé',
    );
    assert.equal(container.querySelector('details.furniture-advanced'), details);
    panel.render();
    assert.ok(
      container.querySelector('details.furniture-advanced')!.hasAttribute('open'),
      'model updates preserve expanded details',
    );
  } finally {
    cleanup();
  }
});

test('the addition dialog accepts body depth and extended total depth as displayed', () => {
  const { window, panel, added, cleanup } = setup();
  try {
    panel.openAdd();
    const form = window.document.querySelector<DOMForm>('#furniture-add-form')!;
    const input = (name: string, value: string) => {
      (form.elements.namedItem(name) as unknown as DOMInput).value = value;
    };
    input('sofaShape', 'corner');
    (form.elements.namedItem('sofaShape') as unknown as DOMInput).dispatchEvent(
      new window.Event('change', { bubbles: true }),
    );
    for (const [name, value] of Object.entries({
      width: '300',
      depth: '115',
      height: '100',
      returnDepth: '236',
      returnWidth: '116',
      sofaSide: 'right',
    }))
      input(name, value);
    // Range and geometry validation are covered separately; bypass emulated floating-step checks.
    form.reportValidity = () => true;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(
      added.length,
      1,
      window.document.querySelector('.furniture-add-status')?.textContent ?? '',
    );
    assert.equal(added[0].depth, 2.36);
    assert.equal(paramsFor(added[0], 'sofa')?.seatDepth, 1.15);
    assert.equal(paramsFor(added[0], 'sofa')?.returnWidth, 1.16);
    assert.equal(window.document.querySelector('[data-source-mode]'), null);
  } finally {
    cleanup();
  }
});

test('« Poser d’un clic » hands the piece over instead of adding it', () => {
  const { window, panel, added, placing, cleanup } = setup();
  try {
    panel.openAdd();
    const form = window.document.querySelector<DOMForm>('#furniture-add-form')!;
    form.reportValidity = () => true;
    pickKind(form, 'chair').dispatchEvent(new window.Event('change', { bubbles: true }));
    const submit = new window.Event('submit', { bubbles: true, cancelable: true });
    Object.assign(submit, { submitter: form.querySelector('button[name=place]') });
    form.dispatchEvent(submit);
    assert.deepEqual([added.length, placing.map((item) => item.kind)], [0, ['chair']]);
    assert.ok(!window.document.querySelector('.furniture-dialog')!.hasAttribute('open'));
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
    assert.ok(editor.hasAttribute('open'));
    assert.ok(editor.querySelector('.furniture-edit-form'));
    assert.ok(editor.querySelector('input[name=width]'));
  } finally {
    cleanup();
  }
});

test('the add menu groups every furniture kind under a room category', () => {
  const { window, panel, cleanup } = setup();
  try {
    panel.openAdd();
    const groups = Array.from(
      window.document.querySelectorAll('#furniture-add-form .furniture-catalogue [role=group]'),
    );
    assert.ok(groups.length > 1, 'the flat list is replaced by categories');
    for (const group of groups) assert.ok(group.getAttribute('aria-label'));
    const kinds = groups.flatMap((group) =>
      Array.from(group.querySelectorAll('input[name=kind]')).map(
        (card) => (card as DOMInput).value,
      ),
    );
    assert.deepEqual([...kinds].sort(), Object.keys(FURNITURE_PRESETS).sort());
    assert.equal(new Set(kinds).size, kinds.length, 'no kind is listed twice');
  } finally {
    cleanup();
  }
});

test('a prepared change is a notice, a refused one an error', () => {
  const { window, editor, setRejectUpdates, cleanup } = setup();
  try {
    const status = () => editor.querySelector<DOMElement>('.furniture-edit-status')!;
    const form = () => {
      const form = editor.querySelector<DOMForm>('form')!;
      form.reportValidity = () => true;
      return form;
    };
    form();
    editor
      .querySelector('[data-furniture-action=duplicate]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.match(status().textContent!, /préparée/);
    assert.equal(status().dataset.tone, 'notice');
    setRejectUpdates(true);
    form().dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(status().dataset.tone, 'error');
  } finally {
    cleanup();
  }
});

test('choosing a kitchen fires input before change without reading runs not drawn yet', () => {
  const { window, panel, cleanup } = setup();
  try {
    panel.openAdd();
    const form = window.document.querySelector<DOMForm>('#furniture-add-form')!;
    const kind = pickKind(form, 'kitchen');
    // A browser select sends input first: the runs only appear on change. A listener's error
    // does not reach dispatchEvent: it is caught from the window.
    const errors: unknown[] = [];
    window.addEventListener('error', (event) =>
      errors.push((event as unknown as { error: unknown }).error),
    );
    const original = window.console.error;
    window.console.error = (...args: unknown[]) => errors.push(args[0]);
    kind.dispatchEvent(new window.Event('input', { bubbles: true }));
    window.console.error = original;
    assert.deepEqual(errors, []);
    kind.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.ok(form.elements.namedItem('dressingRunLength0'));
  } finally {
    cleanup();
  }
});

test('a dressing is added as a chain of runs with derived overall dimensions', () => {
  const { window, panel, added, cleanup } = setup();
  try {
    panel.openAdd();
    const form = window.document.querySelector<DOMForm>('#furniture-add-form')!;
    const kind = pickKind(form, 'dressing');
    kind.dispatchEvent(new window.Event('change', { bubbles: true }));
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

    form.reportValidity = () => true;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(added.length, 1);
    assert.deepEqual(paramsFor(added[0], 'dressing'), {
      runDepth: 0.6,
      runs: [{ length: 1.8, turn: 'right' }, { length: 1.2 }],
    });
    assert.equal(added[0].width, 1.8);
    assert.equal(added[0].depth, 1.2);
  } finally {
    cleanup();
  }
});

test('removing a run keeps the chain valid and the last run without a corner', () => {
  const { window, panel, cleanup } = setup();
  try {
    panel.openAdd();
    const form = window.document.querySelector<DOMForm>('#furniture-add-form')!;
    const kind = pickKind(form, 'dressing');
    kind.dispatchEvent(new window.Event('change', { bubbles: true }));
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
    form.reportValidity = () => true;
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
  form.reportValidity = () => true;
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
  const { window, panel, added, cleanup } = setup();
  try {
    panel.openAdd();
    const form = window.document.querySelector<DOMForm>('#furniture-add-form')!;
    const kind = pickKind(form, 'shower');
    kind.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.ok(!form.querySelector('[data-shower-fields]')!.hasAttribute('hidden'));
    const tray = form.elements.namedItem('showerTray') as unknown as DOMInput;
    const left = form.elements.namedItem('showerPanelLeft') as unknown as DOMInput;
    const front = form.elements.namedItem('showerPanelFront') as unknown as DOMInput;
    assert.equal(tray.value, '6');
    assert.equal(left.checked, true);
    assert.equal(front.checked, false);
    tray.value = '0';
    front.checked = true;
    form.reportValidity = () => true;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(paramsFor(added[0], 'shower')?.tray, 0);
    assert.deepEqual(paramsFor(added[0], 'shower')?.panels, ['left', 'front']);
  } finally {
    cleanup();
  }
});

test('changing the kind keeps the preset footprint', () => {
  const { window, panel, cleanup } = setup();
  try {
    panel.openAdd();
    const form = window.document.querySelector<DOMForm>('#furniture-add-form')!;
    const value = (name: string) => (form.elements.namedItem(name) as unknown as DOMInput).value;
    for (const [type, width, depth] of [
      ['shower', '90', '90'],
      ['bathtub', '170', '75'],
      ['dressing', '180', '60'],
    ] as const) {
      pickKind(form, type).dispatchEvent(new window.Event('change', { bubbles: true }));
      assert.equal(value('width'), width, `${type} width`);
      assert.equal(value('depth'), depth, `${type} depth`);
    }
  } finally {
    cleanup();
  }
});

test('TV creation asks for inches and keeps raw dimensions collapsed', () => {
  const { window, panel, added, cleanup } = setup();
  try {
    panel.openAdd();
    const form = window.document.querySelector<DOMForm>('#furniture-add-form')!;
    const kind = pickKind(form, 'tv');
    kind.dispatchEvent(new window.Event('change', { bubbles: true }));
    const inches = form.elements.namedItem('tvDiagonal') as unknown as DOMInput;
    assert.equal(inches.value, '55');
    assert.ok(!form.querySelector('[data-tv-fields]')!.hasAttribute('hidden'));
    assert.ok(!form.querySelector('[data-dimensions]')!.hasAttribute('open'));
    inches.value = '65';
    inches.dispatchEvent(new window.Event('input', { bubbles: true }));
    form.reportValidity = () => true;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(added.length, 1);
    assert.equal(paramsFor(added[0], 'tv')?.diagonalInches, 65);
    assert.ok(added[0].width > 1.45 && added[0].width < 1.47);
    assert.equal(added[0].depth, 0.18);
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

test('editing popup saves explicitly and cancellation leaves the furniture unchanged', async () => {
  const { window, container, editor, panel, getItems, dialogStates, cleanup } = setup();
  try {
    assert.equal(container.querySelector('form'), null);
    const name = editor.querySelector<DOMInput>('input[name=name]')!;
    name.value = 'Brouillon annulé';
    editor
      .querySelector('[data-edit-close]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await Promise.resolve();
    assert.equal(getItems()[0].name, 'Canapé');
    assert.ok(!editor.hasAttribute('open'));
    assert.equal(dialogStates.at(-1), false);
    panel.openEdit('sofa');
    editor.querySelector<DOMInput>('input[name=name]')!.value = 'Mon canapé';
    const form = editor.querySelector<DOMForm>('form')!;
    form.reportValidity = () => true;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await Promise.resolve();
    assert.equal(getItems()[0].name, 'Mon canapé');
    assert.ok(!editor.hasAttribute('open'));
    assert.equal(dialogStates.at(-1), false);
  } finally {
    cleanup();
  }
});

test('rejected edits keep the popup and draft open without empty group boxes or favorites', () => {
  const { window, editor, setRejectUpdates, getItems, cleanup } = setup();
  try {
    assert.equal(editor.querySelector('.furniture-group-controls'), null);
    assert.equal(editor.querySelector('[data-furniture-action=favorite]'), null);
    const form = editor.querySelector<DOMForm>('form')!;
    form.reportValidity = () => true;
    editor.querySelector<DOMInput>('input[name=name]')!.value = 'À ajuster';
    setRejectUpdates(true);
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.ok(editor.hasAttribute('open'));
    assert.equal(editor.querySelector<DOMInput>('input[name=name]')!.value, 'À ajuster');
    assert.equal(getItems()[0].name, 'Canapé');
    assert.ok(editor.querySelector('.furniture-edit-status')!.textContent);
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
    assert.ok(editor.hasAttribute('open'));
    assert.equal(container.querySelectorAll('.furniture-heading .eyebrow span').length, 0);
  } finally {
    cleanup();
  }
});

test('linking a draft and cancelling leaves the persisted furniture untouched', async () => {
  const { window, panel, editor, getItems, setItems, applied, cleanup } = setup();
  try {
    const other = createFurniture({ kind: 'chair', id: 'chair', position: [6, 6] });
    setItems([...getItems(), other]);
    panel.openEdit('sofa');
    editor.querySelector<DOMForm>('form')!.reportValidity = () => true;
    editor.querySelector<DOMInput>('input[name=name]')!.value = 'Nom en attente';
    assert.equal(editor.querySelector<DOMSelect>('[data-link-target]')!.value, '');
    editor
      .querySelector('[data-furniture-action=link]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.match(editor.querySelector('.furniture-edit-status')!.textContent!, /Choisissez/);
    assert.equal(getItems()[0].groupId, undefined);
    editor.querySelector<DOMSelect>('[data-link-target]')!.value = other.id;
    editor
      .querySelector('[data-furniture-action=link]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(getItems()[0].groupId, undefined);
    assert.equal(getItems()[0].name, 'Canapé');
    assert.equal(applied.length, 0);
    assert.match(editor.querySelector('.furniture-group-controls')!.textContent!, /2 meubles/);
    assert.equal(editor.querySelectorAll('.furniture-group-members li').length, 2);
    editor
      .querySelector('[data-edit-close]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await Promise.resolve();
    assert.equal(getItems()[0].groupId, undefined);
    assert.equal(getItems()[0].name, 'Canapé');
  } finally {
    cleanup();
  }
});

test('draft link and dimensional changes are applied together in one save', () => {
  const { window, panel, editor, getItems, setItems, applied, cleanup } = setup();
  try {
    setItems([...getItems(), createFurniture({ kind: 'chair', id: 'chair', position: [6, 6] })]);
    panel.openEdit('sofa');
    editor.querySelector<DOMForm>('form')!.reportValidity = () => true;
    editor.querySelector<DOMInput>('input[name=width]')!.value = '240';
    editor.querySelector<DOMSelect>('[data-link-target]')!.value = 'chair';
    editor
      .querySelector('[data-furniture-action=link]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    const form = editor.querySelector<DOMForm>('form')!;
    form.reportValidity = () => true;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(applied.length, 1);
    assert.equal(getItems()[0].width, 2.4);
    assert.ok(getItems()[0].groupId);
    assert.equal(getItems()[0].groupId, getItems()[1].groupId);
    assert.ok(!editor.hasAttribute('open'));
  } finally {
    cleanup();
  }
});

test('duplicating inside the popup remains cancellable and retains the edited source', async () => {
  const { window, editor, getItems, applied, cleanup } = setup();
  try {
    editor.querySelector<DOMForm>('form')!.reportValidity = () => true;
    editor.querySelector<DOMInput>('input[name=name]')!.value = 'Canapé choisi';
    editor
      .querySelector('[data-furniture-action=duplicate]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.ok(editor.hasAttribute('open'));
    assert.match(
      editor.querySelector('input[name=name]')!.getAttribute('value')!,
      /Canapé choisi.*copie/,
    );
    assert.equal(getItems().length, 1);
    assert.equal(applied.length, 0);
    editor
      .querySelector('[data-edit-close]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await Promise.resolve();
    assert.equal(getItems().length, 1);
    assert.equal(getItems()[0].name, 'Canapé');
  } finally {
    cleanup();
  }
});

test('adding a television inside the editor saves the staged stand and TV atomically', () => {
  const { window, editor, getItems, applied, cleanup } = setup(true, 'tv-stand');
  try {
    editor.querySelector<DOMForm>('form')!.reportValidity = () => true;
    editor
      .querySelector('[data-furniture-action=add-tv]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.ok(editor.hasAttribute('open'));
    assert.ok(!editor.querySelector('[data-tv-fields]')!.hasAttribute('hidden'));
    assert.equal(getItems().length, 1);
    const form = editor.querySelector<DOMForm>('form')!;
    form.reportValidity = () => true;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(applied.length, 1);
    assert.equal(getItems().length, 2);
    assert.equal(getItems()[0].groupId, getItems()[1].groupId);
  } finally {
    cleanup();
  }
});

test('removing a furniture item requires saving and can be cancelled', async () => {
  const { window, panel, editor, getItems, applied, cleanup } = setup();
  try {
    editor.querySelector<DOMForm>('form')!.reportValidity = () => true;
    editor
      .querySelector('[data-furniture-action=delete]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(getItems().length, 1);
    assert.ok(editor.querySelector('[data-save-draft]'));
    editor
      .querySelector('[data-edit-close]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await Promise.resolve();
    assert.equal(getItems().length, 1);
    panel.openEdit('sofa');
    editor.querySelector<DOMForm>('form')!.reportValidity = () => true;
    editor
      .querySelector('[data-furniture-action=delete]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    editor
      .querySelector('[data-save-draft]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(getItems().length, 0);
    assert.equal(applied.length, 1);
  } finally {
    cleanup();
  }
});

test('failed popup actions show an inline error and leave the draft form open', () => {
  const { window, setItems, panel, editor, applied, cleanup } = setup();
  try {
    setItems([{ ...createFurniture({ id: 'locked', position: [3, 3] }), locked: true }]);
    panel.openEdit('locked');
    editor.querySelector<DOMForm>('form')!.reportValidity = () => true;
    editor
      .querySelector('[data-furniture-action=delete]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.ok(editor.hasAttribute('open'));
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
    editor.querySelector<DOMForm>('form')!.reportValidity = () => true;
    width().value = '950';
    editor
      .querySelector('[data-furniture-action=duplicate]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.match(editor.querySelector('.furniture-edit-status')!.textContent!, /Aucune place/);
    width().value = '900';
    const form = editor.querySelector<DOMForm>('form')!;
    form.reportValidity = () => true;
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
        form.reportValidity = () => true;
        (form.elements.namedItem('name') as unknown as DOMInput).value = 'Renommé';
        form.dispatchEvent(new opened.window.Event('submit', { bubbles: true, cancelable: true }));
        assert.deepEqual(opened.getItems()[0].params, legacy.params, `${kind} ${height}`);
      } finally {
        opened.cleanup();
      }
    }
});

test('a shower made lower than its column brings the column down', () => {
  const { window, panel, added, cleanup } = setup();
  try {
    panel.openAdd();
    const form = window.document.querySelector<DOMForm>('#furniture-add-form')!;
    form.reportValidity = () => true;
    const set = (name: string, value: string) => {
      const field = form.elements.namedItem(name) as unknown as DOMInput;
      field.value = value;
      field.dispatchEvent(new window.Event('change', { bubbles: true }));
    };
    pickKind(form, 'shower').dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal((form.elements.namedItem('surface') as unknown as DOMSelect).value, '');
    set('height', '180');
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(added.length, 1);
    assert.equal(paramsFor(added[0], 'shower')?.column?.height, 1.8);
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
    form.reportValidity = () => true;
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

test('a detailed kitchen opens its advanced settings and saves them untouched', () => {
  const kitchen = detailedKitchen();
  const { window, editor, getItems, cleanup } = setup(true, kitchen);
  try {
    const form = editor.querySelector<DOMForm>('form')!;
    assert.ok(form.querySelector('[data-kitchen-advanced]')!.hasAttribute('open'));
    form.reportValidity = () => true;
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
    form.reportValidity = () => true;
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
    form.reportValidity = () => true;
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
    assert.equal(form.querySelector('[data-kitchen-advanced]')!.hasAttribute('open'), false);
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
    form.reportValidity = () => true;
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
      form.reportValidity = () => true;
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
    form.reportValidity = () => true;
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
    form.reportValidity = () => true;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    const next = getItems()[0];
    assert.equal(next.name, 'Commode renommée');
    assert.equal(next.clearances?.front, 0.125);
  } finally {
    cleanup();
  }
});

test('an invalid field inside a collapsed section is revealed and focused', () => {
  const { window, panel, editor, cleanup } = setup();
  try {
    panel.openEdit('sofa');
    const advanced = editor.querySelector<DOMDetails>('.furniture-advanced')!;
    const placement = editor.querySelector<DOMDetails>('.furniture-placement')!;
    assert.equal(advanced.open, false);
    // Happy DOM wrongly rejects decimal values on step="0.1" fields; neutralise
    // that so the only invalid field is the one this test makes invalid.
    for (const input of editor.querySelectorAll<DOMInput>('input[step="0.1"]')) input.step = 'any';
    const back = editor.querySelector<DOMInput>('input[name=back]')!;
    back.value = '-3';
    back.dispatchEvent(new window.Event('invalid', { cancelable: true }));
    assert.equal(placement.open, true);
    assert.equal(advanced.open, true);
    assert.ok(window.document.activeElement === back, 'the invalid field receives focus');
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
      const form = editor.querySelector<DOMForm>('form')!;
      form.reportValidity = () => true;
      form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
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
    const form = editor.querySelector<DOMForm>('form')!;
    form.reportValidity = () => true;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(applied.length, 1);
    assert.equal(getItems()[0].params, undefined);
    assert.equal(getItems()[0].depth, paramsFor(original, 'sofa')!.seatDepth);
  } finally {
    cleanup();
  }
});

test('unlocking enables draft geometry immediately and Cancel preserves the locked item', async () => {
  const { window, panel, editor, getItems, setItems, applied, cleanup } = setup();
  try {
    const original = createFurniture({ kind: 'sofa', id: 'sofa', position: [3, 3], locked: true });
    setItems([original]);
    panel.openEdit(original.id);
    const form = editor.querySelector<DOMForm>('form')!;
    const width = editor.querySelector<DOMInput>('input[name=width]')!;
    const lock = editor.querySelector<DOMInput>('input[name=locked]')!;
    assert.equal(width.disabled, true);
    lock.checked = false;
    lock.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(editor.querySelector('form'), form);
    assert.equal(width.disabled, false);
    width.value = '240';
    assert.deepEqual(getItems()[0], original);
    editor
      .querySelector('[data-edit-close]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await Promise.resolve();
    assert.equal(applied.length, 0);
    assert.deepEqual(getItems()[0], original);

    panel.openEdit(original.id);
    const nextLock = editor.querySelector<DOMInput>('input[name=locked]')!;
    nextLock.checked = false;
    nextLock.dispatchEvent(new window.Event('change', { bubbles: true }));
    editor.querySelector<DOMInput>('input[name=width]')!.value = '240';
    const nextForm = editor.querySelector<DOMForm>('form')!;
    nextForm.reportValidity = () => true;
    nextForm.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(applied.length, 1);
    assert.equal(getItems()[0].locked, false);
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

test('adding furniture does not impose suggested passage clearances', () => {
  const { window, panel, added, cleanup } = setup(false);
  try {
    panel.openAdd();
    const form = window.document.querySelector<DOMForm>('#furniture-add-form')!;
    form.reportValidity = () => true;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(added.length, 1);
    assert.equal(added[0].clearances, undefined);
  } finally {
    cleanup();
  }
});

test('cancelling a staged television addition leaves the stand alone', async () => {
  const { window, editor, getItems, applied, cleanup } = setup(true, 'tv-stand');
  try {
    editor.querySelector<DOMForm>('form')!.reportValidity = () => true;
    editor
      .querySelector('[data-furniture-action=add-tv]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.ok(editor.hasAttribute('open'));
    editor
      .querySelector('[data-edit-close]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await Promise.resolve();
    assert.equal(getItems().length, 1);
    assert.equal(getItems()[0].groupId, undefined);
    assert.equal(applied.length, 0);
  } finally {
    cleanup();
  }
});

// Keyboard focus: the panel rebuilds its HTML, which used to drop focus on <body> (WCAG 2.4.3).
const focusedKey = (window: Window) =>
  window.document.activeElement?.getAttribute('data-furniture-overlay') ??
  window.document.activeElement?.getAttribute('data-furniture-select') ??
  window.document.activeElement?.getAttribute('data-furniture-edit-id') ??
  window.document.activeElement?.getAttribute('data-furniture-action') ??
  window.document.activeElement?.tagName;

test('ticking a Repères checkbox keeps focus on that checkbox after the panel rebuilds', () => {
  const { window, container, panel, cleanup } = setup(false);
  try {
    const box = container.querySelector<DOMInput>('[data-furniture-overlay=clearances]')!;
    box.focus();
    box.checked = true;
    box.dispatchEvent(new window.Event('change', { bubbles: true }));
    panel.render(); // main.ts re-renders the panel from onOverlays
    assert.equal(focusedKey(window), 'clearances');
    assert.ok(window.document.activeElement?.isConnected);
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

test('closing the add popup returns focus to Ajouter, even though the panel was rebuilt', async () => {
  const { window, container, panel, cleanup } = setup(false);
  try {
    container.querySelector<DOMElement>('[data-furniture-action=add]')!.focus();
    panel.openAdd();
    const form = window.document.querySelector<DOMForm>('#furniture-add-form')!;
    form.reportValidity = () => true;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    panel.render();
    await Promise.resolve();
    assert.equal(focusedKey(window), 'add');
  } finally {
    cleanup();
  }
});

test('closing the edit popup with Escape returns focus to the pencil that opened it', async () => {
  const { window, container, editor, cleanup } = setup(false);
  try {
    const pencil = container.querySelector<DOMElement>('[data-furniture-edit-id=sofa]')!;
    pencil.focus();
    pencil.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.ok(editor.hasAttribute('open'));
    (editor as unknown as DOMDialog).close();
    await Promise.resolve();
    assert.equal(focusedKey(window), 'sofa');
    assert.equal(window.document.activeElement?.hasAttribute('data-furniture-edit-id'), true);
  } finally {
    cleanup();
  }
});

test('Dupliquer inside the popup keeps focus inside the rebuilt popup', () => {
  const { window, editor, cleanup } = setup(true);
  try {
    editor.querySelector<DOMForm>('form')!.reportValidity = () => true;
    const button = editor.querySelector<DOMElement>('[data-furniture-action=duplicate]')!;
    button.focus();
    button.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(focusedKey(window), 'duplicate');
    assert.ok(editor.contains(window.document.activeElement));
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
      form.reportValidity = () => true;
      form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    };
    save();
    assert.equal(editor.querySelector('.furniture-edit-status')!.textContent, '');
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

test('the editing popup repaints a piece only on Save, and keeps an untouched colour exact', async () => {
  const { window, editor, panel, getItems, setItems, cleanup } = setup(false);
  try {
    setItems([{ ...getItems()[0], color: '#A5A18A' }]);
    const open = () => {
      panel.openEdit('sofa');
      const form = editor.querySelector<DOMForm>('form')!;
      form.reportValidity = () => true;
      return {
        form,
        color: form.elements.namedItem('color') as unknown as DOMInput,
        save: () =>
          form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })),
      };
    };
    let edit = open();
    assert.equal(edit.color.value, '#a5a18a', 'the control shows the stored colour');
    edit.save();
    await Promise.resolve();
    assert.equal(getItems()[0].color, '#A5A18A', 'untouched: the stored spelling is kept');

    edit = open();
    edit.color.value = '#d02828';
    editor
      .querySelector('[data-edit-close]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await Promise.resolve();
    assert.equal(getItems()[0].color, '#A5A18A', 'Cancel discards the new colour');

    edit = open();
    edit.color.value = '#d02828';
    edit.save();
    await Promise.resolve();
    assert.equal(getItems()[0].color, '#d02828', 'Save applies it');
  } finally {
    cleanup();
  }
});

test('kitchen popup saves runs, equipment and materials together and Cancel discards edits', () => {
  const { window, editor, panel, getItems, cleanup } = setup(true, 'kitchen');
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
    form.reportValidity = () => true;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    const saved = getItems()[0];
    assert.equal(paramsFor(saved, 'kitchen')?.worktopHeight, 0.92);
    assert.equal(paramsFor(saved, 'kitchen')?.worktopColor, '#654321');
    assert.equal(saved.surface, 'stone');
    assert.equal(paramsFor(saved, 'kitchen')?.worktopSurface, 'wood');
    assert.deepEqual(paramsFor(saved, 'kitchen')?.slots, [
      { kind: 'sink', run: 1, offset: 0.8, width: 0.6 },
    ]);
    panel.openEdit(saved.id);
    const again = editor.querySelector<DOMForm>('form')!;
    (again.elements.namedItem('worktopHeight') as unknown as DOMInput).value = '99';
    (again.elements.namedItem('surface') as unknown as DOMInput).value = '';
    editor
      .querySelector('[data-edit-close]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.deepEqual(getItems()[0], saved);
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
    form.reportValidity = () => true;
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
    form.reportValidity = () => true;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(paramsFor(getItems()[0], 'kitchen')?.runs[0].length, 3.23456);
    assert.equal(paramsFor(getItems()[0], 'kitchen')?.runDepth, 0.61234);
  } finally {
    cleanup();
  }
});

test('the oven column microwave is an optional popup draft', () => {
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
    const checkbox = editor.querySelector<DOMInput>('[name=kitchenMicrowave0]')!;
    checkbox.checked = true;
    editor
      .querySelector('[data-edit-close]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.deepEqual(getItems()[0], kitchen);
    panel.openEdit(kitchen.id);
    const form = editor.querySelector<DOMForm>('form')!;
    const field = (name: string) => form.elements.namedItem(name) as unknown as DOMInput;
    assert.equal(field('kitchenKind0').value, 'oven');
    field('kitchenMicrowave0').checked = true;
    assert.equal(new window.FormData(form).has('kitchenMicrowave0'), true);
    form.reportValidity = () => true;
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
  const { window, container, panel, getItems, getSections, setItems, setSections, added, cleanup } =
    setup(false);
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

    // Quick-add (+) opens Add popup with that section preselected.
    container
      .querySelector('[data-section-id="s2"] [data-section-action="add"]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    const addForm = window.document.querySelector<DOMForm>('#furniture-add-form')!;
    assert.equal((addForm.elements.namedItem('sectionId') as unknown as DOMSelect).value, 's2');
    addForm.reportValidity = () => true;
    addForm.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(added.at(-1)!.sectionId, 's2');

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

test('edit popup section change and + Nouvelle section are transactional and work on locked furniture', () => {
  const { window, editor, panel, getItems, getSections, setItems, setSections, cleanup } =
    setup(false);
  try {
    setSections([{ id: 's1', name: 'Salon' }]);
    setItems([
      createFurniture({
        id: 'sofa',
        kind: 'sofa',
        position: [3, 3],
        locked: true,
        sectionId: 's1',
      }),
    ]);
    panel.openEdit('sofa');
    const form = editor.querySelector<DOMForm>('form')!;
    const select = form.elements.namedItem('sectionId') as unknown as DOMSelect;
    assert.equal(select.disabled, false);

    // Choose "+ Nouvelle section…" and cancel -> discards both section and assignment.
    select.value = '__new__';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
    const newInput = form.elements.namedItem('newSectionName') as unknown as DOMInput;
    assert.equal(newInput.disabled, false);
    newInput.value = 'Coin lecture';
    editor
      .querySelector('[data-edit-close]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(getSections().length, 1);
    assert.equal(getItems()[0].sectionId, 's1');

    // Re-open, create "+ Nouvelle section…" on locked item, and Save -> commits both.
    panel.openEdit('sofa');
    const form2 = editor.querySelector<DOMForm>('form')!;
    const select2 = form2.elements.namedItem('sectionId') as unknown as DOMSelect;
    select2.value = '__new__';
    select2.dispatchEvent(new window.Event('change', { bubbles: true }));
    (form2.elements.namedItem('newSectionName') as unknown as DOMInput).value = 'Coin lecture';
    form2.reportValidity = () => true;
    form2.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(getSections().length, 2);
    const created = getSections().find((s) => s.name === 'Coin lecture')!;
    assert.equal(getItems()[0].sectionId, created.id);
  } finally {
    cleanup();
  }
});

test('dimension inputs lower their minimum to 0.5 cm for custom pieces and keep 5 cm for other kinds', () => {
  const { window, editor, panel, setItems, cleanup } = setup(false);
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
    editor
      .querySelector('[data-edit-close]')!
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));

    panel.openAdd();
    const addForm = window.document.querySelector<DOMForm>('#furniture-add-form')!;
    pickKind(addForm, 'table').dispatchEvent(new window.Event('change', { bubbles: true }));
    for (const name of ['width', 'depth', 'height']) {
      assert.equal((addForm.elements.namedItem(name) as unknown as DOMInput).min, '5');
    }
    pickKind(addForm, 'custom').dispatchEvent(new window.Event('change', { bubbles: true }));
    for (const name of ['width', 'depth', 'height']) {
      assert.equal((addForm.elements.namedItem(name) as unknown as DOMInput).min, '0.5');
    }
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
    form.reportValidity = () => true;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.deepEqual(getItems()[0].params, {
      posts: ['shutter', 'socket'],
      targets: [['window'], []],
    });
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
    form.reportValidity = () => true;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.deepEqual(getItems()[0].params, params);
  } finally {
    cleanup();
  }
});
