import assert from 'node:assert/strict';
import test from 'node:test';
import { FinishMapCache, type FinishMaps, type PieceFinish } from '../src/scene/finishMaps';
import { generateFinishesInWorkers, generateMapsInWorker } from '../src/scene/surfaceMapsInWorker';

class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  terminated = false;
  jobs: unknown[] = [];
  /** Without an answer, the worker stays silent. */
  constructor(private readonly answer?: (job: unknown) => unknown) {}
  postMessage(job: unknown) {
    this.jobs.push(job);
    if (this.answer) queueMicrotask(() => this.onmessage?.({ data: this.answer!(job) }));
  }
  terminate() {
    this.terminated = true;
  }
}

function pool(answer?: (job: unknown) => unknown) {
  const workers: FakeWorker[] = [];
  const create = () => {
    const worker = new FakeWorker(answer);
    workers.push(worker);
    return worker as unknown as Worker;
  };
  return { workers, create };
}

test('the three sets of maps are generated side by side, adopted, and the workers closed', async () => {
  const { workers, create } = pool((job) => ({ job }));
  const adopted: unknown[] = [];
  await generateMapsInWorker(create, (maps) => adopted.push(maps));
  assert.deepEqual(adopted, [
    { surface: { job: 'surface' }, furniture: { job: 'furniture' }, exterior: { job: 'exterior' } },
  ]);
  assert.equal(workers.length, 3);
  assert.ok(workers.every((worker) => worker.terminated));
});

test('a failing or missing worker leaves the generation to the main thread', async () => {
  const nothing = { surface: undefined, furniture: undefined, exterior: undefined };
  const adopted: unknown[] = [];
  const { workers, create } = pool();
  const failed = generateMapsInWorker(create, (maps) => adopted.push(maps));
  for (const worker of workers) worker.onerror?.();
  await failed;
  assert.ok(workers.every((worker) => worker.terminated));
  await generateMapsInWorker(
    () => {
      throw new Error('no workers here');
    },
    (maps) => adopted.push(maps),
  );
  assert.deepEqual(adopted, [nothing, nothing]);
});

test('a worker that never answers is given up after the timeout, a late answer ignored', async () => {
  const { workers, create } = pool();
  const adopted: unknown[] = [];
  await generateMapsInWorker(create, (maps) => adopted.push(maps), 10);
  assert.ok(workers.every((worker) => worker.terminated));
  workers[0].onmessage?.({ data: {} });
  assert.deepEqual(adopted, [{ surface: undefined, furniture: undefined, exterior: undefined }]);
});

test('every finish of a project reaches the cache, floors first, over a few workers', async () => {
  const finish = (i: number, pattern: PieceFinish['pattern']): PieceFinish => ({
    pattern,
    color: `#00000${i}`,
    length: 1,
    width: 0.2,
  });
  const finishes = [0, 1, 2, 3].map((i) => finish(i, 'tiles')).concat(finish(4, 'planks'));
  const { workers, create } = pool((job) => ({ job }));
  const cache = new FinishMapCache(() => assert.fail('generated on the main thread'));
  await generateFinishesInWorkers(finishes, create, cache);
  assert.equal(workers.length, 3);
  assert.equal((workers[0].jobs[0] as PieceFinish).pattern, 'planks');
  for (const item of finishes)
    assert.deepEqual(cache.get(item), { job: item } as unknown as FinishMaps);
  assert.ok(workers.every((worker) => worker.terminated));
  await generateFinishesInWorkers(finishes, create, cache);
  assert.equal(workers.length, 3, 'known finishes are not generated again');
  cache.startScene();
  await generateFinishesInWorkers(finishes, create, cache);
  cache.startScene();
  assert.ok(cache.has(finishes[0]), 'the next scene keeps the maps the workers skipped');
});
