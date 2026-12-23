import './panel.css';
import type { Level, Point2, Room } from '../model/types';
import { escapeHtml as esc, number } from '../ui/format';
import { icon } from '../ui/icons';
import { captureFocus, quote, restoreFocus } from '../ui/focusKeeper';
import { updateFootprint, updateSamples } from './formPreview';
import { measurementsFromForm } from './measurements';
import { groupMembers } from './groups';
import { surfaceField, surfaceFromForm } from './surfaceField';
import { FurnitureEditorDraft } from './editorDraft';
import {
  categoryChange,
  categoryClick,
  categoryFields,
  categoryInput,
  categorySizeFields,
  depthField,
  initializeCategoryFields,
  keepExactCategoryFields,
  resetCategoryFields,
  sizeIsDerived,
  syncCategoryFields,
} from './categories/forms';
import { categoryPreset, offersAction } from './categories/models';
import type { PlateTarget } from './categories/wall-plate/controls';
import type { Picture } from './thumbnail';
import {
  createFurniture,
  createFurnitureSection,
  deleteFurnitureSection,
  FURNITURE_CATEGORIES,
  MAX_FURNITURE_SECTIONS,
  minFurnitureDimension,
  validateSectionList,
  type FurnitureItem,
  type FurnitureSection,
} from './model';

export interface FurniturePanelAdapter {
  getItems(): FurnitureItem[];
  getSections(): FurnitureSection[];
  getSelectedId(): string | undefined;
  getLevel(): Level;
  /** What the level's switches and shutter controls can operate. */
  getPlateTargets(): PlateTarget[];
  getAddPosition?(): Point2;
  getAddRoomName?(): string | undefined;
  onAdd(item: FurnitureItem, linkedTo?: string, newSection?: FurnitureSection): void;
  /** Lets the visitor click where the piece goes. */
  onPlace(item: FurnitureItem, newSection?: FurnitureSection): void;
  /** A kind as it stands in the house; none without a 3D engine. */
  drawPicture?(kind: FurnitureItem['kind'], width: number, height: number): Picture;
  onUpdate(item: FurnitureItem): boolean | undefined;
  onApplyDraft(
    items: FurnitureItem[],
    selectedId: string | undefined,
    sections: FurnitureSection[],
  ): boolean;
  onCommitLayout(items: FurnitureItem[], sections: FurnitureSection[]): boolean;
  onDelete(id: string): void;
  onDuplicate(id: string): void;
  onLink(id: string, otherId: string): void;
  onUnlink(id: string): void;
  onSelect(id: string | undefined): void;
  onEdit(id: string): void;
  onUndo(): void;
  onRedo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
  onOverlays(options: { distances: boolean; clearances: boolean; openings: boolean }): void;
  getChecks(): { itemId: string; severity: 'warning' | 'error'; message: string }[];
  onToast(message: string): void;
  onDialogState?(open: boolean): void;
}

const editStatusClass =
  'furniture-edit-status mt-3 empty:hidden rounded-[var(--radius-sm)] border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3 py-2.5 text-[13px] leading-[1.5] text-[var(--danger)] data-[tone=notice]:border-[var(--line)] data-[tone=notice]:bg-[var(--surface-soft)] data-[tone=notice]:text-[var(--ink)]';
const cm = (meters: number) => Math.round(meters * 1000) / 10;
const degrees = (radians: number) =>
  Math.round((((((radians * 180) / Math.PI) % 360) + 360) % 360) * 10) / 10;

function checked(value: boolean) {
  return value ? ' checked' : '';
}
function disabled(value: boolean) {
  return value ? ' disabled' : '';
}

const NEW_SECTION_VALUE = '__new__';

/** Category offered first when adding a piece to a room of this usage. */
const ROOM_DEFAULT_CATEGORY: Partial<Record<Room['kind'], FurnitureItem['kind']>> = {
  bedroom: 'bed',
  bathroom: 'shower',
};

function sectionField(sections: FurnitureSection[], selectedSectionId?: string) {
  const options = sections
    .map(
      (section) =>
        `<option value="${esc(section.id)}"${section.id === selectedSectionId ? ' selected' : ''}>${esc(section.name)}</option>`,
    )
    .join('');
  return `<div class="furniture-section-picker"><label class="furniture-field">Section<select name="sectionId" class="select"><option value=""${!selectedSectionId ? ' selected' : ''}>Aucune section</option>${options}<option value="${NEW_SECTION_VALUE}">+ Nouvelle section…</option></select></label><label class="furniture-field" data-new-section-field hidden>Nom de la nouvelle section<input name="newSectionName" class="input" maxlength="60" placeholder="Ex. Salon, Coin nuit…" disabled></label></div>`;
}

function syncNewSectionField(form: HTMLFormElement) {
  const select = form.elements.namedItem('sectionId') as HTMLSelectElement | null;
  const row = form.querySelector<HTMLElement>('[data-new-section-field]');
  const input = form.elements.namedItem('newSectionName') as HTMLInputElement | null;
  if (!select || !row || !input) return;
  const creating = select.value === NEW_SECTION_VALUE;
  row.hidden = !creating;
  input.disabled = !creating;
  input.required = creating;
  if (creating) input.focus();
  else input.value = '';
}

