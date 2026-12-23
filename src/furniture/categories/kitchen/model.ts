import type { Point2 } from '../../../model/types';
import { localToWorld } from '../../localFrame';
import type {
  FurnitureItem,
  KitchenConfiguration,
  KitchenFront,
  KitchenIsland,
  KitchenSlot,
  KitchenSplashback,
} from '../../model';
import { fail, finite, FURNITURE_SURFACES, record } from '../../validation';
import {
  anyParamsCodec,
  anyParamsExtras,
  type CategoryModel,
  type ParamsCodec,
  type ParamsExtras,
  type ParamsReader,
  type SolidVolume,
} from '../categoryModel';
import {
  dressingBounds,
  dressingPlacements,
  fitToRuns,
  packRuns,
  unpackRuns,
  runFootprint,
  validateRunChain,
} from '../runs/model';

const EPS = 0.002;

export const KITCHEN_PLINTH = 0.1;
export const WORKTOP_THICKNESS = 0.04;
/** Depth kept free on each side of an island's units, under the edge of its worktop. */
export const ISLAND_SETBACK = 0.005;
export const ISLAND_PANEL = 0.025;
export const ISLAND_LEG = { side: 0.06, inset: 0.1, overhang: 0.2 } as const;
/** Oven and fridge columns take the full height of their run. */
export const isColumn = ({ kind }: KitchenSlot) => kind === 'oven' || kind === 'fridge';
export const MAX_FRONTS = 48;
export const MAX_DRAWERS = 6;

/** Height of the base fronts, from the plinth to the worktop. */
export const frontBand = (k: KitchenConfiguration) =>
  k.worktopHeight - (k.worktopThickness ?? WORKTOP_THICKNESS) - KITCHEN_PLINTH;

/** Start of a run lost in the corner of an inside turn, which belongs to the previous run. */
export const cornerDepth = (
  { runs, runDepth }: Pick<KitchenConfiguration, 'runs' | 'runDepth'>,
  run: number,
) => (runs[run - 1]?.turn === 'right' ? runDepth : 0);

/** Where an island's units stand along its run. */
export const islandUnits = (length: number, { overhang }: KitchenIsland) => ({
  from: overhang.start,
  to: length - overhang.end,
});

/** Where an island's legs stand along its run, under the overhangs deep enough to need them. */
export function islandLegs(length: number, { overhang, legs }: KitchenIsland): number[] {
  if (!legs) return [];
  const { inset, overhang: needed } = ISLAND_LEG;
  return [
    ...(overhang.start >= needed ? [inset] : []),
    ...(overhang.end >= needed ? [length - inset] : []),
  ];
}

/** Stretches of splashback along a run: at its height, and taller behind the hobs. */
export function splashbackSpans(
  k: KitchenConfiguration,
  run: number,
): { from: number; to: number; height: number }[] {
  const { splashback } = k;
  if (!splashback) return [];
  const height = splashback.heights[run] ?? 0;
  const onRun = k.slots.filter((slot) => slot.run === run).sort((a, b) => a.offset - b.offset);
  const spans: { from: number; to: number; height: number }[] = [];
  const base = (start: number, end: number) => {
    let cursor = start;
    const add = (to: number, h: number) => {
      if (to - cursor > EPS && h > 0) spans.push({ from: cursor, to, height: h });
      cursor = Math.max(cursor, to);
    };
    for (const { kind, offset, width } of onRun) {
      if (kind !== 'hob' || !splashback.hob || offset < start || offset + width > end) continue;
      const reach = splashback.hob.width / 2;
      add(Math.max(cursor, offset + width / 2 - reach), height);
      add(Math.min(end, offset + width / 2 + reach), splashback.hob.height);
    }
    add(end, height);
  };
  // The previous run's strip already fills the corner of an inside turn.
  const cornered = k.runs[run - 1]?.turn === 'right' && splashback.heights[run - 1] > 0;
  let start = cornered ? splashback.thickness : 0;
  for (const { offset, width } of onRun.filter(isColumn)) {
    base(start, offset);
    start = offset + width;
  }
  base(start, k.runs[run].length);
  return spans;
}

/** Heights of a module's fronts from the bottom; the top one takes what stated heights leave. */
export function frontHeights({ kind, drawers = 1, heights }: KitchenFront, band: number) {
  if (kind === 'door') return [band];
  if (heights) {
    const rest = band - heights.reduce((sum, height) => sum + height, 0);
    return heights.map((height, i) => (i === heights.length - 1 ? height + rest : height));
  }
  // Deep drawers under a shallower top one.
  const share = (i: number): number => (i === drawers - 1 && drawers > 1 ? 1 : 1.6);
  const total = Array.from({ length: drawers }, (_, i) => share(i)).reduce((a, b) => a + b);
  return Array.from({ length: drawers }, (_, i) => (band * share(i)) / total);
}

