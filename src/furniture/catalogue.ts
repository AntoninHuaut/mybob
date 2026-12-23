import { captureFocus, restoreFocus } from '../ui/focusKeeper';
import { escapeHtml as esc } from '../ui/format';
import { icon } from '../ui/icons';
import { categoryPreset } from './categories/models';
import {
  createFurniture,
  FURNITURE_CATEGORIES,
  type FurnitureItem,
  type FurnitureKind,
  type FurnitureSection,
} from './model';
import type { Picture } from './thumbnail';

export interface CatalogueAdapter {
  /** The kind that follows the pointer until a click sets it down. */
  getPlacing(): FurnitureKind | undefined;
  /** Puts a new piece on the pointer. */
  onPlace(item: FurnitureItem): void;
  onStopPlacing(): void;
  onInspect?(open: boolean): void;
  /** A kind as it stands in the house; none without a 3D engine. */
  drawPicture?(kind: FurnitureKind, width: number, height: number): Picture;
}

/** In canvas pixels: twice the size on screen, for sharp edges. */
const PICTURE = { width: 176, height: 128 };

/** Accents and case do not count in a search. */
const plain = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').replaceAll('œ', 'oe').toLowerCase();

/** Every kind by its picture, beside the house: choose one, then click where it goes. */
export class FurnitureCatalogue {
  readonly root = document.createElement('section');
  private shown = false;
  private section?: FurnitureSection;
  private opener?: string;
  private family = '';
  private pictures = new Map<FurnitureKind, Picture>();

  constructor(
    private list: HTMLElement,
    private adapter: CatalogueAdapter,
  ) {
    this.root.className = 'furniture-catalogue';
    this.root.setAttribute('aria-labelledby', 'furniture-catalogue-title');
    this.root.hidden = true;
    const chip = (family: string) =>
      `<button type="button" data-catalogue-family="${esc(family)}" aria-pressed="${!family}">${esc(family || 'Tout')}</button>`;
    const card = (kind: FurnitureKind) =>
      `<button type="button" class="furniture-card" data-catalogue-kind="${kind}" aria-pressed="false"><canvas width="${PICTURE.width}" height="${PICTURE.height}" aria-hidden="true"></canvas><span>${categoryPreset(kind).label}</span></button>`;
    this.root.innerHTML = `<header class="furniture-inspector-head"><button type="button" class="btn" data-variant="ghost" data-size="icon-sm" data-catalogue-close aria-label="Retour à la liste">${icon('chevron', 18)}</button><h2 id="furniture-catalogue-title"></h2></header>
      <input type="search" class="input" placeholder="Rechercher : canapé, prise…" aria-label="Rechercher dans le catalogue">
      <div class="furniture-catalogue-families" role="group" aria-label="Familles">${['', ...FURNITURE_CATEGORIES.map(({ title }) => title)].map(chip).join('')}</div>
      ${FURNITURE_CATEGORIES.map(({ title, kinds }) => `<div role="group" aria-label="${esc(title)}" data-catalogue-group="${esc(title)}"><h3>${esc(title)}</h3><div class="furniture-catalogue-cards">${kinds.map(card).join('')}</div></div>`).join('')}
      <p role="status" data-catalogue-empty></p>`;
    list.after(this.root);
    this.root.addEventListener('click', this.click);
    this.root.addEventListener('input', this.filter);
    this.root.addEventListener('keydown', this.keydown);
  }

  get isOpen() {
    return this.shown;
  }
  private get search() {
    return this.root.querySelector<HTMLInputElement>('input')!;
  }
  private get cards() {
    return [...this.root.querySelectorAll<HTMLButtonElement>('[data-catalogue-kind]')];
  }

  /** `section` receives what is added from here. */
  open(section?: FurnitureSection) {
    if (!this.shown) this.opener = captureFocus(this.list);
    this.shown = true;
    this.setSection(section);
    this.search.value = '';
    this.family = '';
    this.filter();
    this.sync();
    this.root.hidden = false;
    this.root.parentElement?.setAttribute('data-catalogue', '');
    this.adapter.onInspect?.(true);
    this.root.scrollIntoView?.({ block: 'start' });
    this.focus();
    this.draw(this.cards);
  }

