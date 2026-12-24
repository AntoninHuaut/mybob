import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { PlanInspector } from '../src/ui/planInspector';
import type { Level, Room, WallTiles } from '../src/model/types';

const level: Level = {
  id: 'level',
  name: 'Rez',
  elevation: 0,
  ceilingHeight: 2.5,
  outline: [
    [0, 0],
    [4, 0],
    [4, 3],
    [0, 3],
  ],
  walls: [
    {
      id: 'wall-5',
      start: [1.5, 0],
      end: [1.5, 3],
      thickness: 0.1,
      openings: [
        { id: 'door', kind: 'door', offset: 1, width: 0.9, height: 2.05, hinge: 'start', swing: 1 },
      ],
    },
  ],
  rooms: [
    {
      id: 'room-1',
      name: 'Séjour',
      kind: 'living',
      polygon: [
        [0, 0],
        [1.5, 0],
        [1.5, 3],
        [0, 3],
      ],
      label: [0.75, 1.5],
      viewpoint: [0.75, 1.5],
      planArea: 4.4,
    },
  ],
  lights: [],
  spawn: { position: [1, 1], yaw: 0 },
};

function setup(t: TestContext) {
  const window = new Window({ url: 'http://localhost' });
  // Tests share one process: the Happy DOM document must not outlive the test.
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'document');
  t.after(() => {
    window.close();
    if (prior) Object.defineProperty(globalThis, 'document', prior);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: window.document });
  const root = window.document.createElement('aside');
  window.document.body.append(root);
  const calls: unknown[][] = [];
  let fail: string | undefined;
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
      if (fail) throw new Error(fail);
    };
  const inspector = new PlanInspector(root as unknown as HTMLElement, {
    onWall: record('wall'),
    onRoom: record('room'),
    onAddTiles: record('add-tiles'),
    onTiles: record('tiles'),
    onDeleteTiles: record('delete-tiles'),
    onOpening: record('opening'),
    onOpeningFinish: record('opening-finish'),
    onDelete: record('delete'),
    onSplit: record('split'),
    onType: record('type'),
    onStair: record('stair'),
    onHatch: record('hatch'),
    onFinishes: record('finishes'),
    onLevel: record('level'),
    onAddLevel: record('add-level'),
    onDeleteLevel: record('delete-level'),
  });
  const field = (name: string) =>
    root.querySelector(`[name="${name}"]`) as unknown as HTMLInputElement;
  const change = (name: string, value: string) => {
    field(name).value = value;
    field(name).dispatchEvent(new window.Event('input', { bubbles: true }) as unknown as Event);
    field(name).dispatchEvent(new window.Event('change', { bubbles: true }) as unknown as Event);
  };
  const check = (name: string, checked: boolean) => {
    field(name).checked = checked;
    field(name).dispatchEvent(new window.Event('change', { bubbles: true }) as unknown as Event);
  };
  return { root, inspector, calls, field, change, check, failWith: (m?: string) => (fail = m) };
}

test('a wall shows its exact values and commits one edit per changed field', (t) => {
  const { root, inspector, calls, field, change } = setup(t);
  inspector.show(level, { kind: 'wall', id: 'wall-5' });
  assert.equal(root.hidden, false);
  assert.equal(field('length').value, '300');
  assert.equal(field('thickness').value, '10');
  change('thickness', '15');
  assert.deepEqual(calls, [['wall', 'wall-5', { thickness: 0.15 }]]);
  (root.querySelector('[data-action=split]') as unknown as HTMLButtonElement).click();
  assert.deepEqual(calls.at(-1), ['split']);
  inspector.show(undefined, undefined);
  assert.equal(root.hidden, true);
});

test('refreshing keeps the field being typed in and shows refusals in French', (t) => {
  const { inspector, field, change, failWith, root } = setup(t);
  inspector.show(level, { kind: 'wall', id: 'wall-5' });
  const input = field('length');
  input.focus();
  input.value = '25';
  inspector.show(level, { kind: 'wall', id: 'wall-5' });
  assert.equal(field('length'), input);
  assert.equal(input.value, '25');
  failWith('L’ouverture dépasse le bout du mur.');
  change('length', '100');
  assert.equal(
    root.querySelector('[role=alert]')!.textContent,
    'L’ouverture dépasse le bout du mur.',
  );
});