const SLOT_KINDS: KitchenSlot['kind'][] = ['sink', 'hob', 'oven', 'fridge'];

const kitchenCodec: ParamsCodec<KitchenConfiguration> = {
  pack(writer, k) {
    packRuns(writer, k.runDepth, k.runs);
    writer.mm(k.worktopHeight);
    writer.color(k.worktopColor);
    writer.b(k.wallUnits !== undefined);
    if (k.wallUnits) {
      writer.mm(k.wallUnits.bottom);
      writer.mm(k.wallUnits.height);
      writer.mm(k.wallUnits.depth);
    }
    writer.u(k.slots.length);
    for (const slot of k.slots) {
      writer.u(slot.run);
      writer.mm(slot.offset);
      writer.mm(slot.width);
      writer.oneOf(SLOT_KINDS, slot.kind);
      // Absent, without, with.
      writer.u(slot.microwave === undefined ? 0 : slot.microwave ? 2 : 1);
    }
    writer.optOneOf(FURNITURE_SURFACES, k.worktopSurface);
  },
  unpack(reader) {
    const kitchen: KitchenConfiguration = {
      ...unpackRuns(reader),
      worktopHeight: reader.mm(),
      worktopColor: reader.color(),
      slots: [],
    };
    if (reader.b())
      kitchen.wallUnits = { bottom: reader.mm(), height: reader.mm(), depth: reader.mm() };
    kitchen.slots = Array.from({ length: reader.count(48) }, () => {
      const slot: KitchenSlot = {
        run: reader.u(),
        offset: reader.mm(),
        width: reader.mm(),
        kind: reader.oneOf(SLOT_KINDS),
      };
      const microwave = reader.u();
      if (microwave > 2) reader.fail('Option micro-ondes invalide.');
      if (microwave > 0) slot.microwave = microwave === 2;
      return slot;
    });
    kitchen.worktopSurface = reader.optOneOf(FURNITURE_SURFACES);
    if (kitchen.worktopSurface === undefined) delete kitchen.worktopSurface;
    return kitchen;
  },
};

const FRONT_KINDS = ['door', 'drawers'] as const;
const PANEL_FINISHES = ['front', 'worktop'] as const;
/** Bits announcing each optional part of the extras. Append only. */
const EXTRA = { thickness: 1, splashback: 2, fronts: 4, island: 8, lowerDoors: 16 } as const;

const kitchenExtras: ParamsExtras<KitchenConfiguration> = {
  used: (k) => k !== undefined && extraBits(k) > 0,
  pack(writer, k) {
    writer.u(extraBits(k));
    if (k.worktopThickness !== undefined) writer.mm(k.worktopThickness);
    if (k.splashback) {
      const { heights, hob, thickness, color, surface } = k.splashback;
      for (const height of heights) writer.mm(height);
      writer.b(hob !== undefined);
      if (hob) {
        writer.mm(hob.height);
        writer.mm(hob.width);
      }
      writer.mm(thickness);
      writer.color(color);
      writer.optOneOf(FURNITURE_SURFACES, surface);
    }
    if (k.fronts) {
      writer.u(k.fronts.length);
      for (const front of k.fronts) {
        writer.u(front.run);
        writer.mm(front.offset);
        writer.mm(front.width);
        writer.oneOf(FRONT_KINDS, front.kind);
        writer.u(front.drawers ?? 0);
        writer.u(front.heights?.length ?? 0);
        for (const height of front.heights ?? []) writer.mm(height);
        writer.b(front.back === true);
      }
    }
    if (k.island) {
      writer.mm(k.island.overhang.start);
      writer.mm(k.island.overhang.end);
      writer.optOneOf(PANEL_FINISHES, k.island.panels.start);
      writer.optOneOf(PANEL_FINISHES, k.island.panels.end);
      writer.b(k.island.legs);
    }
    // 0 when absent: a stated door is taller.
    if (hasLowerDoor(k)) for (const slot of k.slots) writer.mm(slot.lowerDoor ?? 0);
  },
  unpack(reader, read) {
    const bits = reader.u();
    const k = { ...read! };
    if (bits & EXTRA.thickness) k.worktopThickness = reader.mm();
    if (bits & EXTRA.splashback) k.splashback = readSplashback(reader, k.runs.length);
    if (bits & EXTRA.fronts)
      k.fronts = Array.from({ length: reader.count(MAX_FRONTS) }, () => readFront(reader));
    if (bits & EXTRA.island) {
      const overhang = { start: reader.mm(), end: reader.mm() };
      const [start, end] = [reader.optOneOf(PANEL_FINISHES), reader.optOneOf(PANEL_FINISHES)];
      const panels = { ...(start ? { start } : {}), ...(end ? { end } : {}) };
      k.island = { overhang, panels, legs: reader.b() };
    }
    if (bits & EXTRA.lowerDoors)
      k.slots = k.slots.map((slot) => {
        const lowerDoor = reader.mm();
        return lowerDoor ? { ...slot, lowerDoor } : slot;
      });
    return k;
  },
};

