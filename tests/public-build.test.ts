import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { personalFingerprints, verifyPublicBuild } from '../scripts/check-public-build.mjs';

async function fixture(run: (root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'public-house-'));
  try {
    await mkdir(join(root, 'projects'));
    await mkdir(join(root, 'assets'));
    await writeFile(join(root, 'index.html'), '<html lang="fr"></html>');
    await writeFile(join(root, 'app.html'), '<html lang="fr"></html>');
    for (const name of ['404.html', 'projects/maison-demo.json'])
      await copyFile(new URL(`../public/${name}`, import.meta.url), join(root, name));
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test('public build accepts only the application and the generic demonstration', () =>
  fixture(async (root) => {
    await writeFile(join(root, 'assets/app.js'), 'console.log("atelier")');
    await writeFile(join(root, 'assets/bob-test.png'), 'image');
    const files = await verifyPublicBuild(root);
    assert.ok(files.includes('index.html'));
    assert.deepEqual(
      files.filter((name) => name.endsWith('.json')),
      ['projects/maison-demo.json'],
    );
  }));

test('public build rejects the personal project even when it is not referenced by the app', () =>
  fixture(async (root) => {
    await copyFile(
      new URL('../public/projects/maison-atelier.json', import.meta.url),
      join(root, 'projects/maison-atelier.json'),
    );
    await assert.rejects(verifyPublicBuild(root), /File not meant for publication/);
  }));

test('public build rejects the wall ids of a private plan embedded inside a JavaScript asset', () =>
  fixture(async (root) => {
    const projects = new URL(`file://${root}/private-source/`);
    await mkdir(projects, { recursive: true });
    await writeFile(
      new URL('private-test.json', projects),
      JSON.stringify({ levels: [{ walls: [{ id: 'mur-secret-chambre' }] }] }),
    );
    await writeFile(join(root, 'assets/app.js'), 'const walls = ["mur-secret-chambre"]');
    await assert.rejects(
      verifyPublicBuild(root, { projectsDirectory: projects }),
      /Personal house data detected: assets\/app\.js \(contains "mur-secret-chambre"\)/,
    );
    const { files, values } = await personalFingerprints(projects);
    assert.deepEqual(files, ['private-test.json']);
    assert.deepEqual(values, ['mur-secret-chambre']);
  }));

test('a house drawn in the app is recognised by its id and outline, not by its default title', () =>
  fixture(async (root) => {
    const folder = await mkdtemp(join(tmpdir(), 'private-'));
    const projects = new URL(`file://${folder}/`);
    const outline = [
      [0.1, 0.2],
      [7.35, 0.2],
      [7.35, 9.15],
    ];
    await writeFile(
      new URL('private-drawn.json', projects),
      JSON.stringify({
        id: 'local-3f6c1a',
        source: { title: 'Dessin en plan' },
        levels: [{ outline, walls: [{ id: 'mur-1' }] }],
      }),
    );
    const verify = () => verifyPublicBuild(root, { projectsDirectory: projects });
    await writeFile(join(root, 'assets/app.js'), 'const title="Dessin en plan"');
    await verify();
    await writeFile(join(root, 'assets/app.js'), JSON.stringify({ outline }, null, 2));
    await assert.rejects(verify(), /Personal house data detected: assets\/app\.js/);

    // Nothing drawn yet: the starting outline is in the app's own code.
    const started = { outline, walls: [] };
    await writeFile(
      new URL('private-drawn.json', projects),
      JSON.stringify({ id: 'local-3f6c1b', levels: [started] }),
    );
    await verify();
    await rm(folder, { recursive: true, force: true });
  }));

test('public build rejects a project hidden in a page, a style or base64', () =>
  fixture(async (root) => {
    const project = JSON.stringify({
      schemaVersion: 3,
      levels: [{ outline: Array.from({ length: 12 }, (_, i) => [i, i]) }],
    });
    const base64 = Buffer.from(project).toString('base64');
    for (const [name, content] of [
      ['index.html', `<script type="application/json">${project}</script>`],
      ['assets/app.css', `a{background:url("data:application/json;base64,${base64}")}`],
      ['assets/app.js', `load("${base64}")`],
    ]) {
      await writeFile(join(root, name), content);
      await assert.rejects(verifyPublicBuild(root), /Embedded house project/, name);
      await writeFile(join(root, name), '');
    }
  }));

test('public build rejects another content under the name of a public file', () =>
  fixture(async (root) => {
    await writeFile(join(root, 'favicon.svg'), '<svg><title>Plan</title></svg>');
    await assert.rejects(verifyPublicBuild(root), /Not the file of public\/: favicon\.svg/);
    await rm(join(root, 'favicon.svg'));
    await writeFile(join(root, 'projects/maison-demo.json'), '{"id":"maison-demo"}');
    await assert.rejects(verifyPublicBuild(root), /Not the file of public\/: projects/);
  }));

test('git tracks the fictitious projects and ignores any other', (t) => {
  const git = (...args: string[]) =>
    spawnSync('git', args, { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  const tracked = git('ls-files', 'public/projects');
  if (tracked.status !== 0) return t.skip('not a git checkout');
  assert.deepEqual(tracked.stdout.trim().split('\n'), [
    'public/projects/maison-atelier.json',
    'public/projects/maison-demo.json',
    'public/projects/studio-demo.json',
  ]);
  assert.equal(git('check-ignore', '-q', 'public/projects/ma-maison.json').status, 0);
});

test('public build announces when no private plan provides a fingerprint', async () => {
  const empty = new URL(`file://${await mkdtemp(join(tmpdir(), 'no-private-'))}/`);
  assert.deepEqual(await personalFingerprints(empty), { files: [], values: [] });
});

test('public build rejects any project embedded in an asset, whoever it belongs to', () =>
  fixture(async (root) => {
    await writeFile(
      join(root, 'assets/app.js'),
      `JSON.parse('{"schemaVersion":3,"levels":[{"outline":[[0,0]]}]}')`,
    );
    await assert.rejects(verifyPublicBuild(root), /Embedded house project/);
    // Minified application code writes keys unquoted: not a project.
    await writeFile(join(root, 'assets/app.js'), 'const a={schemaVersion:3,levels:[],outline:[]}');
    await verifyPublicBuild(root);
  }));

test('public build rejects original documents and missing demonstrations', () =>
  fixture(async (root) => {
    await writeFile(join(root, 'plans.pdf'), '%PDF-private');
    await assert.rejects(verifyPublicBuild(root), /File not meant for publication/);
    await rm(join(root, 'plans.pdf'));
    await rm(join(root, 'projects/maison-demo.json'));
    await assert.rejects(verifyPublicBuild(root), /demonstration missing/);
  }));

test('public build accepts og.jpg, robots.txt, sitemap.xml and home-*.jpg and rejects other JPEG images', () =>
  fixture(async (root) => {
    for (const name of ['og.jpg', 'robots.txt', 'sitemap.xml']) {
      await copyFile(new URL(`../public/${name}`, import.meta.url), join(root, name));
    }
    await writeFile(join(root, 'assets/home-overview.abc123.jpg'), 'image');
    const files = await verifyPublicBuild(root);
    assert.ok(files.includes('og.jpg'));
    assert.ok(files.includes('robots.txt'));
    assert.ok(files.includes('sitemap.xml'));
    assert.ok(files.includes('app.html'));
    assert.ok(files.includes('assets/home-overview.abc123.jpg'));

    await writeFile(join(root, 'og.jpg'), 'not-the-public-og');
    await assert.rejects(verifyPublicBuild(root), /Not the file of public\/: og\.jpg/);

    await copyFile(new URL('../public/og.jpg', import.meta.url), join(root, 'og.jpg'));
    await writeFile(join(root, 'other.jpg'), 'image');
    await assert.rejects(verifyPublicBuild(root), /File not meant for publication: other\.jpg/);
    await rm(join(root, 'other.jpg'));
    await writeFile(join(root, 'assets/personal-photo.jpg'), 'image');
    await assert.rejects(
      verifyPublicBuild(root),
      /File not meant for publication: assets\/personal-photo\.jpg/,
    );
  }));

test('public build rejects unapproved image assets', () =>
  fixture(async (root) => {
    await writeFile(join(root, 'assets/personal-photo.png'), 'image');
    await assert.rejects(verifyPublicBuild(root), /File not meant for publication/);
  }));
