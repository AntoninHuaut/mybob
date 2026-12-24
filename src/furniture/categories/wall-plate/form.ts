import { escapeHtml as esc } from '../../../ui/format';
import { icon } from '../../../ui/icons';
import { morph } from '../../../ui/morph';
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
/** Each mechanism as seen on the wall, on a 40 × 40 ground. */
const FACES: Record<WallPlatePost, string> = {
  socket:
    '<circle cx="20" cy="20" r="13" fill="#e3e3de" stroke="#b9b9b2"/><g fill="#33363a"><circle cx="14" cy="21" r="2"/><circle cx="26" cy="21" r="2"/></g><circle cx="20" cy="13" r="2" fill="#a9adb0"/>',
  rj45: '<path d="M11 11h18v18H11z" fill="#e3e3de" stroke="#b9b9b2"/><path d="M15 17h3v-3h4v3h3v8H15z" fill="#33363a"/>',
  tv: '<circle cx="20" cy="20" r="10" fill="#e3e3de" stroke="#b9b9b2"/><circle cx="20" cy="20" r="5" fill="none" stroke="#8d9194" stroke-width="2"/><circle cx="20" cy="20" r="1.5" fill="#33363a"/>',
  cable:
    '<circle cx="20" cy="25" r="5" fill="#33363a"/><path d="M20 25v13" stroke="#33363a" stroke-width="3"/>',
  switch:
    '<rect x="9" y="7" width="22" height="26" rx="2" fill="#fff" stroke="#b9b9b2"/><path d="M9 20h22" stroke="#dcdcd6"/>',
  shutter:
    '<rect x="9" y="7" width="22" height="26" rx="2" fill="#fff" stroke="#b9b9b2"/><path d="M9 20h22" stroke="#b9b9b2"/><path d="m16 15 4-4 4 4M16 25l4 4 4-4" fill="none" stroke="#33363a" stroke-width="1.6"/>',
};
const face = (post: WallPlatePost) =>
  `<svg viewBox="0 0 40 40" aria-hidden="true">${FACES[post]}</svg>`;

const NAMES = Array.from({ length: MAX_PLATE_POSTS }, (_, index) => `platePost${index + 1}`);
const postsOf = (item: FurnitureItem): WallPlatePost[] =>
  item.kind === 'wall-plate' ? item.params.posts : ['socket'];

/** The post being set, kept while the same plate stays open. */
let chosen = { plate: '', post: 0 };
const plateOf = (form: HTMLFormElement) => form.dataset.furnitureEdit!;
const chosenPost = (plate: string, count: number) =>
  chosen.plate === plate ? Math.min(chosen.post, count - 1) : 0;

/** Holds the post in the form; the drawn plate is what the visitor sees and uses. */
const select = (name: string, index: number, value: WallPlatePost | undefined) =>
  `<select name="${name}" hidden>${index ? '<option value="">Aucun</option>' : ''}${WALL_PLATE_POSTS.map((post) => `<option value="${post}"${post === value ? ' selected' : ''}>${LABELS[post]}</option>`).join('')}</select>`;

const LINKS: Record<ControlPost, { title: string; action: string; none: string }> = {
  switch: {
    title: 'Cet interrupteur allume',
    action: 'Relier en cliquant une lampe',
    none: 'Aucune lumière à ce niveau.',
  },
  shutter: {
    title: 'Cette commande ouvre et ferme',
    action: 'Relier en cliquant un volet',
    none: 'Aucun volet roulant à ce niveau.',
  },
};

/**
 * One box per target of the post, under the name of its room. Until its own links change, a post
 * keeps those to what the level lacks: a house may lose its shutters and get them back.
 */
