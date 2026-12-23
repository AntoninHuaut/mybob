import type { DressingBay, FurnitureItem } from '../../model';
import { cm, control, type CategoryForm, type FormPage } from '../categoryForm';
import { CARD, numberField, removeRunRows, renumberRows } from './fields';
import { readRunChain } from './form';
import { cornerDepth, MAX_BAYS, PLAIN_FRAME } from './model';

const baysOf = (item: FurnitureItem): DressingBay[] =>
  (item.kind === 'dressing' && item.params?.bays) || [];

const comma = (metres: number) => String(cm(metres)).replace('.', ',');
const heightsText = (heights: number[]) => heights.map(comma).join(' ; ');
const drawersText = (drawers: DressingBay['drawers']) =>
  drawers.map(({ bottom, height }) => `${comma(bottom)}-${comma(bottom + height)}`).join(' ; ');

const listField = (name: string, label: string, value: string, example: string, item: string) =>
  `<label class="furniture-field">${label} <span>cm</span><input type="text" class="input" name="${name}" value="${value}" placeholder="Aucun" pattern="\\s*(${item}(\\s*;\\s*${item})*)?\\s*" title="Par exemple ${example}"></label>`;
const NUMBER = '\\d+([.,]\\d+)?';

function bayRow(bay: DressingBay, i: number, original = false): string {
  return `<div data-bay data-original="${original ? i : ''}" class="${CARD}"><div class="furniture-field-grid two">${numberField(`bayRun${i}`, 'Tronçon', bay.run + 1, 1, 12, '')}
    ${numberField(`bayOffset${i}`, 'Position', cm(bay.offset))}
    ${numberField(`bayWidth${i}`, 'Largeur', cm(bay.width), 20)}
    <label class="furniture-field">Profondeur des étagères <span>cm</span><input type="number" class="input" name="bayShelfDepth${i}" value="${bay.shelfDepth === undefined ? '' : cm(bay.shelfDepth)}" min="5" max="2000" step="0.1" placeholder="Entière"></label></div>
    ${listField(`bayShelves${i}`, 'Étagères, hauteurs du dessus', heightsText(bay.shelves), '40 ; 80 ; 120', NUMBER)}
    ${listField(`bayRails${i}`, 'Tringles, hauteurs', heightsText(bay.rails), '190', NUMBER)}
    ${listField(`bayDrawers${i}`, 'Tiroirs, du bas au haut de chacun', drawersText(bay.drawers), '10-27 ; 28-45', `${NUMBER}\\s*-\\s*${NUMBER}`)}
    <div class="kitchen-slot-actions mt-2 flex items-center justify-between gap-2 text-xs"><label class="flex items-center gap-2"><input type="checkbox" class="input" name="bayOpen${i}"${bay.open ? ' checked' : ''}> Sans côtés ni dessus</label>
    <button type="button" class="btn text-button" data-variant="destructive-ghost" data-size="sm" data-bay-remove>Retirer ce caisson</button></div></div>`;
}

function baysPage(item: FurnitureItem): FormPage {
  const bays = baysOf(item);
  return {
    title: 'Aménagement intérieur',
    marker: 'data-bays-fields',
    advanced: true,
    body: `<p class="furniture-form-note">Sans caisson, chaque tronçon porte une étagère et une tringle. Les caissons fixent la largeur et les aménagements de chaque partie ; les hauteurs partent du bas du meuble.</p>
    <div data-bays>${bays.map((bay, i) => bayRow(bay, i, true)).join('')}</div>
    <button type="button" class="btn dressing-add-run" data-variant="outline" data-size="sm" data-bay-add>Ajouter un caisson</button>`,
  };
}

const parts = (text: string) => text.split(';').filter((part) => part.trim());
const metres = (text: string) => Number(text.trim().replace(',', '.')) / 100;

function readBays(data: FormData): DressingBay[] {
  const bays: DressingBay[] = [];
  for (let i = 0; data.has(`bayRun${i}`); i++) {
    const text = (name: string) => String(data.get(`${name}${i}`) ?? '');
    bays.push({
      run: Number(text('bayRun')) - 1,
      offset: metres(text('bayOffset')),
      width: metres(text('bayWidth')),
      ...(data.has(`bayOpen${i}`) ? { open: true as const } : {}),
      ...(text('bayShelfDepth') ? { shelfDepth: metres(text('bayShelfDepth')) } : {}),
      shelves: parts(text('bayShelves')).map(metres),
      rails: parts(text('bayRails')).map(metres),
      drawers: parts(text('bayDrawers')).map((part) => {
        const [bottom, top] = part.split('-').map(metres);
        return { bottom, height: Math.round((top - bottom) * 1e4) / 1e4 };
      }),
    });
  }
  return bays;
}

/** The stored length that shows as `value`, so what was left alone keeps its exact metres. */
const stored = (value: number, before: readonly (number | undefined)[]) =>
  before.find((old) => old !== undefined && cm(old) === cm(value)) ?? value;

