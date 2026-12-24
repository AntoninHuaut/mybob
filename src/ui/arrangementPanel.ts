import './arrangementPanel.css';
import {
  createFurnitureSection,
  type FurnitureItem,
  type FurnitureSection,
} from '../furniture/model';
import type { Level } from '../model/types';
import {
  alignFurniture,
  distributeFurniture,
  type AlignmentEdge,
  type ArrangementAxis,
} from '../furniture/arrangement';
import { setHidden } from './domWrites';
import { escapeHtml as esc } from './format';
import { icon } from './icons';

export interface ArrangementAdapter {
  getItems(): FurnitureItem[];
  getSections(): FurnitureSection[];
  getSelectedIds(): string[];
  getLevel(): Level;
  onApply(items: FurnitureItem[], sections?: FurnitureSection[]): boolean | void;
  onSelection(ids: string[]): void;
}

const NEW_SECTION_VALUE = '__new__';

const align = (axis: ArrangementAxis, edge: AlignmentEdge, label: string) =>
  `<button type="button" class="btn" data-variant="outline" data-size="sm" data-align="${axis}:${edge}">${label}</button>`;

/** What several pieces chosen together can do; hidden until there are two. */
export class ArrangementPanel {
  private sectionSignature = '';
  private section = document.createElement('section');

  constructor(
    private host: HTMLElement,
    private adapter: ArrangementAdapter,
  ) {
    this.section.className = 'arrangement-panel';
    this.section.hidden = true;
    this.section.innerHTML = `<header><strong data-selection-count role="status"></strong><button type="button" class="btn" data-variant="ghost" data-size="icon-sm" data-clear-selection aria-label="Ne plus rien sélectionner" title="Ne plus rien sélectionner (Échap)">${icon('close', 15)}</button></header>
      <div role="group" aria-label="Aligner sur le premier choisi, comme vu en Plan"><span>Aligner sur le premier, vu en Plan</span><div class="arrangement-buttons">${align('x', 'min', 'Gauche')}${align('x', 'center', 'Centre')}${align('x', 'max', 'Droite')}${align('z', 'min', 'Haut')}${align('z', 'center', 'Milieu')}${align('z', 'max', 'Bas')}</div></div>
      <div role="group" aria-label="Espacements égaux" title="Les deux extrêmes restent en place"><span>Espacer également</span><div class="arrangement-buttons two"><button type="button" class="btn" data-variant="outline" data-size="sm" data-distribute="x">En largeur</button><button type="button" class="btn" data-variant="outline" data-size="sm" data-distribute="z">En hauteur</button></div></div>
      <label><span>Section</span><select class="select" data-size="sm" data-arrangement-section></select></label>
      <form data-arrangement-new-section-row hidden><input class="input" data-arrangement-new-section maxlength="60" required aria-label="Nom de la section" placeholder="Ex. Salon, Coin nuit…"><button type="submit" class="btn" data-size="sm">Créer</button></form>
      <p data-arrangement-status role="status"></p>`;
    this.host.append(this.section);
    this.section.addEventListener('click', this.click);
    this.section.addEventListener('change', this.change);
    this.section.addEventListener('submit', this.submit);
    this.render();
  }

