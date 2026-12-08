import { televisionDimensions } from '../../television';
import { cm, control, type CategoryForm } from '../categoryForm';

/** The diagonal is the main size control; exact dimensions fold away under it. */
export const tvForm: CategoryForm = {
  sizeFields: (item) =>
    `<fieldset class="furniture-tv-fields my-3.5 rounded-[6px] border border-[var(--line)] p-3" data-tv-fields${item.locked ? ' disabled' : ''}><legend class="text-sm font-[550]">Taille de l’écran</legend><label class="furniture-field">Diagonale <span>pouces</span><input name="tvDiagonal" class="input" type="number" min="5" max="300" step="0.1" placeholder="Ex. 55" value="${item.kind === 'tv' ? (item.params?.diagonalInches ?? '') : ''}"></label><p class="furniture-form-note" data-tv-size-note>Écran 16:9. Le pied et les bordures sont estimés ; les dimensions exactes restent ajustables ci-dessous.</p></fieldset>`,
  sync(form, kind, reset) {
    const fields = form.querySelector<HTMLFieldSetElement>('[data-tv-fields]');
    if (!fields) return;
    const active = kind !== undefined;
    fields.hidden = !active;
    fields.disabled = !active || form.dataset.geometryLocked === 'true';
    const dimensions = form.querySelector<HTMLDetailsElement>('[data-dimensions]')!;
    dimensions.querySelector('summary')!.hidden = !active;
    if (reset) dimensions.open = !active;
    if (active) {
      const note = form.querySelector<HTMLElement>('[data-tv-size-note]')!;
      const w = control(form, 'width')!.value;
      const h = control(form, 'height')!.value;
      note.textContent = `Encombrement estimé : ${w} cm de large, ${h} cm de haut. Écran 16:9 ; pied et bordures estimés. Ajustez les dimensions exactes si nécessaire.`;
    }
  },
  reset(form, preset) {
    control(form, 'tvDiagonal')!.value = String(
      preset.kind === 'tv' ? (preset.params?.diagonalInches ?? '') : '',
    );
  },
  input(form, name) {
    if (name === 'tvDiagonal') {
      const inches = Number(control(form, 'tvDiagonal')!.value);
      if (inches >= 5 && inches <= 300) {
        const dims = televisionDimensions(inches);
        for (const key of ['width', 'depth', 'height'] as const)
          control(form, key)!.value = String(cm(dims[key]));
      }
    } else if (['width', 'height'].includes(name)) control(form, 'tvDiagonal')!.value = '';
  },
  read(data, measurements) {
    if (Number(data.get('tvDiagonal')) > 0)
      measurements.params = { diagonalInches: Number(data.get('tvDiagonal')) };
  },
};
