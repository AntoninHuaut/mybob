import {
  validateFurnitureList,
  validateSectionList,
  type FurnitureItem,
  type FurnitureSection,
  type TransferSave,
} from './model';
import { removeFurnitureItem } from './groups';
import { upgradeVariantBookV1 } from './upgradeV1';

export interface LayoutVariant {
  id: string;
  name: string;
  levels: Record<string, FurnitureItem[]>;
  sections?: Record<string, FurnitureSection[]>;
}
export interface VariantBook {
  version: 2;
  activeId: string;
  variants: LayoutVariant[];
}
/** What each variant held on levels removed from the plan, by variant then level. */
export type RemovedLevels = Record<
  string,
  Record<
    string,
    {
      items: FurnitureItem[];
      sections?: FurnitureSection[];
      /** Ids a remaining level had too: a hand-written file may repeat one. */
      repeated: string[];
    }
  >
>;
interface Entry {
  book: VariantBook;
  dirty: boolean;
}
export const variantsStorageKey = (projectId: string) =>
  `maison-atelier:variants:v2:${encodeURIComponent(projectId)}`;
/** Where books were stored before furnishing v2; read once, never written. */
export const legacyVariantsStorageKey = (projectId: string) =>
  `maison-atelier:variants:v1:${encodeURIComponent(projectId)}`;
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const identifier = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 100;
function variantName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 60)
    throw new Error('Donnez à la variante un nom de 1 à 60 caractères.');
  return value.trim();
}

/** A book as this browser stored it, without the levels its project no longer has. */
function withoutUnknownLevels(input: unknown, levelIds: string[]): unknown {
  if (!record(input) || !Array.isArray(input.variants)) return input;
  const known = (levels: unknown) =>
    record(levels)
      ? Object.fromEntries(Object.entries(levels).filter(([id]) => levelIds.includes(id)))
      : levels;
  return {
    ...input,
    variants: input.variants.map((variant: unknown) =>
      record(variant)
        ? {
            ...variant,
            levels: known(variant.levels),
            ...(variant.sections === undefined ? {} : { sections: known(variant.sections) }),
          }
        : variant,
    ),
  };
}

export function validateVariantBook(rawInput: unknown, levelIds: string[]): VariantBook {
  const input = upgradeVariantBookV1(rawInput);
  if (
    !record(input) ||
    input.version !== 2 ||
    !identifier(input.activeId) ||
    !Array.isArray(input.variants) ||
    !input.variants.length ||
    input.variants.length > 10
  )
    throw new Error('Les variantes d’aménagement sont invalides (1 à 10 variantes).');
  const ids = new Set<string>();
  const variants = input.variants.map((value): LayoutVariant => {
    if (!record(value) || !identifier(value.id) || ids.has(value.id) || !record(value.levels))
      throw new Error('Identifiant ou niveaux de variante invalides.');
    ids.add(value.id);
    if (Object.keys(value.levels).some((id) => !levelIds.includes(id)))
      throw new Error('Une variante contient un niveau absent du projet.');
    let rawSections: Record<string, unknown> | undefined;
    if (value.sections !== undefined) {
      if (!record(value.sections)) throw new Error('Sections de variante invalides.');
      if (Object.keys(value.sections).some((id) => !levelIds.includes(id)))
        throw new Error('Une variante contient des sections pour un niveau absent du projet.');
      rawSections = value.sections;
    }
    const sectionsEntries: [string, FurnitureSection[]][] = [];
    const levelsEntries: [string, FurnitureItem[]][] = levelIds.map((id) => {
      const levelSections =
        rawSections && Object.hasOwn(rawSections, id) ? validateSectionList(rawSections[id]) : [];
      if (levelSections.length) sectionsEntries.push([id, levelSections]);
      const levelItems = Object.hasOwn(value.levels as object, id)
        ? validateFurnitureList((value.levels as Record<string, unknown>)[id], levelSections)
        : [];
      return [id, levelItems];
    });
    return {
      id: value.id,
      name: variantName(value.name),
      levels: Object.fromEntries(levelsEntries),
      ...(sectionsEntries.length ? { sections: Object.fromEntries(sectionsEntries) } : {}),
    };
  });
  if (!ids.has(input.activeId)) throw new Error('La variante active est introuvable.');
  return { version: 2, activeId: input.activeId, variants };
}

