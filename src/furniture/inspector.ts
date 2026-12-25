import type { Level } from '../model/types';
import { captureFocus, quote, restoreFocus } from '../ui/focusKeeper';
import { escapeHtml as esc } from '../ui/format';
import { icon } from '../ui/icons';
import { morph } from '../ui/morph';
import {
  categoryChange,
  categoryClick,
  categoryInput,
  categoryPages,
  depthField,
  initializeCategoryFields,
  keepExactCategoryFields,
  sizeIsDerived,
  syncCategoryFields,
} from './categories/forms';
import { cm, untouched } from './categories/categoryForm';
import { offersAction } from './categories/models';
import type { PlateTarget } from './categories/wall-plate/controls';
import { FurnitureEditorDraft } from './editorDraft';
import {
  checked,
  dimensionsFields,
  disabled,
  NEW_SECTION_VALUE,
  sectionField,
  sectionFromForm,
  syncNewSectionField,
} from './formFields';
import { updateFootprint, updateSamples } from './formPreview';
import { groupMembers } from './groups';
import { measurementsFromForm } from './measurements';
import type { FurnitureItem, FurnitureSection } from './model';
import { CATEGORY_MODELS } from './categories/models';
import { surfaceField, surfaceFromForm } from './surfaceField';

export interface FurnitureInspectorAdapter {
  getItems(): FurnitureItem[];
  getSections(): FurnitureSection[];
  getSelectedId(): string | undefined;
  getLevel(): Level;
  getPlateTargets(): PlateTarget[];
  /** The post of the selected plate being linked by clicking in the house. */
  getLinkingPost?(): number | undefined;
  /** Starts linking a post, or stops. */
  onLinkPost?(id: string, post: number | undefined): void;
  /** One history step; false when the building or storage refused it. */
  onApplyDraft(
    items: FurnitureItem[],
    selectedId: string | undefined,
    sections: FurnitureSection[],
  ): boolean;
  /** Shows a layout in the house without saving it; undefined puts the saved one back. */
  onPreview?(items: FurnitureItem[] | undefined): void;
  onInspect?(open: boolean): void;
  onUndo(): void;
  onRedo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
  onToast(message: string): void;
}

interface Layout {
  items: FurnitureItem[];
  sections: FurnitureSection[];
}
type Control = HTMLInputElement | HTMLSelectElement;

const degrees = (radians: number) =>
  Math.round((((((radians * 180) / Math.PI) % 360) + 360) % 360) * 10) / 10;
const same = (a: Layout, b: Layout) => JSON.stringify(a) === JSON.stringify(b);
const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Cette modification est impossible.';

function invalidText(field: Control) {
  const { min, max, type, step } = field as HTMLInputElement;
  if (field.validity.valueMissing) return 'Ce champ est obligatoire.';
  if (type !== 'number') return `${field.title}.`;
  if (field.validity.stepMismatch) return `Le pas est de ${step.replace('.', ',')}.`;
  return min && max
    ? `Entrez un nombre de ${min.replace('.', ',')} à ${max}.`
    : 'Entrez un nombre.';
}

/**
 * The settings of the selected piece, beside the house. Every change is applied at once, as one
 * history step; a refused one leaves the house as it was and says why under its field.
 */
export class FurnitureInspector {
  readonly root: HTMLElement;
  private id?: string;
  private page = 'main';
  /** The saved layout the form shows. */
  private shown: Layout = { items: [], sections: [] };
  /** The layout « Revenir au départ » returns to. */
  private start: Layout = { items: [], sections: [] };
  private status = document.createElement('p');
  private opener?: string;
  private applying = false;
  private previewing = false;

  constructor(
    private list: HTMLElement,
    private adapter: FurnitureInspectorAdapter,
  ) {
    this.root = document.createElement('section');
    this.root.className = 'furniture-inspector';
    this.root.hidden = true;
    this.status.className = 'furniture-edit-status';
    this.status.setAttribute('role', 'alert');
    list.after(this.root);
    this.root.addEventListener('click', this.click);
    this.root.addEventListener('change', this.change);
    this.root.addEventListener('input', this.input);
    this.root.addEventListener('keydown', this.keydown);
    this.root.addEventListener('submit', this.submit);
  }

