import './panel.css';
import { FurnitureCatalogue, type CatalogueAdapter } from './catalogue';
import { cm } from './categories/categoryForm';
import { disabled } from './formFields';
import { FurnitureInspector, type FurnitureInspectorAdapter } from './inspector';
import {
  createFurnitureSection,
  deleteFurnitureSection,
  MAX_FURNITURE_SECTIONS,
  validateSectionList,
  type FurnitureItem,
  type FurnitureSection,
} from './model';
import { PictureShelf } from './pictures';
import { PLAN_PICTURES } from './planPictures';
import { CEILING_LIGHT } from './catalogueEntries';
import { byRoom, distinctNames, groupAlike, type AlikePieces } from './roomList';
import type { Level } from '../model/types';
import { captureFocus, quote, restoreFocus } from '../ui/focusKeeper';
import { escapeHtml as esc, number } from '../ui/format';
import { icon } from '../ui/icons';

export interface FurniturePanelAdapter extends FurnitureInspectorAdapter, CatalogueAdapter {
  onCommitLayout(items: FurnitureItem[], sections: FurnitureSection[]): boolean;
  onSelect(id: string | undefined): void;
  /** The pieces chosen together; empty for a single selection. */
  getChosenIds(): string[];
  /** Adds pieces to those chosen together, or takes them out when all are in. */
  onChoose(ids: string[]): void;
  /** Whether each press chooses one more piece: Maj has no equivalent on a touch screen. */
  isChoosing(): boolean;
  onChoosing(on: boolean): void;
  onEdit(id: string): void;
  /** The ceiling lights of the level: parts of the plan, listed with the room they light. */
  getLights(): Level['lights'];
  onEditLight(id: string): void;
  getChecks(): { itemId: string; severity: 'warning' | 'error'; message: string }[];
}

export interface PanelCheckRow {
  itemId: string;
  severity: 'warning' | 'error';
  html: string;
}

export interface PanelCheckSummary {
  rows: PanelCheckRow[];
  errorCount: number;
  warningCount: number;
  label: string;
}

const OVERLAP_CHECK = /^Chevauche\s*«[\s\u00a0\u202f]*(.+?)[\s\u00a0\u202f]*»\.?$/;

/** Deduplicates mutual overlap pairs, prioritizes conflicts over warnings, and formats the accordion label. */
export function summarizePanelChecks(
  checks: { itemId: string; severity: 'warning' | 'error'; message: string }[],
  items: Pick<FurnitureItem, 'id' | 'name'>[],
): PanelCheckSummary {
  const byId = new Map(items.map((item) => [item.id, item]));
  const consumed = new Set<number>();
  const rows: PanelCheckRow[] = [];
  for (let i = 0; i < checks.length; i++) {
    if (consumed.has(i)) continue;
    const check = checks[i];
    const owner = byId.get(check.itemId);
    const targetName =
      check.severity === 'error' ? OVERLAP_CHECK.exec(check.message)?.[1] : undefined;
    if (owner && targetName !== undefined) {
      const matchIndex = checks.findIndex(
        (candidate, j) =>
          j > i &&
          !consumed.has(j) &&
          candidate.severity === 'error' &&
          candidate.itemId !== owner.id &&
          byId.get(candidate.itemId)?.name === targetName &&
          OVERLAP_CHECK.exec(candidate.message)?.[1] === owner.name,
      );
      if (matchIndex >= 0) {
        consumed.add(matchIndex);
        const other = byId.get(checks[matchIndex].itemId)!;
        rows.push({
          itemId: owner.id,
          severity: 'error',
          html: `<strong>${esc(owner.name)}</strong> ↔ <strong>${esc(other.name)}</strong> - Se chevauchent`,
        });
        continue;
      }
    }
    rows.push({
      itemId: check.itemId,
      severity: check.severity,
      html: `${owner ? `<strong>${esc(owner.name)}</strong> - ` : ''}${esc(check.message)}`,
    });
  }
  rows.sort((a, b) => Number(a.severity !== 'error') - Number(b.severity !== 'error'));
  const errorCount = rows.filter((row) => row.severity === 'error').length;
  const warningCount = rows.length - errorCount;
  const conflicts = `${errorCount} conflit${errorCount > 1 ? 's' : ''}`;
  const remarks = `${warningCount} remarque${warningCount > 1 ? 's' : ''}`;
  const label =
    errorCount && warningCount
      ? `${conflicts} · ${remarks}`
      : errorCount
        ? `${conflicts} à vérifier`
        : warningCount
          ? remarks
          : '';
  return { rows, errorCount, warningCount, label };
}