test('a room shows its name, kind and areas and is renamed on change', (t) => {
  const { root, inspector, calls, field, change } = setup(t);
  inspector.show(level, { kind: 'room', id: 'room-1' });
  assert.equal(field('name').value, 'Séjour');
  assert.equal((field('kind') as unknown as HTMLSelectElement).value, 'living');
  assert.match(root.textContent!, /4,50 m²/);
  assert.match(root.textContent!, /4,40 m²/);
  change('name', 'Bureau');
  assert.deepEqual(calls, [['room', 'room-1', { name: 'Bureau' }]]);
});

test('an opening is measured from either end of its wall', (t) => {
  const { inspector, calls, field, change, root } = setup(t);
  inspector.show(level, { kind: 'opening', wallId: 'wall-5', id: 'door' });
  assert.equal(field('distance').value, '100');
  assert.equal(field('sill'), null);
  change('reference', 'end');
  assert.equal(field('distance').value, '110');
  assert.deepEqual(calls, []);
  change('distance', '50');
  assert.deepEqual(calls, [['opening', 'wall-5', 'door', { reference: 'end', distance: 0.5 }]]);
  (root.querySelector('[data-action=delete]') as unknown as HTMLButtonElement).click();
  assert.deepEqual(calls.at(-1), ['delete']);
});

test('fields are in centimetres and an unedited value keeps its exact metres', (t) => {
  const { inspector, calls, field, change, root } = setup(t);
  const odd: Level = {
    ...level,
    walls: [{ ...level.walls[0], thickness: 0.1234, openings: [] }],
  };
  inspector.show(odd, { kind: 'wall', id: 'wall-5' });
  assert.equal(field('thickness').value, '12.3');
  assert.match(root.textContent!, /cm/);
  // Rewriting the panel with the same values commits nothing.
  inspector.show(odd, { kind: 'wall', id: 'wall-5' });
  assert.deepEqual(calls, []);
  change('length', '305');
  assert.deepEqual(calls, [['wall', 'wall-5', { length: 3.05 }]]);
});

test('a door flips its swing or its hinge with one button each', (t) => {
  const { inspector, calls, field, root } = setup(t);
  inspector.show(level, { kind: 'opening', wallId: 'wall-5', id: 'door' });
  assert.equal(field('hinge'), null);
  assert.equal(field('swing'), null);
  const button = (action: string) =>
    root.querySelector(`[data-action=${action}]`) as unknown as HTMLButtonElement;
  assert.equal(button('swing').textContent, 'Ouvrir de l’autre côté du mur');
  button('swing').click();
  button('hinge').click();
  assert.deepEqual(calls, [
    ['opening', 'wall-5', 'door', { swing: -1 }],
    ['opening', 'wall-5', 'door', { hinge: 'end' }],
  ]);
});

test('an opening is retyped from its panel, and a French window chooses its leaves', (t) => {
  const { inspector, calls, change, field, root } = setup(t);
  inspector.show(level, { kind: 'opening', wallId: 'wall-5', id: 'door' });
  assert.equal(root.querySelector('h2')!.textContent, 'Porte');
  assert.equal(field('type').value, 'door');
  change('reference', 'end');
  change('type', 'french-window');
  const french = structuredClone(level);
  Object.assign(french.walls[0].openings![0], { glazed: true, leaves: 2 });
  inspector.show(french, { kind: 'opening', wallId: 'wall-5', id: 'door' });
  assert.equal(root.querySelector('h2')!.textContent, 'Porte-fenêtre');
  assert.equal(field('leaves').value, '2');
  assert.equal(field('reference').value, 'end');
  assert.equal(field('distance').value, '110');
  assert.equal(root.querySelector('[data-action=hinge]'), null);
  change('leaves', '1');
  assert.deepEqual(calls, [
    ['type', 'wall-5', 'door', 'french-window'],
    ['opening', 'wall-5', 'door', { leaves: 1 }],
  ]);
});

