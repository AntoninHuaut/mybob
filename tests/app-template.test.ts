import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { Window } from 'happy-dom';

registerHooks({
  load(url, context, nextLoad) {
    if (/\.(css|png|svg)$/.test(url))
      return { format: 'module', source: 'export default "";', shortCircuit: true };
    return nextLoad(url, context);
  },
});
const { appTemplate } = await import('../src/ui/appTemplate');

function render() {
  const window = new Window({ url: 'http://localhost' });
  window.document.body.innerHTML = appTemplate();
  return window.document;
}

test('tool buttons stay in the floating column', () => {
  const document = render();
  const tools = document.querySelector('.floating-tools');
  assert.ok(tools, 'la colonne d’outils existe');
  const stray = [...document.querySelectorAll('#viewport .tool-button')].filter(
    (button) => !tools.contains(button),
  );
  assert.deepEqual(
    stray.map((button) => button.id),
    [],
    'un bouton d’outil hors colonne se place au coin du viewport et masque le titre',
  );
  assert.deepEqual(
    [...tools.querySelectorAll('button')].map((button) => button.id),
    [
      'tool-plan-edit',
      'tool-site-edit',
      'tool-lock',
      'tool-measure',
      'tool-passage',
      'tool-navigation',
      'tool-ambience',
      'tool-solar',
      'tool-reset',
      'tool-fullscreen',
      'tool-more',
    ],
  );
  const panel = document.querySelector('#navigation-panel')!;
  assert.ok(panel.querySelector('#quality'), 'la qualité est un réglage d’affichage');
  assert.deepEqual(
    ['tool-labels', 'tool-dimensions', 'tool-circulation', 'tool-lights'].map((id) =>
      Boolean(panel.querySelector(`#${id}`)),
    ),
    [true, true, true, true],
  );
});

test('the start card lives in the scene and help stays reachable from the sidebar', () => {
  const document = render();
  const card = document.querySelector('#start-card');
  assert.ok(card, 'la carte de démarrage existe');
  assert.ok(
    document.querySelector('#viewport')!.contains(card),
    'la carte est posée dans la scène',
  );
  assert.ok(card.hasAttribute('hidden'), 'elle attend le chargement avant de s’afficher');
  assert.ok(document.querySelector('#first-steps'), 'l’entrée Premiers pas reste dans la barre');
  assert.ok(document.querySelector('#help'), 'l’aide de l’en-tête reste disponible');
});

test('the frame-rate counter waits for its first measurement', () => {
  const document = render();
  const counter = document.querySelector('#frame-rate');
  assert.ok(counter, 'le compteur existe');
  assert.ok(counter.hasAttribute('hidden'), 'il n’affiche rien avant la première mesure');
});

test('the software-rendering notice stays hidden by default', () => {
  const document = render();
  const notice = document.querySelector('#software-render');
  assert.ok(notice, 'la mention existe');
  assert.ok(notice.hasAttribute('hidden'), 'une machine avec carte graphique ne la voit jamais');
});

test('the headset button waits for a supporting browser before showing', () => {
  const document = render();
  const button = document.querySelector('#enter-immersive');
  assert.ok(button, 'le bouton casque existe');
  assert.equal(button.hasAttribute('hidden'), true);
  assert.equal(button.closest('.view-switch') !== null, true);
});

test('landmarks and icon-collapsible header buttons carry distinct accessible names', () => {
  const document = render();
  assert.ok(document.querySelector('#stair-navigation')?.getAttribute('aria-label'));
  for (const button of document.querySelectorAll('.bar-button'))
    assert.ok(button.getAttribute('aria-label'), `missing aria-label on ${button.id}`);
  assert.equal(document.querySelector('#measure-instructions')?.getAttribute('role'), 'status');
  assert.equal(document.querySelector('#navigation-panel')?.getAttribute('role'), 'dialog');
});

test('the layout save status stays hidden by default until an alert or read-only mode', () => {
  const document = render();
  const status = document.querySelector('#layout-status');
  assert.ok(status);
  assert.equal(status.hasAttribute('hidden'), true);
});

test('the received-project banner uses a plain hyphen rather than an em/en dash', () => {
  const html = appTemplate();
  assert.match(html, /<strong>Projet reçu<\/strong> - pas dans vos projets\./);
  assert.doesNotMatch(html, /[\u2013\u2014]/);
});

test('one bar holds the project, the level, the views and everything else behind « ⋯ »', () => {
  const document = render();
  const bar = document.querySelector('.app-header')!;
  for (const id of ['toggle-sidebar', 'project-button', 'header-level', 'enter-immersive'])
    assert.ok(bar.querySelector(`#${id}`), `missing ${id} in the bar`);
  assert.deepEqual(
    [...bar.querySelectorAll('.view-switch [data-view]')].map((b) => b.getAttribute('data-view')),
    ['overview', 'plan', 'walk'],
  );
  for (const [button, menu] of [
    ['project-button', 'project-menu'],
    ['header-level', 'header-level-menu'],
    ['header-more', 'header-more-menu'],
  ]) {
    assert.equal(document.querySelector(`#${button}`)!.getAttribute('aria-controls'), menu);
    assert.ok(document.querySelector(`#${menu}`)!.hasAttribute('hidden'), `${menu} is closed`);
  }
  assert.deepEqual(
    [...document.querySelectorAll('#header-more-menu [role=menuitem]')].map((item) => item.id),
    [
      'copy-link',
      'new-house',
      'import-project',
      'duplicate-project',
      'rename-project',
      'remove-project',
      'duplicate-subproject',
      'rename-subproject',
      'remove-subproject',
      'export-project',
      'export-image',
      'help',
      'menu-source-info',
      'about',
    ],
  );
});

test('what stands at the bottom of the scene shares one zone, the hint last', () => {
  const document = render();
  const zone = document.querySelector('.bottom-zone')!;
  for (const id of ['walk-stick', 'frame-rate', 'minimap', 'plan-scale-bar'])
    assert.ok(zone.querySelector(`#${id}`), `missing ${id} in the zone`);
  const center = [...document.querySelector('#bottom-center')!.children].map((child) => child.id);
  assert.deepEqual(center, [
    'furniture-context-toolbar',
    'measure-instructions',
    'placing-bar',
    'linking-bar',
    'passage-bar',
    'resume-walk',
    'software-render',
    'control-hint',
  ]);
});

test('each view keeps its own choice out of the view switcher', () => {
  const document = render();
  const overviewSwitch = document.querySelector('#overview-style-switch')!;
  const planSwitch = document.querySelector('#plan-style-switch')!;
  assert.equal(overviewSwitch.hasAttribute('hidden'), false);
  assert.equal(planSwitch.hasAttribute('hidden'), true);
  assert.ok(
    overviewSwitch.querySelector('#house-open') && overviewSwitch.querySelector('#house-closed'),
  );
  assert.ok(
    planSwitch.querySelector('#plan-style-blueprint') &&
      planSwitch.querySelector('#plan-style-colors'),
  );
});
