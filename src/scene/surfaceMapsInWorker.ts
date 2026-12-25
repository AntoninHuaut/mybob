import { exteriorMaps } from './exteriorMaps';
import { finishMaps, type FinishMapCache, type FinishMaps, type PieceFinish } from './finishMaps';
import { furnitureMaps, surfaceMaps } from './surfaceMaps';

/** What a worker is asked for: one of the three session-wide sets, or a floor or tile finish. */
export type MapJob = 'surface' | 'furniture' | 'exterior' | PieceFinish;

/** Sent on receiving a job, before its answer. */
export const WORKER_STARTED = 'started';

/**
 * Resolves once the worker has its jobs. Its script loads and its messages reach it only while
 * the main thread is free: a scene built right after its creation would hold it back.
 */
export function workerStarted(worker: Worker, timeoutMs = 200): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    const started = () => {
      clearTimeout(timer);
      resolve();
    };
    worker.addEventListener('message', started, { once: true });
    worker.addEventListener('error', started, { once: true });
  });
}

/**
 * Runs the jobs one after the other in one worker, all posted at once: the main thread may be
 * too busy to post the next one. A job without an answer resolves to
 * undefined: no worker, an error, or a script that never loads (a stalled fetch).
 */
function runLane(
  createWorker: () => Worker,
  jobs: readonly MapJob[],
  timeoutMs: number,
): Promise<unknown>[] {
  const settle: ((maps?: unknown) => void)[] = [];
  const answers = jobs.map(() => new Promise<unknown>((resolve) => settle.push(resolve)));
  let worker: Worker | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let next = 0;
  const stop = () => {
    clearTimeout(timer);
    worker?.terminate();
    while (next < settle.length) settle[next++]();
  };
  const wait = () => {
    clearTimeout(timer);
    if (next >= jobs.length) return stop();
    timer = setTimeout(stop, timeoutMs);
  };
  try {
    worker = createWorker();
    worker.onmessage = (event: MessageEvent<unknown>) => {
      if (event.data === WORKER_STARTED || next >= jobs.length) return;
      settle[next++](event.data);
      wait();
    };
    worker.onerror = stop;
    for (const job of jobs) worker.postMessage(job);
    wait();
  } catch {
    stop();
  }
  return answers;
}

const sessionMaps = { surface: surfaceMaps, furniture: furnitureMaps, exterior: exteriorMaps };

/**
 * Generates the session's procedural maps off the main thread (#321): the scene is built
 * meanwhile and its textures are filled when the pixels arrive. Resolves once all are there.
 */
export async function generateMapsInWorker(
  createWorker: () => Worker,
  sets: Record<
    'surface' | 'furniture' | 'exterior',
    { expect(answer: Promise<undefined>): Promise<unknown> }
  > = sessionMaps,
  // Nothing waits for one set in particular, as for the finishes below.
  timeoutMs = 10_000,
): Promise<void> {
  await Promise.all(
    (['surface', 'furniture', 'exterior'] as const).map((job) =>
      sets[job].expect(runLane(createWorker, [job], timeoutMs)[0] as Promise<undefined>),
    ),
  );
}

/** Enough to finish within the first view's shader links, few enough to leave cores to them. */
const FINISH_LANES = 3;

/**
 * Generates a project's floor and tile maps in workers while its scene is built: their
 * textures are filled when the pixels arrive (`uploadFinish`). Resolves once all are there.
 */
export async function generateFinishesInWorkers(
  finishes: readonly PieceFinish[],
  createWorker: () => Worker,
  cache: FinishMapCache = finishMaps,
  // Nothing waits for one finish in particular, and a slow machine takes seconds for a floor.
  timeoutMs = 10_000,
): Promise<void> {
  const missing = finishes
    .filter((finish) => !cache.reserve(finish))
    // A floor costs ten tile maps: each gets its lane first.
    .sort((a, b) => Number(b.pattern === 'planks') - Number(a.pattern === 'planks'));
  const lanes: PieceFinish[][] = [];
  missing.forEach((finish, i) => (lanes[i % FINISH_LANES] ??= []).push(finish));
  await Promise.all(
    lanes.flatMap((lane) =>
      runLane(createWorker, lane, timeoutMs).map((answer, i) =>
        cache.expect(lane[i], answer as Promise<FinishMaps | undefined>),
      ),
    ),
  );
}