test('the level panel edits the name and heights in centimetres, and adds or deletes levels', (t) => {
  const { inspector, calls, change, field, root } = setup(t);
  inspector.showLevel(level);
  assert.equal(root.querySelector('h2')!.textContent, 'Niveau');
  assert.equal(field('ceilingHeight').value, '250');
  change('levelName', 'Rez-de-jardin');
  change('ceilingHeight', '240');
  (root.querySelector('[data-action=add-level]') as unknown as HTMLButtonElement).click();
  (root.querySelector('[data-action=delete-level]') as unknown as HTMLButtonElement).click();
  assert.deepEqual(calls, [
    ['level', { name: 'Rez-de-jardin' }],
    ['level', { ceilingHeight: 2.4 }],
    ['add-level'],
    ['delete-level'],
  ]);
});

test('a stair edits its width in centimetres, its steps as a count, and turns', (t) => {
  const { inspector, calls, change, field, root } = setup(t);
  const withStair = structuredClone(level);
  withStair.stairs = [{ id: 's', start: [2, 1], end: [2, 2.5], width: 0.9, steps: 6, rise: 1.08 }];
  inspector.show(withStair, { kind: 'stair', id: 's' });
  assert.equal(root.querySelector('h2')!.textContent, 'Escalier');
  assert.equal(field('stairWidth').value, '90');
  assert.equal(root.querySelector('[data-value="riser"]')!.textContent, '18 cm');
  change('stairWidth', '100');
  change('steps', '7');
  (field('open') as HTMLInputElement).checked = true;
  change('open', 'on');
  (root.querySelector('[data-action=quarter]') as unknown as HTMLButtonElement).click();
  assert.deepEqual(calls, [
    ['stair', 's', { width: 1 }],
    ['stair', 's', { steps: 7 }],
    ['stair', 's', { open: true }],
    ['stair', 's', { turn: 'quarter' }],
  ]);
});

test('a stair picks its shape, then the way and the place a quarter turn turns', (t) => {
  const { inspector, calls, change, field } = setup(t);
  const withStair = structuredClone(level);
  withStair.stairs = [{ id: 's', start: [2, 1], end: [2, 2.5], width: 0.9, steps: 6, rise: 1.08 }];
  inspector.show(withStair, { kind: 'stair', id: 's' });
  assert.equal(field('stairShape').value, '');
  assert.equal(field('stairSide'), null);
  change('stairShape', 'landing');
  withStair.stairs[0].quarterTurn = { kind: 'landing', side: 'left', at: 'top' };
  inspector.show(withStair, { kind: 'stair', id: 's' });
  assert.equal(field('stairSide').value, 'left');
  assert.equal(field('stairTurnAt').value, 'top');
  change('stairSide', 'right');
  change('stairTurnAt', 'bottom');
  change('stairShape', '');
  assert.deepEqual(calls, [
    ['stair', 's', { quarterTurn: { kind: 'landing', side: 'left', at: 'top' } }],
    ['stair', 's', { quarterTurn: { kind: 'landing', side: 'right', at: 'top' } }],
    ['stair', 's', { quarterTurn: { kind: 'landing', side: 'left', at: 'bottom' } }],
    ['stair', 's', { quarterTurn: null }],
  ]);
});

test('a room lowers its floor, a wall takes its own height, and the house its finishes', (t) => {
  const { inspector, calls, change, field } = setup(t);
  inspector.show(level, { kind: 'room', id: 'room-1' });
  assert.equal(field('floorOffset').value, '0');
  change('floorOffset', '-20');
  inspector.show(level, { kind: 'wall', id: 'wall-5' });
  assert.equal(field('wallHeight').value, '');
  assert.equal(field('wallHeight').placeholder, '250');
  change('wallHeight', '320');
  change('wallHeight', '');
  inspector.showLevel(level, { joineryColor: '#334455' });
  assert.equal(field('joineryColor').value, '#334455');
  change('joineryColor', '#112233');
  change('floorFinish', 'blond-parquet');
  assert.deepEqual(calls, [
    ['room', 'room-1', { floorOffset: -0.2 }],
    ['wall', 'wall-5', { height: 3.2 }],
    ['wall', 'wall-5', { height: null }],
    ['finishes', { joineryColor: '#112233' }],
    ['finishes', { floorFinish: 'blond-parquet' }],
  ]);
});

