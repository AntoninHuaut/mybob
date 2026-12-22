import {
  showerPanelField,
  showerPanelFromField,
  showerPanelLengthField,
  showerPanelSwingField,
  type FurnitureItem,
  type ShowerFloorFinish,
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
import { defaultGroutColor } from '../../../model/paint';

/** Tiles offered when the shower floor is first tiled: a 5 × 5 cm grey mosaic. */
const DEFAULT_SHOWER_TILES: ShowerFloorFinish = { color: '#8a8c8e', length: 0.05, width: 0.05 };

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

const COLUMN_FIELDS = [
  'showerHeadShape',
  'showerHeadSize',
  'showerColumnHeight',
  'showerHandShower',
  'showerColumnSide',
];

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
  return `<div class="furniture-panel-span furniture-field-grid two" data-shower-span="${side}"${ticked ? '' : ' hidden'}><label class="furniture-field">Longueur, paroi ${SHOWER_PANEL_LABELS[side].toLowerCase()} <span>cm</span><input name="${showerPanelLengthField(side)}" class="input" type="number" min="5" max="2000" step="0.1" placeholder="Entière" value="${span ? cm(span.length) : ''}"${ticked ? '' : ' disabled'}></label>${from}<label class="furniture-field">Volet battant <span>cm</span><input name="${showerPanelSwingField(side)}" class="input" type="number" min="10" max="120" step="0.1" placeholder="Aucun" value="${span?.swing ? cm(span.swing) : ''}"${ticked ? '' : ' disabled'}></label></div>`;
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
  return `<fieldset class="furniture-shape-fields" data-shower-fields${item.locked ? ' disabled' : ''}><legend>Douche</legend><label class="furniture-field">Hauteur du bac <span>cm</span><input name="showerTray" class="input" type="number" min="0" max="40" step="0.1" value="${cm(tray)}"></label><div class="furniture-panel-sides-field mt-3 text-[13px] leading-[1.4] text-[var(--ink)]"><span>Parois vitrées</span><div class="furniture-panel-sides mt-1.5 grid grid-cols-2 gap-x-2.5 gap-y-1">${sides}</div></div>${spans}<div class="furniture-field-grid two mt-3"><label class="furniture-field">Pommeau<select name="showerHeadShape" class="select"><option value="square"${column.headShape === 'square' ? ' selected' : ''}>Carré</option><option value="round"${column.headShape === 'round' ? ' selected' : ''}>Rond</option></select></label><label class="furniture-field">Côté de la colonne<select name="showerColumnSide" class="select">${columnSides}</select></label></div><div class="furniture-field-grid two mt-3"><label class="furniture-field">Dimension du pommeau <span>cm</span><input name="showerHeadSize" class="input" type="number" min="5" max="60" step="0.1" value="${cm(column.headSize)}"></label><label class="furniture-field">Hauteur de colonne <span>cm</span><input name="showerColumnHeight" class="input" type="number" min="${Math.ceil(cm(tray)) + 5}" max="300" step="0.1" value="${cm(column.height)}"></label></div><label class="furniture-panel-side mt-3 flex min-h-[30px] items-center gap-2"><input type="checkbox" class="input" name="showerHandShower"${column.handShower ? ' checked' : ''}> Pommeau à main sur barre</label>${showerFloorFields(item)}<div class="shape-diagram mt-2.5 rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface)] p-2 max-[480px]:p-[5px] [&>svg]:mx-auto [&>svg]:block [&>svg]:h-auto [&>svg]:max-h-[170px] [&>svg]:w-full" data-shower-diagram></div><p class="furniture-form-note">0 cm de bac donne une douche italienne. Laissez la longueur vide pour une paroi sur tout le côté ; une paroi plus courte laisse l’entrée ouverte. Elle part du fond pour les côtés gauche et droit. Le pommeau est au bout de la colonne ; choisissez son côté sur le bac. Un volet battant prolonge une paroi raccourcie ; il s’ouvre vers l’intérieur pendant la visite (E, clic ou gâchette).</p></fieldset>`;
}
function showerFloorFields(item: FurnitureItem) {
  const finish = showerOf(item)?.floorFinish;
  const tiles = finish ?? DEFAULT_SHOWER_TILES;
  const off = finish ? '' : ' disabled';
  return `<label class="furniture-panel-side mt-3 flex min-h-[30px] items-center gap-2"><input type="checkbox" class="input" name="showerFloorTiles"${finish ? ' checked' : ''}> Sol carrelé (receveur à carreler)</label><div data-shower-tiles${finish ? '' : ' hidden'}><div class="furniture-field-grid two mt-2"><label class="furniture-field">Longueur du carreau <span>cm</span><input name="showerTileLength" class="input" type="number" min="2" max="300" step="0.1" value="${cm(tiles.length)}"${off}></label><label class="furniture-field">Largeur du carreau <span>cm</span><input name="showerTileWidth" class="input" type="number" min="2" max="300" step="0.1" value="${cm(tiles.width)}"${off}></label></div><div class="furniture-field-grid two mt-3"><label class="furniture-field">Couleur du carreau<input name="showerTileColor" class="input h-9 p-1" type="color" value="${tiles.color}"${off}></label><label class="furniture-field">Finition<select name="showerTileSurface" class="select"${off}><option value="satin"${tiles.surface === 'mineral' ? '' : ' selected'}>Satinée</option><option value="mineral"${tiles.surface === 'mineral' ? ' selected' : ''}>Mat minéral</option></select></label></div><div class="furniture-field-grid two mt-3"><label class="furniture-panel-side flex min-h-[30px] items-center gap-2"><input type="checkbox" class="input" name="showerGroutCustom"${tiles.groutColor ? ' checked' : ''}${off}> Joint d’une autre couleur</label><label class="furniture-field">Couleur du joint<input name="showerGroutColor" class="input h-9 p-1" type="color" value="${tiles.groutColor ?? defaultGroutColor(tiles.color)}"${tiles.groutColor ? off : ' disabled'}></label></div></div>`;
}

