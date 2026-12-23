import type { FurnitureItem, WallPlatePost } from '../../model';
import { cm, control, type CategoryForm } from '../categoryForm';
import { MAX_PLATE_POSTS, plateWidth, WALL_PLATE_POSTS } from './model';

const LABELS: Record<WallPlatePost, string> = {
  socket: 'Prise de courant',
  rj45: 'Prise RJ45',
  tv: 'Prise TV',
  cable: 'Sortie de câble',
  switch: 'Interrupteur',
  shutter: 'Commande de volet',
};
const NAMES = Array.from({ length: MAX_PLATE_POSTS }, (_, index) => `platePost${index + 1}`);
const postsOf = (item: FurnitureItem): WallPlatePost[] =>
  item.kind === 'wall-plate' ? item.params.posts : ['socket'];

const select = (name: string, index: number, value: WallPlatePost | undefined) =>
  `<label class="furniture-field">Poste ${index + 1}<select name="${name}" class="select">${index ? `<option value="">Aucun</option>` : ''}${WALL_PLATE_POSTS.map((post) => `<option value="${post}"${post === value ? ' selected' : ''}>${LABELS[post]}</option>`).join('')}</select></label>`;

/** The posts from left to right; the plate's width follows their number. */
export const wallPlateForm: CategoryForm = {
  fields(item) {
    const posts = postsOf(item);
    return `<fieldset class="furniture-shape-fields" data-plate-fields${item.locked ? ' disabled' : ''}><legend>Postes</legend><div class="furniture-field-grid two">${NAMES.map((name, index) => select(name, index, posts[index])).join('')}</div><p class="furniture-form-note">De gauche à droite, vus de face. La largeur suit le nombre de postes.</p></fieldset>`;
  },
  sync(form, kind) {
    const fields = form.querySelector<HTMLFieldSetElement>('[data-plate-fields]');
    if (!fields) return;
    fields.hidden = kind === undefined;
    fields.disabled = kind === undefined || form.dataset.geometryLocked === 'true';
  },
  reset(form, preset) {
    const posts = postsOf(preset);
    NAMES.forEach((name, index) => {
      control<HTMLSelectElement>(form, name)!.value = posts[index] ?? '';
    });
  },
  input(form, name) {
    if (!NAMES.includes(name)) return;
    const count = NAMES.filter((post) => control<HTMLSelectElement>(form, post)!.value).length;
    control(form, 'width')!.value = String(cm(plateWidth(count)));
  },
  read(data, measurements) {
    const posts = NAMES.map((name) => data.get(name)).filter(Boolean) as WallPlatePost[];
    measurements.params = { posts };
  },
};