export class FurniturePanel {
  private shelf: PictureShelf;
  private view: 'rooms' | 'sections' = 'rooms';
  private openGroups = new Set<string>();
  /** The chosen members each group last opened for: closing it by hand holds until they change. */
  private openedFor = new Map<string, string>();
  private lastSections = { level: '', count: 0 };
  private inspector: FurnitureInspector;
  private catalogue: FurnitureCatalogue;
  private sectionOpen = new Map<string, boolean>();
  private creatingSection = false;
  private renamingSectionId?: string;

  constructor(
    private container: HTMLElement,
    private adapter: FurniturePanelAdapter,
  ) {
    container.classList.add(
      'furniture-panel',
      'px-3.5',
      'pb-4',
      'pt-3',
      'max-[760px]:px-4',
      'max-[760px]:py-[18px]',
    );
    container.addEventListener('click', this.preventSectionToggle, true);
    container.addEventListener('click', this.click);
    container.addEventListener('dblclick', this.doubleClick);
    container.addEventListener('submit', this.panelSubmit);
    container.addEventListener('toggle', this.sectionToggled, true);
    const onInspect = (open: boolean) => {
      adapter.onInspect?.(this.inspector.isOpen || this.catalogue.isOpen);
      if (!open && this.catalogue.isOpen) this.catalogue.focus();
    };
    this.shelf = new PictureShelf(adapter.drawPicture);
    this.inspector = new FurnitureInspector(container, { ...adapter, onInspect });
    this.catalogue = new FurnitureCatalogue(container, { ...adapter, onInspect });
    this.render();
  }

  private preventSectionToggle = (event: Event) => {
    if ((event.target as HTMLElement).closest('.furniture-section-actions')) {
      event.preventDefault();
    }
  };

  private sectionToggled = (event: Event) => {
    const details = event.target as HTMLDetailsElement | null;
    if (details?.tagName !== 'DETAILS') return;
    const sectionId = details.dataset.sectionId;
    if (sectionId) this.sectionOpen.set(sectionId, details.open);
  };