  render() {
    const sections = this.adapter.getSections();
    const ids = this.adapter.getSelectedIds();
    if (this.section.hidden) this.say('');
    setHidden(this.section, ids.length < 2);
    this.query('[data-selection-count]').textContent = `${ids.length} meubles sélectionnés`;
    for (const button of this.section.querySelectorAll<HTMLButtonElement>('[data-distribute]'))
      button.disabled = ids.length < 3;

    const select = this.query<HTMLSelectElement>('[data-arrangement-section]');
    const signature = JSON.stringify(sections);
    if (signature !== this.sectionSignature) {
      this.sectionSignature = signature;
      select.innerHTML = `<option value="" hidden>Sections différentes</option><option value="none">Aucune section</option>${sections.map((section) => `<option value="${esc(section.id)}">${esc(section.name)}</option>`).join('')}<option value="${NEW_SECTION_VALUE}">+ Nouvelle section…</option>`;
    }
    if (select.value === NEW_SECTION_VALUE && ids.length > 1) return;
    const chosen = new Set(ids);
    const held = new Set(
      this.adapter
        .getItems()
        .filter(({ id }) => chosen.has(id))
        .map(({ sectionId }) => sectionId ?? 'none'),
    );
    select.value = held.size === 1 ? [...held][0] : '';
    setHidden(this.query('[data-arrangement-new-section-row]'), true);
    this.query<HTMLInputElement>('[data-arrangement-new-section]').value = '';
  }

  private query<T extends HTMLElement = HTMLElement>(selector: string) {
    return this.section.querySelector<T>(selector)!;
  }
  private say(text: string) {
    this.query('[data-arrangement-status]').textContent = text;
  }

  /** One history step, or why nothing moved. */
  private apply(change: () => Parameters<ArrangementAdapter['onApply']>, done: string): boolean {
    let ok = false;
    try {
      if (this.adapter.onApply(...change()) === false)
        throw new Error('Refusé : vérifiez les dimensions et les obstacles.');
      this.say(done);
      ok = true;
    } catch (error) {
      this.say(error instanceof Error ? error.message : 'Placement impossible.');
    }
    this.render();
    return ok;
  }

  private assign(sectionId: string | undefined, sections = this.adapter.getSections()) {
    const ids = new Set(this.adapter.getSelectedIds());
    const items = this.adapter.getItems().map((item) => {
      if (!ids.has(item.id)) return item;
      const { sectionId: _, ...rest } = item;
      return (sectionId ? { ...rest, sectionId } : rest) as FurnitureItem;
    });
    return [items, sections] as [FurnitureItem[], FurnitureSection[]];
  }

  private click = (event: Event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!button) return;
    if (button.hasAttribute('data-clear-selection')) {
      this.adapter.onSelection([]);
      this.render();
      return;
    }
    const args = [
      this.adapter.getItems(),
      this.adapter.getSelectedIds(),
      this.adapter.getLevel(),
    ] as const;
    if (button.dataset.align) {
      const [axis, edge] = button.dataset.align.split(':') as [ArrangementAxis, AlignmentEdge];
      this.apply(() => [alignFurniture(...args, axis, edge)], 'Alignés. Ctrl Z annule.');
    } else if (button.dataset.distribute) {
      const axis = button.dataset.distribute as ArrangementAxis;
      this.apply(() => [distributeFurniture(...args, axis)], 'Espacés. Ctrl Z annule.');
    }
  };

  private change = (event: Event) => {
    const select = event.target as HTMLSelectElement;
    if (!select.matches('[data-arrangement-section]')) return;
    const creating = select.value === NEW_SECTION_VALUE;
    setHidden(this.query('[data-arrangement-new-section-row]'), !creating);
    if (creating) {
      this.query('[data-arrangement-new-section]').focus();
      return;
    }
    const id = select.value === 'none' ? undefined : select.value;
    this.apply(() => this.assign(id), 'Section changée. Ctrl Z annule.');
  };

  private submit = (event: Event) => {
    event.preventDefault();
    const input = this.query<HTMLInputElement>('[data-arrangement-new-section]');
    const ok = this.apply(() => {
      const sections = this.adapter.getSections();
      const created = createFurnitureSection(input.value, sections);
      const change = this.assign(created.id, [...sections, created]);
      input.value = '';
      this.query<HTMLSelectElement>('[data-arrangement-section]').value = '';
      return change;
    }, 'Section créée. Ctrl Z annule.');
    if (ok) this.query('[data-arrangement-section]').focus();
    else input.focus();
  };

  dispose() {
    this.section.remove();
  }
}
