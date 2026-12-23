import { adoptExteriorMaps, type ExteriorMaps } from './exteriorMaps';
import { finishMaps, type FinishMapCache, type FinishMaps, type PieceFinish } from './finishMaps';
import { adoptMaps, type FurnitureMaps, type SurfaceMaps } from './surfaceMaps';

/** What a worker is asked for: one of the three session-wide sets, or a floor or tile finish. */
export type MapJob = 'surface' | 'furniture' | 'exterior' | PieceFinish;

/**
 * Runs the jobs one after the other in one worker. A job without an answer resolves to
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
  const post = () => {
    clearTimeout(timer);
    if (next >= jobs.length) return stop();
    timer = setTimeout(stop, timeoutMs);
    worker!.postMessage(jobs[next]);
  };
  try {
    worker = createWorker();
    worker.onmessage = (event: MessageEvent<unknown>) => {
      if (next >= jobs.length) return;
      settle[next++](event.data);
      post();
    };
    worker.onerror = stop;
    post();
  } catch {
    stop();
  }
  return answers;
}

/**
 * Generates the session's procedural maps off the main thread while the page starts, then
 * adopts them as its cache (#321). Resolves either way: maps without an answer are generated
 * on first use.
 */
export async function generateMapsInWorker(
  createWorker: () => Worker,
  adopt: (maps: {
    surface?: SurfaceMaps;
    furniture?: FurnitureMaps;
    exterior?: ExteriorMaps;
  }) => void = (maps) => {
    adoptMaps(maps);
    adoptExteriorMaps(maps.exterior);
  },
  timeoutMs = 2000,
): Promise<void> {
  const [surface, furniture, exterior] = await Promise.all([
    ...runLane(createWorker, ['surface'], timeoutMs),
    ...runLane(createWorker, ['furniture'], timeoutMs),
    ...runLane(createWorker, ['exterior'], timeoutMs),
  ]);
  adopt({
    surface: surface as SurfaceMaps | undefined,
    furniture: furniture as FurnitureMaps | undefined,
    exterior: exterior as ExteriorMaps | undefined,
  });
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