function linkBoxes(
  index: number,
  post: ControlPost,
  all: PlateTarget[],
  linked: string[],
  untouched: boolean,
  linking: boolean,
) {
  const targets = all.filter((target) => target.post === post);
  const texts = LINKS[post];
  const name = `plateTarget${index + 1}`;
  const title = `<h3>${texts.title}</h3>`;
  const missing = untouched
    ? linked
        .filter((id) => !targets.some((target) => target.id === id))
        .map((id) => `<input type="hidden" name="${name}" value="${esc(id)}">`)
        .join('')
    : '';
  if (!targets.length) return `${title}<p class="furniture-form-note">${texts.none}</p>${missing}`;
  const rooms = [...new Set(targets.map((target) => target.room))];
  const box = ({ id, label }: PlateTarget) =>
    `<label class="furniture-lock"><input type="checkbox" class="input" name="${name}" value="${esc(id)}"${linked.includes(id) ? ' checked' : ''}> ${esc(label)}</label>`;
  const groups = rooms.map(
    (room) =>
      `<div role="group" aria-label="${esc(room)}"><strong>${esc(room)}</strong>${targets
        .filter((target) => target.room === room)
        .map(box)
        .join('')}</div>`,
  );
  return `${title}${missing}<p class="furniture-form-note" data-plate-unlinked>Rien pour l’instant.</p><ul class="plate-linked" data-plate-linked>${targets
    .map(
      ({ id, room, label }) =>
        `<li data-linked-target="${esc(id)}"><span>${esc(label)} <small>${esc(room)}</small></span><button type="button" class="btn" data-variant="ghost" data-size="icon-sm" data-plate-unlink="${esc(id)}" aria-label="Délier : ${esc(label)}, ${esc(room)}">${icon('close', 14)}</button></li>`,
    )
    .join(
      '',
    )}</ul><button type="button" class="btn plate-link" data-variant="outline" data-size="sm" data-plate-link="${index}" aria-pressed="${linking}">${linking ? 'Terminer' : texts.action}</button><details><summary>Choisir dans une liste</summary><div class="furniture-field-grid two">${groups.join('')}</div></details>`;
}

