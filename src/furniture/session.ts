import { pointInPolygon } from '../model/geometry';
import type { Level, Room } from '../model/types';
import { userMessage } from '../errorMessage';
import { FurnitureClipboard } from './clipboard';
import {
  applyFurnitureTransform,
  linkFurniture,
  removeFurnitureItem,
  unlinkFurniture,
} from './groups';
import {
  FurnitureHistory,
  sameShape,
  validateFurnitureList,
  validateSectionList,
  type FurnitureItem,
  type FurnitureSection,
  type LevelTransfer,
  type TransferSave,
} from './model';
import { findFurniturePlacement, getBuildingPlacementIssues } from './placement';
import { STALE_MESSAGE } from './variants';

export const READ_ONLY_MESSAGE =
  'Ce projet a été reçu par lien : il est en lecture seule. « Ajouter à mes projets » pour le modifier.';

export interface Layout {
  items: FurnitureItem[];
  sections: FurnitureSection[];
}
export type SaveOutcome = 'ok' | 'stale' | 'readOnly';
/** Where a session writes its layout; a refusal leaves the session untouched. */
export interface LayoutStore {
  /** Saves the level, and with it the other level of a move, as one write. */
  save(layout: Layout, transfer?: TransferSave): SaveOutcome;
}
/** Thrown by a store whose medium failed: the layout is kept in memory, the user is told. */
export class LayoutSaveWarning extends Error {}

export type Refusal = { ok: false; reason: 'stale' | 'readOnly' | 'invalid'; message: string };
export type Done = { ok: true; warning?: string; ids?: string[] };
export type Result = Done | Refusal;

const refuse = (reason: Refusal['reason'], message: string): Refusal => ({
  ok: false,
  reason,
  message,
});

/** A store that keeps every saved layout, for tests. */
export class MemoryLayoutStore implements LayoutStore {
  saved: Layout[] = [];
  outcome: SaveOutcome = 'ok';
  failure?: string;
  transfers: (TransferSave | undefined)[] = [];
  save(layout: Layout, transfer?: TransferSave): SaveOutcome {
    if (this.outcome !== 'ok') return this.outcome;
    this.transfers.push(structuredClone(transfer));
    this.saved.push(structuredClone(layout));
    if (this.failure) throw new LayoutSaveWarning(this.failure);
    return 'ok';
  }
}

/**
 * The furniture of one Project, Variant and Level: items, Sections, Linked Sets and history.
 * Pure: no DOM, no scene. Every command either changes the layout, saves it and notifies, or
 * leaves everything as it was and returns the French reason it refused.
 */
export class FurnitureSession {
  private listeners = new Set<() => void>();
  constructor(
    private history: FurnitureHistory,
    private store: LayoutStore,
    private level: () => Level,
  ) {}

