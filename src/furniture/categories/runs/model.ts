import type { Point2 } from '../../../model/types';
import type {
  DressingBay,
  DressingConfiguration,
  DressingRun,
  FurnitureItem,
  RunChain,
} from '../../model';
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

/** Start of a run lost in the corner of an inside turn, which belongs to the previous run. */
export const cornerDepth = ({ runs, runDepth }: RunChain, run: number) =>
  runs[run - 1]?.turn === 'right' ? runDepth : 0;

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
export function validateRunChain(item: FurnitureItem, chain: RunChain) {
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
export const runChainOf = (item: FurnitureItem): RunChain | undefined =>
  item.kind === 'dressing' || item.kind === 'kitchen' ? item.params : undefined;

/** Overall width and depth follow the chain. */
export function fitToRuns(item: FurnitureItem, chain: RunChain) {
  const bounds = dressingBounds(chain.runDepth, chain.runs);
  item.width = bounds.width;
  item.depth = bounds.depth;
}

/** One strip per run; the empty inside corner of an L is deliberately excluded. */
export function runFootprint(item: FurnitureItem, chain: RunChain): Point2[][] {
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

/** The shelf and the rail of a run without frames, as shares of the height. */
export const PLAIN_FRAME = { shelf: 0.55, rail: 0.88 };

/** Share links round each length to the millimetre on its own: a sum may then pass by two. */
const BAY_SLACK = 0.002;
export const MAX_BAYS = 24;
const MAX_FITTINGS = 24;

const baysCodec = optionalCodec<DressingBay[]>({
  pack(writer, bays) {
    const heights = (values: number[]) => {
      writer.u(values.length);
      for (const value of values) writer.mm(value);
    };
    writer.u(bays.length);
    for (const bay of bays) {
      writer.u(bay.run);
      writer.mm(bay.offset);
      writer.mm(bay.width);
      writer.b(bay.open === true);
      // 0 when absent: a stated depth is at least 5 cm.
      writer.mm(bay.shelfDepth ?? 0);
      heights(bay.shelves);
      heights(bay.rails);
      heights(bay.drawers.flatMap(({ bottom, height }) => [bottom, height]));
    }
  },
  unpack(reader) {
    const heights = (max: number) => Array.from({ length: reader.count(max) }, () => reader.mm());
    return Array.from({ length: reader.count(MAX_BAYS) }, () => {
      const bay: DressingBay = {
        run: reader.u(),
        offset: reader.mm(),
        width: reader.mm(),
        shelves: [],
        rails: [],
        drawers: [],
      };
      if (reader.b()) bay.open = true;
      const shelfDepth = reader.mm();
      if (shelfDepth > 0) bay.shelfDepth = shelfDepth;
      bay.shelves = heights(MAX_FITTINGS);
      bay.rails = heights(MAX_FITTINGS);
      const drawers = heights(2 * MAX_FITTINGS);
      for (let i = 0; i + 1 < drawers.length; i += 2)
        bay.drawers.push({ bottom: drawers[i], height: drawers[i + 1] });
      return bay;
    });
  },
});

const dressingCodec = optionalCodec<DressingConfiguration>({
  pack(writer, dressing) {
    packRuns(writer, dressing.runDepth, dressing.runs);
    baysCodec.pack(writer, dressing.bays);
  },
  unpack(reader) {
    const dressing: DressingConfiguration = unpackRuns(reader);
    const bays = baysCodec.unpack(reader);
    if (bays) dressing.bays = bays;
    return dressing;
  },
});

/** Every bay stays in its run, clear of the others, every fitting under the top of the piece. */
export function baysFit(item: FurnitureItem, { bays, runs, runDepth }: DressingConfiguration) {
  const heights = (values: unknown): values is number[] =>
    Array.isArray(values) &&
    values.length <= MAX_FITTINGS &&
    values.every((value) => finite(value) && value > 0 && value <= item.height + BAY_SLACK);
  return (
    Array.isArray(bays) &&
    bays.length > 0 &&
    bays.length <= MAX_BAYS &&
    bays.every(
      (bay) =>
        record(bay) &&
        Number.isInteger(bay.run) &&
        runs[bay.run] !== undefined &&
        finite(bay.offset) &&
        bay.offset >= 0 &&
        finite(bay.width) &&
        bay.width >= 0.2 &&
        bay.offset + bay.width <= runs[bay.run].length + BAY_SLACK &&
        !bays.some(
          (other) =>
            other !== bay &&
            other.run === bay.run &&
            other.offset <= bay.offset &&
            bay.offset + BAY_SLACK < other.offset + other.width,
        ) &&
        (bay.open === undefined || bay.open === true) &&
        (bay.shelfDepth === undefined ||
          (finite(bay.shelfDepth) &&
            bay.shelfDepth >= 0.05 &&
            bay.shelfDepth <= runDepth + BAY_SLACK)) &&
        heights(bay.shelves) &&
        heights(bay.rails) &&
        Array.isArray(bay.drawers) &&
        bay.drawers.length <= MAX_FITTINGS &&
        bay.drawers.every(
          (drawer) =>
            record(drawer) &&
            finite(drawer.bottom) &&
            drawer.bottom >= 0 &&
            finite(drawer.height) &&
            drawer.height >= 0.02 &&
            drawer.bottom + drawer.height <= item.height + BAY_SLACK,
        ),
    )
  );
}

export const dressingModel: CategoryModel = {
  codec: anyParamsCodec(dressingCodec),
  presets: {
    dressing: { name: 'Dressing', label: 'Dressing', width: 1.8, depth: 0.6, height: 2.2 },
  },
  validate(item) {
    if (item.kind !== 'dressing' || item.params === undefined) return;
    validateRunChain(item, item.params);
    if (item.params.bays !== undefined && !baysFit(item, item.params))
      fail(
        'Vérifiez les caissons du dressing : chacun reste dans son tronçon sans en chevaucher un autre, avec ses étagères, tringles et tiroirs sous la hauteur totale.',
      );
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
