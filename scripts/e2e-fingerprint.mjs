import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Checked-out files in `git ls-files -t -z` output. The E2E job's sparse checkout leaves out
 * (tag `S`) what cannot matter: a file absent from the runner changes neither build nor tests.
 */
export function checkedOutFiles(listing) {
  return listing
    .split('\0')
    .filter((entry) => entry && !entry.startsWith('S '))
    .map((entry) => entry.slice(2));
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

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const listing = execFileSync('git', ['ls-files', '-t', '-z'], { encoding: 'utf8' });
  console.log(fingerprint(checkedOutFiles(listing)));
}