test('a window flips its hinge and a bay its sliding side, neither its side of the wall', (t) => {
  const { inspector, calls, root } = setup(t);
  const button = (action: string) =>
    root.querySelector(`[data-action=${action}]`) as unknown as HTMLButtonElement | null;
  for (const [kind, label] of [
    ['window', 'Changer la charnière de côté'],
    ['sliding', 'Changer le côté coulissant'],
  ] as const) {
    const glazed = structuredClone(level);
    glazed.walls[0].openings = [
      { id: 'o', kind, offset: 1, width: 1.2, height: 1.2, sill: 0.9, hinge: 'end' },
    ];
    inspector.show(glazed, { kind: 'opening', wallId: 'wall-5', id: 'o' });
    assert.equal(button('hinge')!.textContent, label);
    assert.equal(button('swing'), null);
    button('hinge')!.click();
  }
  assert.deepEqual(calls, [
    ['opening', 'wall-5', 'o', { hinge: 'start' }],
    ['opening', 'wall-5', 'o', { hinge: 'start' }],
  ]);
});

test('a room’s area lines follow its type and ceiling without replacing its fields', (t) => {
  const { inspector, field, root } = setup(t);
  const lines = () =>
    [...root.querySelectorAll('[data-areas] p')].map((line) => line.textContent!.trim());
  const show = (kind: 'living' | 'garage', sloped: boolean) => {
    const next = structuredClone(level);
    next.rooms[0].kind = kind;
    if (sloped)
      next.ceilingSlopes = [{ id: 's', start: [4, 0], end: [0, 0], height: 1.2, rise: 1 }];
    inspector.show(next, { kind: 'room', id: 'room-1' });
  };
  show('living', false);
  const select = field('kind');
  assert.deepEqual(lines(), ['Surface habitable 4,50 m²']);
  show('living', true);
  assert.deepEqual(lines(), [
    'Surface habitable (≥ 1,80 m) 3,60 m²',
    'Sous 1,80 m 0,90 m²',
    'Surface au sol 4,50 m²',
  ]);
  show('garage', true);
  assert.deepEqual(lines(), ['Surface au sol 4,50 m²']);
  assert.equal(field('kind'), select, 'the focused select is never replaced');
});

test('a glazed opening can be frosted, a solid door cannot', (t) => {
  const { inspector, calls, field, check } = setup(t);
  inspector.show(level, { kind: 'opening', wallId: 'wall-5', id: 'door' });
  assert.equal(field('frosted'), null);
  const glazed = structuredClone(level);
  glazed.walls[0].openings![0].glazed = true;
  inspector.show(glazed, { kind: 'opening', wallId: 'wall-5', id: 'door' });
  assert.equal(field('frosted').checked, false);
  check('frosted', true);
  assert.deepEqual(calls, [['opening-finish', 'wall-5', 'door', { frosted: true }]]);
});

test('only a window or a bay of an exterior wall can go without a roller shutter', (t) => {
  const { inspector, calls, field, check } = setup(t);
  const show = (kind: 'door' | 'window', exterior: boolean) => {
    const next = structuredClone(level);
    Object.assign(next.walls[0], { exterior });
    Object.assign(next.walls[0].openings![0], { kind, exterior });
    inspector.show(next, { kind: 'opening', wallId: 'wall-5', id: 'door' });
  };
  show('door', true);
  assert.equal(field('noShutter'), null);
  show('window', false);
  assert.equal(field('noShutter'), null);
  show('window', true);
  assert.equal(field('noShutter').checked, false);
  check('noShutter', true);
  assert.deepEqual(calls, [['opening-finish', 'wall-5', 'door', { noShutter: true }]]);
  check('frosted', true);
  show('window', true);
  assert.equal(field('frosted').checked, false);
  assert.equal(field('noShutter').checked, false, 'an undone edit unchecks the box');
});

