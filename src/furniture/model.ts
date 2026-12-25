import type { Point2, RoomFloorFinish } from '../model/types';
import { televisionDimensions } from './television';
import { CATEGORY_MODELS, categoryPreset } from './categories/models';
import type { FurniturePreset } from './categories/categoryModel';
import { footprint } from './localFrame';
import { hasLegacyFields } from './upgradeV1';
import { fail, finite, FURNITURE_SURFACES, record } from './validation';
export { televisionDimensions };
export { FurnitureValidationError, FURNITURE_SURFACES } from './validation';
export { footprint, localToWorld } from './localFrame';
export {
  DEFAULT_SHOWER_PANELS,
  DEFAULT_SHOWER_TRAY,
  SHOWER_PANEL_SIDES,
  SHOWER_SPAN_LIMITS,
} from './categories/shower/model';
export {
  dressingBounds,
  dressingPlacements,
  dressingStrips,
  type DressingPlacement,
} from './categories/runs/model';

export type FurnitureKind =
  | 'sofa'
  | 'table'
  | 'chair'
  | 'stool'
  | 'bed'
  | 'wardrobe'
  | 'dressing'
  | 'kitchen'
  | 'desk'
  | 'cabinet'
  | 'custom'
  | 'tv-stand'
  | 'tv'
  | 'coffee-table'
  | 'bookcase'
  | 'ottoman'
  | 'side-table'
  | 'toilet'
  | 'shower'
  | 'bathtub'
  | 'vanity'
  | 'wood-stove'
  | 'pellet-stove'
  | 'fireplace'
  | 'washing-machine'
  | 'dryer'
  | 'heat-pump'
  | 'heat-pump-outdoor'
  | 'water-softener'
  | 'electrical-panel'
  | 'wall-plate'
  | 'wall-light'
  | 'office-chair'
  | 'cube-shelf'
  | 'turntable'
  | 'hood'
  | 'fiat-500e'
  | 'ford-fiesta'
  | 'tree'
  | 'conifer'
  | 'shrub'
  | 'vegetable-bed'
  | 'garden-shed'
  | 'flower-bed';
export interface SofaConfiguration {
  shape: 'corner' | 'chaise';
  /** Side viewed from the front: left is local negative X. */
  side: 'left' | 'right';
  seatDepth: number;
  returnWidth: number;
  /** Absent: the plain block upholstery on wooden legs. */
  upholstery?: SofaUpholstery;
}
/** Seat cushions, back cushions with optional headrests and padded arms, on a recessed plinth. */
export interface SofaUpholstery {
  /** Seat cushions across the main body; a chaise or corner return carries its own. */
  seats: number;
  /** Heights above the floor, in metres: top of the seat cushions, of the back cushions, of the arms. */
  seatHeight: number;
  backHeight: number;
  armHeight: number;
  armWidth: number;
  /** One headrest per seat, rising from the back cushions to the full height. */
  headrests: boolean;
}
/** One straight run of a dressing, along a wall. */
export interface DressingRun {
  /** Extent along the run's axis, in metres; the shared corner square is included. */
  length: number;
  /** Quarter turn at the end of this run. Absent on the last run. */
  turn?: 'left' | 'right';
}
/** A chain of runs of equal depth; width and depth follow the chain. */
export interface RunChain {
  /** Depth shared by every run, in metres. */
  runDepth: number;
  runs: DressingRun[];
}
/** One frame of a dressing and its fittings; heights in metres above the piece's base. */
export interface DressingBay {
  run: number;
  /** From the start of the run, like a kitchen slot. */
  offset: number;
  width: number;
  /** Shelves on the back panel alone, without sides, top or plinth: a corner add-on. */
  open?: true;
  /** Depth of the shelves, when they stop short of the front. */
  shelfDepth?: number;
  /** Top face of each shelf. */
  shelves: number[];
  /** Axis of each clothes rail. */
  rails: number[];
  drawers: { bottom: number; height: number }[];
}
export interface DressingConfiguration extends RunChain {
  /** Absent: every run is one frame with a shelf and a rail. */
  bays?: DressingBay[];
}
export interface KitchenSlot {
  run: number;
  offset: number;
  width: number;
  kind: 'sink' | 'hob' | 'oven' | 'fridge';
  /** Oven column only: a microwave above the oven. */
  microwave?: boolean;
  /** Fridge column only: height of its lower door; absent follows the column's height. */
  lowerDoor?: number;
}
/** A chosen base front; where a run has none, fronts divide it by themselves. */
export interface KitchenFront {
  run: number;
  offset: number;
  width: number;
  kind: 'door' | 'drawers';
  /** Drawers or pull-outs stacked in the module. */
  drawers?: number;
  /** Exact height of each drawer front, from the bottom; absent, they share the height. */
  heights?: number[];
  /** On the back of an island. */
  back?: true;
}
/** A strip of the worktop's kind up the wall, one height per run (0: none). */
export interface KitchenSplashback {
  heights: number[];
  /** Taller panel behind the hob. */
  hob?: { height: number; width: number };
  thickness: number;
  color: string;
  surface?: FurnitureSurface;
}
/** A straight run standing free: fronts on both sides, its worktop reaching past the units. */
export interface KitchenIsland {
  /** Worktop past the units at the start and at the end of the run, for stools. */
  overhang: { start: number; end: number };
  /** Finish of the panel closing each end of the units; absent, no panel. */
  panels: { start?: 'front' | 'worktop'; end?: 'front' | 'worktop' };
  /** Legs under each overhang of 20 cm or more. */
  legs: boolean;
}
/** Material effect on a finish colour; absent is plain matte. */
export type FurnitureSurface = 'wood' | 'stone' | 'gloss' | 'mirror';
export interface KitchenConfiguration extends RunChain {
  worktopHeight: number;
  worktopColor: string;
  worktopSurface?: FurnitureSurface;
  wallUnits?: { bottom: number; height: number; depth: number };
  slots: KitchenSlot[];
  /** Absent: 4 cm. */
  worktopThickness?: number;
  splashback?: KitchenSplashback;
  fronts?: KitchenFront[];
  island?: KitchenIsland;
}
/** Shower only: a side of the volume that can carry a glass panel. */
export type ShowerPanelSide = 'left' | 'right' | 'front' | 'back';
/**
 * Shower only: a panel shorter than its side leaves the rest of that side open. The panel
 * starts at the back of the shower (side panels) or at the left (front and back panels);
 * `from: 'right'` starts a front/back panel at the right instead.
 */
