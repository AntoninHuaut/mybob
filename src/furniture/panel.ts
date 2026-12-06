import {
  kitchenFields,
  kitchenSlotClick,
  kitchenSlotChange,
  kitchenSlotsFromForm,
  initializeKitchenSlots,
  syncKitchenWallUnits,
} from './kitchenForm';
import './panel.css';
import type { Level, Point2 } from '../model/types';
import { escapeHtml as esc } from '../ui/format';
import { icon } from '../ui/icons';
import { captureFocus, quote, restoreFocus } from '../ui/focusKeeper';
import {
  measurementsFromForm,
  dressingDiagram,
  readDressingRuns,
  showerDiagram,
  sofaDiagram,
} from './measurements';
import { groupMembers } from './groups';
import { surfaceField, surfaceFromForm } from './surfaceField';
import { FurnitureEditorDraft } from './editorDraft';
import { televisionDimensions } from './television';
import {
  createFurniture,
  createFurnitureSection,
  deleteFurnitureSection,
  dressingBounds,
  FURNITURE_CATEGORIES,
  MAX_FURNITURE_SECTIONS,
  minFurnitureDimension,
  SHOWER_PANEL_SIDES,
  showerPanelField,
  showerPanelFromField,
  showerPanelLengthField,
  validateSectionList,
  type DressingRun,
  type FurnitureItem,
  type FurnitureSection,
  type ShowerPanelSide,
} from './model';