const hasLowerDoor = (k: KitchenConfiguration) =>
  k.slots.some(({ lowerDoor }) => lowerDoor !== undefined);
const extraBits = (k: KitchenConfiguration) =>
  (k.worktopThickness === undefined ? 0 : EXTRA.thickness) |
  (k.splashback ? EXTRA.splashback : 0) |
  (k.fronts ? EXTRA.fronts : 0) |
  (k.island ? EXTRA.island : 0) |
  (hasLowerDoor(k) ? EXTRA.lowerDoors : 0);

function readSplashback(reader: ParamsReader, runs: number): KitchenSplashback {
  const heights = Array.from({ length: runs }, () => reader.mm());
  const hob = reader.b() ? { height: reader.mm(), width: reader.mm() } : undefined;
  const [thickness, color] = [reader.mm(), reader.color()];
  const surface = reader.optOneOf(FURNITURE_SURFACES);
  return { heights, ...(hob ? { hob } : {}), thickness, color, ...(surface ? { surface } : {}) };
}

function readFront(reader: ParamsReader): KitchenFront {
  const front: KitchenFront = {
    run: reader.u(),
    offset: reader.mm(),
    width: reader.mm(),
    kind: reader.oneOf(FRONT_KINDS),
  };
  const drawers = reader.u();
  if (drawers) front.drawers = drawers;
  const heights = Array.from({ length: reader.count(MAX_DRAWERS) }, () => reader.mm());
  if (heights.length) front.heights = heights;
  if (reader.b()) front.back = true;
  return front;
}

const HEX = /^#[\da-f]{6}$/i;
const within = (value: unknown, min: number, max: number) =>
  finite(value) && value >= min - 1e-6 && value <= max + 1e-6;

