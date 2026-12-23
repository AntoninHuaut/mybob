import assert from 'node:assert/strict';
import test from 'node:test';
import {
  planHint,
  planHintHtml,
  planToolForKey,
  siteHint,
  siteToolForKey,
  type PlanHintState,
} from '../src/ui/planHint';

test('an empty house points to the wall tool first', () => {
  const hint = planHint({ tool: 'select', walls: 0, corners: 0 });
  assert.match(hint.text, /Murs/);
  assert.deepEqual(hint.keys[0], ['M', 'Murs']);
});

test('the wall tool says how to start, continue, close and stop', () => {
  assert.match(planHint({ tool: 'wall', walls: 0, corners: 0 }).text, /premier angle/);
  assert.match(planHint({ tool: 'wall', walls: 4, corners: 0 }).text, /cloison/);
  const drawing = planHint({ tool: 'wall', walls: 0, corners: 2 });
  assert.match(drawing.text, /longueur en centimètres/);
  assert.deepEqual(
    drawing.keys.map(([key]) => key),
    ['Entrée', 'Maj', '⌫', 'Échap'],
  );
  assert.match(planHint({ tool: 'wall', walls: 0, corners: 3, target: 'close' }).text, /fermer/);
  assert.match(planHint({ tool: 'wall', walls: 4, corners: 1, target: 'join' }).text, /terminer/i);
});

test('the wall tool says Entrée ends a chain without closing it, once it has two corners', () => {
  const enter = (state: Partial<PlanHintState>) =>
    planHint({ tool: 'wall', walls: 4, corners: 2, ...state }).keys.find(
      ([key]) => key === 'Entrée',
    );
  assert.deepEqual(enter({}), ['Entrée', 'Terminer sans fermer']);
  assert.deepEqual(enter({ corners: 1 }), ['Entrée', 'Valider']);
  assert.deepEqual(enter({ typing: true }), ['Entrée', 'Valider'], 'it places the typed length');
});

test('door and window tools ask for a wall and stay armed until Échap', () => {
  const door = planHint({ tool: 'door', walls: 4, corners: 0 });
  assert.match(door.text, /porte/);
  assert.match(door.text, /à la suite/);
  assert.deepEqual(door.keys, [['Échap', 'Sélection']]);
  assert.match(planHint({ tool: 'window', walls: 4, corners: 0 }).text, /fenêtre/);
  assert.match(
    planHint({ tool: 'window', walls: 4, corners: 0, openingNoun: 'la baie vitrée' }).text,
    /placer la baie vitrée/,
  );
});

test('the selection tool explains what a click and a drag do', () => {
  assert.match(planHint({ tool: 'select', walls: 4, corners: 0 }).text, /Cliquez/);
  const wall = planHint({ tool: 'select', walls: 4, corners: 0, selection: 'wall' });
  assert.match(wall.text, /Glissez/);
  assert.deepEqual(
    wall.keys.map(([key]) => key),
    ['Suppr', 'Échap'],
  );
  const room = planHint({ tool: 'select', walls: 4, corners: 0, selection: 'room' });
  assert.deepEqual(
    room.keys.map(([key]) => key),
    ['Échap'],
  );
});

test('a notice replaces the hint and escapes its text', () => {
  const hint = planHint({ tool: 'select', walls: 4, corners: 0 });
  assert.match(planHintHtml(hint), /<kbd>/);
  const html = planHintHtml(hint, { text: 'Mur <trop> court', tone: 'error' });
  assert.match(html, /Mur &lt;trop&gt; court/);
  assert.doesNotMatch(html, /<kbd>/);
});

test('tool keys ignore modifiers and unrelated letters', () => {
  const key = (k: string, extra: Partial<KeyboardEvent> = {}) =>
    planToolForKey({ key: k, ctrlKey: false, metaKey: false, altKey: false, ...extra });
  assert.equal(key('v'), 'select');
  assert.equal(key('M'), 'wall');
  assert.equal(key('p'), 'door');
  assert.equal(key('f'), 'window');
  assert.equal(key('v', { ctrlKey: true }), undefined);
  assert.equal(key('z'), undefined);
  assert.equal(key('r'), 'roof');
  assert.equal(key('c'), 'flue');
  assert.equal(key('l'), 'light');
  assert.equal(key('i'), 'trace');
  assert.equal(key('c', { ctrlKey: true }), undefined, 'Ctrl+C still copies');
});

test('« Toit » asks for its settings first, then places roof windows or dormers', () => {
  const hint = (roof: NonNullable<PlanHintState['roof']>) =>
    planHint({ tool: 'roof', walls: 4, corners: 0, roof }).text;
  assert.match(hint('none'), /Ajouter un toit/);
  assert.match(hint('roof'), /fenêtre de toit/);
  assert.match(hint('window'), /Glissez la fenêtre de toit/);
  assert.match(hint('dormer-mode'), /placer une lucarne/);
  assert.match(hint('dormer'), /Glissez la lucarne/);
});

test('« Modifier l’extérieur » starts from the plot, then guides each drawing', () => {
  assert.deepEqual(siteHint({ tool: 'select', plot: false, points: 0 }).keys[0], ['T', 'Terrain']);
  assert.match(siteHint({ tool: 'plot', plot: true, points: 0 }).text, /remplacera/);
  assert.match(
    siteHint({ tool: 'surface', plot: true, points: 3, target: 'close', typeLabel: 'Gravier' })
      .text,
    /fermer le contour de la surface \(Gravier\)/,
  );
  assert.match(
    siteHint({ tool: 'boundary', plot: true, points: 1, typeLabel: 'Portail à lames', gate: true })
      .text,
    /second poteau/,
  );
  assert.match(
    siteHint({ tool: 'select', plot: true, points: 0, selection: 'plot' }).text,
    /couleurs/,
  );
  const key = (k: string) =>
    siteToolForKey({ key: k, ctrlKey: false, metaKey: false, altKey: false });
  assert.deepEqual(['v', 'T', 'g', 'l', 's'].map(key), [
    'select',
    'plot',
    'surface',
    'boundary',
    undefined,
  ]);
});

test('before the first corner, the wall tool offers to start at a typed distance', () => {
  assert.match(planHint({ tool: 'wall', walls: 4, corners: 0 }).text, /tapez une distance/);
  const typing = planHint({ tool: 'wall', walls: 4, corners: 0, typing: true });
  assert.match(typing.text, /flèche/);
  assert.deepEqual(
    typing.keys.map(([key]) => key),
    ['⌫', 'Échap'],
  );
});

test('Escalier says how to type the foot from a corner, then to set it with Entrée', () => {
  assert.match(planHint({ tool: 'stair', walls: 4, corners: 0 }).text, /tapez une distance/);
  const typing = planHint({
    tool: 'stair',
    walls: 4,
    corners: 0,
    stairFoot: { typing: true, foot: false },
  });
  assert.match(typing.text, /flèche/);
  const placed = planHint({
    tool: 'stair',
    walls: 4,
    corners: 0,
    stairFoot: { typing: false, foot: true },
  });
  assert.deepEqual(placed.keys[0], ['Entrée', 'Poser l’escalier']);
});

test('the exterior tools say how to type a distance, then to set the first point', () => {
  assert.match(siteHint({ tool: 'plot', plot: false, points: 0 }).text, /tapez une distance/);
  assert.match(siteHint({ tool: 'surface', plot: true, points: 0, typing: true }).text, /flèche/);
  assert.deepEqual(siteHint({ tool: 'boundary', plot: true, points: 0, pending: true }).keys[0], [
    'Entrée',
    'Poser le point',
  ]);
});
