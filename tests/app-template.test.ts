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
      'tool-measure',
      'tool-solar',
      'tool-navigation',
      'tool-reset',
    ],
  );
  const panel = document.querySelector('#navigation-panel')!;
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

test('the frame-rate counter lives in the scene footer and waits for its first measurement', () => {
  const document = render();
  const counter = document.querySelector('#frame-rate');
  assert.ok(counter, 'le compteur existe');
  assert.ok(
    document.querySelector('.bottom-controls')!.contains(counter),
    'il reste dans le pied de la scène, hors du chemin de la caméra',
  );
  assert.ok(counter.hasAttribute('hidden'), 'il n’affiche rien avant la première mesure');
});

test('the software-rendering notice sits next to the frame rate and stays hidden by default', () => {
  const document = render();
  const notice = document.querySelector('#software-render');
  assert.ok(notice, 'la mention existe');
  assert.ok(
    document.querySelector('.bottom-meta')!.contains(notice),
    'elle est lue là où se lit la cadence',
  );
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
  const floorLabel = document.querySelector('#floor-navigation')?.getAttribute('aria-label');
  const stairLabel = document.querySelector('#stair-navigation')?.getAttribute('aria-label');
  assert.ok(floorLabel && stairLabel && floorLabel !== stairLabel);
  assert.ok(document.querySelector('#export-project')?.getAttribute('aria-label'));
  assert.equal(document.querySelector('#measure-instructions')?.getAttribute('role'), 'status');
  assert.equal(document.querySelector('#navigation-panel')?.getAttribute('role'), 'dialog');
  assert.ok(
    document.querySelector('#header-level-menu')?.classList.contains('breadcrumb-level-menu'),
  );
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

test('the collapsed sidebar launcher sits outside the inert drawer with quick access buttons', () => {
  const document = render();
  const workspace = document.querySelector('.workspace');
  const rail = document.querySelector('#sidebar-rail');
  const sidebar = document.querySelector('#project-sidebar');
  const collapse = document.querySelector('#collapse-sidebar');
  assert.ok(workspace && rail && sidebar && collapse);
  assert.equal(workspace.getAttribute('data-sidebar-style'), 'pill');
  assert.equal(sidebar.contains(rail), false);
  assert.equal(sidebar.contains(collapse), true);
  assert.ok(collapse.getAttribute('aria-label'));
  for (const id of [
    '#rail-house',
    '#rail-furniture',
    '#rail-furniture-count',
    '#rail-first-steps',
    '#rail-source-info',
  ]) {
    const control = document.querySelector(id);
    assert.ok(control && rail.contains(control), `missing ${id}`);
    if (control.tagName === 'BUTTON') {
      assert.ok(control.getAttribute('aria-label'), `missing aria-label on ${id}`);
    }
  }
});

test('secondary header utilities sit inside the collapsed header menu while lien and qualite stay visible', () => {
  const document = render();
  const actions = document.querySelector('.header-actions')!;
  const trigger = document.querySelector('#header-more');
  const menu = document.querySelector('#header-more-menu');
  const copyLink = document.querySelector('#copy-link');
  const qualityField = document.querySelector('[data-testid="quality-field"]');
  const quality = document.querySelector('#quality');
  assert.ok(trigger && menu && copyLink && qualityField && quality);
  assert.ok(actions.contains(copyLink));
  assert.ok(actions.contains(qualityField));
  assert.ok(actions.contains(quality));
  assert.equal(menu.contains(copyLink), false);
  assert.equal(menu.contains(qualityField), false);
  assert.equal(menu.contains(quality), false);
  assert.equal(menu.hasAttribute('hidden'), true);
  assert.equal(trigger.getAttribute('aria-controls'), 'header-more-menu');
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  for (const id of ['#export-project', '#export-image', '#help']) {
    const control = document.querySelector(id);
    assert.ok(control && menu.contains(control), `missing ${id} inside header menu`);
  }
});

test('companion segmented mode options sit beside a clean primary view switcher', () => {
  const document = render();
  const viewSwitch = document.querySelector('.view-switch');
  const overviewSwitch = document.querySelector('#overview-style-switch');
  const planSwitch = document.querySelector('#plan-style-switch');
  assert.ok(viewSwitch && overviewSwitch && planSwitch);
  assert.equal(overviewSwitch.hasAttribute('hidden'), false);
  assert.equal(planSwitch.hasAttribute('hidden'), true);
  assert.ok(
    overviewSwitch.querySelector('#house-open') && overviewSwitch.querySelector('#house-closed'),
  );
  assert.ok(
    planSwitch.querySelector('#plan-style-blueprint') &&
      planSwitch.querySelector('#plan-style-colors'),
  );
  assert.equal(viewSwitch.querySelectorAll('span').length, 0);
  for (const selector of [
    '[data-view=overview]',
    '[data-view=plan]',
    '[data-view=walk]',
    '#enter-immersive',
  ]) {
    assert.ok(viewSwitch.querySelector(selector), `missing ${selector} in .view-switch`);
  }
});
