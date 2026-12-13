import type { BedParams, FurnitureItem } from '../../model';
import { cm, control, type CategoryForm } from '../categoryForm';
import { defaultBedParams } from './model';

const DEFAULT_BEDDING_COLOR = '#c46d4c';

const bedOf = (item: FurnitureItem): BedParams | undefined =>
  item.kind === 'bed' ? item.params : undefined;

function bedFields(item: FurnitureItem) {
  const params = bedOf(item);
  const p = params ?? defaultBedParams(item.height);
  const hasBedding = params?.beddingColor !== undefined;
  const beddingColor = params?.beddingColor ?? DEFAULT_BEDDING_COLOR;
  return `<fieldset class="furniture-shape-fields" data-bed-fields${item.locked ? ' disabled' : ''}><legend>Lit</legend><label class="furniture-panel-side flex min-h-[30px] items-center gap-2"><input type="checkbox" class="input" name="bedHeadboard"${p.headboard ? ' checked' : ''}> Tête de lit</label><div class="furniture-field-grid two mt-3"><label class="furniture-field">Pieds<select name="bedLegShape" class="select"><option value="square"${p.legShape === 'square' ? ' selected' : ''}>Carrés</option><option value="round"${p.legShape === 'round' ? ' selected' : ''}>Ronds</option></select></label><label class="furniture-field">Hauteur des pieds <span>cm</span><input name="bedLegHeight" class="input" type="number" min="0" max="60" step="0.1" value="${cm(p.legHeight)}"></label></div><div class="furniture-field-grid two mt-3"><label class="furniture-field">Hauteur du sommier <span>cm</span><input name="bedBaseHeight" class="input" type="number" min="2" max="60" step="0.1" value="${cm(p.baseHeight)}"></label><label class="furniture-field">Hauteur du matelas <span>cm</span><input name="bedMattressHeight" class="input" type="number" min="5" max="60" step="0.1" value="${cm(p.mattressHeight)}"></label></div><div class="furniture-field-grid two mt-3"><label class="furniture-field">Couleur des pieds<input name="bedLegColor" class="input h-9 p-1" type="color" value="${p.legColor}"></label><label class="furniture-field">Couleur de la literie<input name="bedBeddingColor" class="input h-9 p-1" type="color" value="${beddingColor}"${hasBedding ? '' : ' disabled'}></label></div><label class="furniture-panel-side mt-2 flex min-h-[30px] items-center gap-2"><input type="checkbox" class="input" name="bedHasBedding"${hasBedding ? ' checked' : ''}> Couette et oreillers</label><p class="furniture-form-note">La couleur principale du meuble habille le sommier (et la tête de lit). La somme pieds + sommier + matelas reste sous la hauteur totale.</p></fieldset>`;
}

function syncBeddingColor(form: HTMLFormElement) {
  const checked = Boolean(
    (form.elements.namedItem('bedHasBedding') as HTMLInputElement | null)?.checked,
  );
  const color = form.elements.namedItem('bedBeddingColor') as HTMLInputElement | null;
  if (color) color.disabled = !checked || form.dataset.geometryLocked === 'true';
}

export const bedForm: CategoryForm = {
  fields: bedFields,
  sync(form, kind) {
    const fields = form.querySelector<HTMLFieldSetElement>('[data-bed-fields]');
    if (!fields) return;
    fields.hidden = kind === undefined;
    fields.disabled = kind === undefined || form.dataset.geometryLocked === 'true';
    if (kind !== undefined) syncBeddingColor(form);
  },
  reset(form, preset) {
    const params = bedOf(preset);
    const p = params ?? defaultBedParams(preset.height);
    control(form, 'bedHeadboard')!.checked = p.headboard;
    control(form, 'bedLegShape')!.value = p.legShape;
    control(form, 'bedLegHeight')!.value = String(cm(p.legHeight));
    control(form, 'bedLegColor')!.value = p.legColor;
    control(form, 'bedBaseHeight')!.value = String(cm(p.baseHeight));
    control(form, 'bedMattressHeight')!.value = String(cm(p.mattressHeight));
    control(form, 'bedHasBedding')!.checked = params?.beddingColor !== undefined;
    control(form, 'bedBeddingColor')!.value = params?.beddingColor ?? DEFAULT_BEDDING_COLOR;
    syncBeddingColor(form);
  },
  change(form, input) {
    if (input.name === 'bedHasBedding') syncBeddingColor(form);
  },
  read(data, measurements) {
    const hasBedding = data.has('bedHasBedding');
    const params: BedParams = {
      headboard: data.has('bedHeadboard'),
      legShape: data.get('bedLegShape') === 'round' ? 'round' : 'square',
      legHeight: Number(data.get('bedLegHeight') ?? 0) / 100,
      legColor: String(data.get('bedLegColor') ?? '#5e4736'),
      baseHeight: Number(data.get('bedBaseHeight') ?? 0) / 100,
      mattressHeight: Number(data.get('bedMattressHeight') ?? 0) / 100,
    };
    if (hasBedding)
      params.beddingColor = String(data.get('bedBeddingColor') ?? DEFAULT_BEDDING_COLOR);
    measurements.params = params;
  },
  keepExact(next, item) {
    // Re-saving an older bed without changing its controls keeps its absent params.
    const nextBed = bedOf(next);
    if (bedOf(item) === undefined && nextBed) {
      const defaults = defaultBedParams(item.height);
      if (
        nextBed.headboard === defaults.headboard &&
        nextBed.legShape === defaults.legShape &&
        nextBed.legHeight === defaults.legHeight &&
        nextBed.legColor.toLowerCase() === defaults.legColor.toLowerCase() &&
        nextBed.baseHeight === defaults.baseHeight &&
        nextBed.mattressHeight === defaults.mattressHeight &&
        nextBed.beddingColor === undefined
      )
        delete (next as { params?: BedParams }).params;
    }
    return false;
  },
};
