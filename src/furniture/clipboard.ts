import { createFurniture, validateFurnitureList, type FurnitureItem } from './model';
import { groupMembers } from './groups';

/** Session-local furniture clipboard; never replaces the OS clipboard or form editing. */
export class FurnitureClipboard {
  private copied?: FurnitureItem;
  private copiedGroup: FurnitureItem[] = [];

  copy(item: FurnitureItem) {
    this.copied = validateFurnitureList([item])[0];
    this.copiedGroup = [this.copied];
  }

  /** Copies a piece together with any linked group members so paste can recreate the set. */
  copyGroup(items: FurnitureItem[], id: string) {
    const members = groupMembers(items, id);
    if (!members.length) return;
    const anchor = members.find((m) => m.id === id) ?? members[0];
    this.copied = validateFurnitureList([anchor])[0];
    this.copiedGroup = validateFurnitureList(members);
  }

  paste(): FurnitureItem | undefined {
    if (!this.copied) return;
    return createFurniture({
      ...this.copied,
      id: undefined,
      groupId: undefined,
      locked: false,
      name: `${this.copied.name.slice(0, 151)} (copie)`,
      position: [...this.copied.position],
    });
  }

  pasteGroup(): FurnitureItem[] | undefined {
    if (!this.copied) return;
    if (this.copiedGroup.length <= 1) {
      const single = this.paste();
      return single ? [single] : undefined;
    }
    const groupId = `group-${crypto.randomUUID().slice(0, 8)}`;
    const anchorId = this.copied.id;
    const copies = this.copiedGroup.map((member) =>
      createFurniture({
        ...member,
        id: undefined,
        groupId,
        locked: false,
        name: `${member.name.slice(0, 151)} (copie)`,
        position: [...member.position],
      }),
    );
    const lamps = new Map(
      this.copiedGroup.flatMap((item, i) =>
        item.kind === 'wall-light' ? [[item.id, copies[i].id] as const] : [],
      ),
    );
    for (const copy of copies) {
      if (copy.kind !== 'wall-plate') continue;
      const { posts, targets } = copy.params;
      if (targets)
        copy.params.targets = targets.map((ids, i) =>
          posts[i] === 'switch' ? ids.map((id) => lamps.get(id) ?? id) : ids,
        );
    }
    const anchorIndex = this.copiedGroup.findIndex((m) => m.id === anchorId);
    if (anchorIndex > 0) {
      const [anchor] = copies.splice(anchorIndex, 1);
      copies.unshift(anchor);
    }
    return copies;
  }
}