  get isOpen() {
    return this.id !== undefined;
  }
  private get form() {
    return this.root.querySelector<HTMLFormElement>('form');
  }
  private get item() {
    return this.shown.items.find((item) => item.id === this.id);
  }

  open(id: string) {
    if (!this.isOpen) this.opener = captureFocus(this.list);
    if (id !== this.id || !this.shows()) {
      if (!this.begin(id)) return;
    } else this.showPage('main');
    this.adapter.onInspect?.(true);
    this.focusDimensions();
  }

  close() {
    if (!this.isOpen) return;
    const id = this.id!;
    this.id = undefined;
    const doc = this.root.ownerDocument;
    const hadFocus = this.root.contains(doc.activeElement);
    if (this.adapter.getLinkingPost?.() !== undefined) this.adapter.onLinkPost?.(id, undefined);
    this.endPreview();
    this.root.hidden = true;
    this.root.replaceChildren();
    this.root.parentElement?.removeAttribute('data-inspecting');
    this.adapter.onInspect?.(false);
    // Keep focus where onInspect placed it (catalogue or canvas) or where the user clicked outside.
    if (hadFocus && (!doc.activeElement || doc.activeElement === doc.body))
      restoreFocus(
        this.list,
        this.opener,
        `[data-furniture-select=${quote(id)}]`,
        '[data-furniture-action="add"]',
      );
    this.opener = undefined;
  }

  /** Shows again what the form says of the house around the piece. */
  redraw() {
    if (this.isOpen && !this.applying) this.refresh();
  }

  /** Follows the selection and the saved layout after a change made elsewhere. */
  sync() {
    if (!this.isOpen || this.applying) return;
    const id = this.adapter.getSelectedId();
    if (!id || !this.adapter.getItems().some((item) => item.id === id)) this.close();
    else if (id !== this.id) this.begin(id);
    else if (this.shows()) this.syncButtons();
    else {
      this.read();
      this.refresh();
    }
  }

  dispose() {
    this.close();
    this.root.remove();
  }

  private shows() {
    return same(this.shown, {
      items: this.adapter.getItems(),
      sections: this.adapter.getSections(),
    });
  }
  private read() {
    this.shown = { items: this.adapter.getItems(), sections: this.adapter.getSections() };
  }

  private begin(id: string): boolean {
    this.endPreview();
    this.read();
    if (!this.shown.items.some((item) => item.id === id)) {
      this.adapter.onToast('Ce meuble n’existe plus.');
      return false;
    }
    const focused = captureFocus(this.root);
    this.id = id;
    this.page = 'main';
    this.start = structuredClone(this.shown);
    this.status.remove();
    this.root.replaceChildren(...this.build().childNodes);
    this.root.hidden = false;
    this.root.scrollIntoView?.({ block: 'start' });
    this.root.parentElement?.setAttribute('data-inspecting', '');
    this.finish();
    if (focused) restoreFocus(this.root, focused);
    return true;
  }

  /** Shows the saved piece again in the controls already on screen. */
  private refresh() {
    this.status.remove();
    const focused = captureFocus(this.root);
    morph(this.root, this.build());
    this.finish();
    if (focused && !this.root.contains(document.activeElement)) restoreFocus(this.root, focused);
  }

  private finish() {
    this.root.setAttribute('aria-label', `Modifier ${this.item!.name}`);
    this.syncButtons();
    updateSamples(this.form!);
  }

  private syncButtons() {
    const set = (name: string, off: boolean) => {
      this.root.querySelector<HTMLButtonElement>(`[data-inspect-action=${name}]`)!.disabled = off;
    };
    set('undo', !this.adapter.canUndo());
    set('redo', !this.adapter.canRedo());
    this.root.querySelector<HTMLElement>('[data-inspect-footer]')!.hidden = same(
      this.shown,
      this.start,
    );
  }