  focus() {
    // On a phone, the keyboard would hide the pictures.
    const touch = globalThis.matchMedia?.('(pointer: coarse)').matches;
    const first = touch
      ? this.root.querySelector<HTMLElement>('[data-catalogue-close]')!
      : this.search;
    first.focus({ preventScroll: true });
  }

  /** Another level, or an undo, may have taken the section away. */
  keepSection(sections: FurnitureSection[]) {
    if (this.section) this.setSection(sections.find(({ id }) => id === this.section!.id));
  }

  private setSection(section?: FurnitureSection) {
    this.section = section;
    this.root.querySelector('h2')!.textContent = section
      ? `Ajouter dans « ${section.name} »`
      : 'Ajouter un meuble';
  }

  close() {
    if (!this.shown) return;
    this.shown = false;
    if (this.adapter.getPlacing()) this.adapter.onStopPlacing();
    this.root.hidden = true;
    this.root.parentElement?.removeAttribute('data-catalogue');
    this.adapter.onInspect?.(false);
    restoreFocus(this.list, this.opener, '[data-furniture-action="add"]');
    this.opener = undefined;
  }

  /** Marks the kind waiting for its place. */
  sync() {
    const placing = this.adapter.getPlacing();
    for (const card of this.cards)
      card.setAttribute('aria-pressed', String(card.dataset.catalogueKind === placing));
  }

  dispose() {
    this.close();
    this.root.remove();
  }

  /** One picture per frame, so the catalogue opens at once. */
  private draw(cards: HTMLButtonElement[]) {
    const next = cards.find(
      ({ dataset }) => !this.pictures.has(dataset.catalogueKind as FurnitureKind),
    );
    const draw = this.adapter.drawPicture;
    if (!draw || !next || !this.shown || typeof ImageData === 'undefined') return;
    const canvas = next.querySelector('canvas')!;
    const kind = next.dataset.catalogueKind as FurnitureKind;
    const picture = draw(kind, canvas.width, canvas.height);
    this.pictures.set(kind, picture);
    canvas
      .getContext('2d')
      ?.putImageData(new ImageData(picture.data, picture.width, picture.height), 0, 0);
    requestAnimationFrame(() => this.draw(cards));
  }

  /** A search looks in every family. */
  private filter = () => {
    const words = plain(this.search.value).split(/\s+/).filter(Boolean);
    if (words.length) this.family = '';
    for (const chip of this.root.querySelectorAll<HTMLElement>('[data-catalogue-family]'))
      chip.setAttribute('aria-pressed', String(chip.dataset.catalogueFamily === this.family));
    let found = false;
    for (const group of this.root.querySelectorAll<HTMLElement>('[data-catalogue-group]')) {
      const title = group.dataset.catalogueGroup!;
      let any = false;
      for (const card of group.querySelectorAll<HTMLElement>('[data-catalogue-kind]')) {
        const text = plain(`${card.textContent} ${title}`);
        card.hidden = !words.every((word) => text.includes(word));
        any ||= !card.hidden;
      }
      group.hidden = !any || (!!this.family && title !== this.family);
      found ||= !group.hidden;
    }
    this.root.querySelector('[data-catalogue-empty]')!.textContent = found
      ? ''
      : 'Rien à ce nom. Essayez « table » ou « prise ».';
  };

  private click = (event: Event) => {
    const target = event.target as HTMLElement;
    if (target.closest('[data-catalogue-close]')) {
      this.close();
      return;
    }
    const chip = target.closest<HTMLElement>('[data-catalogue-family]');
    if (chip) {
      this.family = chip.dataset.catalogueFamily!;
      this.search.value = '';
      this.filter();
      return;
    }
    const kind = target.closest<HTMLElement>('[data-catalogue-kind]')?.dataset.catalogueKind;
    if (!kind) return;
    if (kind === this.adapter.getPlacing()) this.adapter.onStopPlacing();
    else
      this.adapter.onPlace(
        createFurniture({
          kind: kind as FurnitureKind,
          ...(this.section ? { sectionId: this.section.id } : {}),
        }),
      );
  };

  private keydown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (this.adapter.getPlacing()) this.adapter.onStopPlacing();
    else if (this.search.value) {
      this.search.value = '';
      this.filter();
    } else this.close();
  };
}
