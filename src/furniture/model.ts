import type { Point2 } from '../model/types';
import { televisionDimensions } from './television';
export { televisionDimensions };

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
  | 'fireplace';
export interface SofaConfiguration {
  shape: 'corner' | 'chaise';
  /** Side viewed from the front: left is local negative X. */
  side: 'left' | 'right';
  seatDepth: number;
  returnWidth: number;
}
/** One straight run of a dressing, along a wall. */
export interface DressingRun {
  /** Extent along the run's axis, in metres; the shared corner square is included. */
  length: number;
  /** Quarter turn at the end of this run. Absent on the last run. */
  turn?: 'left' | 'right';
}
/** A dressing is a chain of runs of equal depth; width and depth follow the chain. */
export interface DressingConfiguration {
  /** Depth shared by every run, in metres. */
  runDepth: number;
  runs: DressingRun[];
}
export interface KitchenSlot {
  run: number;
  offset: number;
  width: number;
  kind: 'sink' | 'hob' | 'oven' | 'fridge';
  /** Oven column only: a microwave above the oven. */
  microwave?: boolean;
}
/** Material effect on a finish colour; absent is plain matte. */
export type FurnitureSurface = 'wood' | 'stone' | 'gloss';
export const FURNITURE_SURFACES: FurnitureSurface[] = ['wood', 'stone', 'gloss'];
export interface KitchenConfiguration extends DressingConfiguration {
  worktopHeight: number;
  worktopColor: string;
  worktopSurface?: FurnitureSurface;
  wallUnits?: { bottom: number; height: number; depth: number };
  slots: KitchenSlot[];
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
}
export const SHOWER_SPAN_LIMITS = { min: 0.05, max: 20 };

/** Minimum piece dimension in metres: custom panels/fronts go down to 5 mm, typed pieces stay at 5 cm. */
export const minFurnitureDimension = (kind: FurnitureKind) => (kind === 'custom' ? 0.005 : 0.05);
/** Checkbox order in the shower form. */
export const SHOWER_PANEL_SIDES: ShowerPanelSide[] = ['left', 'right', 'front', 'back'];
/** Form field name for one shower panel checkbox. */
export const showerPanelField = (side: ShowerPanelSide) =>
  `showerPanel${side.charAt(0).toUpperCase()}${side.slice(1)}`;
export const showerPanelLengthField = (side: ShowerPanelSide) => `${showerPanelField(side)}Length`;
export const showerPanelFromField = (side: ShowerPanelSide) => `${showerPanelField(side)}From`;
export interface FurnitureSection {
  id: string;
  name: string;
}