  private build(): HTMLElement {
    const item = this.item!;
    const category = categoryPages(item, {
      targets: this.adapter.getPlateTargets(),
      linking: this.adapter.getLinkingPost?.(),
    });
    const group = this.groupControls(item);
    const pages = [
      ...category.pages.map((page, index) => ({ ...page, id: `category-${index}` })),
      { id: 'placement', title: 'Placement', html: this.placementFields(item) },
      ...(group ? [{ id: 'group', title: 'Ensemble', html: group }] : []),
      { id: 'advanced', title: 'Avancé', html: this.advancedFields(item) },
    ];
    if (!pages.some((page) => page.id === this.page)) this.page = 'main';
    const current = pages.find((page) => page.id === this.page);
    const root = document.createElement('section');
    root.className = this.root.className;
    root.innerHTML = `<header class="furniture-inspector-head"><button type="button" class="btn" data-variant="ghost" data-size="icon-sm" data-inspect-action="back" aria-label="${current ? 'Retour aux réglages du meuble' : 'Retour à la liste'}">${icon('chevron', 18)}</button><h2>${esc(current?.title ?? item.name)}</h2><button type="button" class="btn" data-variant="ghost" data-size="icon-sm" data-inspect-action="undo" aria-label="Annuler la dernière modification" title="Annuler · Ctrl Z">${icon('undo', 16)}</button><button type="button" class="btn" data-variant="ghost" data-size="icon-sm" data-inspect-action="redo" aria-label="Rétablir la modification" title="Rétablir · Ctrl Maj Z">${icon('redo', 16)}</button></header>
      <form class="furniture-edit-form" data-furniture-edit="${esc(item.id)}" data-geometry-locked="${item.locked}" novalidate>
        <div data-page="main">
          <div class="furniture-locked-banner" data-locked-banner${item.locked ? '' : ' hidden'}><span>Meuble verrouillé : dimensions et position sont protégées.</span><button type="button" class="btn" data-variant="outline" data-size="sm" data-inspect-action="unlock">Déverrouiller</button></div>
          ${category.lead}
          <section class="furniture-card-block" aria-label="Taille"><h3>Taille</h3>${category.size}${dimensionsFields(item)}</section>
          ${category.fields}
          <section class="furniture-card-block" aria-label="Aspect"><h3>Aspect</h3><label class="furniture-field furniture-tone-field">Teinte<input name="color" type="color" value="${esc(item.color.toLowerCase())}"></label>${CATEGORY_MODELS[item.kind].fixedSurface ? '' : surfaceField('surface', 'Matière', item.surface)}</section>
          <nav class="furniture-inspector-pages" aria-label="Autres réglages">${pages.map((page) => `<button type="button" data-inspect-page="${page.id}"><span>${page.title}</span>${icon('chevron', 16)}</button>`).join('')}</nav>
          <div class="furniture-inspector-actions">${offersAction(item.kind, 'add-tv') ? '<button type="button" class="btn" data-variant="outline" data-size="sm" data-furniture-action="add-tv">Ajouter une TV dessus</button>' : ''}<button type="button" class="btn" data-variant="outline" data-size="sm" data-furniture-action="duplicate">Dupliquer</button><button type="button" class="btn furniture-delete" data-variant="destructive-ghost" data-size="sm" data-furniture-action="delete">Retirer</button></div>
        </div>
        ${pages.map((page) => `<div data-page="${page.id}">${page.html}</div>`).join('')}
      </form>
      <footer class="furniture-inspector-footer" data-inspect-footer hidden><button type="button" class="btn" data-variant="outline" data-size="sm" data-inspect-action="reset" title="Annule tout ce qui a changé depuis l’ouverture de ces réglages">${icon('reset', 15)} Revenir au départ</button></footer>`;
    for (const page of root.querySelectorAll<HTMLElement>('[data-page]'))
      page.hidden = page.dataset.page !== this.page;
    const form = root.querySelector('form')!;
    initializeCategoryFields(form, item);
    syncCategoryFields(form, item.kind, true);
    updateFootprint(form, item.kind, item);
    return root;
  }

