import {
  validateFurnitureList,
  validateSectionList,
  type FurnitureItem,
  type FurnitureSection,
  type TransferSave,
} from './model';
import { removeFurnitureItem } from './groups';
import { upgradeVariantBookV1 } from './upgradeV1';
import { record } from './validation';

/** The furniture of a project, on each of its levels. */
export interface Furnishing {
  version: 3;
  levels: Record<string, FurnitureItem[]>;
  sections?: Record<string, FurnitureSection[]>;
}
/** What levels removed from the plan held, by level. */
export type RemovedLevels = Record<
  string,
  {
    items: FurnitureItem[];
    sections?: FurnitureSection[];
    /** Ids a remaining level had too: a hand-written file may repeat one. */
    repeated: string[];
  }
>;
interface Entry {
  furnishing: Furnishing;
  dirty: boolean;
}
export const furnishingStorageKey = (projectId: string) =>
  `maison-atelier:furnishing:v3:${encodeURIComponent(projectId)}`;
/** Where variant books were stored, newest first; read once, never written. */
export const legacyFurnishingStorageKeys = (projectId: string) =>
  ['v2', 'v1'].map(
    (version) => `maison-atelier:variants:${version}:${encodeURIComponent(projectId)}`,
  );
/** The active arrangement of a v1 or v2 variant book, the only one kept since variants are gone. */
function activeArrangement(input: unknown): unknown {
  const book = upgradeVariantBookV1(input);
  const active =
    record(book) && book.version === 2 && Array.isArray(book.variants)
      ? book.variants.find((variant) => record(variant) && variant.id === book.activeId)
      : undefined;
  if (!active) throw new Error('L’aménagement de cette ancienne version est illisible.');
  return {
    version: 3,
    levels: active.levels,
    ...(active.sections === undefined ? {} : { sections: active.sections }),
  };
}

/** A stored arrangement without the levels its project no longer has. */
function withoutUnknownLevels(input: unknown, levelIds: string[]): unknown {
  if (!record(input)) return input;
  const known = (levels: unknown) =>
    record(levels)
      ? Object.fromEntries(Object.entries(levels).filter(([id]) => levelIds.includes(id)))
      : levels;
  return {
    ...input,
    levels: known(input.levels),
    ...(input.sections === undefined ? {} : { sections: known(input.sections) }),
  };
}

/** The `furnishing` of a project file: the current format, or an older one's active variant. */
export function readFurnishing(input: unknown, levelIds: string[]): Furnishing {
  const legacy = record(input) && (input.version === 1 || input.version === 2);
  return validateFurnishing(legacy ? activeArrangement(input.variants) : input, levelIds);
}

export function validateFurnishing(input: unknown, levelIds: string[]): Furnishing {
  if (!record(input) || input.version !== 3 || !record(input.levels))
    throw new Error('L’aménagement de ce projet est invalide.');
  const { levels, sections: rawSections } = input;
  if (rawSections !== undefined && !record(rawSections))
    throw new Error('Sections d’aménagement invalides.');
  if (
    [levels, rawSections ?? {}].some((by) => Object.keys(by).some((id) => !levelIds.includes(id)))
  )
    throw new Error('L’aménagement contient un niveau absent du projet.');
  const sections: [string, FurnitureSection[]][] = [];
  const items = levelIds.map((id): [string, FurnitureItem[]] => {
    const levelSections =
      rawSections && Object.hasOwn(rawSections, id) ? validateSectionList(rawSections[id]) : [];
    if (levelSections.length) sections.push([id, levelSections]);
    return [id, Object.hasOwn(levels, id) ? validateFurnitureList(levels[id], levelSections) : []];
  });
  return {
    version: 3,
    levels: Object.fromEntries(items),
    ...(sections.length ? { sections: Object.fromEntries(sections) } : {}),
  };
}

export const emptyFurnishing = (levelIds: string[]): Furnishing => ({
  version: 3,
  levels: Object.fromEntries(levelIds.map((id) => [id, []])),
});

const itemIdsOutside = ({ levels }: Furnishing, levelIds: string[]) =>
  new Set(
    Object.entries(levels).flatMap(([id, items]) =>
      levelIds.includes(id) ? [] : items.map((item) => item.id),
    ),
  );

/** One atomic document per project. */
export const STALE_MESSAGE =
  'Ce projet a été modifié dans un autre onglet : rechargez la page avant de continuer, rien n’a été écrasé.';

/** The medium failed: the layout is kept in memory, the user is told. */
export class LayoutSaveWarning extends Error {}

