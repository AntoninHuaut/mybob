import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';

// The runner either gives each file its own process, which reloads Babylon every time, or runs
// every file on one core: a few processes with a share of the files each beat both.
const count = Math.min(4, availableParallelism());

const run = (...args) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', '--test', ...args]);
    const output = [];
    child.stdout.on('data', (chunk) => output.push(chunk));
    child.stderr.on('data', (chunk) => output.push(chunk));
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, output: Buffer.concat(output) }));
  });

const shards = await Promise.all([
  // The application's modules keep their document: one process per file.
  run('--test-force-exit', 'tests/app/*.test.ts'),
  ...Array.from({ length: count }, (_, i) =>
    run('--test-isolation=none', `--test-shard=${i + 1}/${count}`, 'tests/*.test.ts'),
  ),
]);
// Failing shards last, where a log is read first.
for (const { output } of shards.sort((a, b) => Number(a.code !== 0) - Number(b.code !== 0)))
  process.stdout.write(output);
const failed = shards.filter(({ code }) => code !== 0).length;
console.log(
  failed
    ? `${failed} of ${shards.length} unit test processes failed`
    : 'All unit test processes passed',
);
process.exitCode = failed ? 1 : 0;