  private placementFields(item: FurnitureItem) {
    const off = disabled(item.locked);
    return `<div class="furniture-field-grid two"><label class="furniture-field">Position X <span>cm</span><input name="x" class="input" type="number" min="-100000" max="100000" step="0.1" value="${cm(item.position[0])}" required${off}></label><label class="furniture-field">Position Z <span>cm</span><input name="z" class="input" type="number" min="-100000" max="100000" step="0.1" value="${cm(item.position[1])}" required${off}></label><label class="furniture-field">Rotation <span>°</span><input name="rotation" class="input" type="number" min="-3600" max="3600" step="0.1" value="${degrees(item.rotation)}" required${off}></label><label class="furniture-field">Hauteur du sol <span>cm</span><input name="elevation" class="input" type="number" min="0" max="2000" step="0.1" value="${cm(item.elevation ?? 0)}" required${off}></label></div>`;
  }

  private advancedFields(item: FurnitureItem) {
    const space = (name: 'front' | 'back' | 'left' | 'right', label: string) =>
      `<label class="furniture-field">${label} <span>cm</span><input name="${name}" class="input" type="number" min="0" max="500" step="any" value="${cm(item.clearances?.[name] ?? 0)}" required></label>`;
    return `<label class="furniture-field">Nom<input name="name" class="input" value="${esc(item.name)}" maxlength="100" required></label>
      ${sectionField(this.shown.sections, item.sectionId)}
      <label class="furniture-lock"><input type="checkbox" class="input" name="locked"${checked(item.locked)}> Verrouiller le meuble</label>
      <section class="furniture-card-block" aria-label="Passage et ouverture"><h3>Passage et ouverture</h3><p class="furniture-form-note">Des distances indicatives, à ajuster à votre usage.</p><div class="furniture-field-grid two">${space('front', 'Devant')}${space('back', 'Derrière')}${space('left', 'À gauche')}${space('right', 'À droite')}</div><div class="furniture-field-grid two"><label class="furniture-field">Ouverture<select name="openingKind" class="select"><option value="none"${!item.opening ? ' selected' : ''}>Aucune</option><option value="hinged"${item.opening?.kind === 'hinged' ? ' selected' : ''}>Porte battante</option><option value="drawer"${item.opening?.kind === 'drawer' ? ' selected' : ''}>Tiroir</option></select></label><label class="furniture-field">Débattement <span>cm</span><input name="reach" class="input" type="number" min="0" max="500" step="any" value="${cm(item.opening?.reach ?? 0.6)}" required></label></div></section>`;
  }

  private groupControls(item: FurnitureItem) {
    const items = this.shown.items;
    const members = groupMembers(items, item.id);
    const candidates = items.filter((other) => !members.some((member) => member.id === other.id));
    if (members.length < 2 && !candidates.length) return '';
    return `<section class="furniture-group-controls" aria-label="Ensemble de meubles"><p class="furniture-form-note">Les meubles d’un ensemble se déplacent et tournent ensemble.</p>${members.length > 1 ? `<strong>${members.length} meubles</strong><ul class="furniture-group-members">${members.map((member) => `<li>${esc(member.name)}</li>`).join('')}</ul><button type="button" class="btn" data-variant="outline" data-size="sm" data-furniture-action="unlink">Séparer les meubles</button>` : ''}${candidates.length ? `<label class="furniture-field">Meuble à ajouter<select data-link-target class="select"><option value="" disabled selected>Choisir un meuble…</option>${candidates.map((other) => `<option value="${esc(other.id)}">${esc(other.name)}</option>`).join('')}</select></label><button type="button" class="btn" data-variant="outline" data-size="sm" data-furniture-action="link">Ajouter à l’ensemble</button>` : ''}</section>`;
  }