/** Tile controls apply only to a tiled floor; the grout colour only when chosen. */
function syncShowerTiles(form: HTMLFormElement) {
  const tiled = Boolean(control(form, 'showerFloorTiles')?.checked);
  const block = form.querySelector<HTMLElement>('[data-shower-tiles]');
  if (block) block.hidden = !tiled;
  for (const name of [
    'showerTileLength',
    'showerTileWidth',
    'showerTileColor',
    'showerTileSurface',
    'showerGroutCustom',
  ]) {
    const field = form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;
    if (field) field.disabled = !tiled;
  }
  const grout = control(form, 'showerGroutColor');
  if (grout) grout.disabled = !tiled || !control(form, 'showerGroutCustom')?.checked;
}

/** A length field only applies to a ticked side: the others are hidden and left out of the form. */
function syncShowerSpans(form: HTMLFormElement) {
  const activeSides: ShowerPanelSide[] = [];
  const spans: Partial<Record<ShowerPanelSide, ShowerPanelSpan>> = {};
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
        const swingCm = Number(control(form, showerPanelSwingField(side))?.value || NaN);
        spans[side] = {
          length: lenCm / 100,
          ...(fromVal === 'right' && (side === 'front' || side === 'back')
            ? { from: 'right' as const }
            : {}),
          ...(swingCm > 0 ? { swing: swingCm / 100 } : {}),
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
    const swing = String(data.get(showerPanelSwingField(side)) ?? '').trim();
    if (swing) span.swing = Number(swing) / 100;
    spans[side] = span;
  }
  return Object.keys(spans).length ? spans : undefined;
}

function showerTilesFromForm(data: FormData): ShowerFloorFinish {
  const finish: ShowerFloorFinish = {
    color: String(data.get('showerTileColor') ?? DEFAULT_SHOWER_TILES.color),
    length: Number(data.get('showerTileLength') ?? 0) / 100,
    width: Number(data.get('showerTileWidth') ?? 0) / 100,
  };
  if (data.get('showerTileSurface') === 'mineral') finish.surface = 'mineral';
  if (data.has('showerGroutCustom'))
    finish.groutColor = String(data.get('showerGroutColor') ?? defaultGroutColor(finish.color));
  return finish;
}