/** Every kind by its picture, grouped by room. */
function catalogue(selected: FurnitureItem['kind']) {
  const groups = FURNITURE_CATEGORIES.map(
    ({ title, kinds }) =>
      `<div role="group" aria-label="${esc(title)}"><h3>${esc(title)}</h3><div class="furniture-catalogue-cards">${kinds
        .map(
          (kind) =>
            `<label class="furniture-card"><input type="radio" name="kind" value="${kind}"${checked(kind === selected)}><canvas data-picture="${kind}" width="${PICTURE.width}" height="${PICTURE.height}" aria-hidden="true"></canvas><span>${categoryPreset(kind).label}</span></label>`,
        )
        .join('')}</div></div>`,
  );
  return `<fieldset class="furniture-catalogue"><legend>Type de meuble</legend><div class="furniture-catalogue-list">${groups.join('')}</div></fieldset>`;
}

/** In canvas pixels: twice the size on screen, for sharp edges. */
const PICTURE = { width: 176, height: 128 };

/** Exact dimensions; a category's own size fields may fold them away. */
function dimensionsFields(item: FurnitureItem) {
  const minCm = minFurnitureDimension(item.kind) * 100;
  const depth = depthField(item.kind);
  return `<div data-footprint class="mx-auto w-fit text-[var(--green)]" hidden></div><details class="furniture-dimensions mt-2.5" data-dimensions open><summary class="min-h-9 cursor-pointer px-0 py-2 text-[13px]" hidden>Dimensions exactes (facultatif)</summary><div class="furniture-field-grid"><label class="furniture-field">Largeur <span>cm</span><input name="width" class="input" type="number" min="${minCm}" max="2000" step="0.1" value="${cm(item.width)}" required${disabled(item.locked)}></label><label class="furniture-field"><span data-depth-label>${depth.label}</span><span>cm</span><input name="depth" class="input" type="number" min="${minCm}" max="2000" step="0.1" value="${cm(depth.value?.(item) ?? item.depth)}" required${disabled(item.locked)}></label><label class="furniture-field">Hauteur <span>cm</span><input name="height" class="input" type="number" min="${minCm}" max="1000" step="0.1" value="${cm(item.height)}" required${disabled(item.locked)}></label></div></details>`;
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
  private dialog: HTMLDialogElement;
  private overlays = { distances: true, clearances: false, openings: false };
  private editDialog: HTMLDialogElement;
  private draft?: FurnitureEditorDraft;
  /** Control that opened the open popup, so closing it hands focus back. */
  private opener?: string;
  /** The catalogue's pictures, drawn once per visit. */
  private pictures = new Map<FurnitureItem['kind'], Picture>();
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
    this.dialog = document.createElement('dialog');
    this.dialog.className = 'furniture-dialog w-[600px] bg-[var(--surface)] text-[var(--ink)]';
    this.dialog.setAttribute('aria-labelledby', 'furniture-add-title');
    document.body.append(this.dialog);
    container.addEventListener('click', this.preventSectionToggle, true);
    container.addEventListener('click', this.click);
    container.addEventListener('dblclick', this.doubleClick);
    container.addEventListener('change', this.change);
    container.addEventListener('input', this.measurementInput);
    container.addEventListener('submit', this.panelSubmit);
    container.addEventListener('toggle', this.sectionToggled, true);
    this.dialog.addEventListener('click', this.dialogClick);
    this.dialog.addEventListener('change', this.dialogChange);
    this.dialog.addEventListener('input', this.measurementInput);
    this.dialog.addEventListener('submit', this.submitAdd);
    this.dialog.addEventListener('invalid', this.revealInvalid, true);
    this.dialog.addEventListener('close', this.dialogClosed);
    this.editDialog = document.createElement('dialog');
    this.editDialog.className =
      'furniture-dialog furniture-edit-dialog w-[600px] bg-[var(--surface)] text-[var(--ink)]';
    this.editDialog.setAttribute('aria-labelledby', 'furniture-edit-title');
    document.body.append(this.editDialog);
    this.editDialog.addEventListener('click', this.editClick);
    this.editDialog.addEventListener('change', this.change);
    this.editDialog.addEventListener('input', this.measurementInput);
    this.editDialog.addEventListener('submit', this.submitDetails);
    this.editDialog.addEventListener('invalid', this.revealInvalid, true);
    this.editDialog.addEventListener('close', this.editClosed);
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
    const itemRow = (item: FurnitureItem) =>
      `<div class="furniture-item${item.id === selectedId ? ' selected' : ''}"><button type="button" class="furniture-item-select" data-furniture-select="${esc(item.id)}" aria-pressed="${item.id === selectedId}"><span class="furniture-item-swatch" style="background:${/^#[a-f\d]{6}$/i.test(item.color) ? item.color : '#a5a18a'}"></span><span class="furniture-item-copy">${esc(item.name)}<small>${[item.width, item.depth, item.height].map((side) => number(cm(side), 0, 1)).join(' × ')} cm</small></span><span class="furniture-item-state">${item.locked ? '🔒' : ''}${checks.some((check) => check.itemId === item.id && check.severity === 'error') ? '<span class="furniture-alert-dot" title="Un conflit est à vérifier">!</span>' : ''}</span></button><button type="button" class="furniture-item-edit" data-furniture-edit-id="${esc(item.id)}" aria-label="Modifier ${esc(item.name)}" title="Modifier">${icon('edit', 15)}</button></div>`;
    const validSectionIds = new Set(sections.map((section) => section.id));
    const ungrouped = items.filter(
      (item) => !item.sectionId || !validSectionIds.has(item.sectionId),
    );
    const listHtml =
      sections.length === 0
        ? items.length
          ? `<div class="furniture-items" role="group" aria-label="Meubles présents dans ce niveau">${items.map(itemRow).join('')}</div>`
          : '<p class="furniture-empty">Ajoutez un premier meuble, puis déplacez-le dans la maison pour essayer votre idée.</p>'
        : `${ungrouped.length ? `<div class="furniture-items" role="group" aria-label="Meubles sans section">${ungrouped.map(itemRow).join('')}</div>` : ''}${sections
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
                  ? `<div class="furniture-items" role="group" aria-label="${esc(section.name)}">${sectionItems.map(itemRow).join('')}</div>`
                  : '<p class="furniture-section-empty">Aucun meuble dans cette section.</p>'
              }</div></details>`;
            })
            .join('')}`;
    const createSectionForm = this.creatingSection
      ? `<form class="furniture-section-form" data-section-create-form><label>Nom de la section<input name="sectionName" class="input" maxlength="60" required placeholder="Ex. Salon, Coin nuit…"></label><div class="furniture-section-form-error" role="status"></div><div class="furniture-section-form-actions"><button type="button" class="btn" data-variant="outline" data-size="sm" data-furniture-action="cancel-section">Annuler</button><button type="submit" class="btn" data-size="sm">Créer</button></div></form>`
      : '';
    this.container.innerHTML = `
      <div class="furniture-heading"><div class="eyebrow">Aménagement</div><div class="furniture-history"><button type="button" class="btn" data-variant="outline" data-size="icon-sm" data-furniture-action="undo" aria-label="Annuler la dernière modification" title="Annuler · Ctrl Z"${disabled(!this.adapter.canUndo())}>↶</button><button type="button" class="btn" data-variant="outline" data-size="icon-sm" data-furniture-action="redo" aria-label="Rétablir la modification" title="Rétablir · Ctrl Maj Z"${disabled(!this.adapter.canRedo())}>↷</button></div></div>
      <div class="furniture-actions-row"><button type="button" class="btn furniture-add" data-furniture-action="add">${icon('plus', 17)} Ajouter un meuble</button><button type="button" class="btn furniture-add-section" data-variant="outline" data-furniture-action="add-section"${sections.length >= MAX_FURNITURE_SECTIONS ? ' disabled title="Limite de 30 sections atteinte"' : ''}>+ Section</button></div>
      ${createSectionForm}
      ${listHtml}
      ${
        items.length
          ? `<fieldset class="furniture-overlays"><legend>Repères</legend><label><input type="checkbox" class="input" data-furniture-overlay="distances"${checked(this.overlays.distances)}> Distances aux murs</label><label><input type="checkbox" class="input" data-furniture-overlay="clearances"${checked(this.overlays.clearances)}> Espaces de passage</label><label><input type="checkbox" class="input" data-furniture-overlay="openings"${checked(this.overlays.openings)}> Ouvertures des meubles</label></fieldset>${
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
            }`
          : ''
      }
    `;
    // A disabled Annuler/Rétablir cannot keep focus: Ajouter is the nearest stable control.
    if (focused) restoreFocus(this.container, focused, '[data-furniture-action="add"]');
  }

  get overlayOptions() {
    return { ...this.overlays };
  }

  private details(item: FurnitureItem) {
    const sections = this.draft?.sections ?? this.adapter.getSections();
    return `<section class="furniture-detail" aria-label="Réglages du meuble">
      <form id="furniture-edit-form" class="furniture-edit-form" data-furniture-edit="${esc(item.id)}" data-geometry-locked="${item.locked}">
        <div class="furniture-locked-banner mb-3 flex items-center justify-between gap-2.5 rounded-[var(--radius-sm)] border border-[var(--warning-border)] bg-[var(--warning-soft)] px-3 py-[9px] text-[12.5px] text-[var(--warning)]" data-locked-banner${item.locked ? '' : ' hidden'}><span>Meuble verrouillé : dimensions et position sont protégées.</span><button type="button" class="btn" data-variant="outline" data-size="sm" data-unlock-now>Déverrouiller</button></div>
        <label class="furniture-field">Nom<input name="name" class="input" value="${esc(item.name)}" maxlength="100" required></label>
        <label class="furniture-field furniture-tone-field">Teinte du volume<input name="color" type="color" value="${esc(item.color.toLowerCase())}"></label>
        ${surfaceField('surface', 'Matière', item.surface)}
        ${sectionField(sections, item.sectionId)}
        ${categorySizeFields(item)}${dimensionsFields(item)}
        ${categoryFields(item, this.adapter.getPlateTargets())}
        <details class="furniture-placement mt-4 border-t border-[var(--line)] pt-2"><summary class="min-h-9 cursor-pointer px-0 py-2 text-[13px] font-[550] text-[var(--ink)]">Placement et options</summary>
        <label class="furniture-field">Hauteur de pose au-dessus du sol <span>cm</span><input name="elevation" class="input" type="number" min="0" max="2000" step="0.1" value="${cm(item.elevation ?? 0)}"${disabled(item.locked)}></label>
        <div class="furniture-field-grid"><label class="furniture-field">Position X <span>cm</span><input name="x" class="input" type="number" min="-100000" max="100000" step="0.1" value="${cm(item.position[0])}" required${disabled(item.locked)}></label><label class="furniture-field">Position Z <span>cm</span><input name="z" class="input" type="number" min="-100000" max="100000" step="0.1" value="${cm(item.position[1])}" required${disabled(item.locked)}></label><label class="furniture-field">Rotation <span>°</span><input name="rotation" class="input" type="number" min="-3600" max="3600" step="0.1" value="${degrees(item.rotation)}" required${disabled(item.locked)}></label></div>
        <details class="furniture-advanced mt-2.5"${this.editDialog.querySelector<HTMLDetailsElement>('.furniture-advanced')?.open ? ' open' : ''}><summary class="min-h-[26px] cursor-pointer text-[13px] font-[550] text-[var(--ink)]">Passage et ouverture</summary><p class="text-xs leading-[1.65] text-[var(--muted-foreground)]">Les distances sont proposées pour tester votre aménagement ; ajustez-les à votre usage.</p><div class="furniture-field-grid"><label class="furniture-field">Devant <span>cm</span><input name="front" class="input" type="number" min="0" max="500" step="any" value="${cm(item.clearances?.front ?? 0)}"></label><label class="furniture-field">Derrière <span>cm</span><input name="back" class="input" type="number" min="0" max="500" step="any" value="${cm(item.clearances?.back ?? 0)}"></label><label class="furniture-field">À gauche <span>cm</span><input name="left" class="input" type="number" min="0" max="500" step="any" value="${cm(item.clearances?.left ?? 0)}"></label><label class="furniture-field">À droite <span>cm</span><input name="right" class="input" type="number" min="0" max="500" step="any" value="${cm(item.clearances?.right ?? 0)}"></label></div><div class="furniture-field-grid two"><label class="furniture-field">Ouverture<select name="openingKind" class="select"><option value="none"${!item.opening ? ' selected' : ''}>Aucune</option><option value="hinged"${item.opening?.kind === 'hinged' ? ' selected' : ''}>Porte battante</option><option value="drawer"${item.opening?.kind === 'drawer' ? ' selected' : ''}>Tiroir</option></select></label><label class="furniture-field">Débattement <span>cm</span><input name="reach" class="input" type="number" min="0" max="500" step="any" value="${cm(item.opening?.reach ?? 0.6)}"></label></div></details>
        <label class="furniture-lock"><input type="checkbox" class="input" name="locked"${checked(item.locked)}> Verrouiller le meuble</label>
        </details>
      </form>
      <div data-group-controls>${this.groupControls(item)}</div>
      <div class="${editStatusClass}" role="status"></div>
      <div class="furniture-dialog-footer sticky bottom-[-24px] z-[4] mt-[21px] flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] bg-[var(--surface)] pb-3 pt-4 [box-shadow:0_-8px_10px_var(--surface),0_24px_0_var(--surface)]"><div class="furniture-footer-actions flex flex-wrap gap-1">${offersAction(item.kind, 'add-tv') ? '<button type="button" class="btn" data-variant="ghost" data-size="sm" data-furniture-action="add-tv">Ajouter une TV dessus</button>' : ''}<button type="button" class="btn" data-variant="ghost" data-size="sm" data-furniture-action="duplicate">Dupliquer</button><button type="button" data-furniture-action="delete" class="btn furniture-delete" data-variant="destructive-ghost" data-size="sm">Retirer le meuble</button></div><div class="furniture-footer-submit ml-auto flex items-center gap-2"><button type="button" class="btn furniture-cancel" data-variant="outline" data-edit-close>Annuler</button><button class="btn primary-button" type="submit" form="furniture-edit-form">Enregistrer</button></div></div></section>`;
  }

  private dimensionsInput() {
    return this.editDialog.querySelector<HTMLInputElement>(
      '[data-tv-fields]:not([hidden]) input:not(:disabled), input[name="width"]:not(:disabled), input[name="locked"]',
    );
  }

  focusDimensions() {
    const input = this.dimensionsInput();
    if (input && input !== document.activeElement) input.focus({ preventScroll: true });
    if (input?.type === 'number') input.select();
  }

  private groupControls(item: FurnitureItem) {
    const items = this.draft?.items ?? this.adapter.getItems();
    const members = groupMembers(items, item.id);
    const candidates = items.filter((other) => !members.some((member) => member.id === other.id));
    if (members.length < 2 && !candidates.length) return '';
    return `<section class="furniture-group-controls mt-4 rounded-[var(--radius-md)] border border-[var(--line)] bg-[var(--surface-subtle)] p-3.5 text-[13px] leading-[1.6]" aria-label="Ensemble de meubles"><div class="furniture-group-heading flex flex-wrap items-center justify-between gap-2"><strong>Ensemble</strong><span class="badge rounded-full bg-[var(--surface-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--green)]" data-variant="secondary">${members.length > 1 ? `${members.length} meubles` : 'Meuble indépendant'}</span></div>${members.length > 1 ? `<ul class="furniture-group-members my-3 flex flex-wrap gap-1.5 list-none p-0">${members.map((m) => `<li class="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface)] px-[9px] py-[5px] [overflow-wrap:anywhere]">${icon('cube', 15)}<span>${esc(m.name)}</span></li>`).join('')}</ul><button type="button" class="btn" data-variant="outline" data-size="sm" data-furniture-action="unlink">Séparer les meubles</button>` : ''}<p class="furniture-group-note mb-0 mt-2.5 text-xs text-[var(--muted-foreground)]">Déplacement et rotation ensemble. Les changements seront appliqués avec Enregistrer.</p>${candidates.length ? ` <details class="furniture-linker"${this.editDialog.querySelector<HTMLDetailsElement>('.furniture-linker')?.open ? ' open' : ''}><summary class="min-h-9 cursor-pointer px-0 py-1.5 font-[550]">Lier à un autre meuble</summary><div class="furniture-link-row mt-3 flex flex-wrap items-end gap-2.5"><label class="furniture-field min-w-0 grow basis-[190px]">Meuble à ajouter<select data-link-target class="select"><option value="" disabled selected>Choisir un meuble…</option>${candidates.map((other) => `<option value="${esc(other.id)}">${esc(other.name)}</option>`).join('')}</select></label><button type="button" class="btn" data-variant="outline" data-furniture-action="link">Ajouter à l’ensemble</button></div></details>` : ''}</section>`;
  }

  openEdit(id: string) {
    try {
      this.draft = new FurnitureEditorDraft(
        this.adapter.getItems(),
        this.adapter.getLevel(),
        id,
        this.adapter.getSections(),
      );
      this.opener ??= captureFocus(this.container);
      if (this.dialog.open) this.dialog.close();
      this.renderDraft();
      if (!this.editDialog.open) {
        // showModal then focuses this field itself, sparing a second style and layout pass.
        this.dimensionsInput()?.setAttribute('autofocus', '');
        this.editDialog.showModal();
      }
      this.adapter.onDialogState?.(true);
      this.focusDimensions();
    } catch (error) {
      this.adapter.onToast(
        error instanceof Error ? error.message : 'Impossible d’ouvrir ce meuble.',
      );
    }
  }

  private renderDraft(message = '', tone: 'error' | 'notice' = 'error') {
    const item = this.draft?.selected;
    const focused = captureFocus(this.editDialog);
    this.editDialog.innerHTML = `<div class="furniture-dialog-heading mb-4 flex items-center justify-between gap-3"><h2 id="furniture-edit-title" class="m-0 text-[20px]">${item ? `Modifier ${esc(item.name)}` : 'Retirer le meuble'}</h2><button type="button" class="btn icon-button" data-variant="ghost" data-size="icon-sm" data-edit-close aria-label="Fermer">${icon('close', 20)}</button></div>${item ? this.details(item) : '<p>Le meuble sera retiré lorsque vous enregistrerez.</p><div class="${editStatusClass}" role="status"></div><div class="furniture-dialog-footer sticky bottom-[-24px] z-[4] mt-[21px] flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] bg-[var(--surface)] pb-3 pt-4 [box-shadow:0_-8px_10px_var(--surface),0_24px_0_var(--surface)]"><button type="button" class="btn furniture-cancel" data-variant="outline" data-edit-close>Annuler</button><button type="button" class="btn primary-button" data-save-draft>Enregistrer</button></div>'}`;
    if (item) {
      const form = this.editDialog.querySelector<HTMLFormElement>('form')!;
      initializeCategoryFields(form, item);
      syncCategoryFields(form, item.kind, true);
      updateFootprint(form, item.kind, item);
      updateSamples(form);
    }
    this.setEditStatus(message, tone);
    if (focused && !restoreFocus(this.editDialog, focused)) this.focusDimensions();
  }

  private setEditStatus(message: string, tone: 'error' | 'notice' = 'error') {
    const status = this.editDialog.querySelector<HTMLElement>('.furniture-edit-status');
    if (status) {
      status.textContent = message;
      status.dataset.tone = tone;
      if (message) status.scrollIntoView?.({ block: 'nearest' });
    }
  }

  private editClick = (event: Event) => {
    const target = event.target as HTMLElement;
    if (target.closest('[data-unlock-now]')) {
      const box = this.editDialog.querySelector<HTMLInputElement>('input[name="locked"]');
      if (box && box.checked) {
        box.checked = false;
        box.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return;
    }
    if (target.closest('[data-edit-close]')) {
      this.editDialog.close();
      return;
    }
    if ((event.target as HTMLElement).closest('[data-save-draft]')) {
      this.saveDraft();
      return;
    }
    this.click(event);
  };

  private editClosed = () => {
    if (this.editDialog.open) return;
    this.draft = undefined;
    this.dialogClosed();
  };

  private doubleClick = (event: Event) => {
    const id = (event.target as HTMLElement).closest<HTMLElement>('[data-furniture-select]')
      ?.dataset.furnitureSelect;
    if (id) this.adapter.onEdit(id);
  };

  private categoryClick(target: HTMLElement): boolean {
    const form = target.closest<HTMLFormElement>('form');
    return !!form && categoryClick(target, form, this.formKind(form));
  }

  /** The add dialog names its category; the edit dialog shows a stored piece. */
  private formKind(form: HTMLFormElement): FurnitureItem['kind'] {
    return ((form.elements.namedItem('kind') as HTMLSelectElement | null)?.value ??
      this.draft?.items.find((item) => item.id === form.dataset.furnitureEdit)?.kind ??
      this.adapter.getItems().find((item) => item.id === form.dataset.furnitureEdit)?.kind ??
      'custom') as FurnitureItem['kind'];
  }

  private click = (event: Event) => {
    const target = event.target as HTMLElement;
    if (this.categoryClick(target)) return;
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
      this.adapter.onSelect(select.dataset.furnitureSelect!);
      this.render();
      return;
    }
    const action = target.closest<HTMLElement>('[data-furniture-action]')?.dataset.furnitureAction;
    if (!action) return;
    if (this.editDialog.contains(target) && this.draft) {
      try {
        const other = this.editDialog.querySelector<HTMLSelectElement>('[data-link-target]')?.value;
        if (action === 'link' && !other) {
          this.setEditStatus('Choisissez le meuble à ajouter à l’ensemble.');
          return;
        }
        const form = this.editDialog.querySelector<HTMLFormElement>('form');
        if (form && !this.stageForm(form)) return;
        if (action === 'link' && other) this.draft.link(other);
        else if (action === 'unlink') this.draft.unlink();
        else if (action === 'duplicate') this.draft.duplicate();
        else if (action === 'add-tv') this.draft.addTelevision();
        else if (action === 'delete') this.draft.remove();
        else return;
        this.renderDraft(
          action === 'link'
            ? 'Liaison préparée. Enregistrez pour déplacer ces meubles ensemble.'
            : 'Modification préparée. Enregistrez pour l’appliquer, ou annulez.',
          'notice',
        );
      } catch (error) {
        // The typed values are in the draft now: the fields must start from them, or typing the
        // old value back would read as untouched.
        this.renderDraft(error instanceof Error ? error.message : 'Cette action est impossible.');
      }
      return;
    }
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
    } else if (action === 'deselect') {
      this.adapter.onSelect(undefined);
      this.render();
    }
  };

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

  private measurementInput = (event: Event) => {
    const form = (event.target as HTMLElement).closest<HTMLFormElement>('form');
    if (!form) return;
    const kind = this.formKind(form);
    categoryInput(form, kind, (event.target as HTMLInputElement).name);
    syncCategoryFields(form, kind);
    if ((event.target as HTMLInputElement).type === 'color') updateSamples(form);
    if ((event.target as HTMLInputElement).type === 'number') updateFootprint(form, kind);
  };

  private change = (event: Event) => {
    const input = event.target as HTMLInputElement;
    const form = input.closest<HTMLFormElement>('form');
    if (form) {
      categoryChange(form, input);
      updateFootprint(form, this.formKind(form), this.draft?.selected);
      updateSamples(form);
    }
    if (input.name === 'sectionId' && form) syncNewSectionField(form);
    if (input.name === 'locked' && this.editDialog.contains(input)) {
      const item = this.draft?.selected;
      if (item && form) {
        // Keep the isolated draft and form lock state in sync in both directions before Save.
        const locked = input.checked;
        this.draft!.update({ ...item, locked });
        form.dataset.geometryLocked = String(locked);
        const banner = form.querySelector<HTMLElement>('[data-locked-banner]');
        if (banner) banner.hidden = !locked;
        for (const name of ['width', 'depth', 'height', 'elevation', 'x', 'z', 'rotation']) {
          const field = form.elements.namedItem(name) as HTMLInputElement | null;
          if (field) field.disabled = locked;
        }
        syncCategoryFields(form, item.kind);
      }
    }
    const key = input.dataset.furnitureOverlay as keyof typeof this.overlays | undefined;
    if (key) {
      this.overlays[key] = input.checked;
      this.adapter.onOverlays({ ...this.overlays });
    }
  };

  private stageForm(form: HTMLFormElement): boolean {
    const item = this.draft?.selected;
    if (!item || !form.reportValidity()) return false;
    const data = new FormData(form);
    const value = (key: string, fallback: number) =>
      data.has(key) ? Number(data.get(key)) : fallback;
    const openingKind = String(data.get('openingKind'));
    const next = {
      ...item,
      name: String(data.get('name')).trim(),
      // Colour is not geometry: a locked piece can still be repainted.
      color: data.has('color') ? String(data.get('color')) : item.color,
      // A locked piece keeps its geometry, already copied from the item.
      ...(item.locked ? {} : measurementsFromForm(data, item.kind)),
      position: [
        value('x', item.position[0] * 100) / 100,
        value('z', item.position[1] * 100) / 100,
      ],
      rotation: (value('rotation', degrees(item.rotation)) * Math.PI) / 180,
      locked: data.get('locked') === 'on',
      clearances: {
        front: value('front', 0) / 100,
        back: value('back', 0) / 100,
        left: value('left', 0) / 100,
        right: value('right', 0) / 100,
      },
      opening:
        openingKind === 'none'
          ? undefined
          : { kind: openingKind as 'hinged' | 'drawer', reach: value('reach', 60) / 100 },
    } as FurnitureItem;
    // Displayed centimetres are rounded for readability. Untouched controls must
    // preserve the original metres, particularly for objects flush against a wall.
    const unchanged = (name: string) => {
      const field = form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;
      if (!field) return true;
      if (field.type === 'checkbox') {
        const box = field as HTMLInputElement;
        return box.checked === box.defaultChecked;
      }
      if (field instanceof HTMLSelectElement) {
        const initial =
          Array.from(field.options).find((option) => option.defaultSelected)?.value ??
          field.options[0]?.value;
        return field.value === initial;
      }
      return field.value === field.defaultValue;
    };
    if (!sizeIsDerived(item.kind) && unchanged('width')) next.width = item.width;
    if (unchanged('height')) next.height = item.height;
    if (unchanged('elevation')) next.elevation = item.elevation;
    if (!keepExactCategoryFields(next, item, unchanged, form) && unchanged('depth'))
      next.depth = depthField(item.kind).value?.(item) ?? item.depth;
    // The colour control reports lowercase hex: an untouched one keeps the stored spelling.
    if (unchanged('color')) next.color = item.color;
    // Like colour, the material is not geometry: a locked piece can change it.
    const surface = data.has('surface') ? surfaceFromForm(data.get('surface')) : item.surface;
    if (surface) next.surface = surface;
    else delete next.surface;
    let nextSections = this.draft!.sections;
    const rawSection = data.get('sectionId');
    if (rawSection !== null) {
      const selectedSection = String(rawSection);
      if (selectedSection === '') {
        delete next.sectionId;
      } else if (selectedSection === NEW_SECTION_VALUE) {
        const created = createFurnitureSection(
          String(data.get('newSectionName') ?? ''),
          nextSections,
        );
        nextSections = [...nextSections, created];
        next.sectionId = created.id;
      } else {
        next.sectionId = selectedSection;
      }
    }
    if (unchanged('x')) next.position[0] = item.position[0];
    if (unchanged('z')) next.position[1] = item.position[1];
    if (unchanged('rotation')) next.rotation = item.rotation;
    if (['front', 'back', 'left', 'right'].every(unchanged)) next.clearances = item.clearances;
    if (unchanged('openingKind') && unchanged('reach')) next.opening = item.opening;
    this.draft!.update(next, nextSections);
    return true;
  }

  private saveDraft() {
    if (!this.draft) return;
    try {
      const form = this.editDialog.querySelector<HTMLFormElement>('form');
      if (form && !this.stageForm(form)) return;
      if (
        !this.adapter.onApplyDraft(this.draft.items, this.draft.selectedId, this.draft.sections)
      ) {
        this.setEditStatus(
          'Modification refusée. Vérifiez les dimensions et la position du meuble.',
        );
        return;
      }
      this.editDialog.close();
      this.render();
      this.adapter.onToast('Aménagement modifié.');
    } catch (error) {
      this.setEditStatus(
        error instanceof Error ? error.message : 'Impossible de modifier ce meuble.',
      );
    }
  }

  // Native validation must never point at a field hidden in a collapsed
  // section: Save would otherwise do nothing visible.
  private revealInvalid = (event: Event) => {
    const field = event.target as HTMLInputElement;
    for (let node = field.parentElement; node; node = node.parentElement)
      if (node.tagName === 'DETAILS') (node as HTMLDetailsElement).open = true;
    const first = [...(field.form?.elements ?? [])].find(
      (control) =>
        (control as HTMLInputElement).willValidate && !(control as HTMLInputElement).validity.valid,
    );
    if (first === field) {
      field.focus();
      field.scrollIntoView?.({ block: 'center' });
    }
  };

  private submitDetails = (event: Event) => {
    event.preventDefault();
    this.saveDraft();
  };

  openAdd(defaultSectionId?: string) {
    this.opener ??= captureFocus(this.container);
    if (this.editDialog.open) this.editDialog.close();
    const level = this.adapter.getLevel();
    const sections = this.adapter.getSections();
    const rooms = level.rooms.filter((room) => room.kind !== 'unused');
    const preferredName = this.adapter.getAddRoomName?.();
    const defaultRoom = rooms.find((room) => room.name === preferredName) ?? rooms[0];
    const defaultKind = (defaultRoom && ROOM_DEFAULT_CATEGORY[defaultRoom.kind]) ?? 'sofa';
    const initial = createFurniture({ kind: defaultKind });
    const roomPicker =
      rooms.length > 0
        ? `<label class="furniture-field">Pièce de placement<select name="targetRoom" class="select">${rooms.map((room) => `<option value="${esc(room.id)}"${room.id === defaultRoom?.id ? ' selected' : ''}>${esc(room.name)}</option>`).join('')}</select></label>`
        : '';
    this.dialog.innerHTML = `<div class="furniture-dialog-heading"><h2 id="furniture-add-title">Ajouter un meuble</h2><button type="button" class="btn icon-button" data-variant="ghost" data-size="icon-sm" data-add-close aria-label="Fermer">${icon('close', 20)}</button></div><p>Renseignez ses dimensions réelles.${!rooms.length && preferredName ? ` Placement dans : <strong>${esc(preferredName)}</strong>.` : ''} Posez-le d’un clic sur le plan, ou ajoutez-le dans la pièce choisie.</p>
      <form id="furniture-add-form">${catalogue(initial.kind)}<div class="furniture-field-grid two"><label class="furniture-field">Nom<input name="name" class="input" value="${esc(initial.name)}" data-preset-name="${esc(initial.name)}" maxlength="100" required></label>${roomPicker}</div>${sectionField(sections, defaultSectionId)}${categorySizeFields(initial)}${dimensionsFields(initial)}<label class="furniture-field">Hauteur de pose au-dessus du sol <span>cm</span><input name="elevation" class="input" type="number" min="0" max="2000" step="0.1" value="${cm(initial.elevation ?? 0)}"></label>${categoryFields(initial, this.adapter.getPlateTargets())}<p class="furniture-form-note">Les valeurs proposées sont des exemples. Remplacez-les par les mesures du meuble, poignées et accoudoirs compris.</p><label class="furniture-field furniture-tone-field">Teinte du volume<input name="color" type="color" value="${initial.color}"><span>Une teinte de repérage pour le volume simplifié.</span></label>${surfaceField('surface', 'Matière')}
      <div class="furniture-add-status mt-3 text-sm text-[var(--danger)] empty:hidden" role="status"></div><div class="furniture-dialog-footer sticky bottom-0 z-[4] mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--line)] bg-[var(--surface)] pt-3 pb-2 [box-shadow:0_-8px_10px_var(--surface),0_24px_0_var(--surface)]"><button type="button" class="btn furniture-cancel" data-variant="outline" data-add-close>Annuler</button><button type="submit" class="btn" data-variant="outline">Ajouter dans la maison</button><button type="submit" name="place" class="btn primary-button">Poser d’un clic ${icon('arrow', 17)}</button></div></form>`;
    const form = this.dialog.querySelector<HTMLFormElement>('form')!;
    syncCategoryFields(form, initial.kind, true);
    updateFootprint(form, initial.kind);
    updateSamples(form);
    this.dialog.showModal();
    this.adapter.onDialogState?.(true);
    form.querySelector('.furniture-card:has(:checked)')?.scrollIntoView?.({ block: 'nearest' });
    this.drawCatalogue([...form.querySelectorAll<HTMLCanvasElement>('canvas[data-picture]')]);
  }

  /** One picture per frame, so the dialog opens at once. */
  private drawCatalogue(canvases: HTMLCanvasElement[]) {
    const draw = this.adapter.drawPicture;
    const [canvas] = canvases;
    if (!draw || !canvas?.isConnected || typeof ImageData === 'undefined') return;
    const kind = canvas.dataset.picture as FurnitureItem['kind'];
    let picture = this.pictures.get(kind);
    if (!picture) this.pictures.set(kind, (picture = draw(kind, canvas.width, canvas.height)));
    canvas
      .getContext('2d')
      ?.putImageData(new ImageData(picture.data, picture.width, picture.height), 0, 0);
    requestAnimationFrame(() => this.drawCatalogue(canvases.slice(1)));
  }

  private dialogClick = (event: Event) => {
    const target = event.target as HTMLElement;
    if (target.closest('[data-add-close]')) {
      this.dialog.close();
      return;
    }
    this.categoryClick(target);
  };

  private dialogChange = (event: Event) => {
    const input = event.target as HTMLInputElement;
    const form = this.dialog.querySelector<HTMLFormElement>('form')!;
    categoryChange(form, input);
    if (input.name === 'kind') {
      const preset = createFurniture({ kind: input.value as FurnitureItem['kind'] });
      (form.elements.namedItem('elevation') as HTMLInputElement).value = String(
        cm(preset.elevation ?? 0),
      );
      for (const key of ['width', 'depth', 'height'] as const)
        (form.elements.namedItem(key) as HTMLInputElement).value = String(cm(preset[key]));
      const nameInput = form.elements.namedItem('name') as HTMLInputElement;
      if (!nameInput.value.trim() || nameInput.value === nameInput.dataset.presetName)
        nameInput.value = preset.name;
      nameInput.dataset.presetName = preset.name;
      (form.elements.namedItem('color') as HTMLInputElement).value = preset.color;
      const surfaceInput = form.elements.namedItem('surface') as HTMLSelectElement | null;
      if (surfaceInput) surfaceInput.value = preset.surface ?? '';
      resetCategoryFields(form, preset);
      syncCategoryFields(form, preset.kind, true);
    }
    if (input.name === 'sectionId') syncNewSectionField(form);
    updateFootprint(form, this.formKind(form));
    updateSamples(form);
  };

  private submitAdd = (event: Event) => {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    const status = this.dialog.querySelector<HTMLElement>('.furniture-add-status')!;
    try {
      const targetRoomId = data.get('targetRoom');
      const targetRoom =
        typeof targetRoomId === 'string'
          ? this.adapter.getLevel().rooms.find((room) => room.id === targetRoomId)
          : undefined;
      const addPosition =
        targetRoom?.viewpoint ??
        targetRoom?.label ??
        this.adapter.getAddPosition?.() ??
        this.adapter.getLevel().spawn.position;
      const sections = this.adapter.getSections();
      const rawSection = data.get('sectionId');
      let sectionId: string | undefined;
      let newSection: FurnitureSection | undefined;
      if (rawSection !== null) {
        const chosen = String(rawSection);
        if (chosen === NEW_SECTION_VALUE) {
          newSection = createFurnitureSection(String(data.get('newSectionName') ?? ''), sections);
          sectionId = newSection.id;
        } else if (chosen !== '' && sections.some((section) => section.id === chosen)) {
          sectionId = chosen;
        }
      }
      const item = createFurniture({
        kind: String(data.get('kind')) as FurnitureItem['kind'],
        name: String(data.get('name')).trim(),
        ...(sectionId ? { sectionId } : {}),
        ...measurementsFromForm(data, String(data.get('kind')) as FurnitureItem['kind']),
        position: [...addPosition] as Point2,
        color: String(data.get('color')),
        surface: surfaceFromForm(data.get('surface')),
      });
      if (((event as SubmitEvent).submitter as HTMLButtonElement | null)?.name === 'place') {
        this.opener = undefined;
        this.dialog.close();
        this.adapter.onPlace(item, newSection);
        return;
      }
      this.adapter.onAdd(item, undefined, newSection);
      this.dialog.close();
      this.adapter.onToast('Meuble ajouté. Glissez-le dans la vue pour le placer.');
    } catch (error) {
      status.textContent =
        error instanceof Error ? error.message : 'Impossible d’ajouter ce meuble.';
      status.scrollIntoView?.({ block: 'nearest' });
    }
  };

  private dialogClosed = () => {
    this.adapter.onDialogState?.(this.dialog.open || this.editDialog.open);
    this.restoreAfterDialog();
  };

  /**
   * The panel is often rebuilt while a popup is open (Ajouter, Enregistrer), so the control
   * that opened it may be gone: fall back to the selected piece's row, then to Ajouter.
   */
  private restoreAfterDialog() {
    if (this.dialog.open || this.editDialog.open) return;
    const opener = this.opener;
    this.opener = undefined;
    const selected = this.adapter.getSelectedId();
    restoreFocus(
      this.container,
      opener,
      selected ? `[data-furniture-select=${quote(selected)}]` : undefined,
      '[data-furniture-action="add"]',
    );
  }

  dispose() {
    this.container.removeEventListener('click', this.preventSectionToggle, true);
    this.container.removeEventListener('click', this.click);
    this.container.removeEventListener('dblclick', this.doubleClick);
    this.container.removeEventListener('change', this.change);
    this.container.removeEventListener('input', this.measurementInput);
    this.container.removeEventListener('submit', this.panelSubmit);
    this.container.removeEventListener('toggle', this.sectionToggled, true);
    if (this.dialog.open) this.dialog.close();
    if (this.editDialog.open) this.editDialog.close();
    this.dialog.remove();
    this.editDialog.remove();
    this.container.replaceChildren();
  }
}