export interface FurnitureItem {
  id: string;
  name: string;
  kind: FurnitureKind;
  width: number;
  depth: number;
  height: number;
  /** Height of the object's base above the finished floor, in metres. */
  elevation?: number;
  sofa?: SofaConfiguration;
  dressing?: DressingConfiguration;
  kitchen?: KitchenConfiguration;
  /** Shower only: tray height in metres; 0 is a walk-in shower with no tray. */
  showerTray?: number;
  /** Shower only: sides closed by a glass panel. */
  showerPanels?: ShowerPanelSide[];
  /** Shower only: sides whose panel is shorter than the side. Absent means the whole side. */
  showerPanelSpans?: Partial<Record<ShowerPanelSide, ShowerPanelSpan>>;
  /** Display diagonal only; chassis dimensions remain editable approximations. */
  tvDiagonalInches?: number;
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

const DEFAULT_TELEVISION = televisionDimensions(55);
export const FURNITURE_PRESETS: Record<
  FurnitureKind,
  {
    name: string;
    width: number;
    depth: number;
    height: number;
    elevation?: number;
    tvDiagonalInches?: number;
  }
> = {
  sofa: { name: 'Canapé', width: 2.1, depth: 0.9, height: 0.85 },
  table: { name: 'Table', width: 1.6, depth: 0.9, height: 0.75 },
  chair: { name: 'Chaise', width: 0.45, depth: 0.5, height: 0.85 },
  stool: { name: 'Tabouret haut', width: 0.45, depth: 0.45, height: 1 },
  bed: { name: 'Lit', width: 1.6, depth: 2, height: 0.55 },
  wardrobe: { name: 'Armoire', width: 1.2, depth: 0.6, height: 2 },
  kitchen: { name: 'Cuisine', width: 3.2, depth: 0.6, height: 2.2 },
  dressing: { name: 'Dressing', width: 1.8, depth: 0.6, height: 2.2 },
  desk: { name: 'Bureau', width: 1.2, depth: 0.6, height: 0.75 },
  cabinet: { name: 'Commode', width: 0.9, depth: 0.45, height: 0.9 },
  custom: { name: 'Meuble sur mesure', width: 1, depth: 0.6, height: 0.8 },
  'tv-stand': { name: 'Meuble TV', width: 1.6, depth: 0.4, height: 0.55 },
  tv: {
    name: 'Téléviseur',
    width: DEFAULT_TELEVISION.width,
    depth: DEFAULT_TELEVISION.depth,
    height: DEFAULT_TELEVISION.height,
    elevation: 0.6,
    tvDiagonalInches: 55,
  },
  'coffee-table': { name: 'Table basse', width: 1.1, depth: 0.6, height: 0.4 },
  bookcase: { name: 'Bibliothèque', width: 0.8, depth: 0.3, height: 1.8 },
  ottoman: { name: 'Pouf', width: 0.65, depth: 0.65, height: 0.42 },
  'side-table': { name: 'Table d’appoint', width: 0.5, depth: 0.5, height: 0.5 },
  toilet: { name: 'WC', width: 0.38, depth: 0.65, height: 0.78 },
  shower: { name: 'Douche', width: 0.9, depth: 0.9, height: 2 },
  bathtub: { name: 'Baignoire', width: 1.7, depth: 0.75, height: 0.58 },
  vanity: { name: 'Meuble vasque', width: 0.8, depth: 0.5, height: 0.85 },
  'wood-stove': { name: 'Poêle à bois', width: 0.55, depth: 0.48, height: 0.92 },
  'pellet-stove': { name: 'Poêle à granulés', width: 0.52, depth: 0.55, height: 1.05 },
  fireplace: { name: 'Cheminée / insert', width: 1.05, depth: 0.55, height: 1.1 },
};

/** Menu order. Every kind must appear exactly once; the panel renders these groups. */
export const FURNITURE_CATEGORIES: { title: string; kinds: FurnitureKind[] }[] = [
  {
    title: 'Salon',
    kinds: ['sofa', 'coffee-table', 'side-table', 'ottoman', 'tv-stand', 'tv', 'bookcase'],
  },
  { title: 'Salle à manger', kinds: ['table', 'chair'] },
  { title: 'Chambre', kinds: ['bed', 'wardrobe', 'cabinet'] },
  { title: 'Cuisine', kinds: ['kitchen', 'stool'] },
  { title: 'Dressing', kinds: ['dressing'] },
  { title: 'Bureau', kinds: ['desk'] },
  { title: 'Salle de bain', kinds: ['toilet', 'shower', 'bathtub', 'vanity'] },
  { title: 'Chauffage', kinds: ['wood-stove', 'pellet-stove', 'fireplace'] },
  { title: 'Autre', kinds: ['custom'] },
];

export class FurnitureValidationError extends Error {}
const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
function fail(message: string): never {
  throw new FurnitureValidationError(message);
}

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
  if (!Array.isArray(input) || input.length > 200)
    fail('Un aménagement peut contenir au plus 200 meubles.');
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
        item.kind === 'custom'
          ? 'Les dimensions du meuble personnalisé doivent être comprises entre 0,5 cm et 20 m.'
          : 'Les dimensions du meuble doivent être comprises entre 5 cm et 20 m.',
      );
    if (item.tvDiagonalInches !== undefined) {
      if (
        item.kind !== 'tv' ||
        !finite(item.tvDiagonalInches) ||
        item.tvDiagonalInches < 5 ||
        item.tvDiagonalInches > 300
      )
        fail(
          'La diagonale est réservée aux téléviseurs et doit être comprise entre 5 et 300 pouces.',
        );
      const screen = televisionDimensions(item.tvDiagonalInches);
      if (
        screen.screenWidth > item.width + 0.000001 ||
        screen.screenHeight > item.height + 0.000001
      )
        fail(
          'L’écran indiqué ne tient pas dans les dimensions du téléviseur. Corrigez les mesures ou retirez la diagonale.',
        );
    }
    if (
      item.elevation !== undefined &&
      (!finite(item.elevation) || item.elevation < 0 || item.elevation > 20)
    )
      fail('La hauteur de pose doit être comprise entre 0 et 20 m.');
    if (item.surface !== undefined && !FURNITURE_SURFACES.includes(item.surface))
      fail('Matière de meuble inconnue.');
    if (item.sofa !== undefined) {
      const sofa = item.sofa;
      if (
        item.kind !== 'sofa' ||
        !record(sofa) ||
        !['corner', 'chaise'].includes(sofa.shape) ||
        !['left', 'right'].includes(sofa.side) ||
        !finite(sofa.seatDepth) ||
        sofa.seatDepth < 0.2 ||
        sofa.seatDepth > item.depth - 0.05 ||
        !finite(sofa.returnWidth) ||
        sofa.returnWidth < 0.2 ||
        sofa.returnWidth > item.width - 0.05
      )
        fail(
          'Vérifiez les mesures : la profondeur totale du côté allongé doit dépasser celle du corps du canapé, et la largeur du retour doit être inférieure à la largeur totale.',
        );
    }
    if (item.dressing !== undefined || item.kitchen !== undefined) {
      const dressing = item.dressing ?? item.kitchen!;
      if (!record(dressing)) fail('La configuration des tronçons est invalide.');
      const runs = dressing.runs;
      if (
        (item.dressing !== undefined ? item.kind !== 'dressing' : item.kind !== 'kitchen') ||
        !finite(dressing.runDepth) ||
        dressing.runDepth < 0.2 ||
        dressing.runDepth > 20 ||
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
      const bounds = dressingBounds(dressing.runDepth, runs);
      if (
        Math.abs(bounds.width - item.width) > 0.001 ||
        Math.abs(bounds.depth - item.depth) > 0.001
      )
        fail('Les dimensions hors tout ne correspondent pas aux tronçons.');
    }
    if (item.kind === 'kitchen' && item.kitchen === undefined)
      fail('Décrivez les tronçons de la cuisine.');
    if (item.kitchen !== undefined && item.dressing !== undefined)
      fail('Une cuisine ne décrit pas un dressing.');
    if (item.kitchen !== undefined) {
      const k = item.kitchen;
      if (
        item.kind !== 'kitchen' ||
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
    }
    if (item.showerTray !== undefined) {
      if (
        item.kind !== 'shower' ||
        !finite(item.showerTray) ||
        item.showerTray < 0 ||
        item.showerTray > 0.4 ||
        item.showerTray >= item.height
      )
        fail('La hauteur du bac doit rester sous la hauteur de la douche, entre 0 et 40 cm.');
    }
    if (item.showerPanels !== undefined) {
      if (
        item.kind !== 'shower' ||
        !Array.isArray(item.showerPanels) ||
        item.showerPanels.length > SHOWER_PANEL_SIDES.length ||
        !item.showerPanels.every((side) => SHOWER_PANEL_SIDES.includes(side)) ||
        new Set(item.showerPanels).size !== item.showerPanels.length
      )
        fail('Les parois de la douche sont invalides.');
    }
    if (item.showerPanelSpans !== undefined) {
      const spans = item.showerPanelSpans;
      if (
        item.kind !== 'shower' ||
        !record(spans) ||
        !Object.entries(spans).every(
          ([side, span]) =>
            SHOWER_PANEL_SIDES.includes(side as ShowerPanelSide) &&
            (item.showerPanels ?? ['left']).includes(side as ShowerPanelSide) &&
            record(span) &&
            finite(span.length) &&
            span.length >= SHOWER_SPAN_LIMITS.min &&
            span.length <= SHOWER_SPAN_LIMITS.max &&
            (span.from === undefined ||
              (span.from === 'right' && (side === 'front' || side === 'back'))),
        )
      )
        fail('La longueur d’une paroi de douche est invalide.');
    }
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

export type FurnitureInput = Omit<Partial<FurnitureItem>, 'sofa' | 'dressing' | 'kitchen'> & {
  sofa?: Partial<SofaConfiguration>;
  dressing?: Partial<DressingConfiguration>;
  kitchen?: Partial<KitchenConfiguration>;
};

export function createFurniture(input: FurnitureInput = {}): FurnitureItem {
  const supplied = Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined),
  ) as FurnitureInput;
  const kind = input.kind ?? (input.sofa ? 'sofa' : 'custom');
  const preset =
    input.sofa && kind === 'sofa'
      ? { ...FURNITURE_PRESETS.sofa, width: 2.8, depth: 1.8 }
      : (FURNITURE_PRESETS[kind] ?? FURNITURE_PRESETS.custom);
  const id =
    globalThis.crypto?.randomUUID?.() ??
    `meuble-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const item = {
    ...preset,
    id,
    kind,
    position: [0, 0],
    rotation: 0,
    locked: false,
    color: '#a5a18a',
    ...supplied,
  } as FurnitureItem;
  if (kind === 'tv') {
    if (input.tvDiagonalInches !== undefined) {
      const dimensions = televisionDimensions(input.tvDiagonalInches);
      if (input.width === undefined) item.width = dimensions.width;
      if (input.depth === undefined) item.depth = dimensions.depth;
      if (input.height === undefined) item.height = dimensions.height;
      if (
        dimensions.screenWidth > item.width + 0.000001 ||
        dimensions.screenHeight > item.height + 0.000001
      )
        delete item.tvDiagonalInches;
    } else if (input.width !== undefined || input.height !== undefined)
      delete item.tvDiagonalInches;
  }
  if (input.sofa)
    item.sofa = {
      shape: 'corner',
      side: 'left',
      seatDepth: Math.min(0.9, item.depth * 0.55),
      returnWidth: Math.min(0.9, item.width / 3),
      ...input.sofa,
    };
  if (kind === 'dressing') {
    item.dressing = {
      runDepth: Math.min(0.6, item.depth),
      runs: [{ length: item.width }],
      ...input.dressing,
    };
    const bounds = dressingBounds(item.dressing.runDepth, item.dressing.runs);
    item.width = bounds.width;
    item.depth = bounds.depth;
  }
  if (kind === 'kitchen') {
    item.kitchen = {
      runDepth: 0.6,
      runs: [{ length: item.width }],
      worktopHeight: 0.9,
      worktopColor: '#b58d62',
      slots: [],
      ...input.kitchen,
    };
    const bounds = dressingBounds(item.kitchen.runDepth, item.kitchen.runs);
    item.width = bounds.width;
    item.depth = bounds.depth;
  }
  if (kind === 'shower') {
    item.showerTray = input.showerTray ?? 0.06;
    item.showerPanels = input.showerPanels ?? ['left'];
    if (input.showerPanelSpans && Object.keys(input.showerPanelSpans).length)
      item.showerPanelSpans = input.showerPanelSpans;
  }
  return validateFurnitureList([item])[0];
}

export function localToWorld(item: FurnitureItem, x: number, z: number): Point2 {
  const c = Math.cos(item.rotation),
    s = Math.sin(item.rotation);
  return [item.position[0] + c * x + s * z, item.position[1] - s * x + c * z];
}

export function footprint(item: FurnitureItem): Point2[] {
  return [
    localToWorld(item, -item.width / 2, -item.depth / 2),
    localToWorld(item, item.width / 2, -item.depth / 2),
    localToWorld(item, item.width / 2, item.depth / 2),
    localToWorld(item, -item.width / 2, item.depth / 2),
  ];
}

function rectangle(
  item: FurnitureItem,
  left: number,
  back: number,
  right: number,
  front: number,
): Point2[] {
  return [
    localToWorld(item, left, back),
    localToWorld(item, right, back),
    localToWorld(item, right, front),
    localToWorld(item, left, front),
  ];
}

/** Two convex pieces: the full-width back run and the forward return. */
function cornerParts(
  item: FurnitureItem,
  runDepth: number,
  returnWidth: number,
  side: 'left' | 'right',
): Point2[][] {
  const runFront = -item.depth / 2 + runDepth;
  const left = side === 'left' ? -item.width / 2 : item.width / 2 - returnWidth;
  return [
    rectangle(item, -item.width / 2, -item.depth / 2, item.width / 2, runFront),
    rectangle(item, left, runFront, left + returnWidth, item.depth / 2),
  ];
}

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

/** Convex occupied pieces. The empty inside corner of an L is deliberately excluded. */
export function footprintParts(item: FurnitureItem): Point2[][] {
  if (item.kind === 'sofa' && item.sofa) {
    const { seatDepth, returnWidth, side } = item.sofa;
    return cornerParts(item, seatDepth, returnWidth, side);
  }
  if (item.dressing || item.kitchen) {
    const { runDepth, runs } = (item.dressing ?? item.kitchen)!;
    const { centerX, centerZ } = dressingBounds(runDepth, runs);
    return dressingStrips(runDepth, runs).map((strip) =>
      strip.map(([x, z]) => localToWorld(item, x - centerX, z - centerZ)),
    );
  }
  return [footprint(item)];
}

interface FurnitureSnapshot {
  items: FurnitureItem[];
  sections: FurnitureSection[];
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
  commit(items: FurnitureItem[], sections: FurnitureSection[] = this.current.sections) {
    const validSections = validateSectionList(sections);
    const next: FurnitureSnapshot = {
      items: validateFurnitureList(items, validSections),
      sections: validSections,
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