/** Worktop thickness, splashback, island and fronts, all optional. */
function validateExtras(item: FurnitureItem, k: KitchenConfiguration) {
  if (k.worktopThickness !== undefined && !within(k.worktopThickness, 0.01, 0.15))
    fail('L’épaisseur du plan de travail doit être comprise entre 1 et 15 cm.');
  if (frontBand(k) < 0.05) fail('Le plan de travail est trop épais pour sa hauteur.');
  for (const { kind, lowerDoor } of k.slots)
    if (
      lowerDoor !== undefined &&
      (kind !== 'fridge' || !within(lowerDoor, 0.1, item.height - KITCHEN_PLINTH - 0.1))
    )
      fail('La porte basse du réfrigérateur doit tenir dans sa colonne.');
  const { splashback: s, island, fronts } = k;
  if (s !== undefined) {
    // A share link rounds each length to the millimetre.
    const room = item.height - k.worktopHeight + EPS;
    if (
      !record(s) ||
      !Array.isArray(s.heights) ||
      s.heights.length !== k.runs.length ||
      !s.heights.every((height) => within(height, 0, room)) ||
      (s.hob !== undefined &&
        (!record(s.hob) || !within(s.hob.height, 0.01, room) || !within(s.hob.width, 0.1, 5))) ||
      !within(s.thickness, 0.005, 0.1) ||
      typeof s.color !== 'string' ||
      !HEX.test(s.color) ||
      (s.surface !== undefined && !FURNITURE_SURFACES.includes(s.surface))
    )
      fail('Vérifiez la crédence : elle doit rester sous la hauteur hors tout de la cuisine.');
  }
  if (island !== undefined) {
    if (k.runs.length !== 1 || k.wallUnits || s)
      fail('Un îlot est un seul tronçon droit, sans meubles hauts ni crédence.');
    if (k.slots.some(isColumn)) fail('Un îlot ne porte pas de colonne.');
    const finish = (value: unknown) =>
      value === undefined || (PANEL_FINISHES as readonly unknown[]).includes(value);
    if (
      !record(island) ||
      !record(island.overhang) ||
      !within(island.overhang.start, 0, 3) ||
      !within(island.overhang.end, 0, 3) ||
      !record(island.panels) ||
      !finish(island.panels.start) ||
      !finish(island.panels.end) ||
      typeof island.legs !== 'boolean'
    )
      fail('Vérifiez les débords, les joues et les pieds de l’îlot.');
    const { from, to } = islandUnits(k.runs[0].length, island);
    if (to - from < 0.3 - EPS) fail('Les débords laissent moins de 30 cm de meubles à l’îlot.');
    if (k.slots.some((slot) => slot.offset < from - EPS || slot.offset + slot.width > to + EPS))
      fail('Les équipements d’un îlot doivent rester au-dessus de ses meubles.');
  }
  if (fronts === undefined) return;
  if (!Array.isArray(fronts) || !fronts.length || fronts.length > MAX_FRONTS)
    fail(`Une cuisine compte de 1 à ${MAX_FRONTS} modules de façade.`);
  for (const front of fronts) {
    const run = record(front) ? k.runs[front.run] : undefined;
    if (
      !run ||
      !within(front.width, 0.1, 5) ||
      !within(front.offset, 0, run.length - front.width + EPS) ||
      front.offset < cornerDepth(k, front.run) - EPS ||
      !(FRONT_KINDS as readonly string[]).includes(front.kind) ||
      (front.back !== undefined && (front.back !== true || !island))
    )
      fail('Un module de façade doit rester dans son tronçon de cuisine, hors de l’angle.');
    if (island) {
      const { from, to } = islandUnits(run!.length, island);
      if (front.offset < from - EPS || front.offset + front.width > to + EPS)
        fail('Un module de façade ne tient pas sous un débord de l’îlot.');
    }
    const stacked = front.kind === 'drawers';
    const count = front.drawers;
    if (
      stacked
        ? !Number.isInteger(count) || count! < 1 || count! > MAX_DRAWERS
        : count !== undefined || front.heights !== undefined
    )
      fail(`Un module à tiroirs en compte de 1 à ${MAX_DRAWERS}.`);
    const { heights } = front;
    if (
      heights !== undefined &&
      (!Array.isArray(heights) ||
        heights.length !== count ||
        !heights.every((height) => within(height, 0.05, 2)) ||
        // A share link rounds each height to the millimetre.
        heights.reduce((sum, height) => sum + height, 0) > frontBand(k) + 0.004)
    )
      fail('Donnez une hauteur par tiroir, sans dépasser la hauteur des façades.');
  }
  const taken = (front: KitchenFront) => [
    ...fronts.filter((other) => other !== front && other.back === front.back),
    ...k.slots.filter(isColumn),
  ];
  for (const front of fronts)
    if (
      taken(front).some(
        (other) =>
          other.run === front.run &&
          front.offset < other.offset + other.width - EPS &&
          other.offset < front.offset + front.width - EPS,
      )
    )
      fail('Deux modules de façade se chevauchent, ou l’un d’eux recouvre une colonne.');
}