  private showPage(id: string) {
    const from = this.page;
    this.page = id;
    this.refresh();
    this.root.scrollIntoView?.({ block: 'start' });
    this.root
      .querySelector<HTMLElement>(
        id === 'main' && from !== 'main'
          ? `[data-inspect-page="${from}"]`
          : '[data-inspect-action=back]',
      )
      ?.focus();
  }

  private back() {
    if (this.page === 'main') this.close();
    else this.showPage('main');
  }

  private focusDimensions() {
    const plate = this.root.querySelector<HTMLElement>('fieldset:enabled [data-plate-post]');
    if (plate) {
      plate.focus({ preventScroll: true });
      return;
    }
    const input = this.root.querySelector<HTMLInputElement>(
      '[data-tv-fields] input:not(:disabled), input[name="width"]:not(:disabled)',
    );
    // On a phone, the keyboard would hide the house this panel is there to show.
    const touch = globalThis.matchMedia?.('(pointer: coarse)').matches;
    const target =
      (!touch && input) || this.root.querySelector<HTMLElement>('[data-inspect-action=back]')!;
    target.focus({ preventScroll: true });
    if (target === input) input.select();
  }

  /** Says why nothing changed, under `field` when there is one. */
  private refuse(message: string, field?: Control) {
    const typed =
      field && ['number', 'text'].includes(field.type) && field.value
        ? `« ${field.value} » refusé. `
        : '';
    const name = field?.name;
    this.refresh();
    this.status.textContent = typed + message;
    const shown = name ? (this.form!.elements.namedItem(name) as HTMLElement | null) : null;
    const anchor =
      shown?.closest('.furniture-field-grid') ?? shown?.closest('.furniture-field') ?? undefined;
    if (anchor) anchor.after(this.status);
    else this.root.querySelector(`[data-page="${this.page}"]`)!.append(this.status);
    this.status.scrollIntoView?.({ block: 'nearest' });
  }

  private draft() {
    return new FurnitureEditorDraft(
      this.shown.items,
      this.adapter.getLevel(),
      this.id!,
      this.shown.sections,
    );
  }

  /** Applies the form; `field` is the control that asked for it. False when it was refused. */
  private commit(field?: Control): boolean {
    this.status.remove();
    const form = this.form!;
    if (!form.checkValidity()) {
      // A stored value may predate today's limits: only what the visitor typed is refused.
      const invalid = ([...form.elements] as Control[]).find(
        (control) => control.willValidate && !control.validity.valid && !untouched(control),
      );
      if (invalid) {
        this.refuse(invalidText(invalid), invalid);
        return false;
      }
    }
    return this.apply((draft) => this.stage(draft, form), field);
  }

  private apply(change: (draft: FurnitureEditorDraft) => void, field?: Control): boolean {
    this.applying = true;
    try {
      const draft = this.draft();
      change(draft);
      const next = { items: draft.items, sections: draft.sections };
      if (same(next, this.shown)) {
        this.endPreview();
        return true;
      }
      if (!this.adapter.onApplyDraft(next.items, draft.selectedId, next.sections)) {
        this.endPreview();
        this.refuse('Modification refusée.', field);
        return false;
      }
      this.previewing = false;
      this.read();
      if (draft.selectedId === this.id) this.refresh();
      return true;
    } catch (error) {
      this.endPreview();
      this.refuse(errorText(error), field);
      return false;
    } finally {
      this.applying = false;
    }
  }

