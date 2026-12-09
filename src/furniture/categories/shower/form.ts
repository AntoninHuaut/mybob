import {
  showerPanelField,
  showerPanelFromField,
  showerPanelLengthField,
  type FurnitureItem,
  type ShowerColumn,
  type ShowerPanelSide,
  type ShowerParams,
  type ShowerPanelSpan,
} from '../../model';
import { cm, control, type CategoryForm } from '../categoryForm';
import { showerDiagram } from './diagram';
import {
  DEFAULT_SHOWER_PANELS,
  DEFAULT_SHOWER_TRAY,
  SHOWER_COLUMN_SIDES,
  SHOWER_PANEL_SIDES,
  defaultShowerColumn,
} from './model';

const SHOWER_PANEL_LABELS: Record<ShowerPanelSide, string> = {
  left: 'Gauche',
  right: 'Droite',
  front: 'Avant',
  back: 'Arrière',
};

const SHOWER_COLUMN_SIDE_LABELS: Record<ShowerColumn['side'], string> = {
  back: 'Au fond',
  left: 'À gauche',
  right: 'À droite',
};

const showerOf = (item: FurnitureItem): ShowerParams | undefined =>
  item.kind === 'shower' ? item.params : undefined;

function showerSpanRow(item: FurnitureItem, side: ShowerPanelSide) {
  const params = showerOf(item);
  const span = params?.panelSpans?.[side];
  const ticked = (params?.panels ?? DEFAULT_SHOWER_PANELS).includes(side);
  const from =
    side === 'front' || side === 'back'
      ? `<label class="furniture-field">Départ de la paroi <select name="${showerPanelFromField(side)}" class="select"><option value="left"${span?.from === 'right' ? '' : ' selected'}>Depuis la gauche</option><option value="right"${span?.from === 'right' ? ' selected' : ''}>Depuis la droite</option></select></label>`
      : '';
  return `<div class="furniture-panel-span furniture-field-grid two" data-shower-span="${side}"${ticked ? '' : ' hidden'}><label class="furniture-field">Longueur, paroi ${SHOWER_PANEL_LABELS[side].toLowerCase()} <span>cm</span><input name="${showerPanelLengthField(side)}" class="input" type="number" min="5" max="2000" step="0.1" placeholder="Entière" value="${span ? cm(span.length) : ''}"${ticked ? '' : ' disabled'}></label>${from}</div>`;
}

