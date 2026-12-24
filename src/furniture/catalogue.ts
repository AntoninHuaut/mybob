import { captureFocus, restoreFocus } from '../ui/focusKeeper';
import { escapeHtml as esc } from '../ui/format';
import { icon } from '../ui/icons';
import {
  CATALOGUE_FAMILIES,
  catalogueEntry,
  placeable,
  type CatalogueEntry,
  type Placeable,
} from './catalogueEntries';
import { createFurniture, type FurnitureItem, type FurnitureSection } from './model';
import type { Picture } from './thumbnail';

export interface CatalogueAdapter {
  /** The entry that follows the pointer until a click sets it down. */
  getPlacing(): string | undefined;
  /** Puts a new piece, or a ceiling light, on the pointer. */
  onPlace(chosen: Placeable): void;
  onStopPlacing(): void;
  onInspect?(open: boolean): void;
  /** A piece as it stands in the house; none without a 3D engine. */
  drawPicture?(item: FurnitureItem, width: number, height: number): Picture;
}

/** In canvas pixels: twice the size on screen, for sharp edges. */
const PICTURE = { width: 176, height: 128 };

/** The ceiling light is no piece of furniture: nothing to build a picture from. */
const LIGHT_PICTURE =
  '<svg viewBox="0 0 88 64" aria-hidden="true"><path d="M20 12h48" stroke="#b9bdb6" stroke-width="2"/><path d="M36 12h16v5H36z" fill="#d9dbd5"/><path d="M28 27a16 10 0 0 1 32 0z" fill="#fff" stroke="#b9bdb6"/><path d="M28 27a16 13 0 0 0 32 0z" fill="#ffe9a8" stroke="#e2c871"/></svg>';

/** Accents and case do not count in a search. */
const plain = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').replaceAll('œ', 'oe').toLowerCase();

/** Every piece by its picture, beside the house: choose one, then click where it goes. */
export class FurnitureCatalogue {
  readonly root = document.createElement('section');
  private shown = false;
  private section?: FurnitureSection;
  private opener?: string;
  private family = '';
  private pictures = new Map<string, Picture>();

  constructor(
    private list: HTMLElement,
    private adapter: CatalogueAdapter,
  ) {
    this.root.className = 'furniture-catalogue';
    this.root.setAttribute('aria-labelledby', 'furniture-catalogue-title');
    this.root.hidden = true;
    const chip = (family: string) =>
      `<button type="button" data-catalogue-family="${esc(family)}" aria-pressed="${!family}">${esc(family || 'Tout')}</button>`;
    const card = ({ id, label, piece }: CatalogueEntry) =>
      `<button type="button" class="furniture-card" data-catalogue-entry="${id}" aria-pressed="false">${piece ? `<canvas width="${PICTURE.width}" height="${PICTURE.height}" aria-hidden="true"></canvas>` : LIGHT_PICTURE}<span>${label}</span></button>`;
    this.root.innerHTML = `<header class="furniture-inspector-head"><button type="button" class="btn" data-variant="ghost" data-size="icon-sm" data-catalogue-close aria-label="Retour à la liste">${icon('chevron', 18)}</button><h2 id="furniture-catalogue-title"></h2></header>
      <input type="search" class="input" placeholder="Rechercher : canapé, prise…" aria-label="Rechercher dans le catalogue">
      <div class="furniture-catalogue-families" role="group" aria-label="Familles">${['', ...CATALOGUE_FAMILIES.map(({ title }) => title)].map(chip).join('')}</div>
      ${CATALOGUE_FAMILIES.map(({ title, entries }) => `<div role="group" aria-label="${esc(title)}" data-catalogue-group="${esc(title)}"><h3>${esc(title)}</h3><div class="furniture-catalogue-cards">${entries.map(card).join('')}</div></div>`).join('')}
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
    return [...this.root.querySelectorAll<HTMLButtonElement>('[data-catalogue-entry]')];
  }

  /** `section` receives what is added from here; `chosen` goes straight on the pointer. */
  open(section?: FurnitureSection, chosen?: string) {
    if (!this.shown) this.opener = captureFocus(this.list);
    this.shown = true;
    this.setSection(section);
    this.search.value = '';
    this.family =
      CATALOGUE_FAMILIES.find(({ entries }) => entries.some(({ id }) => id === chosen))?.title ??
      '';
    this.filter();
    this.sync();
    this.root.hidden = false;
    this.root.parentElement?.setAttribute('data-catalogue', '');
    this.adapter.onInspect?.(true);
    this.root.scrollIntoView?.({ block: 'start' });
    if (chosen) {
      this.cards
        .find(({ dataset }) => dataset.catalogueEntry === chosen)!
        .focus({ preventScroll: true });
      if (this.adapter.getPlacing() !== chosen) this.choose(chosen);
    } else this.focus();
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

  /** Marks the card waiting for its place. */
  sync() {
    const placing = this.adapter.getPlacing();
    for (const card of this.cards)
      card.setAttribute('aria-pressed', String(card.dataset.catalogueEntry === placing));
  }

  dispose() {
    this.close();
    this.root.remove();
  }

  /** One picture per frame, so the catalogue opens at once. */
  private draw(cards: HTMLButtonElement[]) {
    const missing = cards.filter(
      ({ dataset }) =>
        catalogueEntry(dataset.catalogueEntry!).piece &&
        !this.pictures.has(dataset.catalogueEntry!),
    );
    // What is on screen first.
    const next = missing.find((card) => !card.closest('[hidden]')) ?? missing[0];
    const draw = this.adapter.drawPicture;
    if (!draw || !next || !this.shown || typeof ImageData === 'undefined') return;
    const canvas = next.querySelector('canvas')!;
    const { id, piece } = catalogueEntry(next.dataset.catalogueEntry!);
    const picture = draw(createFurniture(piece), canvas.width, canvas.height);
    this.pictures.set(id, picture);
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
      for (const card of group.querySelectorAll<HTMLElement>('[data-catalogue-entry]')) {
        const { label, words: more = '' } = catalogueEntry(card.dataset.catalogueEntry!);
        const text = plain(`${label} ${more} ${title}`);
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
    const entry = target.closest<HTMLElement>('[data-catalogue-entry]')?.dataset.catalogueEntry;
    if (!entry) return;
    if (entry === this.adapter.getPlacing()) this.adapter.onStopPlacing();
    else this.choose(entry);
  };

  private choose(entry: string) {
    this.adapter.onPlace(placeable(catalogueEntry(entry), this.section?.id));
  }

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