export class LayoutSession {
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
  /** Another tab wrote an arrangement not on screen: it is read again, unless this tab has unsaved edits to it. */
  reread(projectId: string) {
    if (this.entries.get(projectId)?.dirty) return this.markStale(projectId);
    this.entries.delete(projectId);
    this.raw.delete(projectId);
  }
  private sync(projectId: string) {
    try {
      this.raw.set(projectId, localStorage.getItem(furnishingStorageKey(projectId)));
    } catch {
      this.raw.delete(projectId);
    }
  }
  private levels = new Map<string, string[]>();
  private defaults = new Map<string, Furnishing>();
  get unsavedProjectIds() {
    return [...this.entries].filter(([, entry]) => entry.dirty).map(([id]) => id);
  }
  get hasUnsaved() {
    return [...this.entries.values()].some((entry) => entry.dirty);
  }
  register(projectId: string, levelIds: string[], defaults?: Furnishing) {
    this.levels.set(projectId, [...levelIds]);
    if (defaults) this.defaults.set(projectId, structuredClone(defaults));
  }
  private ensure(projectId: string): Entry {
    const cached = this.entries.get(projectId);
    if (cached) return cached;
    const levelIds = this.levels.get(projectId);
    if (!levelIds) throw new Error('Aménagement du projet non chargé.');
    const text = localStorage.getItem(furnishingStorageKey(projectId));
    const furnishing = this.stored(projectId, text, levelIds) ?? this.initial(projectId, levelIds);
    const entry = { furnishing, dirty: false };
    this.entries.set(projectId, entry);
    this.raw.set(projectId, text);
    return entry;
  }
  private stored(projectId: string, text: string | null, levelIds: string[]) {
    const input = text
      ? JSON.parse(text)
      : legacyFurnishingStorageKeys(projectId)
          .map((key) => localStorage.getItem(key))
          .filter((book) => book !== null)
          .map((book) => activeArrangement(JSON.parse(book)))[0];
    return input && validateFurnishing(withoutUnknownLevels(input, levelIds), levelIds);
  }
  private initial(projectId: string, levelIds: string[]) {
    const bundled = this.defaults.get(projectId);
    return bundled ? validateFurnishing(bundled, levelIds) : emptyFurnishing(levelIds);
  }
  /** A copy of the whole arrangement, on the project's current levels only. */
  furnishing(projectId: string): Furnishing {
    const levelIds = this.levels.get(projectId) ?? [];
    const { levels, sections } = this.ensure(projectId).furnishing;
    const kept = levelIds.filter((id) => sections?.[id]?.length);
    return structuredClone({
      version: 3,
      levels: Object.fromEntries(levelIds.map((id) => [id, levels[id] ?? []])),
      ...(kept.length
        ? { sections: Object.fromEntries(kept.map((id) => [id, sections![id]])) }
        : {}),
    });
  }
  load(projectId: string, levelId: string): FurnitureItem[] {
    return structuredClone(this.ensure(projectId).furnishing.levels[levelId] ?? []);
  }
  loadSections(projectId: string, levelId: string): FurnitureSection[] {
    return structuredClone(this.ensure(projectId).furnishing.sections?.[levelId] ?? []);
  }
  private persist(projectId: string) {
    const entry = this.ensure(projectId);
    entry.dirty = true;
    const key = furnishingStorageKey(projectId);
    if (this.stale.has(projectId)) throw new LayoutSaveWarning(STALE_MESSAGE);
    if (this.raw.has(projectId) && localStorage.getItem(key) !== this.raw.get(projectId)) {
      this.markStale(projectId);
      throw new LayoutSaveWarning(STALE_MESSAGE);
    }
    try {
      const text = JSON.stringify(entry.furnishing);
      localStorage.setItem(key, text);
      this.raw.set(projectId, text);
    } catch {
      throw new LayoutSaveWarning(
        'Aménagement conservé dans cette session mais non sauvegardé : exportez le projet avant de fermer.',
      );
    }
    entry.dirty = false;
  }
  /** Saves a level and, for a move between levels, both of them at once. */
  save(
    projectId: string,
    levelId: string,
    items: FurnitureItem[],
    sections?: FurnitureSection[],
    transfer?: TransferSave,
  ) {
    const levelIds = this.levels.get(projectId);
    if (!levelIds?.includes(levelId)) throw new Error('Niveau d’aménagement inconnu.');
    const active = this.ensure(projectId).furnishing;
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
    active: Furnishing,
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
  /** The layouts of `levelIds`, to give back if their removal is undone. */
  captureLevels(projectId: string, levelIds: string[]): RemovedLevels {
    const { furnishing } = this.ensure(projectId);
    const remaining = itemIdsOutside(furnishing, levelIds);
    return Object.fromEntries(
      levelIds.map((id) => {
        const items = structuredClone(furnishing.levels[id] ?? []);
        const repeated = items.map((item) => item.id).filter((item) => remaining.has(item));
        return [id, { items, sections: structuredClone(furnishing.sections?.[id]), repeated }];
      }),
    );
  }
  /** Takes out the layouts of levels the plan no longer has. */
  removeLevels(projectId: string, levelIds: string[]) {
    const { furnishing } = this.ensure(projectId);
    for (const id of levelIds) {
      delete furnishing.levels[id];
      delete furnishing.sections?.[id];
    }
    if (furnishing.sections && !Object.keys(furnishing.sections).length) delete furnishing.sections;
    this.persist(projectId);
  }
  /**
   * Puts back what `captureLevels` kept. A piece that went back to another level since, its
   * move undone, stays there only.
   */
  restoreLevels(projectId: string, removed: RemovedLevels) {
    const { furnishing } = this.ensure(projectId);
    const remaining = itemIdsOutside(furnishing, Object.keys(removed));
    for (const [id, layout] of Object.entries(removed)) {
      const items = structuredClone(layout.items);
      furnishing.levels[id] = items
        .map((item) => item.id)
        .filter((item) => remaining.has(item) && !layout.repeated.includes(item))
        .reduce(removeFurnitureItem, items);
      if (layout.sections)
        furnishing.sections = { ...furnishing.sections, [id]: structuredClone(layout.sections) };
    }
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
  install(projectId: string, furnishing: Furnishing) {
    this.entries.set(projectId, { furnishing: structuredClone(furnishing), dirty: false });
    this.sync(projectId);
  }
  forgetProject(projectId: string) {
    this.entries.delete(projectId);
    this.levels.delete(projectId);
    this.defaults.delete(projectId);
    this.raw.delete(projectId);
    this.stale.delete(projectId);
  }
}