  render() {
    const selectedId = this.adapter.getSelectedId();
    const items = this.adapter.getItems();
    const sections = this.adapter.getSections();
    if (
      this.renamingSectionId &&
      !sections.some((section) => section.id === this.renamingSectionId)
    )
      this.renamingSectionId = undefined;
    for (const details of this.container.querySelectorAll<HTMLDetailsElement>(
      '.furniture-section',
    )) {
      const id = details.dataset.sectionId;
      if (id) this.sectionOpen.set(id, details.open);
    }
    const checks = this.adapter.getChecks();
    const focused = captureFocus(this.container);
    const summary = summarizePanelChecks(checks, items);
    const chosen = new Set(this.adapter.getChosenIds());
    if (selectedId) chosen.add(selectedId);
    const alert = (some: FurnitureItem[]) =>
      checks.some((check) => check.severity === 'error' && some.some((i) => i.id === check.itemId))
        ? '<span class="furniture-alert-dot" title="Un conflit est à vérifier">!</span>'
        : '';
    const picture = (item: FurnitureItem) =>
      `<canvas class="furniture-item-picture" data-picture-of="${esc(item.id)}" aria-hidden="true"></canvas>`;
    const itemRow = (item: FurnitureItem, name = item.name) => {
      const on = chosen.has(item.id);
      const size = [item.width, item.depth, item.height].map((side) => number(cm(side), 0, 1));
      return `<div class="furniture-item${on ? ' selected' : ''}"><button type="button" class="furniture-item-select" data-furniture-select="${esc(item.id)}" aria-pressed="${on}" title="${size.join(' × ')} cm">${picture(item)}<span class="furniture-item-copy">${esc(name)}</span><span class="furniture-item-state">${item.locked ? '🔒' : ''}${alert([item])}</span></button><button type="button" class="furniture-item-edit" data-furniture-edit-id="${esc(item.id)}" aria-label="Modifier ${esc(name)}" title="Modifier">${icon('edit', 15)}</button></div>`;
    };
    /** Alike pieces take one row, which opens on each of them. */
    const groupRow = ({ key, label, items: alike }: AlikePieces, scope: string) => {
      if (alike.length === 1) return itemRow(alike[0]);
      const id = `${scope}/${key}`;
      const held = alike.filter((item) => chosen.has(item.id)).map((item) => item.id);
      const holds = held.length > 0;
      if (holds && this.openedFor.get(id) !== held.join()) this.openGroups.add(id);
      this.openedFor.set(id, held.join());
      const open = this.openGroups.has(id);
      const names = distinctNames(alike, label);
      return `<div class="furniture-item furniture-group-row${holds ? ' holds' : ''}"><button type="button" class="furniture-item-select" data-furniture-group="${esc(id)}" data-group-ids="${esc(JSON.stringify(alike.map((item) => item.id)))}" aria-expanded="${open}">${picture(alike[0])}<span class="furniture-item-copy">${esc(label)}</span><span class="furniture-item-state">${alert(alike)}<span class="furniture-group-count">×${alike.length}</span></span></button></div><div class="furniture-group-items"${open ? '' : ' hidden'}>${alike.map((item, index) => itemRow(item, names[index])).join('')}</div>`;
    };
    const lightRow = (id: string, name: string) =>
      `<div class="furniture-item"><button type="button" class="furniture-item-select" data-light-edit="${esc(id)}" title="Régler dans le plan">${PLAN_PICTURES[CEILING_LIGHT]}<span class="furniture-item-copy">${name}</span></button></div>`;
    const lightRows = (lights: Level['lights'], scope: string) => {
      if (lights.length < 2) return lights.map(({ id }) => lightRow(id, 'Plafonnier')).join('');
      const id = `${scope}/${CEILING_LIGHT}`;
      const open = this.openGroups.has(id);
      return `<div class="furniture-item furniture-group-row"><button type="button" class="furniture-item-select" data-furniture-group="${esc(id)}" aria-expanded="${open}">${PLAN_PICTURES[CEILING_LIGHT]}<span class="furniture-item-copy">Plafonnier</span><span class="furniture-item-state"><span class="furniture-group-count">×${lights.length}</span></span></button></div><div class="furniture-group-items"${open ? '' : ' hidden'}>${lights.map((light, index) => lightRow(light.id, `Plafonnier ${index + 1}`)).join('')}</div>`;
    };
    const rows = (some: FurnitureItem[], scope: string) =>
      groupAlike(some)
        .map((group) => groupRow(group, scope))
        .join('');
    const levelId = this.adapter.getLevel().id;
    if (this.lastSections.level === levelId && sections.length > this.lastSections.count)
      this.view = 'sections';
    this.lastSections = { level: levelId, count: sections.length };
    const validSectionIds = new Set(sections.map((section) => section.id));
    const ungrouped = items.filter(
      (item) => !item.sectionId || !validSectionIds.has(item.sectionId),
    );
    const roomsHtml = byRoom(items, this.adapter.getLights(), this.adapter.getLevel())
      .map(
        (room) =>
          `<section class="furniture-room" aria-label="${esc(room.name)}"><h3>${esc(room.name)}<span>${room.items.length + room.lights.length}</span></h3><div class="furniture-items">${rows(room.items, room.id)}${lightRows(room.lights, room.id)}</div></section>`,
      )
      .join('');
    const inSections = sections.length > 0 && this.view === 'sections';
    const listHtml = !inSections
      ? `${roomsHtml}${items.length ? '' : '<p class="furniture-empty">Ajoutez un premier meuble, puis déplacez-le dans la maison pour essayer votre idée.</p>'}`
      : `${ungrouped.length ? `<div class="furniture-items" role="group" aria-label="Meubles sans section">${rows(ungrouped, '-')}</div>` : ''}${sections
          .map((section, index) => {
            const sectionItems = items.filter((item) => item.sectionId === section.id);
            const renaming = this.renamingSectionId === section.id;
            const open = renaming ? true : (this.sectionOpen.get(section.id) ?? true);
            return `<details class="furniture-section" data-section-id="${esc(section.id)}"${open ? ' open' : ''}><summary class="furniture-section-summary"><span class="furniture-section-title"><span class="furniture-section-name">${esc(section.name)}</span><span class="badge furniture-section-count" data-variant="secondary">${sectionItems.length}</span></span><span class="furniture-section-actions"><button type="button" class="btn furniture-section-btn" data-variant="ghost" data-size="icon-sm" data-section-action="move-up" data-section-id="${esc(section.id)}" aria-label="Monter la section ${esc(section.name)}" title="Monter"${index === 0 ? ' disabled' : ''}>↑</button><button type="button" class="btn furniture-section-btn" data-variant="ghost" data-size="icon-sm" data-section-action="move-down" data-section-id="${esc(section.id)}" aria-label="Descendre la section ${esc(section.name)}" title="Descendre"${index === sections.length - 1 ? ' disabled' : ''}>↓</button><button type="button" class="btn furniture-section-btn" data-variant="ghost" data-size="icon-sm" data-section-action="add" data-section-id="${esc(section.id)}" aria-label="Ajouter un meuble dans ${esc(section.name)}" title="Ajouter un meuble dans cette section">+</button><button type="button" class="btn furniture-section-btn" data-variant="ghost" data-size="icon-sm" data-section-action="rename" data-section-id="${esc(section.id)}" aria-label="Renommer ${esc(section.name)}" title="Renommer">${icon('edit', 14)}</button><button type="button" class="btn furniture-section-btn" data-variant="destructive-ghost" data-size="icon-sm" data-section-action="delete" data-section-id="${esc(section.id)}" aria-label="Supprimer la section ${esc(section.name)}" title="Supprimer la section (les meubles restent dans la pièce)">${icon('trash', 14)}</button></span></summary><div class="furniture-section-body">${
              renaming
                ? `<form class="furniture-section-form furniture-section-rename-form" data-section-rename-form="${esc(section.id)}"><label>Nouveau nom<input name="sectionName" class="input" maxlength="60" required value="${esc(section.name)}"></label><div class="furniture-section-form-error" role="status"></div><div class="furniture-section-form-actions"><button type="button" class="btn" data-variant="outline" data-size="sm" data-section-action="cancel-rename" data-section-id="${esc(section.id)}">Annuler</button><button type="submit" class="btn" data-size="sm">Enregistrer</button></div></form>`
                : ''
            }${
              sectionItems.length
                ? `<div class="furniture-items" role="group" aria-label="${esc(section.name)}">${rows(sectionItems, section.id)}</div>`
                : '<p class="furniture-section-empty">Aucun meuble dans cette section.</p>'
            }</div></details>`;
          })
          .join('')}`;
    const createSectionForm = this.creatingSection
      ? `<form class="furniture-section-form" data-section-create-form><label>Nom de la section<input name="sectionName" class="input" maxlength="60" required placeholder="Ex. Salon, Coin nuit…"></label><div class="furniture-section-form-error" role="status"></div><div class="furniture-section-form-actions"><button type="button" class="btn" data-variant="outline" data-size="sm" data-furniture-action="cancel-section">Annuler</button><button type="submit" class="btn" data-size="sm">Créer</button></div></form>`
      : '';
    const view = (id: typeof this.view, label: string) =>
      `<button type="button" data-list-view="${id}" aria-pressed="${this.view === id}">${label}</button>`;
    this.shelf.clear();
    this.container.innerHTML = `
      <div class="furniture-actions-row"><button type="button" class="btn furniture-add" data-furniture-action="add">${icon('plus', 17)} Ajouter un meuble</button><div class="furniture-history"><button type="button" class="btn" data-variant="outline" data-size="icon-sm" data-furniture-action="undo" aria-label="Annuler la dernière modification" title="Annuler · Ctrl Z"${disabled(!this.adapter.canUndo())}>↶</button><button type="button" class="btn" data-variant="outline" data-size="icon-sm" data-furniture-action="redo" aria-label="Rétablir la modification" title="Rétablir · Ctrl Maj Z"${disabled(!this.adapter.canRedo())}>↷</button></div></div>
      ${sections.length ? `<div class="furniture-views" role="group" aria-label="Ranger la liste par">${view('rooms', 'Pièces')}${view('sections', 'Sections')}</div>` : ''}
      ${listHtml}
      ${createSectionForm}
      <div class="furniture-list-tools">${items.length > 1 ? `<button type="button" class="btn" data-variant="ghost" data-size="sm" data-furniture-action="choose" aria-pressed="${this.adapter.isChoosing()}" title="Aussi avec Maj + clic, ici ou dans la maison">${this.adapter.isChoosing() ? 'Terminer la sélection' : 'Choisir plusieurs'}</button>` : ''}<button type="button" class="btn" data-variant="ghost" data-size="sm" data-furniture-action="add-section"${sections.length >= MAX_FURNITURE_SECTIONS ? ' disabled title="Limite de 30 sections atteinte"' : ' title="Vos propres groupes, en plus des pièces"'}>+ Section</button></div>
      ${
        summary.rows.length
          ? `<details class="furniture-checks${summary.errorCount ? ' has-errors' : ''}"${this.container.querySelector<HTMLDetailsElement>('.furniture-checks')?.open ? ' open' : ''}><summary>${esc(summary.label)}</summary><div class="furniture-checks-list">${summary.rows
              .map(
                (row) =>
                  `<button type="button" class="furniture-check ${row.severity}" data-furniture-select="${esc(row.itemId)}">${icon('info', 13)}<span>${row.html}</span></button>`,
              )
              .join(
                '',
              )}</div><small>Les passages et débattements sont des aides visuelles, à confirmer sur place.</small></details>`
          : ''
      }
    `;
    const byId = new Map(items.map((item) => [item.id, item]));
    for (const canvas of this.container.querySelectorAll<HTMLCanvasElement>('[data-picture-of]'))
      this.shelf.show(canvas, byId.get(canvas.dataset.pictureOf!)!);
    // A disabled Annuler/Rétablir cannot keep focus: Ajouter is the nearest stable control.
    if (focused) restoreFocus(this.container, focused, '[data-furniture-action="add"]');
    this.inspector.sync();
    this.catalogue.keepSection(sections);
  }