function showerFields(item: FurnitureItem) {
  const params = showerOf(item);
  const tray = params?.tray ?? DEFAULT_SHOWER_TRAY;
  const panels = params?.panels ?? DEFAULT_SHOWER_PANELS;
  const column = params?.column ?? defaultShowerColumn(item.width, item.height);
  const sides = SHOWER_PANEL_SIDES.map(
    (side) =>
      `<label class="furniture-panel-side flex min-h-[30px] items-center gap-2"><input type="checkbox" class="input" name="${showerPanelField(side)}"${panels.includes(side) ? ' checked' : ''}> ${SHOWER_PANEL_LABELS[side]}</label>`,
  ).join('');
  const spans = SHOWER_PANEL_SIDES.map((side) => showerSpanRow(item, side)).join('');
  const columnSides = SHOWER_COLUMN_SIDES.map(
    (side) =>
      `<option value="${side}"${column.side === side ? ' selected' : ''}>${SHOWER_COLUMN_SIDE_LABELS[side]}</option>`,
  ).join('');
  return `<fieldset class="furniture-shape-fields" data-shower-fields${item.locked ? ' disabled' : ''}><legend>Douche</legend><label class="furniture-field">Hauteur du bac <span>cm</span><input name="showerTray" class="input" type="number" min="0" max="40" step="0.5" value="${cm(tray)}"></label><div class="furniture-panel-sides-field mt-3 text-[13px] leading-[1.4] text-[var(--ink)]"><span>Parois vitrées</span><div class="furniture-panel-sides mt-1.5 grid grid-cols-2 gap-x-2.5 gap-y-1">${sides}</div></div>${spans}<div class="furniture-field-grid two mt-3"><label class="furniture-field">Pommeau<select name="showerHeadShape" class="select"><option value="square"${column.headShape === 'square' ? ' selected' : ''}>Carré</option><option value="round"${column.headShape === 'round' ? ' selected' : ''}>Rond</option></select></label><label class="furniture-field">Côté de la colonne<select name="showerColumnSide" class="select">${columnSides}</select></label></div><div class="furniture-field-grid two mt-3"><label class="furniture-field">Dimension du pommeau <span>cm</span><input name="showerHeadSize" class="input" type="number" min="5" max="60" step="0.1" value="${cm(column.headSize)}"></label><label class="furniture-field">Hauteur de colonne <span>cm</span><input name="showerColumnHeight" class="input" type="number" min="${Math.ceil(cm(tray)) + 5}" max="300" step="0.1" value="${cm(column.height)}"></label></div><label class="furniture-panel-side mt-3 flex min-h-[30px] items-center gap-2"><input type="checkbox" class="input" name="showerHandShower"${column.handShower ? ' checked' : ''}> Pommeau à main sur barre</label><div class="shape-diagram mt-2.5 rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface)] p-2 max-[480px]:p-[5px] [&>svg]:mx-auto [&>svg]:block [&>svg]:h-auto [&>svg]:max-h-[170px] [&>svg]:w-full" data-shower-diagram></div><p class="furniture-form-note">0 cm de bac donne une douche italienne. Laissez la longueur vide pour une paroi sur tout le côté ; une paroi plus courte laisse l’entrée ouverte. Elle part du fond pour les côtés gauche et droit. Le pommeau est au bout de la colonne ; choisissez son côté sur le bac.</p></fieldset>`;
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

/** A ticked side with a length in centimetres is a short panel; a blank length is the whole side. */
function showerSpansFromForm(
  data: FormData,
): Partial<Record<ShowerPanelSide, ShowerPanelSpan>> | undefined {
  const spans: Partial<Record<ShowerPanelSide, ShowerPanelSpan>> = {};
  for (const side of SHOWER_PANEL_SIDES) {
    if (!data.has(showerPanelField(side))) continue;
    const raw = String(data.get(showerPanelLengthField(side)) ?? '').trim();
    if (!raw) continue;
    const span: ShowerPanelSpan = { length: Number(raw) / 100 };
    if ((side === 'front' || side === 'back') && data.get(showerPanelFromField(side)) === 'right')
      span.from = 'right';
    spans[side] = span;
  }
  return Object.keys(spans).length ? spans : undefined;
}

export const showerForm: CategoryForm = {
  fields: showerFields,
  sync(form, kind) {
    const fields = form.querySelector<HTMLFieldSetElement>('[data-shower-fields]');
    if (!fields) return;
    fields.hidden = kind === undefined;
    fields.disabled = kind === undefined || form.dataset.geometryLocked === 'true';
    syncShowerSpans(form);
  },
  reset(form, preset) {
    const params = showerOf(preset);
    control(form, 'showerTray')!.value = String(cm(params?.tray ?? DEFAULT_SHOWER_TRAY));
    for (const side of SHOWER_PANEL_SIDES) {
      control(form, showerPanelField(side))!.checked = (
        params?.panels ?? DEFAULT_SHOWER_PANELS
      ).includes(side);
      control(form, showerPanelLengthField(side))!.value = '';
    }
    const column = params?.column ?? defaultShowerColumn(preset.width, preset.height);
    control(form, 'showerHeadShape')!.value = column.headShape;
    control(form, 'showerHeadSize')!.value = String(cm(column.headSize));
    control(form, 'showerColumnHeight')!.value = String(cm(column.height));
    control(form, 'showerHandShower')!.checked = column.handShower;
    control(form, 'showerColumnSide')!.value = column.side;
  },
  change(form, input) {
    if (input.name?.startsWith('showerPanel')) syncShowerSpans(form);
  },
  read(data, measurements) {
    const panelSpans = showerSpansFromForm(data);
    const side = String(data.get('showerColumnSide') ?? '');
    measurements.params = {
      tray: Number(data.get('showerTray') ?? 0) / 100,
      panels: SHOWER_PANEL_SIDES.filter((side) => data.has(showerPanelField(side))),
      ...(panelSpans ? { panelSpans } : {}),
      column: {
        headShape: data.get('showerHeadShape') === 'square' ? 'square' : 'round',
        headSize: Number(data.get('showerHeadSize') ?? 0) / 100,
        height: Number(data.get('showerColumnHeight') ?? 0) / 100,
        handShower: data.has('showerHandShower'),
        side: (SHOWER_COLUMN_SIDES as readonly string[]).includes(side)
          ? (side as ShowerColumn['side'])
          : 'back',
      },
    };
  },
  keepExact(next, item, unchanged, form) {
    // A piece saved without touching the column controls keeps its absent column,
    // so re-saving an older shower never moves it onto the parametric rendering.
    const nextShower = showerOf(next);
    if (showerOf(item)?.column === undefined && nextShower?.column) {
      const defaults = defaultShowerColumn(item.width, item.height);
      const col = nextShower.column;
      const ticked = (form.elements.namedItem('showerHandShower') as HTMLInputElement | null)
        ?.checked;
      if (
        !col.handShower &&
        !ticked &&
        col.headShape === defaults.headShape &&
        col.headSize === defaults.headSize &&
        col.height === defaults.height &&
        col.side === defaults.side
      )
        delete (next as { params?: ShowerParams }).params?.column;
    }
    const spans = showerOf(next)?.panelSpans;
    const previous = showerOf(item)?.panelSpans;
    if (!spans || !previous) return false;
    for (const side of SHOWER_PANEL_SIDES) {
      const before = previous[side];
      const after = spans[side];
      if (before && after && unchanged(showerPanelLengthField(side))) after.length = before.length;
    }
    return false;
  },
};