/** Draws each control post's links when its post changes, and lists those ticked. */
function syncLinks(form: HTMLFormElement, fields: HTMLElement) {
  const targets: PlateTarget[] = JSON.parse(fields.dataset.plateTargets!);
  fields.querySelectorAll<HTMLElement>('[data-plate-links]').forEach((links, index) => {
    const post = control<HTMLSelectElement>(form, NAMES[index])!.value as WallPlatePost | '';
    if (links.dataset.post !== post) {
      const untouched = links.dataset.post === undefined;
      links.dataset.post = post;
      links.innerHTML =
        post && isControlPost(post)
          ? linkBoxes(
              index,
              post,
              targets,
              JSON.parse(links.dataset.plateLinks!),
              untouched,
              fields.dataset.linking === String(index),
            )
          : '';
    }
    const boxes = [...links.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
    const unlinked = links.querySelector<HTMLElement>('[data-plate-unlinked]');
    if (unlinked) unlinked.hidden = boxes.some((box) => box.checked);
    for (const row of links.querySelectorAll<HTMLElement>('[data-linked-target]'))
      row.hidden = !boxes.some((box) => box.checked && box.value === row.dataset.linkedTarget);
  });
}

const plateHtml = (posts: WallPlatePost[], at: number) =>
  `<div class="plate-drawing" role="group" aria-label="Postes, de gauche à droite">${posts
    .map(
      (post, index) =>
        `<button type="button" data-plate-post="${index}" aria-pressed="${index === at}" aria-label="Poste ${index + 1} : ${LABELS[post]}">${face(post)}</button>`,
    )
    .join(
      '',
    )}</div>${posts.length < MAX_PLATE_POSTS ? `<button type="button" class="plate-add" data-plate-add aria-label="Ajouter un poste" title="Ajouter un poste">${icon('plus', 16)}</button>` : ''}`;
const typesHtml = (post: WallPlatePost) =>
  WALL_PLATE_POSTS.map(
    (type) =>
      `<button type="button" data-plate-type="${type}" aria-pressed="${type === post}">${face(type)}<span>${LABELS[type]}</span></button>`,
  ).join('');

/** Draws the plate again from the posts the form holds, on the one being set. */
function syncPlate(form: HTMLFormElement, fields: HTMLElement) {
  const posts = rowsOf(form).map(({ post }) => post);
  const at = chosenPost(plateOf(form), posts.length);
  const key = `${posts.join()}|${at}`;
  if (fields.dataset.drawn !== key) {
    fields.dataset.drawn = key;
    for (const [selector, html] of [
      ['[data-plate]', plateHtml(posts, at)],
      ['[data-plate-types]', typesHtml(posts[at])],
    ]) {
      const live = fields.querySelector(selector)!;
      const next = live.cloneNode(false) as Element;
      next.innerHTML = html;
      morph(live, next);
    }
  }
  fields.querySelector<HTMLElement>('[data-plate-remove]')!.hidden = posts.length < 2;
  fields.querySelectorAll<HTMLElement>('[data-plate-links]').forEach((links, index) => {
    links.hidden = index !== at || !links.innerHTML;
  });
}

interface Row {
  post: WallPlatePost;
  targets: string[];
}
const rowsOf = (form: HTMLFormElement): Row[] =>
  NAMES.map((name, index) => ({
    post: control<HTMLSelectElement>(form, name)!.value as WallPlatePost,
    targets: [...form.querySelectorAll<HTMLInputElement>(`input[name="plateTarget${index + 1}"]`)]
      .filter((box) => box.type === 'hidden' || box.checked)
      .map((box) => box.value),
  })).filter(({ post }) => post);

/** Puts other posts in the form, each with its links. */
function setRows(form: HTMLFormElement, rows: Row[]) {
  NAMES.forEach((name, index) => {
    control<HTMLSelectElement>(form, name)!.value = rows[index]?.post ?? '';
  });
  form.querySelectorAll<HTMLElement>('[data-plate-links]').forEach((links, index) => {
    links.dataset.plateLinks = JSON.stringify(rows[index]?.targets ?? []);
    delete links.dataset.post;
  });
  control(form, 'width')!.value = String(cm(plateWidth(rows.length)));
}

const forgetMissing = (form: HTMLFormElement, name: string) =>
  form.querySelectorAll(`input[type=hidden][name="${name}"]`).forEach((input) => input.remove());

/** The posts from left to right; the plate's width follows their number. */
export const wallPlateForm: CategoryForm = {
  leads: true,
  fields(item, { targets, linking }) {
    const posts = postsOf(item);
    const linked = (item.kind === 'wall-plate' && item.params.targets) || [];
    return `<fieldset class="furniture-shape-fields" data-plate-fields data-plate-targets="${esc(JSON.stringify(targets))}" data-linking="${linking ?? ''}"${item.locked ? ' disabled' : ''}><legend>Plaque</legend><div class="plate-row" data-plate></div><div class="plate-types" role="group" aria-label="Type du poste choisi" data-plate-types></div><button type="button" class="btn" data-variant="destructive-ghost" data-size="sm" data-plate-remove>Retirer ce poste</button>${NAMES.map((name, index) => select(name, index, posts[index])).join('')}${NAMES.map((_, index) => `<div class="plate-links" data-plate-links="${esc(JSON.stringify(linked[index] ?? []))}" hidden></div>`).join('')}</fieldset>`;
  },
  sync(form) {
    const fields = form.querySelector<HTMLFieldSetElement>('[data-plate-fields]');
    if (!fields) return;
    fields.disabled = form.dataset.geometryLocked === 'true';
    syncLinks(form, fields);
    syncPlate(form, fields);
  },
  input(form, name) {
    if (name.startsWith('plateTarget')) forgetMissing(form, name);
    if (!NAMES.includes(name)) return;
    control(form, 'width')!.value = String(cm(plateWidth(rowsOf(form).length)));
  },
  click(target, form) {
    const plate = plateOf(form);
    const rows = rowsOf(form);
    const at = chosenPost(plate, rows.length);
    const post = target.closest<HTMLElement>('[data-plate-post]')?.dataset.platePost;
    if (post) {
      chosen = { plate, post: Number(post) };
      return true;
    }
    const type = target.closest<HTMLElement>('[data-plate-type]')?.dataset.plateType;
    if (type) {
      control<HTMLSelectElement>(form, NAMES[at])!.value = type;
      return true;
    }
    if (target.closest('[data-plate-add]')) {
      setRows(form, [...rows, { post: rows[at].post, targets: [] }]);
      chosen = { plate, post: rows.length };
      return true;
    }
    if (target.closest('[data-plate-remove]')) {
      setRows(
        form,
        rows.filter((_, index) => index !== at),
      );
      chosen = { plate, post: Math.max(0, at - 1) };
      return true;
    }
    const unlink = target.closest<HTMLElement>('[data-plate-unlink]')?.dataset.plateUnlink;
    if (unlink === undefined) return false;
    const name = `plateTarget${at + 1}`;
    forgetMissing(form, name);
    for (const box of form.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`))
      if (box.value === unlink) box.checked = false;
    return true;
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
