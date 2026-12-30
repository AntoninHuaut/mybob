import { readdir, readFile } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const demoName = 'projects/maison-demo.json';
const defaultProjects = new URL('../public/projects/', import.meta.url);
const publicSources = new URL('../public/', import.meta.url);
/** Copied as they are from `public/`: any other content under these names is a leak or a mistake. */
const fixedFiles = [
  'favicon.svg',
  'og.jpg',
  'robots.txt',
  'sitemap.xml',
  '404.html',
  '_headers',
  demoName,
];
/** The title every house drawn in the app starts with (`emptyHouse`), so the app holds it too. */
const genericTitles = ['Dessin en plan'];

// A project inlined in an asset is recognised by its shape, whoever's house it is: the
// demonstration ships as a separate JSON file, never inside the JavaScript. Minified code
// writes object keys unquoted, so quoted keys only appear in embedded JSON.
const projectShape = [/schemaVersion/, /\\?"levels\\?"/, /\\?"outline\\?"/];

/** Identifiers of the personal plans present on this machine (`private-*.json`). */
export async function personalFingerprints(projectsDirectory = defaultProjects) {
  const values = new Set();
  const files = [];
  let entries = [];
  try {
    entries = await readdir(projectsDirectory);
  } catch {
    // No projects folder: nothing personal to derive.
  }
  for (const name of entries.filter((entry) => /^private-.*\.json$/.test(entry)).sort()) {
    const project = JSON.parse(await readFile(new URL(name, projectsDirectory), 'utf8'));
    files.push(name);
    const title = project.source?.title;
    if (typeof title === 'string' && title && !genericTitles.includes(title)) values.add(title);
    const addId = (id) => {
      if (typeof id === 'string' && id.length >= 10 && id.includes('-')) values.add(id);
    };
    addId(project.id);
    for (const level of project.levels ?? []) {
      // Before its first walls a house has the starting outline, which the app holds too.
      if (level.outline?.length && level.walls?.length) values.add(JSON.stringify(level.outline));
      for (const wall of level.walls ?? []) addId(wall.id);
    }
  }
  return { files, values: [...values] };
}

/** The text itself, without its line breaks and indents, and whatever it carries in base64. */
function readings(source) {
  const embedded = source.match(/[\w+/-]{160,}/g) ?? [];
  return [source, source.replace(/\s+/g, '')].concat(
    embedded.map((run) => Buffer.from(run, 'base64').toString('utf8')),
  );
}

export async function verifyPublicBuild(directory, { projectsDirectory = defaultProjects } = {}) {
  const root = resolve(directory);
  const { values: fingerprints } = await personalFingerprints(projectsDirectory);
  const files = [];
  async function inspect(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = resolve(directory, entry.name);
      if (entry.isSymbolicLink())
        throw new Error(`Symbolic link not allowed: ${relative(root, path)}`);
      if (entry.isDirectory()) {
        await inspect(path);
        continue;
      }
      const name = relative(root, path).replaceAll('\\', '/');
      const allowed =
        name === 'index.html' ||
        name === 'app.html' ||
        fixedFiles.includes(name) ||
        /^assets\/[\w.-]+\.(?:js|css|woff2?)$/.test(name) ||
        /^assets\/bob-[\w-]+\.png$/.test(name) ||
        /^assets\/home-[\w.-]+\.jpg$/.test(name);
      if (!allowed) throw new Error(`File not meant for publication: ${name}`);
      if (fixedFiles.includes(name)) {
        if (!(await readFile(path)).equals(await readFile(new URL(name, publicSources))))
          throw new Error(`Not the file of public/: ${name}`);
      } else if (/\.(?:js|html|css)$/.test(name)) {
        const texts = readings(await readFile(path, 'utf8'));
        const leaked = fingerprints.find((value) => texts.some((text) => text.includes(value)));
        if (leaked) throw new Error(`Personal house data detected: ${name} (contains "${leaked}")`);
        if (texts.some((text) => projectShape.every((shape) => shape.test(text))))
          throw new Error(`Embedded house project detected: ${name}`);
      }
      files.push(name);
    }
  }

  await inspect(root);
  // Without it, Pages answers a missing script with index.html, cached for a year as that script.
  if (!files.includes('404.html')) throw new Error('404.html missing.');
  if (!files.includes('index.html') || !files.includes('app.html') || !files.includes(demoName))
    throw new Error('Public application or demonstration missing.');
  return files;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const files = await verifyPublicBuild(process.argv[2] ?? 'dist');
    const { files: personal } = await personalFingerprints();
    console.log(
      `Public build verified: ${files.length} files, demonstration only, no embedded project.`,
    );
    console.log(
      personal.length
        ? `Personal fingerprints checked from: ${personal.join(', ')}.`
        : 'No private-*.json present: no personal fingerprint was checked, only file names and the project shape.',
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