export interface ShowerPanelSpan {
  length: number;
  from?: 'right';
  /** Width of a glass flap hinged at the panel's free end, open 90° into the shower in the visit. */
  swing?: number;
}
/** Shower only: tiles laid on the shower floor instead of a plain tray. */
export type ShowerFloorFinish = Omit<RoomFloorFinish, 'pattern'>;

/** Minimum piece dimension in metres: custom panels/fronts go down to 5 mm, typed pieces stay at 5 cm. */
export const minFurnitureDimension = (kind: FurnitureKind) =>
  categoryPreset(kind).minDimension?.size ?? 0.05;
/** Checkbox order in the shower form. */
/** Form field name for one shower panel checkbox. */
export const showerPanelField = (side: ShowerPanelSide) =>
  `showerPanel${side.charAt(0).toUpperCase()}${side.slice(1)}`;
export const showerPanelLengthField = (side: ShowerPanelSide) => `${showerPanelField(side)}Length`;
export const showerPanelFromField = (side: ShowerPanelSide) => `${showerPanelField(side)}From`;
export const showerPanelSwingField = (side: ShowerPanelSide) => `${showerPanelField(side)}Swing`;
export interface FurnitureSection {
  id: string;
  name: string;
}

/** Shower only: the fixed column above the piece. */
export interface ShowerColumn {
  /** Shape of the rain head. */
  headShape: 'round' | 'square';
  /** Rain-head size in metres. */
  headSize: number;
  /** Rain-head height above the floor, in metres. */
  height: number;
  /** A hand shower hangs under the column. */
  handShower: boolean;
  /** Side of the tray carrying the column. */
  side: 'back' | 'left' | 'right';
}