export interface FurniturePanelAdapter {
  getItems(): FurnitureItem[];
  getSections(): FurnitureSection[];
  getSelectedId(): string | undefined;
  getLevel(): Level;
  getAddPosition?(): Point2;
  getAddRoomName?(): string | undefined;
  onAdd(item: FurnitureItem, linkedTo?: string, newSection?: FurnitureSection): void;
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

const KINDS: Record<FurnitureItem['kind'], string> = {
  sofa: 'Canapé',
  table: 'Table',
  chair: 'Chaise',
  stool: 'Tabouret haut',
  bed: 'Lit',
  wardrobe: 'Armoire',
  dressing: 'Dressing',
  kitchen: 'Cuisine',
  desk: 'Bureau',
  cabinet: 'Commode',
  custom: 'Volume sur mesure',
  'tv-stand': 'Meuble TV',
  tv: 'Téléviseur',
  'coffee-table': 'Table basse',
  bookcase: 'Bibliothèque',
  ottoman: 'Pouf',
  'side-table': 'Table d’appoint',
  toilet: 'WC',
  shower: 'Douche',
  bathtub: 'Baignoire',
  vanity: 'Meuble vasque',
  'wood-stove': 'Poêle à bois',
  'pellet-stove': 'Poêle à granulés',
  fireplace: 'Cheminée / insert',
};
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

/** Grouped by room so the list stays readable as the catalogue grows. */
function kindOptions(selected: FurnitureItem['kind']) {
  return FURNITURE_CATEGORIES.map(
    (category) =>
      `<optgroup label="${esc(category.title)}">${category.kinds
        .map(
          (kind) =>
            `<option value="${kind}"${kind === selected ? ' selected' : ''}>${KINDS[kind]}</option>`,
        )
        .join('')}</optgroup>`,
  ).join('');
}

/** Depth of the main body: a sofa stores it in its shape, everything else in depth. */
const bodyDepth = (item: FurnitureItem) => item.sofa?.seatDepth ?? item.depth;

function dimensionsFields(item: FurnitureItem) {
  const minCm = minFurnitureDimension(item.kind) * 100;
  return `<fieldset class="furniture-tv-fields my-3.5 rounded-[6px] border border-[var(--line)] p-3" data-tv-fields${item.kind === 'tv' ? '' : ' hidden disabled'}${item.locked ? ' disabled' : ''}><legend class="text-sm font-[550]">Taille de l’écran</legend><label class="furniture-field">Diagonale <span>pouces</span><input name="tvDiagonal" class="input" type="number" min="5" max="300" step="0.1" placeholder="Ex. 55" value="${item.tvDiagonalInches ?? ''}"></label><p class="furniture-form-note" data-tv-size-note>Écran 16:9. Le pied et les bordures sont estimés ; les dimensions exactes restent ajustables ci-dessous.</p></fieldset><details class="furniture-dimensions mt-2.5" data-dimensions${item.kind === 'tv' ? '' : ' open'}><summary class="min-h-9 cursor-pointer px-0 py-2 text-[13px]"${item.kind === 'tv' ? '' : ' hidden'}>Dimensions exactes (facultatif)</summary><div class="furniture-field-grid"><label class="furniture-field">Largeur <span>cm</span><input name="width" class="input" type="number" min="${minCm}" max="2000" step="0.1" value="${cm(item.width)}" required${disabled(item.locked)}></label><label class="furniture-field"><span data-depth-label>${depthLabel(item.kind)}</span><span>cm</span><input name="depth" class="input" type="number" min="${minCm}" max="2000" step="0.1" value="${cm(bodyDepth(item))}" required${disabled(item.locked)}></label><label class="furniture-field">Hauteur <span>cm</span><input name="height" class="input" type="number" min="${minCm}" max="1000" step="0.1" value="${cm(item.height)}" required${disabled(item.locked)}></label></div></details>`;
}
function depthLabel(kind: string) {
  if (kind === 'sofa') return 'Profondeur du corps';
  if (kind === 'dressing' || kind === 'kitchen') return 'Profondeur hors tout';
  return 'Profondeur';
}
function syncDepthLabel(form: HTMLFormElement, kind: string) {
  const label = form.querySelector<HTMLElement>('[data-depth-label]');
  if (label) label.textContent = depthLabel(kind);
  const minCm = String(minFurnitureDimension(kind === 'custom' ? 'custom' : 'table') * 100);
  for (const name of ['width', 'depth', 'height']) {
    const input = form.elements.namedItem(name) as HTMLInputElement | null;
    if (input) input.min = minCm;
  }
}
function updateTelevisionFields(form: HTMLFormElement, kind: string, reset = false) {
  const fields = form.querySelector<HTMLFieldSetElement>('[data-tv-fields]');
  if (!fields) return;
  fields.hidden = kind !== 'tv';
  fields.disabled = kind !== 'tv' || form.dataset.geometryLocked === 'true';
  const dimensions = form.querySelector<HTMLDetailsElement>('[data-dimensions]')!;
  dimensions.querySelector('summary')!.hidden = kind !== 'tv';
  if (reset) dimensions.open = kind !== 'tv';
  if (kind === 'tv') {
    const note = form.querySelector<HTMLElement>('[data-tv-size-note]')!;
    const w = (form.elements.namedItem('width') as HTMLInputElement).value;
    const h = (form.elements.namedItem('height') as HTMLInputElement).value;
    note.textContent = `Encombrement estimé : ${w} cm de large, ${h} cm de haut. Écran 16:9 ; pied et bordures estimés. Ajustez les dimensions exactes si nécessaire.`;
  }
}

function sofaFields(item: FurnitureItem) {
  const sofa = item.sofa;
  return `<fieldset class="furniture-shape-fields" data-sofa-fields${item.locked ? ' disabled' : ''}${item.kind === 'sofa' ? '' : ' hidden'}><legend>Forme du canapé</legend><label class="furniture-field">Configuration<select name="sofaShape" class="select"><option value="straight"${!sofa ? ' selected' : ''}>Canapé droit</option><option value="corner"${sofa?.shape === 'corner' ? ' selected' : ''}>Canapé d’angle avec dossier en retour</option><option value="chaise"${sofa?.shape === 'chaise' ? ' selected' : ''}>Canapé avec méridienne</option></select></label><div class="furniture-shape-config mt-3 border-t border-[var(--line)] pt-[3px]" data-sofa-config${sofa ? '' : ' hidden'}><label class="furniture-field">Retour vu de face<select name="sofaSide" class="select"><option value="left"${sofa?.side !== 'right' ? ' selected' : ''}>À gauche</option><option value="right"${sofa?.side === 'right' ? ' selected' : ''}>À droite</option></select></label><div class="furniture-field-grid two"><label class="furniture-field">Profondeur totale <span>cm</span><input type="number" class="input" name="returnDepth" min="5" max="2000" step="0.1" value="${cm(sofa ? item.depth : Math.max(1.8, item.depth + 0.6))}"></label><label class="furniture-field">Largeur du retour <span>cm</span><input type="number" class="input" name="returnWidth" min="5" max="2000" step="0.1" value="${cm(sofa?.returnWidth ?? 0.9)}"></label></div><p class="furniture-form-note">Les deux profondeurs partent de l’arrière du dossier. Saisissez la profondeur totale du côté allongé, pas la différence. La largeur du retour est celle de la place allongée vue de face.</p><div class="shape-diagram mt-2.5 rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface)] p-2 max-[480px]:p-[5px] [&>svg]:mx-auto [&>svg]:block [&>svg]:h-auto [&>svg]:max-h-[170px] [&>svg]:w-full" data-sofa-diagram></div></div></fieldset>`;
}
function updateSofaFields(form: HTMLFormElement, kind: string, expandDepth = false) {
  const fields = form.querySelector<HTMLFieldSetElement>('[data-sofa-fields]');
  if (!fields) return;
  fields.hidden = kind !== 'sofa';
  fields.disabled = kind !== 'sofa' || form.dataset.geometryLocked === 'true';
  const shape = (form.elements.namedItem('sofaShape') as HTMLSelectElement).value;
  form.querySelector<HTMLElement>('[data-sofa-config]')!.hidden =
    kind !== 'sofa' || shape === 'straight';
  form
    .querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      '[data-sofa-config] input, [data-sofa-config] select',
    )
    .forEach((input) => (input.disabled = kind !== 'sofa' || shape === 'straight'));
  if (expandDepth && kind === 'sofa' && shape !== 'straight') {
    const total = form.elements.namedItem('returnDepth') as HTMLInputElement;
    const body = Number((form.elements.namedItem('depth') as HTMLInputElement).value);
    if (Number(total.value) <= body + 5) total.value = String(Math.max(180, body + 60));
  }
  const diagram = form.querySelector<HTMLElement>('[data-sofa-diagram]');
  if (diagram && kind === 'sofa' && shape !== 'straight')
    diagram.innerHTML = sofaDiagram(new FormData(form));
}

