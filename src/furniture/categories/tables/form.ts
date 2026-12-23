import type { DeskParams, FurnitureItem } from '../../model';
import { control, type CategoryForm } from '../categoryForm';
import { DEFAULT_DESK, deskParams } from './model';

export const deskForm: CategoryForm = {
  fields(item) {
    const { base, drawers } = deskParams(item);
    return `<fieldset data-desk-fields class="furniture-shape-fields"><legend>Bureau</legend><label class="furniture-field">Piètement<select name="deskBase" class="select"><option value="legs"${base === 'legs' ? ' selected' : ''}>Quatre pieds</option><option value="lift"${base === 'lift' ? ' selected' : ''}>Électrique, réglable en hauteur</option></select></label><label class="furniture-lock"><input type="checkbox" class="input" name="deskDrawers"${drawers ? ' checked' : ''}> Caisson à tiroirs</label></fieldset>`;
  },
  sync(form, kind) {
    const fields = form.querySelector<HTMLFieldSetElement>('[data-desk-fields]');
    if (!fields) return;
    fields.hidden = kind === undefined;
    fields.disabled = kind === undefined || form.dataset.geometryLocked === 'true';
  },
  initialize(form, item) {
    control<HTMLSelectElement>(form, 'deskBase')!.value = deskParams(item).base;
  },
  reset(form) {
    control<HTMLSelectElement>(form, 'deskBase')!.value = DEFAULT_DESK.base;
    control(form, 'deskDrawers')!.checked = DEFAULT_DESK.drawers;
  },
  read(data, measurements) {
    const params: DeskParams = {
      base: data.get('deskBase') === 'lift' ? 'lift' : 'legs',
      drawers: data.has('deskDrawers'),
    };
    // The default desk carries no parameters, like those of earlier houses.
    if (params.base !== DEFAULT_DESK.base || params.drawers !== DEFAULT_DESK.drawers)
      measurements.params = params;
  },
  keepExact(next, item: FurnitureItem, unchanged) {
    if (next.kind === 'desk' && item.kind === 'desk' && item.params && !next.params)
      if (unchanged('deskBase') && unchanged('deskDrawers')) next.params = item.params;
    return false;
  },
};