  /** Opens the settings of a piece over the list or the catalogue. */
  openEdit(id: string) {
    this.inspector.open(id);
  }

  /** Brings the list back. */
  closeAll() {
    this.inspector.close();
    this.catalogue.close();
  }

  private doubleClick = (event: Event) => {
    const id = (event.target as HTMLElement).closest<HTMLElement>('[data-furniture-select]')
      ?.dataset.furnitureSelect;
    if (id && !this.adapter.isChoosing()) this.adapter.onEdit(id);
  };

  private click = (event: MouseEvent) => {
    const target = event.target as HTMLElement;
    if (target.closest('.furniture-section-actions')) {
      event.preventDefault();
      event.stopPropagation();
      const actionBtn = target.closest<HTMLButtonElement>('[data-section-action]');
      const action = actionBtn?.dataset.sectionAction;
      const sectionId = actionBtn?.dataset.sectionId;
      if (!actionBtn || actionBtn.disabled || !action || !sectionId) return;
      this.handleSectionAction(action, sectionId);
      return;
    }
    const cancelRename = target.closest<HTMLElement>('[data-section-action="cancel-rename"]');
    if (cancelRename) {
      this.renamingSectionId = undefined;
      this.render();
      return;
    }
    const edit = target.closest<HTMLElement>('[data-furniture-edit-id]');
    if (edit) {
      this.adapter.onEdit(edit.dataset.furnitureEditId!);
      return;
    }
    const select = target.closest<HTMLElement>('[data-furniture-select]');
    if (select) {
      const id = select.dataset.furnitureSelect!;
      if (event.shiftKey || this.adapter.isChoosing()) this.adapter.onChoose([id]);
      else this.adapter.onSelect(id);
      this.render();
      return;
    }
    const light = target.closest<HTMLElement>('[data-light-edit]');
    if (light) {
      this.adapter.onEditLight(light.dataset.lightEdit!);
      return;
    }
    const group = target.closest<HTMLElement>('[data-furniture-group]');
    if (group) {
      this.pressGroup(group, event.shiftKey || this.adapter.isChoosing());
      return;
    }
    const view = target.closest<HTMLElement>('[data-list-view]')?.dataset.listView;
    if (view) {
      this.view = view as typeof this.view;
      this.render();
      return;
    }
    const action = target.closest<HTMLElement>('[data-furniture-action]')?.dataset.furnitureAction;
    if (!action) return;
    if (action === 'add') this.openAdd();
    else if (action === 'add-section') {
      this.creatingSection = !this.creatingSection;
      this.renamingSectionId = undefined;
      this.render();
      if (this.creatingSection) {
        const input = this.container.querySelector<HTMLInputElement>(
          '[data-section-create-form] input[name="sectionName"]',
        );
        input?.focus();
      }
    } else if (action === 'cancel-section') {
      this.creatingSection = false;
      this.render();
      this.container.querySelector<HTMLElement>('[data-furniture-action="add-section"]')?.focus();
    } else if (action === 'undo') {
      this.adapter.onUndo();
      this.render();
    } else if (action === 'redo') {
      this.adapter.onRedo();
      this.render();
    } else if (action === 'choose') {
      this.adapter.onChoosing(!this.adapter.isChoosing());
      this.render();
    }
  };

