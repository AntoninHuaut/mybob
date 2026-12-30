import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Window } from 'happy-dom';

const SITE_URL = 'https://mybob.antoninhuaut.fr/';

test('canonical, og:url, JSON-LD, robots.txt and sitemap.xml all agree on the site URL', async () => {
  const [homeHtml, appHtml, robots, sitemap] = await Promise.all([
    readFile(new URL('../index.html', import.meta.url), 'utf8'),
    readFile(new URL('../app.html', import.meta.url), 'utf8'),
    readFile(new URL('../public/robots.txt', import.meta.url), 'utf8'),
    readFile(new URL('../public/sitemap.xml', import.meta.url), 'utf8'),
  ]);

  const window = new Window({ url: SITE_URL });
  window.document.documentElement.innerHTML = homeHtml;
  const { document } = window;

  assert.equal(document.querySelector('link[rel="canonical"]')?.getAttribute('href'), SITE_URL);
  assert.equal(
    document.querySelector('meta[property="og:url"]')?.getAttribute('content'),
    SITE_URL,
  );
  assert.equal(
    document.querySelector('meta[property="og:image"]')?.getAttribute('content'),
    `${SITE_URL}og.jpg`,
  );

  const ld = document.querySelector('script[type="application/ld+json"]')?.textContent ?? '';
  const schema = JSON.parse(ld) as { '@type': string; name: string; url: string };
  assert.equal(schema['@type'], 'WebSite');
  assert.equal(schema.name, 'MyBob');
  assert.equal(schema.url, SITE_URL);

  assert.match(
    robots,
    new RegExp(`^Sitemap:\\s*${SITE_URL.replaceAll('.', '\\.')}sitemap\\.xml$`, 'm'),
  );
  assert.match(sitemap, new RegExp(`<loc>${SITE_URL.replaceAll('.', '\\.')}</loc>`));
  assert.doesNotMatch(sitemap, /\?accueil|#p/);

  assert.equal(document.querySelectorAll('h1').length, 1, 'landing page has exactly one h1');
  const scripts = [...document.querySelectorAll('script:not([type="application/ld+json"])')].map(
    (script) => script.getAttribute('src'),
  );
  assert.deepEqual(
    scripts,
    ['/src/homeStats.ts'],
    'landing page loads only the lightweight stats helper, never Babylon or main.ts',
  );
  assert.match(appHtml, /src="\/src\/main\.ts"/);
});