/** Shower parameters: the tray, the glass panels and the panels shorter than their side. */
export interface ShowerParams {
  /** Tray height in metres; 0 is a walk-in shower with no tray. */
  tray: number;
  /** Sides closed by a glass panel. */
  panels: ShowerPanelSide[];
  /** Sides whose panel is shorter than the side. Absent means the whole side. */
  panelSpans?: Partial<Record<ShowerPanelSide, ShowerPanelSpan>>;
  /** Absent: today's fixed column, drawn from the piece's own dimensions. */
  column?: ShowerColumn;
  /** Tiles on the shower floor; absent keeps the plain tray. */
  floorFinish?: ShowerFloorFinish;
}
/** Television parameters; chassis dimensions remain editable approximations. */
export interface TvParams {
  /** Display diagonal in inches. */
  diagonalInches: number;
}
/** Bed parameters: optional parametric skin; absent keeps the default generic bed. */
export interface BedParams {
  /** Whether a headboard rises at the back (-Z) of the bed. */
  headboard: boolean;
  /** Shape of the bed legs. */
  legShape: 'square' | 'round';
  /** Leg height in metres (0 sits directly on the floor). */
  legHeight: number;
  /** Leg colour as #rrggbb. */
  legColor: string;
  /** Box spring height in metres. */
  baseHeight: number;
  /** Mattress height in metres. */
  mattressHeight: number;
  /** Optional duvet and pillow colour as #rrggbb; absent renders a bare mattress. */
  beddingColor?: string;
}

/** One mechanism of a wall plate; `cable` is a cable outlet, `shutter` a roller shutter's control. */
export type WallPlatePost = 'socket' | 'rj45' | 'tv' | 'cable' | 'switch' | 'shutter';
export interface WallPlateParams {
  /** One to five, from left to right seen from the front. */
  posts: WallPlatePost[];
  /** What each post operates, in the order of `posts`; an id gone from the level is ignored. */
  targets?: string[][];
}

/** Desk parameters; absent is four legs and a drawer unit. */
export interface DeskParams {
  /** `lift` is the pair of telescopic columns of an electric desk. */
  base: 'legs' | 'lift';
  /** A drawer unit hangs under the right of the top. */
  drawers: boolean;
}
/** Grid of open compartments. */
export interface CubeShelfParams {
  columns: number;
  rows: number;
  filling: 'empty' | 'records';
}

/** The parameters a category carries, by kind; every other kind carries none. */
export interface FurnitureParamsByKind {
  /** Absent: a straight sofa. */
  sofa?: SofaConfiguration;
  dressing?: DressingConfiguration;
  kitchen: KitchenConfiguration;
  shower: ShowerParams;
  /** Absent: a television with no stated diagonal. */
  tv?: TvParams;
  /** Absent: the default generic bed. */
  bed?: BedParams;
  'wall-plate': WallPlateParams;
  /** Absent: four legs and a drawer unit. */
  desk?: DeskParams;
  'cube-shelf': CubeShelfParams;
}
export type ParametricKind = keyof FurnitureParamsByKind;
export type FurnitureParams = NonNullable<FurnitureParamsByKind[ParametricKind]>;

interface FurnitureBase {
  id: string;
  name: string;
  width: number;
  depth: number;
  height: number;
  /** Height of the object's base above the finished floor, in metres. */
  elevation?: number;
  position: Point2;
  /** Babylon Y rotation, in radians; front is local +Z. */
  rotation: number;
  locked: boolean;
  /** Linked objects share transformations, without changing individual dimensions. */
  groupId?: string;
  /** Optional UI organization section on the same level. */
  sectionId?: string;
  color: string;
  surface?: FurnitureSurface;
  clearances?: { front: number; back: number; left: number; right: number };
  opening?: { kind: 'hinged' | 'drawer'; reach: number };
}
type ParametricItem = {
  [K in ParametricKind]: { kind: K } & (undefined extends FurnitureParamsByKind[K]
    ? { params?: NonNullable<FurnitureParamsByKind[K]> }
    : { params: FurnitureParamsByKind[K] });
}[ParametricKind];
type PlainItem = { kind: Exclude<FurnitureKind, ParametricKind>; params?: undefined };
export type FurnitureItem = FurnitureBase & (ParametricItem | PlainItem);
/** An item narrowed to one kind, for a family that edits its own parameters. */
export type ItemOf<K extends FurnitureKind> = Extract<FurnitureItem, { kind: K }>;
/** The parameters of an item of kind `kind`, undefined for any other kind or when it has none. */
export const paramsFor = <K extends ParametricKind>(
  item: FurnitureItem,
  kind: K,
): FurnitureParamsByKind[K] | undefined =>
  item.kind === kind ? (item.params as FurnitureParamsByKind[K]) : undefined;
const PARAMETRIC: Record<ParametricKind, true> = {
  sofa: true,
  dressing: true,
  kitchen: true,
  shower: true,
  tv: true,
  bed: true,
  'wall-plate': true,
  desk: true,
  'cube-shelf': true,
};
/** The kinds that carry parameters; the record above makes the compiler flag a missing kind. */
export const PARAMETRIC_KINDS = Object.keys(PARAMETRIC) as ParametricKind[];

