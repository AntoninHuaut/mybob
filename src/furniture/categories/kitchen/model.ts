import type { Point2 } from '../../../model/types';
import { localToWorld } from '../../localFrame';
import type { KitchenConfiguration, KitchenSlot } from '../../model';
import { fail, finite, FURNITURE_SURFACES, record } from '../../validation';
import {
  anyParamsCodec,
  type CategoryModel,
  type ParamsCodec,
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

export const kitchenModel: CategoryModel = {
  codec: anyParamsCodec(kitchenCodec),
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
      !/^#[\da-f]{6}$/i.test(k.worktopColor) ||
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
      const columns = k.slots
        .filter((slot) => slot.run === index && (slot.kind === 'oven' || slot.kind === 'fridge'))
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
