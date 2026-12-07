import type { Level, Room } from '../model/types';
import { pointInPolygon } from '../model/geometry';
import {
  createFurniture,
  createFurnitureSection,
  footprintParts,
  validateFurnitureList,
  validateSectionList,
  type FurnitureItem,
  type FurnitureSection,
} from './model';
import {
  applyFurnitureTransform,
  constrainGroupDrag,
  linkFurniture,
  unlinkFurniture,
} from './groups';
import { offersAction } from './categories/models';
import { fitFurnitureResize } from './resize';
import { checkFurniture } from './checks';
import { findFurniturePlacement, getBuildingPlacementIssues } from './placement';

const geometryChanged = (before: FurnitureItem | undefined, after: FurnitureItem) =>
  !before ||
  before.width !== after.width ||
  before.depth !== after.depth ||
  before.height !== after.height ||
  (before.elevation ?? 0) !== (after.elevation ?? 0) ||
  before.rotation !== after.rotation ||
  before.position[0] !== after.position[0] ||
  before.position[1] !== after.position[1] ||
  JSON.stringify(before.sofa) !== JSON.stringify(after.sofa) ||
  JSON.stringify(before.dressing) !== JSON.stringify(after.dressing) ||
  JSON.stringify(before.kitchen) !== JSON.stringify(after.kitchen) ||
  before.showerTray !== after.showerTray ||
  JSON.stringify(before.showerPanels) !== JSON.stringify(after.showerPanels) ||
  JSON.stringify(before.showerPanelSpans) !== JSON.stringify(after.showerPanelSpans);

/** Isolated popup transaction. Only the caller's explicit Save commits this snapshot. */
export class FurnitureEditorDraft {
  private current: FurnitureItem[];
  private currentSections: FurnitureSection[];
  private selection: string | undefined;
  private readonly level: Level;

  constructor(
    items: FurnitureItem[],
    level: Level,
    selectedId: string,
    sections: FurnitureSection[] = [],
  ) {
    this.currentSections = validateSectionList(sections);
    this.current = validateFurnitureList(items, this.currentSections);
    this.level = structuredClone(level);
    this.selection = selectedId;
    this.requireSelected();
  }

  get items(): FurnitureItem[] {
    return structuredClone(this.current);
  }
  get sections(): FurnitureSection[] {
    return structuredClone(this.currentSections);
  }
  get selectedId(): string | undefined {
    return this.selection;
  }
  get selected(): FurnitureItem | undefined {
    const item = this.current.find((item) => item.id === this.selection);
    return item ? structuredClone(item) : undefined;
  }

  private requireSelected(): FurnitureItem {
    const selected = this.current.find((item) => item.id === this.selection);
    if (!selected) throw new Error('Aucun meuble n’est sélectionné dans ce brouillon.');
    return selected;
  }

  private stage(
    items: FurnitureItem[],
    selectedId = this.selection,
    sections: FurnitureSection[] = this.currentSections,
  ): void {
    const nextSections = validateSectionList(sections);
    const next = validateFurnitureList(items, nextSections);
    const previous = new Map(this.current.map((item) => [item.id, item]));
    for (const item of next) {
      if (!geometryChanged(previous.get(item.id), item)) continue;
      const issue = getBuildingPlacementIssues(item, this.level)[0];
      if (issue) throw new Error(`Placement impossible : ${issue.message}`);
    }
    // Assign only after the whole candidate snapshot passes; failures leave no partial action.
    this.currentSections = nextSections;
    this.current = next;
    this.selection = selectedId;
  }

  addSection(name: string): FurnitureSection {
    const created = createFurnitureSection(name, this.currentSections);
    this.stage(this.current, this.selection, [...this.currentSections, created]);
    return structuredClone(created);
  }