  private pressGroup(row: HTMLElement, more: boolean) {
    const key = row.dataset.furnitureGroup!;
    if (more && row.dataset.groupIds) this.adapter.onChoose(JSON.parse(row.dataset.groupIds));
    else if (!this.openGroups.delete(key)) this.openGroups.add(key);
    this.render();
  }

  private handleSectionAction(action: string, sectionId: string) {
    const items = this.adapter.getItems();
    const sections = this.adapter.getSections();
    const index = sections.findIndex((section) => section.id === sectionId);
    if (index < 0) return;
    // The row re-renders on reorder: put the keyboard back on the button it just used, or the
    // revealed-on-hover actions would hide with focus falling back to <body>.
    const refocusSectionButton = () =>
      this.container
        .querySelector<HTMLElement>(
          `[data-section-action=${quote(action)}][data-section-id=${quote(sectionId)}]`,
        )
        ?.focus();
    if (action === 'move-up' && index > 0) {
      const next = [...sections];
      [next[index - 1], next[index]] = [next[index], next[index - 1]];
      this.adapter.onCommitLayout(items, next);
      this.render();
      refocusSectionButton();
    } else if (action === 'move-down' && index < sections.length - 1) {
      const next = [...sections];
      [next[index + 1], next[index]] = [next[index], next[index + 1]];
      this.adapter.onCommitLayout(items, next);
      this.render();
      refocusSectionButton();
    } else if (action === 'add') {
      this.openAdd(sectionId);
    } else if (action === 'rename') {
      this.creatingSection = false;
      this.renamingSectionId = this.renamingSectionId === sectionId ? undefined : sectionId;
      if (this.renamingSectionId) this.sectionOpen.set(sectionId, true);
      this.render();
      if (this.renamingSectionId) {
        const input = this.container.querySelector<HTMLInputElement>(
          `[data-section-rename-form=${quote(sectionId)}] input[name="sectionName"]`,
        );
        input?.focus();
        input?.select();
      }
    } else if (action === 'delete') {
      const next = deleteFurnitureSection(items, sections, sectionId);
      if (this.renamingSectionId === sectionId) this.renamingSectionId = undefined;
      this.adapter.onCommitLayout(next.items, next.sections);
      this.render();
    }
  }

