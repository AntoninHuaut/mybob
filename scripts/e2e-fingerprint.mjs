import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Files no browser test can read or be changed by, other than through dist/, which is hashed.
// Anything absent from this list counts as an input: a doubt runs the tests.
const IGNORED = [
  /^(?:docs|tests|\.agents|\.claude)\//,
  /^(?:AGENTS|CLAUDE|GLOSSARY|LICENCE|README)\.md$/,
  /^\.github\/(?:PULL_REQUEST_TEMPLATE\.md|renovate\.json5)$/,
  /^scripts\/(?:[\w-]+\.py|requirements\.txt)$/,
  /^\.python-version$/,
];

/** Whether a tracked file may change what the browser tests do. */
export function isBrowserTestInput(path) {
  return !IGNORED.some((pattern) => pattern.test(path));
}

/** One hash over the name and exact bytes of every file, whatever their order. */
export function fingerprint(files, read = (path) => readFileSync(path)) {
  const hash = createHash('sha256');
  for (const path of [...files].sort()) {
    const content = createHash('sha256').update(read(path)).digest('hex');
    hash.update(`${JSON.stringify(path)} ${content}\n`);
  }
  return hash.digest('hex');
}

function main() {
  const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
    .split('\0')
    .filter((path) => path && isBrowserTestInput(path));
  const built = readdirSync('dist', { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath}/${entry.name}`.replaceAll('\\', '/'));
  if (!built.length) throw new Error('dist/ is empty: build first');
  console.log(fingerprint([...tracked, ...built]));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