export const showerForm: CategoryForm = {
  fields: showerFields,
  sync(form, kind) {
    const fields = form.querySelector<HTMLFieldSetElement>('[data-shower-fields]');
    if (!fields) return;
    fields.hidden = kind === undefined;
    fields.disabled = kind === undefined || form.dataset.geometryLocked === 'true';
    syncShowerSpans(form);
    syncShowerTiles(form);
  },
  reset(form, preset) {
    const params = showerOf(preset);
    control(form, 'showerTray')!.value = String(cm(params?.tray ?? DEFAULT_SHOWER_TRAY));
    for (const side of SHOWER_PANEL_SIDES) {
      control(form, showerPanelField(side))!.checked = (
        params?.panels ?? DEFAULT_SHOWER_PANELS
      ).includes(side);
      control(form, showerPanelLengthField(side))!.value = '';
      control(form, showerPanelSwingField(side))!.value = '';
    }
    control(form, 'showerFloorTiles')!.checked = params?.floorFinish !== undefined;
    syncShowerTiles(form);
    const column = params?.column ?? defaultShowerColumn(preset.width, preset.height);
    control(form, 'showerHeadShape')!.value = column.headShape;
    control(form, 'showerHeadSize')!.value = String(cm(column.headSize));
    control(form, 'showerColumnHeight')!.value = String(cm(column.height));
    control(form, 'showerHandShower')!.checked = column.handShower;
    control(form, 'showerColumnSide')!.value = column.side;
  },
  change(form, input) {
    if (input.name?.startsWith('showerPanel')) syncShowerSpans(form);
    if (input.name === 'height') {
      // The column stands inside the shower: lowering one brings the other down.
      const column = control(form, 'showerColumnHeight');
      if (column && Number(column.value) > Number(input.value)) column.value = input.value;
    }
    if (input.name === 'showerFloorTiles' || input.name === 'showerGroutCustom')
      syncShowerTiles(form);
  },
  read(data, measurements) {
    const panelSpans = showerSpansFromForm(data);
    const side = String(data.get('showerColumnSide') ?? '');
    measurements.params = {
      tray: Number(data.get('showerTray') ?? 0) / 100,
      panels: SHOWER_PANEL_SIDES.filter((side) => data.has(showerPanelField(side))),
      ...(panelSpans ? { panelSpans } : {}),
      ...(data.has('showerFloorTiles') ? { floorFinish: showerTilesFromForm(data) } : {}),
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
  keepExact(next, item, unchanged) {
    const shower = showerOf(next);
    const before = showerOf(item);
    if (shower && before && unchanged('showerTray')) shower.tray = before.tray;
    if (shower?.column) {
      if (before?.column) {
        if (unchanged('showerHeadSize')) shower.column.headSize = before.column.headSize;
        if (unchanged('showerColumnHeight')) shower.column.height = before.column.height;
      } else if (COLUMN_FIELDS.every(unchanged))
        // A piece saved without touching the column controls keeps its absent column,
        // so re-saving an older shower never moves it onto the parametric rendering.
        delete shower.column;
    }
    const tiles = showerOf(next)?.floorFinish;
    const tilesBefore = showerOf(item)?.floorFinish;
    if (tiles && tilesBefore) {
      if (unchanged('showerTileLength')) tiles.length = tilesBefore.length;
      if (unchanged('showerTileWidth')) tiles.width = tilesBefore.width;
    }
    const spans = showerOf(next)?.panelSpans;
    const previous = showerOf(item)?.panelSpans;
    if (!spans || !previous) return false;
    for (const side of SHOWER_PANEL_SIDES) {
      const before = previous[side];
      const after = spans[side];
      if (before && after && unchanged(showerPanelLengthField(side))) after.length = before.length;
      if (before?.swing && after?.swing && unchanged(showerPanelSwingField(side)))
        after.swing = before.swing;
    }
    return false;
  },
};