function dressingRunRow(run: DressingRun, index: number, count: number) {
  const last = index === count - 1;
  return `<div class="dressing-run grid items-end gap-2 [grid-template-columns:20px_minmax(0,1fr)_minmax(0,1fr)_30px]" data-dressing-run="${index}"><span class="dressing-run-index grid h-[var(--control-height)] place-items-center text-xs tabular-nums text-[var(--muted-foreground)]">${index + 1}</span><label class="furniture-field mt-0 items-end self-stretch [grid-template-rows:minmax(1.4em,1fr)_auto]">Longueur <span>cm</span><input name="dressingRunLength${index}" class="input" data-exact-length="${run.length}" type="number" min="20" max="2000" step="0.1" value="${cm(run.length)}" required></label><label class="furniture-field mt-0 items-end self-stretch [grid-template-rows:minmax(1.4em,1fr)_auto]">Ensuite<select name="dressingRunTurn${index}" class="select"${last ? ' disabled' : ''}><option value="end"${!run.turn ? ' selected' : ''}>Fin</option><option value="left"${run.turn === 'left' ? ' selected' : ''}>Angle à gauche</option><option value="right"${run.turn === 'right' ? ' selected' : ''}>Angle à droite</option></select></label>${count > 1 ? `<button type="button" class="btn dressing-remove-run" data-variant="destructive-ghost" data-size="icon-sm" data-dressing-remove="${index}" aria-label="Retirer le tronçon ${index + 1}" title="Retirer ce tronçon">${icon('close', 14)}</button>` : ''}</div>`;
}
function dressingFields(item: FurnitureItem) {
  return `<fieldset class="furniture-shape-fields" data-dressing-fields${item.locked ? ' disabled' : ''}${item.kind === 'dressing' || item.kind === 'kitchen' ? '' : ' hidden'}><legend>${item.kind === 'kitchen' ? 'Tronçons de la cuisine' : 'Tronçons du dressing'}</legend><label class="furniture-field">Profondeur <span>cm</span><input name="dressingRunDepth" class="input" type="number" min="20" max="2000" step="0.1" value="${cm((item.dressing ?? item.kitchen)?.runDepth ?? 0.6)}"></label><div class="dressing-runs mt-2.5 grid gap-2" data-dressing-runs></div><button type="button" class="dressing-add-run" data-dressing-add>Ajouter un tronçon</button><p class="furniture-form-note">Chaque tronçon longe un mur ; l’angle part à gauche ou à droite en avançant. Les tronçons partagent leur angle et gardent la même profondeur.</p><div class="shape-diagram mt-2.5 rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface)] p-2 max-[480px]:p-[5px] [&>svg]:mx-auto [&>svg]:block [&>svg]:h-auto [&>svg]:max-h-[170px] [&>svg]:w-full" data-dressing-diagram></div></fieldset>`;
}
function readRunsFromForm(form: HTMLFormElement): DressingRun[] {
  return readDressingRuns(
    (name) => (form.elements.namedItem(name) as HTMLInputElement | null)?.value ?? null,
  ).map((run, index) => {
    // Before its rows are drawn (a type chosen sends input before change), the default run.
    const input = form.elements.namedItem(`dressingRunLength${index}`) as HTMLInputElement | null;
    return input?.dataset.exactLength && input.value === input.defaultValue
      ? { ...run, length: Number(input.dataset.exactLength) }
      : run;
  });
}
/** Renders the run rows and sets each corner select explicitly. */
function applyDressingRuns(form: HTMLFormElement, runs: DressingRun[], syncTotals = true) {
  const container = form.querySelector<HTMLElement>('[data-dressing-runs]');
  if (!container) return;
  container.innerHTML = runs.map((run, index) => dressingRunRow(run, index, runs.length)).join('');
  runs.forEach((run, index) => {
    const select = form.elements.namedItem(`dressingRunTurn${index}`) as HTMLSelectElement | null;
    if (select) select.value = run.turn ?? 'end';
  });
  if (syncTotals) syncDressingTotals(form);
}
/** Overall width and depth follow the runs, so they are shown but never typed. */
function syncDressingTotals(form: HTMLFormElement, kind?: string) {
  const runDepth = Number(
    (form.elements.namedItem('dressingRunDepth') as HTMLInputElement | null)?.value,
  );
  const depth = Number.isFinite(runDepth) && runDepth > 0 ? runDepth / 100 : 0.6;
  const runs = readRunsFromForm(form);
  const bounds = dressingBounds(depth, runs);
  const width = form.elements.namedItem('width') as HTMLInputElement | null;
  const overall = form.elements.namedItem('depth') as HTMLInputElement | null;
  if (width) width.value = String(cm(bounds.width));
  if (overall) overall.value = String(cm(bounds.depth));
  const resolvedKind =
    kind ??
    (form.elements.namedItem('kind') as HTMLSelectElement | null)?.value ??
    (form.querySelector<HTMLElement>('[data-kitchen-fields]:not([hidden])')
      ? 'kitchen'
      : 'dressing');
  const diagram = form.querySelector<HTMLElement>('[data-dressing-diagram]');
  if (diagram)
    diagram.innerHTML = dressingDiagram(depth, runs, {
      kind: resolvedKind === 'kitchen' ? 'kitchen' : 'dressing',
      slots: resolvedKind === 'kitchen' ? kitchenSlotsFromForm(new FormData(form)) : undefined,
    });
}
function updateDressingFields(form: HTMLFormElement, kind: string) {
  const fields = form.querySelector<HTMLFieldSetElement>('[data-dressing-fields]');
  if (!fields) return;
  const legend = fields.querySelector('legend');
  if (legend)
    legend.textContent = kind === 'kitchen' ? 'Tronçons de la cuisine' : 'Tronçons du dressing';
  const locked = form.dataset.geometryLocked === 'true';
  const kitchen = form.querySelector<HTMLFieldSetElement>('[data-kitchen-fields]');
  if (kitchen) {
    kitchen.hidden = kind !== 'kitchen';
    kitchen.disabled = kind !== 'kitchen' || locked;
    if (kind === 'kitchen') syncKitchenWallUnits(form);
  }
  fields.hidden = kind !== 'dressing' && kind !== 'kitchen';
  fields.disabled = (kind !== 'dressing' && kind !== 'kitchen') || locked;
  for (const name of ['width', 'depth']) {
    const input = form.elements.namedItem(name) as HTMLInputElement | null;
    if (input) input.disabled = locked || kind === 'dressing' || kind === 'kitchen';
  }
  if (kind === 'dressing' || kind === 'kitchen') syncDressingTotals(form, kind);
}

