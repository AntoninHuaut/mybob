import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { aboutHtml } from '../src/ui/about';

test('about dialog states the licence, contact, local data and hosting', () => {
  const window = new Window({ url: 'http://localhost' });
  window.document.body.innerHTML = aboutHtml();
  const text = window.document.body.textContent ?? '';

  assert.match(text, /PolyForm Noncommercial 1\.0\.0/);
  assert.match(text, /Pour un usage professionnel, contactez-moi\./);
  assert.match(text, /mybob@antoninhuaut\.fr/);
  assert.match(text, /Cloudflare, Inc\./);
  assert.match(text, /101 Townsend St\./);
  assert.match(text, /aucun serveur pour vos plans/i);

  const mail = window.document.querySelector('a[href="mailto:mybob@antoninhuaut.fr"]');
  assert.ok(mail, 'contact link points to mybob@antoninhuaut.fr');

  const home = window.document.querySelector('a[href="/"]');
  assert.ok(home, 'home link points back to the landing page');
  assert.match(home.textContent ?? '', /Revoir la page d’accueil/);

  const optOut = window.document.querySelector('#stats-opt-out');
  assert.ok(optOut, 'audience measurement opt-out checkbox is present');
  assert.equal(optOut.hasAttribute('checked'), false);

  window.document.body.innerHTML = aboutHtml(true);
  assert.equal(window.document.querySelector('#stats-opt-out')?.hasAttribute('checked'), true);

  const externalLinks = [...window.document.querySelectorAll('a[target="_blank"]')];
  assert.ok(externalLinks.length >= 2, 'GitHub and licence links open externally');
  for (const link of externalLinks) {
    assert.equal(link.getAttribute('rel'), 'noopener noreferrer');
  }
});