const deepEqual = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) =>
      deepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    )
  );
};

export const sameParams = (a: FurnitureItem, b: FurnitureItem) => deepEqual(a.params, b.params);

/** Same size, elevation and parameters; position and rotation are the caller's to compare. */
export const sameShape = (a: FurnitureItem, b: FurnitureItem) =>
  a.width === b.width &&
  a.depth === b.depth &&
  a.height === b.height &&
  (a.elevation ?? 0) === (b.elevation ?? 0) &&
  sameParams(a, b);

/** Changes when what the piece looks like changes: the render layer rebuilds on it. */
export const visualSignature = (item: FurnitureItem) =>
  JSON.stringify([
    item.kind,
    item.width,
    item.depth,
    item.height,
    item.color,
    item.surface,
    item.params,
  ]);

/** Default name and size of a new item, per category. */
export const FURNITURE_PRESETS = Object.fromEntries(
  (Object.keys(CATEGORY_MODELS) as FurnitureKind[]).map((kind) => {
    const {
      label: _label,
      minDimension: _minDimension,
      actions: _actions,
      ...preset
    } = categoryPreset(kind);
    return [kind, preset];
  }),
) as Record<FurnitureKind, Omit<FurniturePreset, 'label' | 'minDimension' | 'actions'>>;

/** Catalogue order. Every kind must appear exactly once. */
export const FURNITURE_CATEGORIES: { title: string; kinds: FurnitureKind[] }[] = [
  {
    title: 'Salon',
    kinds: [
      'sofa',
      'coffee-table',
      'side-table',
      'ottoman',
      'tv-stand',
      'tv',
      'bookcase',
      'cube-shelf',
      'turntable',
    ],
  },
  { title: 'Repas et cuisine', kinds: ['table', 'chair', 'stool', 'kitchen', 'hood'] },
  {
    title: 'Chambre et bureau',
    kinds: ['bed', 'wardrobe', 'cabinet', 'dressing', 'desk', 'office-chair'],
  },
  { title: 'Salle de bain', kinds: ['shower', 'bathtub', 'vanity', 'toilet'] },
  {
    title: 'Électricité et lumières',
    kinds: ['wall-plate', 'wall-light', 'electrical-panel'],
  },
  {
    title: 'Chauffage et équipements',
    kinds: [
      'wood-stove',
      'pellet-stove',
      'fireplace',
      'heat-pump',
      'heat-pump-outdoor',
      'water-softener',
      'washing-machine',
      'dryer',
    ],
  },
  {
    title: 'Jardin',
    kinds: ['tree', 'conifer', 'shrub', 'flower-bed', 'vegetable-bed', 'garden-shed'],
  },
  { title: 'Véhicules', kinds: ['fiat-500e', 'ford-fiesta'] },
  { title: 'Autre', kinds: ['custom'] },
];

/** Per level. */
export const MAX_FURNITURE = 400;
export const MAX_FURNITURE_SECTIONS = 30;

/** Validates ordered level sections: 0 to 30 items, unique IDs, unique trimmed 1-60 char names. */
export function validateSectionList(input: unknown): FurnitureSection[] {
  if (!Array.isArray(input) || input.length > MAX_FURNITURE_SECTIONS)
    fail('Un niveau peut contenir au plus 30 sections.');
  const ids = new Set<string>();
  const names = new Set<string>();
  const sections: FurnitureSection[] = [];
  for (const candidate of input) {
    if (!record(candidate)) fail('Chaque section doit être un objet.');
    const rawId = candidate.id;
    const rawName = candidate.name;
    if (typeof rawId !== 'string' || !rawId.trim() || rawId.length > 100 || ids.has(rawId))
      fail('Identifiant de section manquant ou dupliqué.');
    if (typeof rawName !== 'string' || !rawName.trim() || rawName.trim().length > 60)
      fail('Donnez à la section un nom de 1 à 60 caractères.');
    const trimmed = rawName.trim();
    const key = trimmed.toLocaleLowerCase();
    if (names.has(key)) fail('Une section porte déjà ce nom sur ce niveau.');
    ids.add(rawId);
    names.add(key);
    sections.push({ id: rawId, name: trimmed });
  }
  return sections;
}