const SHOWER_PANEL_LABELS: Record<ShowerPanelSide, string> = {
  left: 'Gauche',
  right: 'Droite',
  front: 'Avant',
  back: 'Arrière',
};

function showerSpanRow(item: FurnitureItem, side: ShowerPanelSide) {
  const span = item.showerPanelSpans?.[side];
  const ticked = (item.showerPanels ?? ['left']).includes(side);
  const from =
    side === 'front' || side === 'back'
      ? `<label class="furniture-field">Départ de la paroi <select name="${showerPanelFromField(side)}" class="select"><option value="left"${span?.from === 'right' ? '' : ' selected'}>Depuis la gauche</option><option value="right"${span?.from === 'right' ? ' selected' : ''}>Depuis la droite</option></select></label>`
      : '';
  return `<div class="furniture-panel-span furniture-field-grid two" data-shower-span="${side}"${ticked ? '' : ' hidden'}><label class="furniture-field">Longueur, paroi ${SHOWER_PANEL_LABELS[side].toLowerCase()} <span>cm</span><input name="${showerPanelLengthField(side)}" class="input" type="number" min="5" max="2000" step="0.1" placeholder="Entière" value="${span ? cm(span.length) : ''}"${ticked ? '' : ' disabled'}></label>${from}</div>`;
}