test('a french window of an exterior wall asks for its roller shutter', (t) => {
  const { inspector, calls, field, check } = setup(t);
  const show = (glazed: boolean, exterior: boolean) => {
    const next = structuredClone(level);
    Object.assign(next.walls[0], { exterior });
    Object.assign(next.walls[0].openings![0], { kind: 'door', exterior, glazed });
    inspector.show(next, { kind: 'opening', wallId: 'wall-5', id: 'door' });
  };
  show(false, true);
  assert.equal(field('shutter'), null);
  show(true, false);
  assert.equal(field('shutter'), null);
  show(true, true);
  assert.equal(field('shutter').checked, false);
  check('shutter', true);
  assert.deepEqual(calls, [['opening-finish', 'wall-5', 'door', { shutter: true }]]);
});

test('an opening takes its own colour and a door its leaf design, or the house’s back', (t) => {
  const { root, inspector, calls, change, field } = setup(t);
  const reset = () => root.querySelector('[data-action="opening-color-reset"]');
  inspector.show(level, { kind: 'opening', wallId: 'wall-5', id: 'door' });
  assert.equal(field('leafDesign').value, '');
  assert.equal(reset(), null);
  change('leafDesign', 'grooves');
  change('openingColor', '#263038');
  const painted = structuredClone(level);
  Object.assign(painted.walls[0].openings![0], { color: '#263038', leafDesign: 'grooves' });
  inspector.show(painted, { kind: 'opening', wallId: 'wall-5', id: 'door' });
  assert.equal(field('openingColor').value, '#263038');
  Object.assign(painted.walls[0].openings![0], { color: '#123456', leafDesign: undefined });
  inspector.show(painted, { kind: 'opening', wallId: 'wall-5', id: 'door' });
  assert.equal(field('openingColor').value, '#123456');
  assert.equal(field('leafDesign').value, '');
  (reset() as unknown as HTMLButtonElement).click();
  change('leafDesign', '');
  assert.deepEqual(calls, [
    ['opening-finish', 'wall-5', 'door', { leafDesign: 'grooves' }],
    ['opening-finish', 'wall-5', 'door', { color: '#263038' }],
    ['opening-finish', 'wall-5', 'door', { color: null }],
    ['opening-finish', 'wall-5', 'door', { leafDesign: null }],
  ]);
});

test('a room takes its own floor covering, sized and coloured, or the house floor back', (t) => {
  const { inspector, calls, change, field } = setup(t);
  inspector.show(level, { kind: 'room', id: 'room-1' });
  assert.equal(field('floorPattern').value, '');
  assert.equal(field('floorColor'), null);
  change('floorPattern', 'tiles');
  const tiles = { pattern: 'tiles', color: '#d9d6cf', length: 0.6, width: 0.6 } as const;
  const tiled = structuredClone(level);
  tiled.rooms[0].floorFinish = tiles;
  inspector.show(tiled, { kind: 'room', id: 'room-1' });
  assert.equal(field('floorColor').value, '#d9d6cf');
  assert.equal(field('floorLength').value, '60');
  change('floorLength', '45');
  change('floorWidth', '');
  change('floorColor', '#4a4b4d');
  change('floorPattern', '');
  assert.deepEqual(calls, [
    ['room', 'room-1', { floorFinish: tiles }],
    ['room', 'room-1', { floorFinish: { ...tiles, length: 0.45 } }],
    ['room', 'room-1', { floorFinish: { ...tiles, color: '#4a4b4d' } }],
    ['room', 'room-1', { floorFinish: null }],
  ]);
});