  private panelSubmit = (event: Event) => {
    const form = event.target as HTMLFormElement;
    if (!form.matches('[data-section-create-form]') && !form.matches('[data-section-rename-form]'))
      return;
    event.preventDefault();
    const items = this.adapter.getItems();
    const sections = this.adapter.getSections();
    const input = form.elements.namedItem('sectionName') as HTMLInputElement;
    const errorBox = form.querySelector<HTMLElement>('.furniture-section-form-error');
    try {
      if (form.matches('[data-section-create-form]')) {
        const created = createFurnitureSection(input.value, sections);
        if (!this.adapter.onCommitLayout(items, [...sections, created])) return;
        this.creatingSection = false;
        this.sectionOpen.set(created.id, true);
        this.render();
      } else {
        const sectionId = form.dataset.sectionRenameForm!;
        const existing = sections.find((section) => section.id === sectionId);
        const trimmed = input.value.trim();
        if (existing?.name === trimmed) {
          this.renamingSectionId = undefined;
          this.render();
          return;
        }
        const nextSections = validateSectionList(
          sections.map((section) =>
            section.id === sectionId ? { ...section, name: input.value } : section,
          ),
        );
        if (!this.adapter.onCommitLayout(items, nextSections)) return;
        this.renamingSectionId = undefined;
        this.render();
      }
    } catch (error) {
      if (errorBox)
        errorBox.textContent = error instanceof Error ? error.message : 'Nom de section invalide.';
    }
  };

  /** Opens the catalogue in place of the list; what it adds goes in `sectionId`. */
  openAdd(sectionId?: string, chosen?: string, family?: string) {
    this.inspector.close();
    this.catalogue.open(
      this.adapter.getSections().find((section) => section.id === sectionId),
      chosen,
      family,
    );
  }

  /** The linking of a plate started or stopped. */
  syncLinking() {
    this.inspector.redraw();
  }

  /** Marks the card waiting for its place. */
  syncCatalogue() {
    this.catalogue.sync();
  }

  dispose() {
    this.shelf.clear();
    this.container.removeEventListener('click', this.preventSectionToggle, true);
    this.container.removeEventListener('click', this.click);
    this.container.removeEventListener('dblclick', this.doubleClick);
    this.container.removeEventListener('submit', this.panelSubmit);
    this.container.removeEventListener('toggle', this.sectionToggled, true);
    this.inspector.dispose();
    this.catalogue.dispose();
    this.container.replaceChildren();
  }
}