  get items() {
    return this.history.items;
  }
  get sections() {
    return this.history.sections;
  }
  get canUndo() {
    return this.history.canUndo;
  }
  get canRedo() {
    return this.history.canRedo;
  }
  onChange(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  /** Points the session at the store and level of the screen now showing it. */
  attach(store: LayoutStore, level: () => Level) {
    this.listeners.clear();
    this.store = store;
    this.level = level;
  }
  /** Replaces the layout with what storage holds, forgetting the history. */
  reset(layout: Layout) {
    this.history.reset(layout.items, layout.sections);
  }
  /** True when `layout` is exactly what this session holds. */
  holds(layout: Layout) {
    return (
      JSON.stringify(this.history.items) === JSON.stringify(layout.items) &&
      JSON.stringify(this.history.sections) === JSON.stringify(layout.sections)
    );
  }

  private notify() {
    for (const listener of this.listeners) listener();
  }

  /** Saves `layout`; a failing medium is a warning, a stale or read-only project a refusal. */
  private save(layout: Layout, transfer?: TransferSave): Refusal | { warning?: string } {
    try {
      const outcome = this.store.save(layout, transfer);
      if (outcome === 'stale') return refuse('stale', STALE_MESSAGE);
      if (outcome === 'readOnly') return refuse('readOnly', READ_ONLY_MESSAGE);
      return {};
    } catch (error) {
      if (error instanceof LayoutSaveWarning) return { warning: error.message };
      return refuse('invalid', userMessage(error, 'Modification invalide.'));
    }
  }

  /**
   * Applies a new arrangement after the building and storage have agreed to it. With a
   * `transfer`, the pieces it takes to another level are saved, undone and redone with it.
   */
  commit(
    items: FurnitureItem[],
    sections: FurnitureSection[] = this.history.sections,
    transfer?: LevelTransfer,
  ): Result {
    let next: Layout;
    try {
      const validSections = validateSectionList(sections);
      next = { items: validateFurnitureList(items, validSections), sections: validSections };
    } catch (error) {
      return refuse('invalid', userMessage(error, 'Modification invalide.'));
    }
    const previous = new Map(this.history.items.map((item) => [item.id, item]));
    for (const item of next.items) {
      const before = previous.get(item.id);
      const moved =
        !before ||
        !sameShape(before, item) ||
        before.rotation !== item.rotation ||
        before.position[0] !== item.position[0] ||
        before.position[1] !== item.position[1];
      if (!moved) continue;
      const issue = getBuildingPlacementIssues(item, this.level())[0];
      if (issue) return refuse('invalid', `Placement impossible : ${issue.message}`);
    }
    const saved = this.save(next, transfer && { ...transfer, undone: false });
    if ('ok' in saved) return saved;
    this.history.commit(next.items, next.sections, transfer);
    this.notify();
    return { ok: true, ...saved };
  }

  /** Applies a popup draft: items and Sections together, one history step. */
  applyDraft(items: FurnitureItem[], sections: FurnitureSection[]): Result {
    return this.commit(items, sections);
  }

  /** Moves a piece, and its Linked Set with it. */
  update(item: FurnitureItem): Result {
    try {
      return this.commit(applyFurnitureTransform(this.history.items, item));
    } catch (error) {
      return refuse('invalid', userMessage(error, 'Déplacement de l’ensemble impossible.'));
    }
  }

  /**
   * Adds a piece at the nearest free spot of its room, optionally with a new Section and a
   * link to another piece; all of it is one history step.
   */
  add(
    item: FurnitureItem,
    options: { fallbackRoom?: Room; linkedTo?: string; newSection?: FurnitureSection } = {},
  ): Result {
    const level = this.level();
    const room =
      level.rooms.find((candidate) => pointInPolygon(item.position, candidate.polygon)) ??
      options.fallbackRoom;
    const placed = findFurniturePlacement(item, level, this.history.items, room);
    if (!placed)
      return refuse(
        'invalid',
        'Aucune place disponible pour ces dimensions dans cette pièce. Choisissez une autre pièce ou ajustez les dimensions.',
      );
    const { linkedTo, newSection } = options;
    if (
      linkedTo &&
      Math.hypot(placed.position[0] - item.position[0], placed.position[1] - item.position[1]) >
        0.001
    )
      return refuse(
        'invalid',
        'Pas de place sur ce meuble : retirez ou déplacez l’objet déjà présent.',
      );
    const items = [...this.history.items, placed];
    const sections = newSection ? [...this.history.sections, newSection] : this.history.sections;
    try {
      const result = this.commit(
        linkedTo ? linkFurniture(items, placed.id, linkedTo) : items,
        sections,
      );
      return result.ok ? { ...result, ids: [placed.id] } : result;
    } catch (error) {
      return refuse('invalid', userMessage(error, 'Ajout impossible.'));
    }
  }

  link(id: string, other: string): Result {
    try {
      return this.commit(linkFurniture(this.history.items, id, other));
    } catch (error) {
      return refuse('invalid', userMessage(error, 'Liaison impossible.'));
    }
  }

  unlink(id: string): Result {
    try {
      return this.commit(unlinkFurniture(this.history.items, id));
    } catch (error) {
      return refuse('invalid', userMessage(error, 'Modification invalide.'));
    }
  }

  /** Removes a piece, never a locked one. */
  remove(id: string): Result {
    const item = this.history.items.find((candidate) => candidate.id === id);
    if (item?.locked)
      return refuse(
        'invalid',
        `« ${item.name} » est verrouillé. Déverrouillez-le pour le supprimer.`,
      );
    try {
      return this.commit(removeFurnitureItem(this.history.items, id));
    } catch (error) {
      return refuse('invalid', userMessage(error, 'Suppression impossible.'));
    }
  }

  /** Copies a piece with its Linked Set next to it, in the room with free space. */
  duplicate(id: string): Result {
    const clipboard = new FurnitureClipboard();
    clipboard.copyGroup(this.history.items, id);
    const copies = clipboard.pasteGroup();
    return copies ? this.placeCopies(copies) : refuse('invalid', 'Meuble introuvable.');
  }

  /** Puts fresh copies (a pasted piece, or a whole Linked Set) on the nearest free spot. */
  placeCopies(copies: FurnitureItem[]): Result {
    const anchor = copies[0];
    const level = this.level();
    const room = level.rooms.find((candidate) =>
      pointInPolygon(anchor.position, candidate.polygon),
    );
    const shifted = (placedAnchor: FurnitureItem, member: FurnitureItem): FurnitureItem => ({
      ...member,
      position: [
        member.position[0] + placedAnchor.position[0] - anchor.position[0],
        member.position[1] + placedAnchor.position[1] - anchor.position[1],
      ],
    });
    const setFits = (placedAnchor: FurnitureItem) =>
      copies.every(
        (member) => !getBuildingPlacementIssues(shifted(placedAnchor, member), level).length,
      );
    const placed = findFurniturePlacement(
      { ...anchor, position: [anchor.position[0] + 0.2, anchor.position[1] + 0.2] },
      level,
      this.history.items,
      room,
      copies.length > 1 ? setFits : undefined,
    );
    if (!placed)
      return refuse(
        'invalid',
        copies.length > 1
          ? 'Pas de place libre pour copier tout l’ensemble dans cette pièce.'
          : 'Pas de place libre pour la copie dans cette pièce.',
      );
    const validSections = new Set(this.history.sections.map((section) => section.id));
    const placedAll = copies.map((member) => {
      const next = shifted(placed, member);
      if (next.sectionId && !validSections.has(next.sectionId)) delete next.sectionId;
      return next;
    });
    const result = this.commit([...this.history.items, ...placedAll]);
    return result.ok ? { ...result, ids: placedAll.map((item) => item.id) } : result;
  }

  undo(): Result {
    return this.step('undo');
  }
  redo(): Result {
    return this.step('redo');
  }
  /** Steps through history, and steps back when storage refuses the restored layout. */
  private step(direction: 'undo' | 'redo'): Result {
    const transfer = direction === 'undo' ? this.history.undoTransfer : this.history.redoTransfer;
    if (!(direction === 'undo' ? this.history.undo() : this.history.redo()))
      return refuse('invalid', direction === 'undo' ? 'Rien à annuler.' : 'Rien à rétablir.');
    const saved = this.save(
      { items: this.history.items, sections: this.history.sections },
      transfer && { ...transfer, undone: direction === 'undo' },
    );
    if ('ok' in saved) {
      if (direction === 'undo') this.history.redo();
      else this.history.undo();
      return saved;
    }
    this.notify();
    return { ok: true, ...saved };
  }
}

/** The sessions of a page's visits, so going back to a level finds its history again. */
export class FurnitureSessions {
  private byKey = new Map<string, FurnitureSession>();

  /** The session for `key` over `layout`; a `key` of undefined gives a throwaway one. */
  open(
    key: string | undefined,
    layout: Layout,
    store: LayoutStore,
    level: () => Level,
  ): FurnitureSession {
    const known = key === undefined ? undefined : this.byKey.get(key);
    const session = known ?? new FurnitureSession(new FurnitureHistory(), store, level);
    session.attach(store, level);
    if (!session.holds(layout)) session.reset(layout);
    if (key !== undefined) this.byKey.set(key, session);
    return session;
  }
  forgetProject(projectId: string) {
    for (const key of this.byKey.keys())
      if (JSON.parse(key)[0] === projectId) this.byKey.delete(key);
  }
}
/** Identifies the layout of one Level of one Variant of one Project. */
export const sessionKey = (projectId: string, variantId: string, levelId: string) =>
  JSON.stringify([projectId, variantId, levelId]);
