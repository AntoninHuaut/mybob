import type { Point2 } from '../model/types';
import { televisionDimensions } from './television';
import { CATEGORY_FAMILIES, CATEGORY_MODELS, categoryPreset } from './categories/models';
import type { FurniturePreset } from './categories/categoryModel';
import { footprint } from './localFrame';
import { fail, finite, FURNITURE_SURFACES, record } from './validation';
export { televisionDimensions };
export { FurnitureValidationError, FURNITURE_SURFACES } from './validation';
export { footprint, localToWorld } from './localFrame';
export { SHOWER_PANEL_SIDES, SHOWER_SPAN_LIMITS } from './categories/shower/model';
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

/** Minimum piece dimension in metres: custom panels/fronts go down to 5 mm, typed pieces stay at 5 cm. */
export const minFurnitureDimension = (kind: FurnitureKind) =>
  categoryPreset(kind).minDimension?.size ?? 0.05;
/** Checkbox order in the shower form. */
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
    const owner = CATEGORY_MODELS[item.kind];
    for (const family of CATEGORY_FAMILIES) family.validate?.(item, family === owner);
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
  const preset = FURNITURE_PRESETS[kind] ?? FURNITURE_PRESETS.custom;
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
  CATEGORY_MODELS[kind]?.complete?.(item, input);
  return validateFurnitureList([item])[0];
}

/** Convex occupied pieces. The empty inside corner of an L is deliberately excluded. */
export function footprintParts(item: FurnitureItem): Point2[][] {
  return CATEGORY_MODELS[item.kind].footprintParts?.(item) ?? [footprint(item)];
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
