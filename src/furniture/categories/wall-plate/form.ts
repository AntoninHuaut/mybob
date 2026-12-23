import { escapeHtml as esc } from '../../../ui/format';
import type { FurnitureItem, WallPlatePost } from '../../model';
import { cm, control, untouched, type CategoryForm } from '../categoryForm';
import type { PlateTarget } from './controls';
import {
  isControlPost,
  MAX_PLATE_POSTS,
  plateWidth,
  WALL_PLATE_POSTS,
  type ControlPost,
} from './model';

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

const LINKS: Record<ControlPost, { legend: string; none: string }> = {
  switch: { legend: 'lumières', none: 'Aucune lumière à ce niveau.' },
  shutter: { legend: 'volets', none: 'Aucun volet roulant à ce niveau.' },
};

/**
 * One box per target of the post, under the name of its room. Without any target, an untouched
 * post keeps its links: a house may lose its shutters and get them back.
 */
function linkBoxes(
  index: number,
  post: ControlPost,
  all: PlateTarget[],
  linked: string[],
  untouched: boolean,
) {
  const targets = all.filter((target) => target.post === post);
  const rooms = [...new Set(targets.map((target) => target.room))];
  const box = ({ id, label }: PlateTarget) =>
    `<label class="furniture-lock"><input type="checkbox" class="input" name="plateTarget${index + 1}" value="${esc(id)}"${linked.includes(id) ? ' checked' : ''}> ${esc(label)}</label>`;
  const groups = rooms.map(
    (room) =>
      `<div role="group" aria-label="${esc(room)}"><strong>${esc(room)}</strong>${targets
        .filter((target) => target.room === room)
        .map(box)
        .join('')}</div>`,
  );
  return `<fieldset class="furniture-shape-fields"><legend>Poste ${index + 1} : ${LINKS[post].legend}</legend>${
    targets.length
      ? `<p class="furniture-form-note" data-plate-unlinked>Non relié : cochez ce que ce poste commande.</p><div class="furniture-field-grid two">${groups.join('')}</div>`
      : `<p class="furniture-form-note">${LINKS[post].none}</p>${untouched ? linked.map((id) => `<input type="hidden" name="plateTarget${index + 1}" value="${esc(id)}">`).join('') : ''}`
  }</fieldset>`;
}

/** Draws each control post's list when its post changes, and says when it has no link. */
function syncLinks(form: HTMLFormElement, fields: HTMLElement) {
  const targets: PlateTarget[] = JSON.parse(fields.dataset.plateTargets!);
  fields.querySelectorAll<HTMLElement>('[data-plate-links]').forEach((links, index) => {
    const post = control<HTMLSelectElement>(form, NAMES[index])!.value as WallPlatePost | '';
    if (links.dataset.post !== post) {
      const untouched = links.dataset.post === undefined;
      links.dataset.post = post;
      links.innerHTML =
        post && isControlPost(post)
          ? linkBoxes(index, post, targets, JSON.parse(links.dataset.plateLinks!), untouched)
          : '';
    }
    const unlinked = links.querySelector<HTMLElement>('[data-plate-unlinked]');
    if (unlinked) unlinked.hidden = !!links.querySelector('input:checked');
  });
}

/** The posts from left to right; the plate's width follows their number. */
export const wallPlateForm: CategoryForm = {
  fields(item, targets) {
    const posts = postsOf(item);
    const linked = (item.kind === 'wall-plate' && item.params.targets) || [];
    return `<fieldset class="furniture-shape-fields" data-plate-fields data-plate-targets="${esc(JSON.stringify(targets))}"${item.locked ? ' disabled' : ''}><legend>Postes</legend><div class="furniture-field-grid two">${NAMES.map((name, index) => select(name, index, posts[index])).join('')}</div><p class="furniture-form-note">De gauche à droite, vus de face. La largeur suit le nombre de postes.</p>${NAMES.map((_, index) => `<div data-plate-links="${esc(JSON.stringify(linked[index] ?? []))}"></div>`).join('')}</fieldset>`;
  },
  sync(form, kind) {
    const fields = form.querySelector<HTMLFieldSetElement>('[data-plate-fields]');
    if (!fields) return;
    fields.hidden = kind === undefined;
    fields.disabled = kind === undefined || form.dataset.geometryLocked === 'true';
    syncLinks(form, fields);
  },
  reset(form, preset) {
    const posts = postsOf(preset);
    form.querySelectorAll<HTMLElement>('[data-plate-links]').forEach((links) => {
      delete links.dataset.post;
    });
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
    const rows = NAMES.map((name, index) => ({
      post: data.get(name) as WallPlatePost | '',
      targets: data.getAll(`plateTarget${index + 1}`).map(String),
    })).filter(({ post }) => post);
    const targets = rows.map((row) => row.targets);
    measurements.params = {
      posts: rows.map(({ post }) => post as WallPlatePost),
      ...(targets.some((ids) => ids.length) ? { targets } : {}),
    };
  },
  keepExact(next, item, _unchanged, form) {
    const controls = form.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      '[data-plate-fields] :is(select, input)',
    );
    // Another setting must not drop the links to what the level lacks for now.
    if (next.kind === 'wall-plate' && item.kind === 'wall-plate' && [...controls].every(untouched))
      next.params = item.params;
    return false;
  },
};