  private stage(draft: FurnitureEditorDraft, form: HTMLFormElement) {
    const item = draft.selected!;
    const data = new FormData(form);
    const value = (key: string, fallback: number) =>
      data.has(key) ? Number(data.get(key)) : fallback;
    const openingKind = String(data.get('openingKind'));
    // Displayed centimetres are rounded for readability. Untouched controls must
    // preserve the original metres, particularly for objects flush against a wall.
    const unchanged = (name: string) => {
      const field = form.elements.namedItem(name) as Control | null;
      return !field || untouched(field);
    };
    const spaced = (name: string, stored?: number) =>
      unchanged(name) && stored !== undefined ? stored : value(name, 0) / 100;
    const next = {
      ...item,
      name: String(data.get('name')).trim(),
      // Colour is not geometry: a locked piece can still be repainted.
      color: String(data.get('color')),
      // A locked piece keeps its geometry, already copied from the item.
      ...(item.locked ? {} : measurementsFromForm(data, item.kind)),
      position: [
        value('x', item.position[0] * 100) / 100,
        value('z', item.position[1] * 100) / 100,
      ],
      rotation: (value('rotation', degrees(item.rotation)) * Math.PI) / 180,
      locked: data.get('locked') === 'on',
      opening:
        openingKind === 'none'
          ? undefined
          : {
              kind: openingKind as 'hinged' | 'drawer',
              reach: spaced('reach', item.opening?.reach),
            },
    } as FurnitureItem;
    if (!sizeIsDerived(item.kind) && unchanged('width')) next.width = item.width;
    if (unchanged('height')) next.height = item.height;
    if (unchanged('elevation')) next.elevation = item.elevation;
    if (!keepExactCategoryFields(next, item, unchanged, form) && unchanged('depth'))
      next.depth = depthField(item.kind).value?.(item) ?? item.depth;
    // The colour control reports lowercase hex: an untouched one keeps the stored spelling.
    if (unchanged('color')) next.color = item.color;
    // Like colour, the material is not geometry: a locked piece can change it.
    const surface = surfaceFromForm(data.get('surface'));
    if (surface) next.surface = surface;
    else delete next.surface;
    let sections = draft.sections;
    // A new section waits for its name; until then the piece stays where it was.
    if (data.get('sectionId') !== NEW_SECTION_VALUE || String(data.get('newSectionName')).trim()) {
      const { sectionId, created } = sectionFromForm(data, sections);
      if (created) sections = [...sections, created];
      if (sectionId) next.sectionId = sectionId;
      else delete next.sectionId;
    }
    if (unchanged('x')) next.position[0] = item.position[0];
    if (unchanged('z')) next.position[1] = item.position[1];
    if (unchanged('rotation')) next.rotation = item.rotation;
    if (!(['front', 'back', 'left', 'right'] as const).every(unchanged))
      next.clearances = {
        front: spaced('front', item.clearances?.front),
        back: spaced('back', item.clearances?.back),
        left: spaced('left', item.clearances?.left),
        right: spaced('right', item.clearances?.right),
      };
    if (unchanged('openingKind') && unchanged('reach')) next.opening = item.opening;
    draft.update(next, sections);
  }

  /** The colour being picked, in the house before it is chosen. */
  private preview(form: HTMLFormElement) {
    if (!this.adapter.onPreview) return;
    try {
      const draft = this.draft();
      this.stage(draft, form);
      this.adapter.onPreview(draft.items);
      this.previewing = true;
    } catch {
      // The commit will say what is wrong.
    }
  }
  private endPreview() {
    if (this.previewing) this.adapter.onPreview?.(undefined);
    this.previewing = false;
  }

  private input = (event: Event) => {
    const field = event.target as HTMLInputElement;
    const form = this.form!;
    const kind = this.item!.kind;
    categoryInput(form, kind, field.name);
    syncCategoryFields(form, kind);
    if (field.type === 'color') {
      updateSamples(form);
      this.preview(form);
    }
    if (field.type === 'number') updateFootprint(form, kind);
  };

  private change = (event: Event) => {
    const field = event.target as HTMLInputElement;
    if (!field.name) return;
    const form = this.form!;
    categoryChange(form, this.item!.kind, field);
    if (field.name === 'sectionId') {
      syncNewSectionField(form);
      (form.elements.namedItem('newSectionName') as HTMLInputElement).required = false;
      if (field.value === NEW_SECTION_VALUE) return;
    }
    this.commit(field);
  };

  private submit = (event: Event) => {
    event.preventDefault();
    const active = document.activeElement as Control | null;
    this.commit(active?.name && this.form!.contains(active) ? active : undefined);
  };