/** Creates a validated section with a fresh ID against existing level sections. */
export function createFurnitureSection(
  name: string,
  existing: FurnitureSection[] = [],
): FurnitureSection {
  const id =
    globalThis.crypto?.randomUUID?.() ??
    `section-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const validated = validateSectionList([...existing, { id, name }]);
  return validated[validated.length - 1];
}

/** Removes a section and ungroups every item referencing it without deleting furniture. */
export function deleteFurnitureSection(
  items: FurnitureItem[],
  sections: FurnitureSection[],
  sectionId: string,
): { items: FurnitureItem[]; sections: FurnitureSection[] } {
  const nextSections = sections.filter((section) => section.id !== sectionId);
  const nextItems = items.map((item) => {
    if (item.sectionId !== sectionId) return item;
    const copy = { ...item };
    delete copy.sectionId;
    return copy;
  });
  return {
    items: validateFurnitureList(nextItems, nextSections),
    sections: validateSectionList(nextSections),
  };
}

/** This validates data and scale; architectural fit is checked separately. */
export function validateFurnitureList(
  input: unknown,
  sections?: FurnitureSection[],
): FurnitureItem[] {
  if (!Array.isArray(input) || input.length > MAX_FURNITURE)
    fail(`Un aménagement peut contenir au plus ${MAX_FURNITURE} meubles.`);
  const sectionIds = sections ? new Set(validateSectionList(sections).map((s) => s.id)) : undefined;
  const ids = new Set<string>();
  const items: FurnitureItem[] = [];
  for (const candidate of input) {
    if (!record(candidate)) fail('Chaque meuble doit être un objet.');
    const item = candidate as unknown as FurnitureItem;
    if (typeof item.id !== 'string' || !item.id || item.id.length > 160 || ids.has(item.id))
      fail('Identifiant de meuble manquant ou dupliqué.');
    ids.add(item.id);
    if (
      item.groupId !== undefined &&
      (typeof item.groupId !== 'string' || !item.groupId.trim() || item.groupId.length > 160)
    )
      fail('L’identifiant du groupe de meubles est invalide.');
    if (item.sectionId !== undefined) {
      if (
        typeof item.sectionId !== 'string' ||
        !item.sectionId.trim() ||
        item.sectionId.length > 100
      )
        fail('L’identifiant de section du meuble est invalide.');
      if (sectionIds && !sectionIds.has(item.sectionId))
        fail('Un meuble référence une section introuvable.');
    }
    if (
      typeof item.name !== 'string' ||
      !item.name.trim() ||
      item.name.length > 160 ||
      !(item.kind in FURNITURE_PRESETS) ||
      !Object.hasOwn(FURNITURE_PRESETS, item.kind)
    )
      fail('Nom ou type de meuble invalide.');
    const minSize = minFurnitureDimension(item.kind);
    if (![item.width, item.depth, item.height].every((v) => finite(v) && v >= minSize && v <= 20))
      fail(
        categoryPreset(item.kind).minDimension?.message ??
          'Les dimensions du meuble doivent être comprises entre 5 cm et 20 m.',
      );
    if (
      item.elevation !== undefined &&
      (!finite(item.elevation) || item.elevation < 0 || item.elevation > 20)
    )
      fail('La hauteur de pose doit être comprise entre 0 et 20 m.');
    if (item.surface !== undefined && !FURNITURE_SURFACES.includes(item.surface))
      fail('Matière de meuble inconnue.');
    if (hasLegacyFields(item as unknown as Record<string, unknown>))
      fail(
        'Ce meuble provient d’une ancienne version : ses paramètres doivent être dans « params ».',
      );
    if (
      item.params !== undefined &&
      (!(PARAMETRIC_KINDS as readonly FurnitureKind[]).includes(item.kind) || !record(item.params))
    )
      fail('Les paramètres du meuble ne conviennent pas à sa catégorie.');
    CATEGORY_MODELS[item.kind].validate?.(item);
    if (
      !Array.isArray(item.position) ||
      item.position.length !== 2 ||
      !item.position.every((v) => finite(v) && Math.abs(v) < 10000) ||
      !finite(item.rotation)
    )
      fail('Position ou rotation du meuble invalide.');
    if (
      typeof item.locked !== 'boolean' ||
      typeof item.color !== 'string' ||
      !/^#[0-9a-fA-F]{6}$/.test(item.color)
    )
      fail('Couleur ou verrouillage du meuble invalide.');
    if (
      item.clearances !== undefined &&
      (!record(item.clearances) ||
        !['front', 'back', 'left', 'right'].every(
          (key) =>
            finite(item.clearances![key as keyof typeof item.clearances]) &&
            item.clearances![key as keyof typeof item.clearances] >= 0 &&
            item.clearances![key as keyof typeof item.clearances] <= 5,
        ))
    )
      fail('Les espaces libres doivent être compris entre 0 et 5 m.');
    if (
      item.opening !== undefined &&
      (!record(item.opening) ||
        !['hinged', 'drawer'].includes(item.opening.kind) ||
        !finite(item.opening.reach) ||
        item.opening.reach < 0 ||
        item.opening.reach > 5)
    )
      fail('Le débattement du meuble est invalide.');
    items.push(item);
  }
  return structuredClone(items);
}

/** What a caller supplies to create a piece; `params` may be partial, `complete` fills the rest. */
export type FurnitureInput = Partial<FurnitureBase> & {
  kind?: FurnitureKind;
  params?: Partial<SofaConfiguration> &
    Partial<DressingConfiguration> &
    Partial<KitchenConfiguration> &
    Partial<ShowerParams> &
    Partial<TvParams> &
    Partial<BedParams> &
    Partial<WallPlateParams> &
    Partial<DeskParams> &
    Partial<CubeShelfParams>;
};

export function createFurniture(input: FurnitureInput = {}): FurnitureItem {
  const supplied = Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined),
  ) as FurnitureInput;
  const kind = input.kind ?? 'custom';
  const preset = FURNITURE_PRESETS[kind] ?? FURNITURE_PRESETS.custom;
  const id =
    globalThis.crypto?.randomUUID?.() ??
    `meuble-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const item = {
    color: '#a5a18a',
    ...preset,
    id,
    kind,
    position: [0, 0],
    rotation: 0,
    locked: false,
    ...supplied,
  } as FurnitureItem;
  CATEGORY_MODELS[kind]?.complete?.(item, input);
  return validateFurnitureList([item])[0];
}

