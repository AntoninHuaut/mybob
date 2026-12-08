import type { Point2 } from '../../../model/types';
import type { DressingConfiguration, DressingRun, FurnitureItem } from '../../model';
import { localToWorld } from '../../localFrame';
import { fail, finite, record } from '../../validation';
import {
  anyParamsCodec,
  optionalCodec,
  type CategoryModel,
  type ParamsReader,
  type ParamsWriter,
} from '../categoryModel';

export interface DressingPlacement {
  /** Start of the run on the wall side, in the chain's own frame. */
  start: Point2;
  /** Unit direction along the run. */
  direction: Point2;
  length: number;
  depth: number;
}

/**
 * Walks the chain from the origin: the wall stays on the left of the direction,
 * so the run extends into the room and each turn is a quarter turn at its end.
 */
export function dressingPlacements(runDepth: number, runs: DressingRun[]): DressingPlacement[] {
  const placements: DressingPlacement[] = [];
  let x = 0,
    z = 0,
    dx = 1,
    dz = 0;
  for (const run of runs) {
    placements.push({ start: [x, z], direction: [dx, dz], length: run.length, depth: runDepth });
    x += dx * run.length;
    z += dz * run.length;
    if (run.turn === 'left') [dx, dz] = [dz, -dx];
    else if (run.turn === 'right') [dx, dz] = [-dz, dx];
  }
  return placements;
}

/** One convex rectangle per run, in the chain's own frame. Corners are shared. */
export function dressingStrips(runDepth: number, runs: DressingRun[]): Point2[][] {
  return dressingPlacements(runDepth, runs).map(({ start, direction, length, depth }) => {
    const [dx, dz] = direction;
    const rx = -dz,
      rz = dx;
    const end: Point2 = [start[0] + dx * length, start[1] + dz * length];
    return [
      start,
      [start[0] + rx * depth, start[1] + rz * depth],
      [end[0] + rx * depth, end[1] + rz * depth],
      end,
    ];
  });
}

/** Overall size of the chain, plus the offset that centres it on the item position. */
export function dressingBounds(runDepth: number, runs: DressingRun[]) {
  const points = dressingStrips(runDepth, runs).flat();
  if (!points.length) return { width: 0, depth: 0, centerX: 0, centerZ: 0 };
  const minX = Math.min(...points.map((point) => point[0]));
  const maxX = Math.max(...points.map((point) => point[0]));
  const minZ = Math.min(...points.map((point) => point[1]));
  const maxZ = Math.max(...points.map((point) => point[1]));
  return {
    width: maxX - minX,
    depth: maxZ - minZ,
    centerX: (minX + maxX) / 2,
    centerZ: (minZ + maxZ) / 2,
  };
}

/** Shared by dressing and kitchen: the run chain and its agreement with the overall size. */
export function validateRunChain(item: FurnitureItem, chain: DressingConfiguration) {
  if (!record(chain)) fail('La configuration des tronçons est invalide.');
  const runs = chain.runs;
  if (
    !finite(chain.runDepth) ||
    chain.runDepth < 0.2 ||
    chain.runDepth > 20 ||
    !Array.isArray(runs) ||
    runs.length < 1 ||
    runs.length > 12 ||
    !runs.every(
      (run, index) =>
        record(run) &&
        finite(run.length) &&
        run.length >= 0.2 &&
        run.length <= 20 &&
        (run.turn === undefined
          ? index === runs.length - 1
          : index < runs.length - 1 && (run.turn === 'left' || run.turn === 'right')),
    )
  )
    fail(
      'Décrivez un à douze tronçons de 20 cm à 20 m, avec un angle uniquement entre deux tronçons.',
    );
  const bounds = dressingBounds(chain.runDepth, runs);
  if (Math.abs(bounds.width - item.width) > 0.001 || Math.abs(bounds.depth - item.depth) > 0.001)
    fail('Les dimensions hors tout ne correspondent pas aux tronçons.');
}

/** The run chain of a dressing or a kitchen; other categories have none. */
export const runChainOf = (item: FurnitureItem): DressingConfiguration | undefined =>
  item.kind === 'dressing' || item.kind === 'kitchen' ? item.params : undefined;

/** Overall width and depth follow the chain. */
export function fitToRuns(item: FurnitureItem, chain: DressingConfiguration) {
  const bounds = dressingBounds(chain.runDepth, chain.runs);
  item.width = bounds.width;
  item.depth = bounds.depth;
}

/** One strip per run; the empty inside corner of an L is deliberately excluded. */
export function runFootprint(item: FurnitureItem, chain: DressingConfiguration): Point2[][] {
  const { runDepth, runs } = chain;
  const { centerX, centerZ } = dressingBounds(runDepth, runs);
  return dressingStrips(runDepth, runs).map((strip) =>
    strip.map(([x, z]) => localToWorld(item, x - centerX, z - centerZ)),
  );
}

/** Wire of a run chain: the depth, each turn (0 none, 1 left, 2 right), then each length. */
export function packRuns(writer: ParamsWriter, runDepth: number, runs: DressingRun[]) {
  writer.mm(runDepth);
  writer.u(runs.length);
  for (const run of runs) writer.u(run.turn === undefined ? 0 : run.turn === 'left' ? 1 : 2);
  for (const run of runs) writer.mm(run.length);
}
export function unpackRuns(reader: ParamsReader): { runDepth: number; runs: DressingRun[] } {
  const runDepth = reader.mm();
  const runs: DressingRun[] = Array.from({ length: reader.count(12) }, () => ({ length: 0 }));
  const turns = runs.map(() => reader.u());
  runs.forEach((run, index) => {
    run.length = reader.mm();
    // The last run has nothing to turn into.
    if ((turns[index] === 1 || turns[index] === 2) && index < runs.length - 1)
      run.turn = turns[index] === 1 ? 'left' : 'right';
  });
  return { runDepth, runs };
}
const dressingCodec = optionalCodec<DressingConfiguration>({
  pack: (writer, dressing) => packRuns(writer, dressing.runDepth, dressing.runs),
  unpack: unpackRuns,
});

export const dressingModel: CategoryModel = {
  codec: anyParamsCodec(dressingCodec),
  presets: {
    dressing: { name: 'Dressing', label: 'Dressing', width: 1.8, depth: 0.6, height: 2.2 },
  },
  validate(item) {
    if (item.kind === 'dressing' && item.params !== undefined) validateRunChain(item, item.params);
  },
  complete(item, input) {
    if (item.kind !== 'dressing') return;
    item.params = {
      runDepth: Math.min(0.6, item.depth),
      runs: [{ length: item.width }],
      ...(input.params as Partial<DressingConfiguration>),
    };
    fitToRuns(item, item.params);
  },
  footprintParts: (item) =>
    item.kind === 'dressing' && item.params ? runFootprint(item, item.params) : undefined,
};