export const kitchenModel: CategoryModel = {
  codec: anyParamsCodec(kitchenCodec),
  extras: anyParamsExtras(kitchenExtras),
  presets: {
    kitchen: { name: 'Cuisine', label: 'Cuisine', width: 3.2, depth: 0.6, height: 2.2 },
  },
  validate(item) {
    if (item.kind !== 'kitchen') return;
    if (item.params === undefined) fail('Décrivez les tronçons de la cuisine.');
    validateRunChain(item, item.params);
    const k = item.params;
    if (
      !record(k) ||
      !finite(k.worktopHeight) ||
      k.worktopHeight < 0.3 ||
      k.worktopHeight > item.height ||
      typeof k.worktopColor !== 'string' ||
      !HEX.test(k.worktopColor) ||
      !Array.isArray(k.slots) ||
      k.slots.length > 48
    )
      fail('Vérifiez le plan de travail et les équipements de la cuisine.');
    if (k.worktopSurface !== undefined && !FURNITURE_SURFACES.includes(k.worktopSurface))
      fail('Matière du plan de travail inconnue.');
    if (
      k.wallUnits !== undefined &&
      (!record(k.wallUnits) ||
        !finite(k.wallUnits.bottom) ||
        !finite(k.wallUnits.height) ||
        !finite(k.wallUnits.depth) ||
        k.wallUnits.bottom < k.worktopHeight ||
        k.wallUnits.height < 0.1 ||
        k.wallUnits.bottom + k.wallUnits.height > item.height ||
        k.wallUnits.depth < 0.1 ||
        k.wallUnits.depth > k.runDepth)
    )
      fail('Vérifiez les dimensions des meubles hauts.');
    for (const slot of k.slots) {
      if (
        !record(slot) ||
        !Number.isInteger(slot.run) ||
        !k.runs[slot.run] ||
        !finite(slot.offset) ||
        slot.offset < 0 ||
        !finite(slot.width) ||
        slot.width < 0.2 ||
        slot.offset + slot.width > k.runs[slot.run].length + 0.000001 ||
        !['sink', 'hob', 'oven', 'fridge'].includes(slot.kind) ||
        (slot.microwave !== undefined &&
          (slot.kind !== 'oven' || typeof slot.microwave !== 'boolean'))
      )
        fail('Un équipement doit rester dans son tronçon de cuisine.');
    }
    for (let i = 0; i < k.slots.length; i++)
      for (let j = i + 1; j < k.slots.length; j++) {
        const a = k.slots[i],
          b = k.slots[j];
        if (a.run === b.run && a.offset < b.offset + b.width && b.offset < a.offset + a.width)
          fail('Deux équipements de cuisine se chevauchent.');
      }
    validateExtras(item, k);
  },
  complete(item, input) {
    if (item.kind !== 'kitchen') return;
    item.params = {
      runDepth: 0.6,
      runs: [{ length: item.width }],
      worktopHeight: 0.9,
      worktopColor: '#b58d62',
      slots: [],
      ...(input.params as Partial<KitchenConfiguration>),
    };
    fitToRuns(item, item.params);
  },
  footprintParts: (item) =>
    item.kind === 'kitchen' && item.params ? runFootprint(item, item.params) : undefined,
  // Low worktops and wall units apart from tall columns, so a window or hood above a counter fits.
  solidVolumes(item) {
    if (item.kind !== 'kitchen') return undefined;
    const k = item.params;
    const { centerX, centerZ } = dressingBounds(k.runDepth, k.runs);
    const volumes: SolidVolume[] = [];
    dressingPlacements(k.runDepth, k.runs).forEach((placement, index) => {
      const [sx, sz] = placement.start;
      const [dx, dz] = placement.direction;
      const [rx, rz] = [-dz, dx];
      const point = (along: number, inward: number): Point2 =>
        localToWorld(
          item,
          sx + dx * along + rx * inward - centerX,
          sz + dz * along + rz * inward - centerZ,
        );
      const rect = (offset: number, length: number, depth: number): Point2[] => [
        point(offset, 0),
        point(offset, depth),
        point(offset + length, depth),
        point(offset + length, 0),
      ];
      if (k.island) {
        const { from, to } = islandUnits(placement.length, k.island);
        const under = k.worktopHeight - (k.worktopThickness ?? WORKTOP_THICKNESS);
        const { side, inset } = ISLAND_LEG;
        volumes.push(
          { polygon: rect(0, placement.length, k.runDepth), bottom: under, top: k.worktopHeight },
          { polygon: rect(from, to - from, k.runDepth), bottom: 0, top: under },
        );
        for (const along of islandLegs(placement.length, k.island))
          for (const across of [inset, k.runDepth - inset])
            volumes.push({
              polygon: [
                point(along - side / 2, across - side / 2),
                point(along - side / 2, across + side / 2),
                point(along + side / 2, across + side / 2),
                point(along + side / 2, across - side / 2),
              ],
              bottom: 0,
              top: under,
            });
        return;
      }
      for (const { from, to, height } of splashbackSpans(k, index))
        volumes.push({
          polygon: rect(from, to - from, k.splashback!.thickness),
          bottom: k.worktopHeight,
          top: k.worktopHeight + height,
        });
      const columns = k.slots
        .filter((slot) => slot.run === index && isColumn(slot))
        .sort((a, b) => a.offset - b.offset);
      let cursor = 0;
      for (const column of [...columns, { offset: placement.length, width: 0 }]) {
        const length = column.offset - cursor;
        if (length > EPS) {
          volumes.push({
            polygon: rect(cursor, length, k.runDepth),
            bottom: 0,
            top: k.worktopHeight,
          });
          if (k.wallUnits)
            volumes.push({
              polygon: rect(cursor, length, k.wallUnits.depth),
              bottom: k.wallUnits.bottom,
              top: k.wallUnits.bottom + k.wallUnits.height,
            });
        }
        if (column.width > EPS) {
          volumes.push({
            polygon: rect(column.offset, column.width, k.runDepth),
            bottom: 0,
            top: item.height,
          });
        }
        cursor = column.offset + column.width;
      }
    });
    return volumes.length ? volumes : undefined;
  },
};