  update(item: FurnitureItem, sections: FurnitureSection[] = this.currentSections): void {
    const selected = this.requireSelected();
    if (item.id !== selected.id)
      throw new Error('Le meuble modifié ne correspond pas à la sélection du brouillon.');
    const adjusted = fitFurnitureResize(selected, item, this.level, (candidate) => {
      try {
        const moved = constrainGroupDrag(
          this.current,
          selected.id,
          candidate.position,
          this.level,
        ).find((member) => member.id === selected.id)!;
        if (
          Math.hypot(
            moved.position[0] - candidate.position[0],
            moved.position[1] - candidate.position[1],
          ) > 0.00001
        )
          return false;
        return applyFurnitureTransform(this.current, candidate).every(
          (member) =>
            !geometryChanged(
              this.current.find((old) => old.id === member.id),
              member,
            ) || !getBuildingPlacementIssues(member, this.level).length,
        );
      } catch {
        return false;
      }
    });
    this.stage(applyFurnitureTransform(this.current, adjusted), this.selection, sections);
  }

  link(otherId: string): void {
    this.stage(linkFurniture(this.current, this.requireSelected().id, otherId));
  }

  unlink(): void {
    this.stage(unlinkFurniture(this.current, this.requireSelected().id));
  }

  private preferredRoom(item: FurnitureItem): Room | undefined {
    const containing = this.level.rooms.find((room) => pointInPolygon(item.position, room.polygon));
    if (containing) return containing;
    // An L's bounding centre can be in its empty corner, outside the actual room contour.
    for (const part of footprintParts(item)) {
      const center: [number, number] = [
        part.reduce((sum, p) => sum + p[0], 0) / part.length,
        part.reduce((sum, p) => sum + p[1], 0) / part.length,
      ];
      const room = this.level.rooms.find((room) => pointInPolygon(center, room.polygon));
      if (room) return room;
    }
    return undefined;
  }

  duplicate(): void {
    const selected = this.requireSelected();
    const source = structuredClone(selected);
    delete source.groupId;
    const duplicate = createFurniture({
      ...source,
      id: undefined,
      name: `${selected.name.slice(0, 151)} (copie)`,
      locked: false,
      elevation: selected.elevation ?? 0,
    });
    const placed = findFurniturePlacement(
      duplicate,
      this.level,
      this.current,
      this.preferredRoom(selected),
    );
    if (!placed)
      throw new Error(
        'Aucune place disponible pour cette copie dans la pièce. Déplacez un meuble ou ajustez ses dimensions.',
      );
    this.stage([...this.current, placed], placed.id);
  }

  addTelevision(): void {
    const stand = this.requireSelected();
    if (!offersAction(stand.kind, 'add-tv'))
      throw new Error('Sélectionnez un meuble TV pour poser un téléviseur dessus.');
    const tv = createFurniture({
      kind: 'tv',
      position: [...stand.position],
      rotation: stand.rotation,
      elevation: (stand.elevation ?? 0) + stand.height,
      sectionId: stand.sectionId,
    });
    const issue = checkFurniture([...this.current, tv], this.level).find(
      (issue) => issue.itemId === tv.id && issue.severity === 'error',
    );
    if (issue) throw new Error(`Impossible de poser le téléviseur ici : ${issue.message}`);
    this.stage(linkFurniture([...this.current, tv], tv.id, stand.id), tv.id);
  }

  remove(): void {
    const selected = this.requireSelected();
    if (selected.locked)
      throw new Error('Ce meuble est verrouillé. Déverrouillez-le avant de le supprimer.');
    let next = this.current.filter((item) => item.id !== selected.id);
    if (selected.groupId) {
      const remaining = next.filter((item) => item.groupId === selected.groupId);
      if (remaining.length === 1)
        next = next.map((item) => {
          if (item.id !== remaining[0].id) return item;
          const unlinked = { ...item };
          delete unlinked.groupId;
          return unlinked;
        });
    }
    this.stage(next, undefined);
    this.selection = undefined;
  }
}