function showerFields(item: FurnitureItem) {
  const tray = item.showerTray ?? 0.06;
  const panels = item.showerPanels ?? ['left'];
  const sides = SHOWER_PANEL_SIDES.map(
    (side) =>
      `<label class="furniture-panel-side flex min-h-[30px] items-center gap-2"><input type="checkbox" class="input" name="${showerPanelField(side)}"${panels.includes(side) ? ' checked' : ''}> ${SHOWER_PANEL_LABELS[side]}</label>`,
  ).join('');
  const spans = SHOWER_PANEL_SIDES.map((side) => showerSpanRow(item, side)).join('');
  return `<fieldset class="furniture-shape-fields" data-shower-fields${item.locked ? ' disabled' : ''}${item.kind === 'shower' ? '' : ' hidden'}><legend>Douche</legend><label class="furniture-field">Hauteur du bac <span>cm</span><input name="showerTray" class="input" type="number" min="0" max="40" step="0.5" value="${cm(tray)}"></label><div class="furniture-panel-sides-field mt-3 text-[13px] leading-[1.4] text-[var(--ink)]"><span>Parois vitrées</span><div class="furniture-panel-sides mt-1.5 grid grid-cols-2 gap-x-2.5 gap-y-1">${sides}</div></div>${spans}<div class="shape-diagram mt-2.5 rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface)] p-2 max-[480px]:p-[5px] [&>svg]:mx-auto [&>svg]:block [&>svg]:h-auto [&>svg]:max-h-[170px] [&>svg]:w-full" data-shower-diagram></div><p class="furniture-form-note">0 cm de bac donne une douche italienne. Le pommeau est au fond du volume ; tournez la douche pour changer de mur. Laissez la longueur vide pour une paroi sur tout le côté ; une paroi plus courte laisse l’entrée ouverte. Elle part du fond pour les côtés gauche et droit.</p></fieldset>`;
}
/** A length field only applies to a ticked side: the others are hidden and left out of the form. */
function syncShowerSpans(form: HTMLFormElement) {
  const activeSides: ShowerPanelSide[] = [];
  const spans: Partial<Record<ShowerPanelSide, { length: number; from?: 'right' }>> = {};
  for (const side of SHOWER_PANEL_SIDES) {
    const ticked = Boolean(
      (form.elements.namedItem(showerPanelField(side)) as HTMLInputElement | null)?.checked,
    );
    const row = form.querySelector<HTMLElement>(`[data-shower-span="${side}"]`);
    if (row) {
      row.hidden = !ticked;
      for (const control of row.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
        'input, select',
      ))
        control.disabled = !ticked;
    }
    if (ticked) {
      activeSides.push(side);
      const lenInput = form.elements.namedItem(
        showerPanelLengthField(side),
      ) as HTMLInputElement | null;
      const lenCm = lenInput?.value.trim() ? Number(lenInput.value) : NaN;
      if (Number.isFinite(lenCm) && lenCm > 0) {
        const fromVal = (
          form.elements.namedItem(showerPanelFromField(side)) as HTMLSelectElement | null
        )?.value;
        spans[side] = {
          length: lenCm / 100,
          ...(fromVal === 'right' && (side === 'front' || side === 'back')
            ? { from: 'right' as const }
            : {}),
        };
      }
    }
  }
  const diagram = form.querySelector<HTMLElement>('[data-shower-diagram]');
  if (diagram) {
    const w = Number((form.elements.namedItem('width') as HTMLInputElement | null)?.value);
    const d = Number((form.elements.namedItem('depth') as HTMLInputElement | null)?.value);
    diagram.innerHTML = showerDiagram(w, d, activeSides, spans);
  }
}
function updateShowerFields(form: HTMLFormElement, kind: string) {
  const fields = form.querySelector<HTMLFieldSetElement>('[data-shower-fields]');
  if (!fields) return;
  fields.hidden = kind !== 'shower';
  fields.disabled = kind !== 'shower' || form.dataset.geometryLocked === 'true';
  syncShowerSpans(form);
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
      `<div class="furniture-item${item.id === selectedId ? ' selected' : ''}"><button type="button" class="furniture-item-select" data-furniture-select="${esc(item.id)}" aria-pressed="${item.id === selectedId}"><span class="furniture-item-swatch" style="background:${/^#[a-f\d]{6}$/i.test(item.color) ? item.color : '#a5a18a'}"></span><span class="furniture-item-copy">${esc(item.name)}<small>${cm(item.width)} × ${cm(item.depth)} × ${cm(item.height)} cm</small></span><span class="furniture-item-state">${item.locked ? '🔒' : ''}${checks.some((check) => check.itemId === item.id && check.severity === 'error') ? '<span class="furniture-alert-dot" title="Un conflit est à vérifier">!</span>' : ''}</span></button><button type="button" class="furniture-item-edit" data-furniture-edit-id="${esc(item.id)}" aria-label="Modifier ${esc(item.name)}" title="Modifier">${icon('edit', 15)}</button></div>`;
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
        ${dimensionsFields(item)}
        ${sofaFields(item)}
        ${dressingFields(item)}${kitchenFields(item)}
        ${showerFields(item)}
        <details class="furniture-placement mt-4 border-t border-[var(--line)] pt-2"><summary class="min-h-9 cursor-pointer px-0 py-2 text-[13px] font-[550] text-[var(--ink)]">Placement et options</summary>
        <label class="furniture-field">Hauteur de pose au-dessus du sol <span>cm</span><input name="elevation" class="input" type="number" min="0" max="2000" step="0.1" value="${cm(item.elevation ?? 0)}"${disabled(item.locked)}></label>
        <div class="furniture-field-grid"><label class="furniture-field">Position X <span>cm</span><input name="x" class="input" type="number" min="-100000" max="100000" step="0.1" value="${cm(item.position[0])}" required${disabled(item.locked)}></label><label class="furniture-field">Position Z <span>cm</span><input name="z" class="input" type="number" min="-100000" max="100000" step="0.1" value="${cm(item.position[1])}" required${disabled(item.locked)}></label><label class="furniture-field">Rotation <span>°</span><input name="rotation" class="input" type="number" min="-3600" max="3600" step="0.1" value="${degrees(item.rotation)}" required${disabled(item.locked)}></label></div>
        <details class="furniture-advanced mt-2.5"${this.editDialog.querySelector<HTMLDetailsElement>('.furniture-advanced')?.open ? ' open' : ''}><summary class="min-h-[26px] cursor-pointer text-[13px] font-[550] text-[var(--ink)]">Passage et ouverture</summary><p class="text-xs leading-[1.65] text-[var(--muted-foreground)]">Les distances sont proposées pour tester votre aménagement ; ajustez-les à votre usage.</p><div class="furniture-field-grid"><label class="furniture-field">Devant <span>cm</span><input name="front" class="input" type="number" min="0" max="500" step="any" value="${cm(item.clearances?.front ?? 0)}"></label><label class="furniture-field">Derrière <span>cm</span><input name="back" class="input" type="number" min="0" max="500" step="any" value="${cm(item.clearances?.back ?? 0)}"></label><label class="furniture-field">À gauche <span>cm</span><input name="left" class="input" type="number" min="0" max="500" step="any" value="${cm(item.clearances?.left ?? 0)}"></label><label class="furniture-field">À droite <span>cm</span><input name="right" class="input" type="number" min="0" max="500" step="any" value="${cm(item.clearances?.right ?? 0)}"></label></div><div class="furniture-field-grid two"><label class="furniture-field">Ouverture<select name="openingKind" class="select"><option value="none"${!item.opening ? ' selected' : ''}>Aucune</option><option value="hinged"${item.opening?.kind === 'hinged' ? ' selected' : ''}>Porte battante</option><option value="drawer"${item.opening?.kind === 'drawer' ? ' selected' : ''}>Tiroir</option></select></label><label class="furniture-field">Débattement <span>cm</span><input name="reach" class="input" type="number" min="0" max="500" step="any" value="${cm(item.opening?.reach ?? 0.6)}"></label></div></details>
        <label class="furniture-lock"><input type="checkbox" class="input" name="locked"${checked(item.locked)}> Verrouiller le meuble</label>
        </details>
      </form>
      <div data-group-controls>${this.groupControls(item)}</div>
      <div class="furniture-edit-status mt-3 empty:hidden rounded-[var(--radius-sm)] border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3 py-2.5 text-[13px] leading-[1.5] text-[var(--danger)]" role="status"></div>
      <div class="furniture-dialog-footer sticky bottom-[-24px] z-[4] mt-[21px] flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] bg-[var(--surface)] pb-3 pt-4 [box-shadow:0_-8px_10px_var(--surface)]"><div class="furniture-footer-actions flex flex-wrap gap-1">${item.kind === 'tv-stand' ? '<button type="button" class="btn" data-variant="ghost" data-size="sm" data-furniture-action="add-tv">Ajouter une TV dessus</button>' : ''}<button type="button" class="btn" data-variant="ghost" data-size="sm" data-furniture-action="duplicate">Dupliquer</button><button type="button" data-furniture-action="delete" class="btn furniture-delete" data-variant="destructive-ghost" data-size="sm">Retirer le meuble</button></div><div class="furniture-footer-submit ml-auto flex items-center gap-2"><button type="button" class="btn furniture-cancel" data-variant="outline" data-edit-close>Annuler</button><button class="btn primary-button" type="submit" form="furniture-edit-form">Enregistrer</button></div></div></section>`;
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

  private renderDraft(message = '') {
    const item = this.draft?.selected;
    const focused = captureFocus(this.editDialog);
    this.editDialog.innerHTML = `<div class="furniture-dialog-heading mb-4 flex items-center justify-between gap-3"><h2 id="furniture-edit-title" class="m-0 text-[20px]">${item ? `Modifier ${esc(item.name)}` : 'Retirer le meuble'}</h2><button type="button" class="btn icon-button" data-variant="ghost" data-size="icon-sm" data-edit-close aria-label="Fermer">${icon('close', 20)}</button></div>${item ? this.details(item) : '<p>Le meuble sera retiré lorsque vous enregistrerez.</p><div class="furniture-edit-status mt-3 empty:hidden rounded-[var(--radius-sm)] border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3 py-2.5 text-[13px] leading-[1.5] text-[var(--danger)]" role="status"></div><div class="furniture-dialog-footer sticky bottom-[-24px] z-[4] mt-[21px] flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] bg-[var(--surface)] pb-3 pt-4 [box-shadow:0_-8px_10px_var(--surface)]"><button type="button" class="btn furniture-cancel" data-variant="outline" data-edit-close>Annuler</button><button type="button" class="btn primary-button" data-save-draft>Enregistrer</button></div>'}`;
    if (item) {
      const form = this.editDialog.querySelector<HTMLFormElement>('form')!;
      initializeKitchenSlots(form, item.kitchen?.slots ?? []);
      if (item.kind === 'dressing' || item.kind === 'kitchen')
        applyDressingRuns(form, (item.dressing ?? item.kitchen)?.runs ?? [{ length: item.width }]);
      updateSofaFields(form, item.kind);
      updateDressingFields(form, item.kind);
      updateShowerFields(form, item.kind);
      updateTelevisionFields(form, item.kind, true);
      syncDepthLabel(form, item.kind);
    }
    this.setEditStatus(message);
    if (focused && !restoreFocus(this.editDialog, focused)) this.focusDimensions();
  }

  private setEditStatus(message: string) {
    const status = this.editDialog.querySelector<HTMLElement>('.furniture-edit-status');
    if (status) {
      status.textContent = message;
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

  /** Adding or removing a run rebuilds only the run rows, never the whole form. */
  private dressingRunClick(target: HTMLElement): boolean {
    if (kitchenSlotClick(target)) {
      const form = target.closest<HTMLFormElement>('form');
      if (form) syncDressingTotals(form, 'kitchen');
      return true;
    }
    const form = target.closest<HTMLFormElement>('form');
    if (!form) return false;
    if (target.closest('[data-dressing-add]')) {
      const runs = readRunsFromForm(form);
      if (runs.length >= 12) return true;
      const last = runs[runs.length - 1];
      runs[runs.length - 1] = { ...last, turn: last.turn ?? 'right' };
      runs.push({ length: 1.2 });
      applyDressingRuns(form, runs);
      return true;
    }
    const remove = target.closest<HTMLElement>('[data-dressing-remove]');
    if (!remove) return false;
    const runs = readRunsFromForm(form);
    if (runs.length <= 1) return true;
    runs.splice(Number(remove.dataset.dressingRemove), 1);
    delete runs[runs.length - 1].turn;
    applyDressingRuns(form, runs);
    return true;
  }

  private click = (event: Event) => {
    const target = event.target as HTMLElement;
    if (this.dressingRunClick(target)) return;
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
        );
      } catch (error) {
        this.setEditStatus(error instanceof Error ? error.message : 'Cette action est impossible.');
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
    const kind =
      (form.elements.namedItem('kind') as HTMLSelectElement | null)?.value ??
      this.draft?.items.find((item) => item.id === form.dataset.furnitureEdit)?.kind ??
      this.adapter.getItems().find((item) => item.id === form.dataset.furnitureEdit)?.kind ??
      'custom';
    const name = (event.target as HTMLInputElement).name;
    if (kind === 'tv' && name === 'tvDiagonal') {
      const inches = Number((form.elements.namedItem('tvDiagonal') as HTMLInputElement).value);
      if (inches >= 5 && inches <= 300) {
        const dims = televisionDimensions(inches);
        for (const key of ['width', 'depth', 'height'] as const)
          (form.elements.namedItem(key) as HTMLInputElement).value = String(cm(dims[key]));
      }
    } else if (kind === 'tv' && ['width', 'height'].includes(name)) {
      (form.elements.namedItem('tvDiagonal') as HTMLInputElement).value = '';
    }
    updateSofaFields(form, kind);
    updateDressingFields(form, kind);
    updateShowerFields(form, kind);
    updateTelevisionFields(form, kind);
    syncDepthLabel(form, kind);
  };

  private change = (event: Event) => {
    kitchenSlotChange(event.target as HTMLElement);
    const input = event.target as HTMLInputElement;
    const form = input.closest<HTMLFormElement>('form');
    if (input.name === 'sectionId' && form) syncNewSectionField(form);
    if (input.name === 'kitchenWallUnits' && form) syncKitchenWallUnits(form);
    if (input.name?.startsWith('kitchen') && form) syncDressingTotals(form, 'kitchen');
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
        updateSofaFields(form, item.kind);
        updateDressingFields(form, item.kind);
        updateShowerFields(form, item.kind);
        updateTelevisionFields(form, item.kind);
        syncDepthLabel(form, item.kind);
      }
    }
    if (input.name === 'sofaShape') {
      const form = input.closest<HTMLFormElement>('form');
      if (form) updateSofaFields(form, 'sofa', true);
    }
    if (input.name?.startsWith('showerPanel')) {
      const form = input.closest<HTMLFormElement>('form');
      if (form) syncShowerSpans(form);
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
    const next: FurnitureItem = {
      ...item,
      name: String(data.get('name')).trim(),
      // Colour is not geometry: a locked piece can still be repainted.
      color: data.has('color') ? String(data.get('color')) : item.color,
      ...(item.locked
        ? {
            width: item.width,
            depth: item.depth,
            height: item.height,
            elevation: item.elevation,
            sofa: item.sofa,
            tvDiagonalInches: item.tvDiagonalInches,
          }
        : measurementsFromForm(data, item.kind)),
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
    };
    // Displayed centimetres are rounded for readability. Untouched controls must
    // preserve the original metres, particularly for objects flush against a wall.
    const unchanged = (name: string) => {
      const field = form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;
      if (!field) return true;
      if (field instanceof HTMLSelectElement) {
        const initial =
          Array.from(field.options).find((option) => option.defaultSelected)?.value ??
          field.options[0]?.value;
        return field.value === initial;
      }
      return field.value === field.defaultValue;
    };
    if (item.kind !== 'dressing' && item.kind !== 'kitchen' && unchanged('width'))
      next.width = item.width;
    if (unchanged('height')) next.height = item.height;
    if (unchanged('elevation')) next.elevation = item.elevation;
    if (next.sofa) {
      if (unchanged('depth')) next.sofa.seatDepth = item.sofa?.seatDepth ?? item.depth;
      if (item.sofa && unchanged('returnWidth')) next.sofa.returnWidth = item.sofa.returnWidth;
      if (item.sofa && unchanged('returnDepth')) next.depth = item.depth;
    } else if (next.dressing || next.kitchen) {
      const chain = (next.dressing ?? next.kitchen)!;
      const originalChain = item.dressing ?? item.kitchen;
      chain.runs = readRunsFromForm(form);
      if (originalChain && unchanged('dressingRunDepth')) chain.runDepth = originalChain.runDepth;
      const bounds = dressingBounds(chain.runDepth, chain.runs);
      next.width = bounds.width;
      next.depth = bounds.depth;
    } else if (unchanged('depth')) next.depth = bodyDepth(item);
    if (next.showerPanelSpans && item.showerPanelSpans) {
      for (const side of SHOWER_PANEL_SIDES) {
        const before = item.showerPanelSpans[side];
        const after = next.showerPanelSpans[side];
        if (before && after && unchanged(showerPanelLengthField(side)))
          after.length = before.length;
      }
    }
    if (next.kitchen && item.kitchen) {
      const k = next.kitchen,
        before = item.kitchen;
      if (unchanged('worktopHeight')) k.worktopHeight = before.worktopHeight;
      if (unchanged('worktopColor')) k.worktopColor = before.worktopColor;
      if (k.wallUnits && before.wallUnits) {
        for (const [key, field] of [
          ['bottom', 'kitchenWallBottom'],
          ['height', 'kitchenWallHeight'],
          ['depth', 'kitchenWallDepth'],
        ] as const)
          if (unchanged(field)) k.wallUnits[key] = before.wallUnits[key];
      }
      k.slots.forEach((slot, i) => {
        const field = form.elements.namedItem(`kitchenOffset${i}`) as HTMLInputElement;
        const originalIndex =
          field.closest<HTMLElement>('[data-kitchen-slot]')?.dataset.originalSlot;
        const old =
          originalIndex !== undefined && originalIndex !== ''
            ? before.slots[Number(originalIndex)]
            : undefined;
        if (!old || old.kind !== slot.kind || old.run !== slot.run) return;
        if (unchanged(`kitchenOffset${i}`)) slot.offset = old.offset;
        if (unchanged(`kitchenWidth${i}`)) slot.width = old.width;
      });
    }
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
    if (first === field) field.focus();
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
    const defaultKind: FurnitureItem['kind'] =
      defaultRoom?.kind === 'bedroom'
        ? 'bed'
        : defaultRoom?.kind === 'bathroom'
          ? 'shower'
          : 'sofa';
    const initial = createFurniture({ kind: defaultKind });
    const roomPicker =
      rooms.length > 0
        ? `<label class="furniture-field">Pièce de placement<select name="targetRoom" class="select">${rooms.map((room) => `<option value="${esc(room.id)}"${room.id === defaultRoom?.id ? ' selected' : ''}>${esc(room.name)}</option>`).join('')}</select></label>`
        : '';
    this.dialog.innerHTML = `<div class="furniture-dialog-heading"><h2 id="furniture-add-title">Ajouter un meuble</h2><button type="button" class="btn icon-button" data-variant="ghost" data-size="icon-sm" data-add-close aria-label="Fermer">${icon('close', 20)}</button></div><p>Renseignez ses dimensions réelles.${!rooms.length && preferredName ? ` Placement dans : <strong>${esc(preferredName)}</strong>.` : ''} Vous pourrez ensuite le déplacer dans la maison.</p>
      <form id="furniture-add-form">${roomPicker}<div class="furniture-field-grid two"><label class="furniture-field">Type de meuble<select name="kind" class="select">${kindOptions(initial.kind)}</select></label><label class="furniture-field">Nom<input name="name" class="input" value="${esc(initial.name)}" data-preset-name="${esc(initial.name)}" maxlength="100" required></label></div>${sectionField(sections, defaultSectionId)}${dimensionsFields(initial)}<label class="furniture-field">Hauteur de pose au-dessus du sol <span>cm</span><input name="elevation" class="input" type="number" min="0" max="2000" step="0.1" value="${cm(initial.elevation ?? 0)}"></label>${sofaFields(initial)}${dressingFields(initial)}${kitchenFields(initial)}${showerFields(initial)}<p class="furniture-form-note">Les valeurs proposées sont des exemples. Remplacez-les par les mesures du meuble, poignées et accoudoirs compris.</p><label class="furniture-field furniture-tone-field">Teinte du volume<input name="color" type="color" value="${initial.color}"><span>Une teinte de repérage pour le volume simplifié.</span></label>${surfaceField('surface', 'Matière')}
      <div class="furniture-add-status" role="status"></div><div class="furniture-dialog-footer"><button type="button" class="btn furniture-cancel" data-variant="outline" data-add-close>Annuler</button><button type="submit" class="btn primary-button">Ajouter dans la maison ${icon('arrow', 17)}</button></div></form>`;
    const form = this.dialog.querySelector<HTMLFormElement>('form')!;
    updateSofaFields(form, initial.kind);
    updateDressingFields(form, initial.kind);
    updateShowerFields(form, initial.kind);
    updateTelevisionFields(form, initial.kind, true);
    syncDepthLabel(form, initial.kind);
    this.dialog.showModal();
    this.adapter.onDialogState?.(true);
  }

  private dialogClick = (event: Event) => {
    const target = event.target as HTMLElement;
    if (target.closest('[data-add-close]')) {
      this.dialog.close();
      return;
    }
    this.dressingRunClick(target);
  };

  private dialogChange = (event: Event) => {
    kitchenSlotChange(event.target as HTMLElement);
    const input = event.target as HTMLInputElement;
    const form = this.dialog.querySelector<HTMLFormElement>('form')!;
    if (input.name === 'kind') {
      const preset = createFurniture({ kind: input.value as FurnitureItem['kind'] });
      (form.elements.namedItem('sofaShape') as HTMLSelectElement).value = 'straight';
      (form.elements.namedItem('sofaSide') as HTMLSelectElement).value = 'left';
      (form.elements.namedItem('returnDepth') as HTMLInputElement).value = '180';
      (form.elements.namedItem('returnWidth') as HTMLInputElement).value = '90';
      (form.elements.namedItem('showerTray') as HTMLInputElement).value = String(
        cm(preset.showerTray ?? 0.06),
      );
      for (const side of SHOWER_PANEL_SIDES)
        (form.elements.namedItem(showerPanelField(side)) as HTMLInputElement).checked = (
          preset.showerPanels ?? ['left']
        ).includes(side);
      for (const side of SHOWER_PANEL_SIDES)
        (form.elements.namedItem(showerPanelLengthField(side)) as HTMLInputElement).value = '';
      (form.elements.namedItem('elevation') as HTMLInputElement).value = String(
        cm(preset.elevation ?? 0),
      );
      updateSofaFields(form, input.value);
      updateShowerFields(form, input.value);
      for (const key of ['width', 'depth', 'height'] as const)
        (form.elements.namedItem(key) as HTMLInputElement).value = String(cm(preset[key]));
      const nameInput = form.elements.namedItem('name') as HTMLInputElement;
      if (!nameInput.value.trim() || nameInput.value === nameInput.dataset.presetName)
        nameInput.value = preset.name;
      nameInput.dataset.presetName = preset.name;
      (form.elements.namedItem('color') as HTMLInputElement).value = preset.color;
      const surfaceInput = form.elements.namedItem('surface') as HTMLSelectElement | null;
      if (surfaceInput) surfaceInput.value = preset.surface ?? 'matte';
      const wallBox = form.elements.namedItem('kitchenWallUnits') as HTMLInputElement | null;
      if (wallBox) wallBox.checked = false;
      const slotBox = form.querySelector<HTMLElement>('[data-kitchen-slots]');
      if (slotBox) slotBox.replaceChildren();
      (form.elements.namedItem('tvDiagonal') as HTMLInputElement).value = String(
        preset.tvDiagonalInches ?? '',
      );
      updateTelevisionFields(form, input.value, true);
      // A fresh dressing starts as a single run matching the preset width.
      (form.elements.namedItem('dressingRunDepth') as HTMLInputElement).value = String(
        cm((preset.dressing ?? preset.kitchen)?.runDepth ?? 0.6),
      );
      // Only a dressing derives its overall size from the runs; other kinds keep the preset.
      applyDressingRuns(
        form,
        (preset.dressing ?? preset.kitchen)?.runs ?? [{ length: preset.width }],
        input.value === 'dressing' || input.value === 'kitchen',
      );
      updateDressingFields(form, input.value);
      syncDepthLabel(form, input.value);
    }
    if (input.name === 'sectionId') syncNewSectionField(form);
    if (input.name === 'kitchenWallUnits') syncKitchenWallUnits(form);
    if (input.name?.startsWith('kitchen')) syncDressingTotals(form, 'kitchen');
    if (input.name === 'sofaShape')
      updateSofaFields(form, (form.elements.namedItem('kind') as HTMLSelectElement).value, true);
    if (input.name?.startsWith('showerPanel')) syncShowerSpans(form);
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