/** Convex occupied pieces. The empty inside corner of an L is deliberately excluded. */
export function footprintParts(item: FurnitureItem): Point2[][] {
  return CATEGORY_MODELS[item.kind].footprintParts?.(item) ?? [footprint(item)];
}

/** Pieces a step moved to another level, as they landed there. */
export interface LevelTransfer {
  levelId: string;
  items: FurnitureItem[];
}
/** The other level's half of a move: its pieces arrive there, or leave it when undone. */
export type TransferSave = LevelTransfer & { undone: boolean };

interface FurnitureSnapshot {
  items: FurnitureItem[];
  sections: FurnitureSection[];
  /** Set when the step leading here moved pieces to another level. */
  transfer?: LevelTransfer;
}

export class FurnitureHistory {
  private current: FurnitureSnapshot;
  private past: FurnitureSnapshot[] = [];
  private future: FurnitureSnapshot[] = [];
  constructor(items: FurnitureItem[] = [], sections: FurnitureSection[] = []) {
    const validSections = validateSectionList(sections);
    this.current = {
      items: validateFurnitureList(items, validSections),
      sections: validSections,
    };
  }
  get items() {
    return structuredClone(this.current.items);
  }
  get sections() {
    return structuredClone(this.current.sections);
  }
  get canUndo() {
    return this.past.length > 0;
  }
  get canRedo() {
    return this.future.length > 0;
  }
  get undoTransfer() {
    return structuredClone(this.current.transfer);
  }
  get redoTransfer() {
    return structuredClone(this.future.at(-1)?.transfer);
  }
  commit(
    items: FurnitureItem[],
    sections: FurnitureSection[] = this.current.sections,
    transfer?: LevelTransfer,
  ) {
    const validSections = validateSectionList(sections);
    const next: FurnitureSnapshot = {
      items: validateFurnitureList(items, validSections),
      sections: validSections,
      ...(transfer ? { transfer: structuredClone(transfer) } : {}),
    };
    if (JSON.stringify(next) === JSON.stringify(this.current)) return;
    this.past.push(this.current);
    if (this.past.length > 30) this.past.shift();
    this.current = next;
    this.future = [];
  }
  undo() {
    const previous = this.past.pop();
    if (!previous) return false;
    this.future.push(this.current);
    this.current = previous;
    return true;
  }
  redo() {
    const next = this.future.pop();
    if (!next) return false;
    this.past.push(this.current);
    this.current = next;
    return true;
  }
  reset(items: FurnitureItem[] = [], sections: FurnitureSection[] = []) {
    const validSections = validateSectionList(sections);
    this.current = {
      items: validateFurnitureList(items, validSections),
      sections: validSections,
    };
    this.past = [];
    this.future = [];
  }
}