export function emptyVariantBook(levelIds: string[]): VariantBook {
  return {
    version: 2,
    activeId: 'initial',
    variants: [
      {
        id: 'initial',
        name: 'Aménagement initial',
        levels: Object.fromEntries(levelIds.map((id) => [id, []])),
      },
    ],
  };
}

const itemIdsOutside = (variant: LayoutVariant, levelIds: string[]) =>
  new Set(
    Object.entries(variant.levels).flatMap(([id, items]) =>
      levelIds.includes(id) ? [] : items.map((item) => item.id),
    ),
  );

/** One atomic document per project. */
export const STALE_MESSAGE =
  'Ce projet a été modifié dans un autre onglet : rechargez la page avant de continuer, rien n’a été écrasé.';

/** The medium failed: the layout is kept in memory, the user is told. */
export class LayoutSaveWarning extends Error {}

export class VariantSession {
  private entries = new Map<string, Entry>();
  /** Text stored as this tab last read or wrote it, to detect another tab. */
  private raw = new Map<string, string | null>();
  private stale = new Set<string>();
  onStale?: (projectId: string) => void;
  isStale(projectId: string) {
    return this.stale.has(projectId);
  }
  markStale(projectId: string) {
    if (this.stale.has(projectId)) return;
    this.stale.add(projectId);
    this.onStale?.(projectId);
  }
  private sync(projectId: string) {
    try {
      this.raw.set(projectId, localStorage.getItem(variantsStorageKey(projectId)));
    } catch {
      this.raw.delete(projectId);
    }
  }
  private levels = new Map<string, string[]>();
  private defaults = new Map<string, VariantBook>();
  get unsavedProjectIds() {
    return [...this.entries].filter(([, entry]) => entry.dirty).map(([id]) => id);
  }
  get hasUnsaved() {
    return [...this.entries.values()].some((entry) => entry.dirty);
  }
  register(projectId: string, levelIds: string[], defaults?: VariantBook) {
    this.levels.set(projectId, [...levelIds]);
    if (defaults) this.defaults.set(projectId, structuredClone(defaults));
  }
  private ensure(projectId: string): Entry {
    const cached = this.entries.get(projectId);
    if (cached) return cached;
    const levelIds = this.levels.get(projectId);
    if (!levelIds) throw new Error('Projet de variantes non chargé.');
    const text = localStorage.getItem(variantsStorageKey(projectId));
    const stored = text ?? localStorage.getItem(legacyVariantsStorageKey(projectId));
    const bundled = this.defaults.get(projectId);
    const book: VariantBook = stored
      ? validateVariantBook(withoutUnknownLevels(JSON.parse(stored), levelIds), levelIds)
      : bundled
        ? validateVariantBook(structuredClone(bundled), levelIds)
        : emptyVariantBook(levelIds);
    const entry = { book, dirty: false };
    this.entries.set(projectId, entry);
    this.raw.set(projectId, text);
    return entry;
  }
  book(projectId: string): VariantBook {
    const levelIds = this.levels.get(projectId) ?? [];
    const cloned = structuredClone(this.ensure(projectId).book);
    cloned.variants = cloned.variants.map((variant) => {
      const levels = Object.fromEntries(
        levelIds.map((id) => [id, Object.hasOwn(variant.levels, id) ? variant.levels[id] : []]),
      );
      const sectionsEntries = levelIds
        .map((id): [string, FurnitureSection[]] | undefined =>
          variant.sections && Object.hasOwn(variant.sections, id) && variant.sections[id].length
            ? [id, variant.sections[id]]
            : undefined,
        )
        .filter((entry): entry is [string, FurnitureSection[]] => entry !== undefined);
      return {
        id: variant.id,
        name: variant.name,
        levels,
        ...(sectionsEntries.length ? { sections: Object.fromEntries(sectionsEntries) } : {}),
      };
    });
    return cloned;
  }
  active(projectId: string): LayoutVariant {
    const book = this.ensure(projectId).book;
    return structuredClone(book.variants.find((variant) => variant.id === book.activeId)!);
  }
  load(projectId: string, levelId: string): FurnitureItem[] {
    const active = this.active(projectId);
    return Object.hasOwn(active.levels, levelId) ? active.levels[levelId] : [];
  }
  loadSections(projectId: string, levelId: string): FurnitureSection[] {
    const active = this.active(projectId);
    return active.sections && Object.hasOwn(active.sections, levelId)
      ? active.sections[levelId]
      : [];
  }
  private persist(projectId: string) {
    const entry = this.ensure(projectId);
    entry.dirty = true;
    const key = variantsStorageKey(projectId);
    if (this.stale.has(projectId)) throw new LayoutSaveWarning(STALE_MESSAGE);
    if (this.raw.has(projectId) && localStorage.getItem(key) !== this.raw.get(projectId)) {
      this.markStale(projectId);
      throw new LayoutSaveWarning(STALE_MESSAGE);
    }
    try {
      const text = JSON.stringify(entry.book);
      localStorage.setItem(key, text);
      this.raw.set(projectId, text);
    } catch {
      throw new LayoutSaveWarning(
        'Variante conservée dans cette session mais non sauvegardée : exportez le projet avant de fermer.',
      );
    }
    entry.dirty = false;
  }
  /** Saves a level of the active variant and, for a move between levels, both of them at once. */
  save(
    projectId: string,
    levelId: string,
    items: FurnitureItem[],
    sections?: FurnitureSection[],
    transfer?: TransferSave,
  ) {
    const levelIds = this.levels.get(projectId);
    if (!levelIds?.includes(levelId)) throw new Error('Niveau de variante inconnu.');
    const book = this.ensure(projectId).book;
    const active = book.variants.find((variant) => variant.id === book.activeId)!;
    const currentSections =
      active.sections && Object.hasOwn(active.sections, levelId) ? active.sections[levelId] : [];
    const nextSections = sections !== undefined ? validateSectionList(sections) : currentSections;
    const nextItems = validateFurnitureList(items, nextSections);
    const other = transfer && this.transferred(active, levelIds, levelId, transfer);
    active.levels[levelId] = nextItems;
    if (other) active.levels[other.levelId] = other.items;
    if (nextSections.length) {
      active.sections ??= {};
      active.sections[levelId] = nextSections;
    } else if (active.sections) {
      delete active.sections[levelId];
      if (!Object.keys(active.sections).length) delete active.sections;
    }
    this.persist(projectId);
  }
  /** The other level of a move: the pieces join it, or leave the level they are on when undone. */
  private transferred(
    active: LayoutVariant,
    levelIds: string[],
    sourceId: string,
    { levelId, items, undone }: TransferSave,
  ): { levelId: string; items: FurnitureItem[] } | undefined {
    const moved = new Set(items.map((item) => item.id));
    const on = (id: string) => active.levels[id] ?? [];
    if (undone) {
      // They may have been moved on to a third level since.
      const at = [levelId, ...levelIds].find(
        (id) => id !== sourceId && on(id).some((item) => moved.has(item.id)),
      );
      return at === undefined
        ? undefined
        : { levelId: at, items: [...moved].reduce(removeFurnitureItem, on(at)) };
    }
    if (!levelIds.includes(levelId))
      throw new Error('Le niveau où ce meuble avait été déplacé n’existe plus.');
    const sections = active.sections?.[levelId] ?? [];
    const known = new Set(sections.map((section) => section.id));
    const arriving = items.map((item) => {
      if (item.sectionId === undefined || known.has(item.sectionId)) return item;
      const { sectionId: _, ...rest } = item;
      return rest as FurnitureItem;
    });
    return {
      levelId,
      items: validateFurnitureList(
        [...on(levelId).filter((item) => !moved.has(item.id)), ...arriving],
        sections,
      ),
    };
  }
  /** The layouts of `levelIds` in every variant, to give back if their removal is undone. */
  captureLevels(projectId: string, levelIds: string[]): RemovedLevels {
    return Object.fromEntries(
      this.ensure(projectId).book.variants.map((variant) => {
        const remaining = itemIdsOutside(variant, levelIds);
        return [
          variant.id,
          Object.fromEntries(
            levelIds.map((id) => {
              const items = structuredClone(variant.levels[id] ?? []);
              const repeated = items.map((item) => item.id).filter((item) => remaining.has(item));
              return [id, { items, sections: structuredClone(variant.sections?.[id]), repeated }];
            }),
          ),
        ];
      }),
    );
  }
  /** Takes the layouts of levels the plan no longer has out of every variant. */
  removeLevels(projectId: string, levelIds: string[]) {
    for (const variant of this.ensure(projectId).book.variants) {
      for (const id of levelIds) {
        delete variant.levels[id];
        delete variant.sections?.[id];
      }
      if (variant.sections && !Object.keys(variant.sections).length) delete variant.sections;
    }
    this.persist(projectId);
  }
  /**
   * Puts back what `captureLevels` kept, in the variants that still exist. A piece that went
   * back to another level since, its move undone, stays there only.
   */
  restoreLevels(projectId: string, removed: RemovedLevels) {
    for (const variant of this.ensure(projectId).book.variants) {
      const levels = Object.entries(removed[variant.id] ?? {});
      const remaining = itemIdsOutside(
        variant,
        levels.map(([id]) => id),
      );
      for (const [id, layout] of levels) {
        const items = structuredClone(layout.items);
        variant.levels[id] = items
          .map((item) => item.id)
          .filter((item) => remaining.has(item) && !layout.repeated.includes(item))
          .reduce(removeFurnitureItem, items);
        if (layout.sections)
          variant.sections = { ...variant.sections, [id]: structuredClone(layout.sections) };
      }
    }
    this.persist(projectId);
  }
  select(projectId: string, id: string) {
    const book = this.ensure(projectId).book;
    if (!book.variants.some((variant) => variant.id === id))
      throw new Error('Variante introuvable.');
    book.activeId = id;
    this.persist(projectId);
  }
  duplicate(projectId: string, name: string) {
    const book = this.ensure(projectId).book;
    const title = variantName(name);
    if (book.variants.length >= 10)
      throw new Error('Vous pouvez conserver jusqu’à 10 variantes par projet.');
    if (book.variants.some((v) => v.name.toLocaleLowerCase() === title.toLocaleLowerCase()))
      throw new Error('Ce nom de variante est déjà utilisé.');
    const clone = this.active(projectId);
    clone.id = crypto.randomUUID();
    clone.name = title;
    book.variants.push(clone);
    book.activeId = clone.id;
    this.persist(projectId);
  }
  rename(projectId: string, name: string) {
    const book = this.ensure(projectId).book;
    const title = variantName(name);
    if (
      book.variants.some(
        (v) => v.id !== book.activeId && v.name.toLocaleLowerCase() === title.toLocaleLowerCase(),
      )
    )
      throw new Error('Ce nom de variante est déjà utilisé.');
    book.variants.find((variant) => variant.id === book.activeId)!.name = title;
    this.persist(projectId);
  }
  deleteActive(projectId: string) {
    const book = this.ensure(projectId).book;
    if (book.variants.length <= 1) throw new Error('Conservez au moins une variante.');
    const index = book.variants.findIndex((variant) => variant.id === book.activeId);
    book.variants.splice(index, 1);
    book.activeId = book.variants[Math.min(index, book.variants.length - 1)].id;
    this.persist(projectId);
  }
  capture(projectId: string): Entry | undefined {
    const entry = this.entries.get(projectId);
    return entry ? structuredClone(entry) : undefined;
  }
  restore(projectId: string, entry: Entry | undefined) {
    if (entry) this.entries.set(projectId, structuredClone(entry));
    else this.entries.delete(projectId);
    this.sync(projectId);
  }
  install(projectId: string, book: VariantBook) {
    this.entries.set(projectId, { book: structuredClone(book), dirty: false });
    this.sync(projectId);
  }
  forgetProject(projectId: string) {
    this.entries.delete(projectId);
    this.levels.delete(projectId);
    this.defaults.delete(projectId);
    this.raw.delete(projectId);
    this.stale.delete(projectId);
  }
  prepareImport(_projectId: string, levelIds: string[], incoming: unknown): VariantBook {
    return validateVariantBook(incoming, levelIds);
  }
}