  private keydown = (event: KeyboardEvent) => {
    const field = event.target as Control;
    const typing = field.localName === 'input' && field.type !== 'checkbox' && !untouched(field);
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (this.adapter.getLinkingPost?.() !== undefined)
        this.adapter.onLinkPost?.(this.id!, undefined);
      else if (typing) {
        this.endPreview();
        this.refresh();
      } else this.back();
      return;
    }
    const key = event.key.toLowerCase();
    // Outside the form's fields the page's own shortcut answers; while typing, the browser's.
    if (typing || !field.closest('input, select') || event.altKey) return;
    if (!(event.ctrlKey || event.metaKey) || (key !== 'z' && key !== 'y')) return;
    event.preventDefault();
    if (key === 'y' || event.shiftKey) this.adapter.onRedo();
    else this.adapter.onUndo();
  };

  private click = (event: Event) => {
    const target = event.target as HTMLElement;
    const form = this.form;
    if (!form) return;
    const link = target.closest<HTMLButtonElement>('[data-plate-link]');
    const linking = this.adapter.getLinkingPost?.();
    if (link) {
      const post = Number(link.dataset.plateLink);
      this.adapter.onLinkPost?.(this.id!, post === linking ? undefined : post);
      return;
    }
    // A box ticked in the list links too; its `change` comes after this click.
    if (linking !== undefined && !target.closest('label, input, select, summary'))
      this.adapter.onLinkPost?.(this.id!, undefined);
    if (form.contains(target) && categoryClick(target, form, this.item!.kind)) {
      this.commit();
      // A removed row takes the focused button with it.
      if (!this.root.contains(document.activeElement))
        this.root.querySelector<HTMLElement>('[data-inspect-action=back]')?.focus();
      return;
    }
    const page = target.closest<HTMLElement>('[data-inspect-page]')?.dataset.inspectPage;
    if (page) {
      this.showPage(page);
      return;
    }
    const action = target.closest<HTMLElement>('[data-inspect-action]')?.dataset.inspectAction;
    if (action === 'back') this.back();
    else if (action === 'undo') this.adapter.onUndo();
    else if (action === 'redo') this.adapter.onRedo();
    else if (action === 'reset') this.reset();
    else if (action === 'unlock') {
      (form.elements.namedItem('locked') as HTMLInputElement).checked = false;
      this.commit();
    } else {
      const command = target.closest<HTMLElement>('[data-furniture-action]');
      if (command) this.act(command.dataset.furnitureAction!);
    }
  };

  private reset() {
    const { items, sections } = this.start;
    this.endPreview();
    this.applying = true;
    let done = false;
    try {
      done = this.adapter.onApplyDraft(items, this.id, sections);
    } finally {
      this.applying = false;
    }
    if (!done) return;
    this.read();
    this.refresh();
    this.root.querySelector<HTMLElement>('[data-inspect-action=back]')?.focus();
  }

  /** Dupliquer, Retirer, Ajouter une TV and the links of the piece. */
  private act(action: string) {
    const other = this.root.querySelector<HTMLSelectElement>('[data-link-target]')?.value;
    if (action === 'link' && !other) {
      this.refuse('Choisissez le meuble à ajouter à l’ensemble.');
      return;
    }
    // What is typed counts first, or the refresh would lose it.
    if (!this.commit()) return;
    let next: string | undefined;
    const done = this.apply((draft) => {
      if (action === 'link') draft.link(other!);
      else if (action === 'unlink') draft.unlink();
      else if (action === 'duplicate') draft.duplicate();
      else if (action === 'add-tv') draft.addTelevision();
      else if (action === 'delete') draft.remove();
      next = draft.selectedId;
    });
    if (!done) return;
    if (action === 'delete') {
      this.close();
      this.adapter.onToast('Meuble retiré. Annulez avec Ctrl Z.');
    } else if (next && next !== this.id) {
      this.begin(next);
      this.adapter.onToast('Vous réglez maintenant le nouveau meuble. Ctrl Z l’enlève.');
    }
  }
}
