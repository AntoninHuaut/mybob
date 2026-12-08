import type { FurnitureItem, SofaConfiguration } from '../../model';
import { cm, type CategoryForm } from '../categoryForm';
import { sofaDiagram } from './diagram';

const sofaOf = (item: FurnitureItem): SofaConfiguration | undefined =>
  item.kind === 'sofa' ? item.params : undefined;

function sofaFields(item: FurnitureItem) {
  const sofa = sofaOf(item);
  return `<fieldset class="furniture-shape-fields" data-sofa-fields${item.locked ? ' disabled' : ''}><legend>Forme du canapé</legend><label class="furniture-field">Configuration<select name="sofaShape" class="select"><option value="straight"${!sofa ? ' selected' : ''}>Canapé droit</option><option value="corner"${sofa?.shape === 'corner' ? ' selected' : ''}>Canapé d’angle avec dossier en retour</option><option value="chaise"${sofa?.shape === 'chaise' ? ' selected' : ''}>Canapé avec méridienne</option></select></label><div class="furniture-shape-config mt-3 border-t border-[var(--line)] pt-[3px]" data-sofa-config${sofa ? '' : ' hidden'}><label class="furniture-field">Retour vu de face<select name="sofaSide" class="select"><option value="left"${sofa?.side !== 'right' ? ' selected' : ''}>À gauche</option><option value="right"${sofa?.side === 'right' ? ' selected' : ''}>À droite</option></select></label><div class="furniture-field-grid two"><label class="furniture-field">Profondeur totale <span>cm</span><input type="number" class="input" name="returnDepth" min="5" max="2000" step="0.1" value="${cm(sofa ? item.depth : Math.max(1.8, item.depth + 0.6))}"></label><label class="furniture-field">Largeur du retour <span>cm</span><input type="number" class="input" name="returnWidth" min="5" max="2000" step="0.1" value="${cm(sofa?.returnWidth ?? 0.9)}"></label></div><p class="furniture-form-note">Les deux profondeurs partent de l’arrière du dossier. Saisissez la profondeur totale du côté allongé, pas la différence. La largeur du retour est celle de la place allongée vue de face.</p><div class="shape-diagram mt-2.5 rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface)] p-2 max-[480px]:p-[5px] [&>svg]:mx-auto [&>svg]:block [&>svg]:h-auto [&>svg]:max-h-[170px] [&>svg]:w-full" data-sofa-diagram></div></div></fieldset>`;
}
function syncSofa(form: HTMLFormElement, active: boolean, expandDepth = false) {
  const fields = form.querySelector<HTMLFieldSetElement>('[data-sofa-fields]');
  if (!fields) return;
  fields.hidden = !active;
  fields.disabled = !active || form.dataset.geometryLocked === 'true';
  const shape = (form.elements.namedItem('sofaShape') as HTMLSelectElement).value;
  form.querySelector<HTMLElement>('[data-sofa-config]')!.hidden = !active || shape === 'straight';
  form
    .querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      '[data-sofa-config] input, [data-sofa-config] select',
    )
    .forEach((input) => (input.disabled = !active || shape === 'straight'));
  if (expandDepth && active && shape !== 'straight') {
    const total = form.elements.namedItem('returnDepth') as HTMLInputElement;
    const body = Number((form.elements.namedItem('depth') as HTMLInputElement).value);
    if (Number(total.value) <= body + 5) total.value = String(Math.max(180, body + 60));
  }
  const diagram = form.querySelector<HTMLElement>('[data-sofa-diagram]');
  if (diagram && active && shape !== 'straight')
    diagram.innerHTML = sofaDiagram(new FormData(form));
}

export const sofaForm: CategoryForm = {
  fields: sofaFields,
  // A shaped sofa stores its body depth in the shape; the overall depth is the return's.
  depth: { label: 'Profondeur du corps', value: (item) => sofaOf(item)?.seatDepth ?? item.depth },
  sync: (form, kind) => syncSofa(form, kind !== undefined),
  change(form, input) {
    if (input.name === 'sofaShape') syncSofa(form, true, true);
  },
  reset(form) {
    (form.elements.namedItem('sofaShape') as HTMLSelectElement).value = 'straight';
    (form.elements.namedItem('sofaSide') as HTMLSelectElement).value = 'left';
    (form.elements.namedItem('returnDepth') as HTMLInputElement).value = '180';
    (form.elements.namedItem('returnWidth') as HTMLInputElement).value = '90';
  },
  read(data, measurements) {
    const shape = data.get('sofaShape');
    if (shape !== 'corner' && shape !== 'chaise') return;
    measurements.params = {
      shape,
      side: data.get('sofaSide') === 'right' ? ('right' as const) : ('left' as const),
      seatDepth: measurements.depth,
      returnWidth: Number(data.get('returnWidth')) / 100,
    };
    measurements.depth = Number(data.get('returnDepth')) / 100;
  },
  keepExact(next, item, unchanged) {
    const shaped = sofaOf(next);
    if (!shaped) return false;
    const before = sofaOf(item);
    if (unchanged('depth')) shaped.seatDepth = before?.seatDepth ?? item.depth;
    if (before && unchanged('returnWidth')) shaped.returnWidth = before.returnWidth;
    if (before && unchanged('returnDepth')) next.depth = item.depth;
    return true;
  },
};
