import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';

// The runner either gives each file its own process, which reloads Babylon every time, or runs
// every file on one core: a few processes with a share of the files each beat both.
const count = Math.min(4, availableParallelism());

const runShard = (index) =>
  new Promise((resolve, reject) => {
    const args = ['--import', 'tsx', '--test', '--test-isolation=none'];
    const child = spawn(process.execPath, [
      ...args,
      `--test-shard=${index}/${count}`,
      'tests/*.test.ts',
    ]);
    const output = [];
    child.stdout.on('data', (chunk) => output.push(chunk));
    child.stderr.on('data', (chunk) => output.push(chunk));
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, output: Buffer.concat(output) }));
  });

const shards = await Promise.all(Array.from({ length: count }, (_, i) => runShard(i + 1)));
// Failing shards last, where a log is read first.
for (const { output } of shards.sort((a, b) => Number(a.code !== 0) - Number(b.code !== 0)))
  process.stdout.write(output);
const failed = shards.filter(({ code }) => code !== 0).length;
console.log(
  failed ? `${failed} of ${count} unit test shards failed` : 'All unit test shards passed',
);
process.exitCode = failed ? 1 : 0;
