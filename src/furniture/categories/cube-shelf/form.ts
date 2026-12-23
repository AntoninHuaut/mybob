import type { CubeShelfParams, FurnitureItem } from '../../model';
import { control, type CategoryForm } from '../categoryForm';
import { MAX_SHELF_CELLS } from './model';

const DEFAULTS: CubeShelfParams = { columns: 4, rows: 2, filling: 'empty' };
const shelfOf = (item: FurnitureItem) => (item.kind === 'cube-shelf' ? item.params : DEFAULTS);

export const cubeShelfForm: CategoryForm = {
  fields(item) {
    const { columns, rows, filling } = shelfOf(item);
    const count = (name: string, label: string, value: number, max: number) =>
      `<label class="furniture-field">${label}<input type="number" class="input" name="${name}" value="${value}" min="1" max="${max}" step="1" required></label>`;
    return `<fieldset data-cube-shelf-fields class="furniture-shape-fields"><legend>Cases</legend><div class="furniture-field-grid two">${count('shelfColumns', 'Colonnes', columns, MAX_SHELF_CELLS.columns)}${count('shelfRows', 'Rangées', rows, MAX_SHELF_CELLS.rows)}</div><label class="furniture-field">Contenu<select name="shelfFilling" class="select"><option value="empty"${filling === 'empty' ? ' selected' : ''}>Vide</option><option value="records"${filling === 'records' ? ' selected' : ''}>Vinyles</option></select></label></fieldset>`;
  },
  sync(form, kind) {
    const fields = form.querySelector<HTMLFieldSetElement>('[data-cube-shelf-fields]');
    if (!fields) return;
    fields.hidden = kind === undefined;
    fields.disabled = kind === undefined || form.dataset.geometryLocked === 'true';
  },
  initialize(form, item) {
    control<HTMLSelectElement>(form, 'shelfFilling')!.value = shelfOf(item).filling;
  },
  reset(form, preset) {
    const { columns, rows, filling } = shelfOf(preset);
    control(form, 'shelfColumns')!.value = String(columns);
    control(form, 'shelfRows')!.value = String(rows);
    control<HTMLSelectElement>(form, 'shelfFilling')!.value = filling;
  },
  read(data, measurements) {
    measurements.params = {
      columns: Number(data.get('shelfColumns')),
      rows: Number(data.get('shelfRows')),
      filling: data.get('shelfFilling') === 'records' ? 'records' : 'empty',
    };
  },
};
