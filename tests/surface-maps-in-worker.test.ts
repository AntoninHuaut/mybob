import assert from 'node:assert/strict';
import test from 'node:test';
import { FinishMapCache, type FinishMaps, type PieceFinish } from '../src/scene/finishMaps';
import { MapSet } from '../src/scene/mapSet';
import type { SurfaceMapData } from '../src/scene/surfaceMaps';
import {
  WORKER_STARTED,
  generateFinishesInWorkers,
  generateMapsInWorker,
  workerStarted,
} from '../src/scene/surfaceMapsInWorker';

class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  terminated = false;
  jobs: unknown[] = [];
  /** Without an answer, the worker stays silent. */
  constructor(private readonly answer?: (job: unknown) => unknown) {}
  postMessage(job: unknown) {
    this.jobs.push(job);
    if (!this.answer) return;
    queueMicrotask(() => {
      this.onmessage?.({ data: WORKER_STARTED });
      this.onmessage?.({ data: this.answer!(job) });
    });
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

/** Three sets of maps that count what is generated on the main thread. */
function mapSets() {
  const here: string[] = [];
  const set = (job: string) =>
    new MapSet<{ map: SurfaceMapData }>(
      () => {
        here.push(job);
        return { map: { size: 1, data: new Uint8Array(4) } };
      },
      { map: 1 },
    );
  return {
    here,
    sets: { surface: set('surface'), furniture: set('furniture'), exterior: set('exterior') },
  };
}

test('the three sets of maps are generated side by side, adopted, and the workers closed', async () => {
  const { workers, create } = pool((job) => ({ map: { size: 1, data: job } }));
  const { here, sets } = mapSets();
  const all = generateMapsInWorker(create, sets);
  const late = sets.furniture.source('map');
  assert.ok('pending' in late && late.size === 1, 'a texture knows its size before its pixels');
  await all;
  assert.equal((await late.pending).data as unknown, 'furniture');
  assert.equal(sets.exterior.get().map.data as unknown, 'exterior');
  assert.deepEqual(here, []);
  assert.equal(workers.length, 3);
  assert.ok(workers.every((worker) => worker.terminated));
});

test('a failing or missing worker leaves the generation to the main thread', async () => {
  const jobs = ['surface', 'furniture', 'exterior'];
  const { workers, create } = pool();
  const failing = mapSets();
  const failed = generateMapsInWorker(create, failing.sets);
  for (const worker of workers) worker.onerror?.();
  await failed;
  assert.ok(workers.every((worker) => worker.terminated));
  assert.deepEqual(failing.here, jobs);
  const missing = mapSets();
  await generateMapsInWorker(() => {
    throw new Error('no workers here');
  }, missing.sets);
  assert.deepEqual(missing.here, jobs);
});

test('a worker that never answers is given up after the timeout, a late answer ignored', async () => {
  const { workers, create } = pool();
  const { here, sets } = mapSets();
  await generateMapsInWorker(create, sets, 10);
  assert.ok(workers.every((worker) => worker.terminated));
  workers[0].onmessage?.({ data: {} });
  assert.equal(here.length, 3);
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

test('the start-up goes on once a worker has its jobs, fails or takes too long', async () => {
  const never = 60_000;
  for (const event of ['message', 'error']) {
    const worker = new EventTarget();
    const started = workerStarted(worker as Worker, never);
    worker.dispatchEvent(new Event(event));
    await started;
  }
  await workerStarted(new EventTarget() as Worker, 5);
});