test('a tiled floor sets its sheen and its joint, and takes them back', (t) => {
  const { inspector, calls, field, change, check } = setup(t);
  const tiles = { pattern: 'tiles', color: '#404040', length: 0.6, width: 0.6 } as const;
  const show = (floorFinish: Room['floorFinish']) =>
    inspector.show(
      { ...level, rooms: [{ ...level.rooms[0], floorFinish }] },
      { kind: 'room', id: 'room-1' },
    );
  show({ ...tiles, pattern: 'planks' });
  assert.equal(field('floorLook:groutColor'), null);
  show(tiles);
  change('floorLook:surface', 'mineral');
  change('floorLook:groutColor', '#ffffff');
  show({ ...tiles, groutColor: '#ffffff' });
  assert.equal(field('floorLook:groutColor:own').checked, true);
  check('floorLook:groutColor:own', false);
  assert.deepEqual(
    calls.map(([, , change]) => change),
    [
      { floorFinish: { ...tiles, surface: 'mineral' } },
      { floorFinish: { ...tiles, groutColor: '#ffffff' } },
      { floorFinish: tiles },
    ],
  );
});

test('a wall adds, changes and removes its tiled zones', (t) => {
  const { root, inspector, calls, field, change } = setup(t);
  const select = { kind: 'wall', id: 'wall-5' } as const;
  const press = (action: string) =>
    (root.querySelector(`[data-action=${action}]`) as unknown as HTMLButtonElement).click();
  inspector.show(level, select);
  assert.equal(root.querySelector('details')!.hasAttribute('open'), false);
  press('add-tiles');
  const zone: WallTiles = {
    wallId: 'wall-5',
    side: 1,
    from: 0.12345,
    to: 3,
    bottom: 0,
    top: 2,
    color: '#f2f1ec',
    length: 0.2,
    width: 0.2,
  };
  inspector.show({ ...level, rooms: [{ ...level.rooms[0], wallTiles: [zone] }] }, select);
  assert.equal(root.querySelector('details')!.hasAttribute('open'), true);
  assert.equal(field('tiles0:from').value, '12.3');
  change('tiles0:top', '120');
  change('tiles0:surface', 'mineral');
  press('delete-tiles');
  const at = { roomId: 'room-1', index: 0 };
  assert.deepEqual(calls, [
    ['add-tiles', 'wall-5'],
    ['tiles', at, { ...zone, top: 1.2 }, 'room-1'],
    ['tiles', at, { ...zone, surface: 'mineral' }, 'room-1'],
    ['delete-tiles', at],
  ]);
});

test('a zone moved to another room keeps each row on its own zone, and the keyboard there', (t) => {
  const { root, inspector, calls, field } = setup(t);
  const zone = { wallId: 'wall-5', side: 1, from: 0, to: 3, bottom: 0, top: 1 } as const;
  const tiles = { color: '#f2f1ec', length: 0.2, width: 0.2 };
  const [first, second] = [
    { ...zone, ...tiles },
    { ...zone, ...tiles, bottom: 1, top: 2 },
  ];
  const [kitchen] = level.rooms;
  const show = (one: WallTiles[], other: WallTiles[]) =>
    inspector.show(
      {
        ...level,
        rooms: [
          { ...kitchen, wallTiles: one },
          { ...kitchen, id: 'room-2', name: 'Garage', wallTiles: other },
        ],
      },
      { kind: 'wall', id: 'wall-5' },
    );
  show([first, second], []);
  field('tiles0:face').focus();
  show([second], [first]);
  assert.equal(field('tiles0:face').value, '1:room-1');
  assert.equal(field('tiles0:top').value, '200');
  assert.equal(root.ownerDocument.activeElement, field('tiles0:face') as unknown);
  (root.querySelector('[data-action=delete-tiles]') as unknown as HTMLButtonElement).click();
  assert.deepEqual(calls, [['delete-tiles', { roomId: 'room-1', index: 0 }]]);
});

test('a refused dimension restores the saved value in the focused field', (t) => {
  const { inspector, field, change, root, failWith } = setup(t);
  failWith('Dimension impossible.');
  inspector.show(
    {
      ...level,
      floorVoids: [
        [
          [0, 0],
          [1, 0],
          [1, 2],
          [0, 2],
        ],
      ],
    },
    { kind: 'hatch', index: 0 },
  );
  field('hatchWidth').focus();
  change('hatchWidth', '99999');
  assert.equal(root.querySelector('[role=alert]')!.textContent, 'Dimension impossible.');
  assert.equal(field('hatchWidth').value, '100');
});