function withStoredMetres(bay: DressingBay, old: DressingBay): DressingBay {
  return {
    ...bay,
    offset: stored(bay.offset, [old.offset]),
    width: stored(bay.width, [old.width]),
    ...(bay.shelfDepth === undefined
      ? {}
      : { shelfDepth: stored(bay.shelfDepth, [old.shelfDepth]) }),
    shelves: bay.shelves.map((height) => stored(height, old.shelves)),
    rails: bay.rails.map((height) => stored(height, old.rails)),
    drawers: bay.drawers.map((drawer) => {
      const same = old.drawers.find((other) => drawersText([other]) === drawersText([drawer]));
      if (same) return same;
      const bottom = stored(
        drawer.bottom,
        old.drawers.map((other) => other.bottom),
      );
      if (bottom === drawer.bottom) return drawer;
      return { bottom, height: drawer.bottom + drawer.height - bottom };
    }),
  };
}

const MIN_WIDTH = 0.2;

/** The frame a run without any draws by itself: where an added one starts from. */
function plainBays(form: HTMLFormElement): DressingBay[] {
  const chain = readRunChain(new FormData(form));
  const height = Number(control(form, 'height')?.value) / 100 || 2.2;
  return chain.runs.flatMap((run, index) => {
    const offset = cornerDepth(chain, index);
    const width = run.length - offset;
    const shelves = [height * PLAIN_FRAME.shelf];
    const rails = [height * PLAIN_FRAME.rail];
    return width < MIN_WIDTH ? [] : [{ run: index, offset, width, shelves, rails, drawers: [] }];
  });
}

/** The first stretch no frame takes, wide enough for one. */
function freeStretch(form: HTMLFormElement) {
  const chain = readRunChain(new FormData(form));
  const bays = readBays(new FormData(form));
  for (const [run, { length }] of chain.runs.entries()) {
    let offset = cornerDepth(chain, run);
    const onRun = bays.filter((bay) => bay.run === run).sort((a, b) => a.offset - b.offset);
    for (const bay of [...onRun, { offset: length, width: 0 }]) {
      if (bay.offset - offset >= MIN_WIDTH) return { run, offset, width: bay.offset - offset };
      offset = Math.max(offset, bay.offset + bay.width);
    }
  }
  return undefined;
}

/** Halves the widest frame when the runs are full, and gives the freed half. */
function halveWidest(form: HTMLFormElement) {
  const bays = readBays(new FormData(form));
  const index = bays.reduce((best, bay, i) => (bay.width > bays[best].width ? i : best), 0);
  const { run, offset, width } = bays[index];
  const half = Math.floor(width * 500) / 1000;
  if (half < MIN_WIDTH) return undefined;
  control(form, `bayWidth${index}`)!.value = String(cm(half));
  return { run, offset: offset + half, width: half };
}

/** The frames of a dressing and their fittings. */
export const baysForm: CategoryForm = {
  pages: (item) => [baysPage(item)],
  sync(form, kind) {
    const fields = form.querySelector<HTMLFieldSetElement>('[data-bays-fields]');
    if (!fields) return;
    fields.hidden = kind === undefined;
    fields.disabled = kind === undefined || form.dataset.geometryLocked === 'true';
  },
  reset: (form) => form.querySelector('[data-bays]')?.replaceChildren(),
  click(target, form) {
    const container = form.querySelector('[data-bays]');
    if (!container) return false;
    const run = target.closest<HTMLElement>('[data-dressing-remove]');
    if (run) {
      removeRunRows(container, 'bayRun', Number(run.dataset.dressingRemove));
      return true;
    }
    // Once a dressing has frames, a run without any would show nothing.
    if (target.closest('[data-dressing-add]') && container.children.length) {
      const added = plainBays(form).at(-1);
      const taken = readBays(new FormData(form)).some((bay) => bay.run === added?.run);
      if (added && !taken && container.children.length < MAX_BAYS)
        container.insertAdjacentHTML('beforeend', bayRow(added, container.children.length));
      return true;
    }
    if (target.closest('[data-bay-add]')) {
      const count = container.children.length;
      if (count >= MAX_BAYS) return true;
      const span = count ? (freeStretch(form) ?? halveWidest(form)) : undefined;
      const added = span
        ? [{ ...span, shelves: [], rails: [], drawers: [] }]
        : count
          ? []
          : plainBays(form);
      container.insertAdjacentHTML(
        'beforeend',
        added.map((bay, i) => bayRow(bay, count + i)).join(''),
      );
      return true;
    }
    const remove = target.closest('[data-bay-remove]');
    if (!remove) return false;
    remove.closest('[data-bay]')?.remove();
    renumberRows(container);
    return true;
  },
  read(data, measurements) {
    const bays = readBays(data);
    if (bays.length) measurements.params = { ...readRunChain(data), bays };
  },
  keepExact(next, item, _unchanged, form) {
    if (next.kind !== 'dressing' || !next.params?.bays || next.params === item.params) return false;
    const before = baysOf(item);
    const rows = [...form.querySelectorAll<HTMLElement>('[data-bay]')];
    next.params.bays = next.params.bays.map((bay, i) => {
      const { original } = rows[i].dataset;
      return original ? withStoredMetres(bay, before[Number(original)]) : bay;
    });
    return false;
  },
};
