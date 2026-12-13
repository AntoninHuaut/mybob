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
  defaultSnapSettings,
  type ArrangementAxis,
  type AlignmentEdge,
  type SnapSettings,
} from '../furniture/arrangement';
import { setHidden } from './domWrites';
import { escapeHtml as esc } from './format';

export interface ArrangementAdapter {
  getItems(): FurnitureItem[];
  getSections(): FurnitureSection[];
  getSelectedIds(): string[];
  getLevel(): Level;
  onApply(items: FurnitureItem[], sections?: FurnitureSection[]): boolean | void;
  onSelection(ids: string[]): void;
  onSnapSettings(settings: SnapSettings): void;
}

const NEW_SECTION_VALUE = '__new__';

export class ArrangementPanel {
  private settings = { ...defaultSnapSettings };
  private signature = '';
  private sectionSignature = '';
  private section = document.createElement('details');

  constructor(
    private host: HTMLElement,
    private adapter: ArrangementAdapter,
  ) {
    this.section.className = 'arrangement-panel';
    this.section.innerHTML = `<summary>Placement précis</summary><div class="arrangement-body">
      <p>Cochez les meubles à placer ensemble. Le premier coché sert de référence ; les ensembles liés restent solidaires.</p>
      <div data-arrangement-items class="arrangement-items"></div>
      <div class="arrangement-selection"><span data-selection-count></span><button type="button" class="btn" data-variant="outline" data-size="sm" data-clear-selection>Effacer la sélection</button></div>
      <div class="arrangement-row"><label>Axe du plan<select class="select" data-size="sm" data-arrangement-axis><option value="x">X · horizontal</option><option value="z">Z · vertical</option></select></label><label>Aligner les<select class="select" data-size="sm" data-alignment-edge><option value="min">Bords de début</option><option value="center">Centres</option><option value="max">Bords de fin</option></select></label></div>
      <div class="arrangement-actions"><button type="button" class="btn" data-variant="outline" data-size="sm" data-align>Aligner</button><button type="button" class="btn" data-variant="outline" data-size="sm" data-distribute>Espacements égaux</button></div>
      <p>La répartition garde les deux extrêmes en place et demande au moins trois meubles ou ensembles.</p>
      <div class="arrangement-section-assign"><label>Section<select class="select" data-size="sm" data-arrangement-section></select></label><label data-arrangement-new-section-row hidden>Nom de la section<input class="input" data-arrangement-new-section maxlength="60" placeholder="Ex. Salon, Coin nuit…"></label><button type="button" class="btn" data-variant="outline" data-size="sm" data-assign-section>Appliquer</button></div>
      <fieldset><legend>Accrochage pendant le glisser</legend><label class="arrangement-check"><input type="checkbox" class="input" data-snap-grid> Grille</label><span class="arrangement-note">L’aimantation aux murs et aux meubles est toujours active : maintenez Alt pendant le glisser pour la suspendre.</span><label>Pas de grille <span class="arrangement-grid-size"><input data-grid-size type="number" min="1" max="100" step="1" value="10" aria-label="Pas de grille en centimètres"> cm</span></label></fieldset>
      <p data-arrangement-status role="status"></p></div>`;
    this.host.append(this.section);
    this.section.addEventListener('click', this.click);
    this.section.addEventListener('change', this.change);
    this.render();
  }

  get snapSettings(): SnapSettings {
    return { ...this.settings };
  }

  render() {
    const items = this.adapter.getItems();
    const sections = this.adapter.getSections();
    const ids = this.adapter.getSelectedIds();
    const signature = JSON.stringify(
      items.map((item) => [item.id, item.name, item.groupId, item.locked]),
    );
    if (signature !== this.signature) {
      this.signature = signature;
      this.query('[data-arrangement-items]').innerHTML = items.length
        ? items
            .map(
              (item) =>
                `<label class="arrangement-check flex items-center gap-2"><input type="checkbox" class="input shrink-0" data-arrangement-select="${esc(item.id)}"><span class="[overflow-wrap:anywhere]">${esc(item.name)}${item.groupId ? ' · ensemble lié' : ''}${item.locked ? ' · verrouillé' : ''}</span></label>`,
            )
            .join('')
        : '<p class="m-0 leading-[1.5] text-[var(--muted-foreground)]">Ajoutez des meubles pour les aligner.</p>';
    }
    const sectionSignature = JSON.stringify(sections);
    const sectionSelect = this.query<HTMLSelectElement>('[data-arrangement-section]');
    if (sectionSignature !== this.sectionSignature) {
      this.sectionSignature = sectionSignature;
      const previous = sectionSelect.value;
      sectionSelect.innerHTML = `<option value="">Aucune section</option>${sections.map((section) => `<option value="${esc(section.id)}">${esc(section.name)}</option>`).join('')}<option value="${NEW_SECTION_VALUE}">+ Nouvelle section…</option>`;
      if (previous === NEW_SECTION_VALUE || sections.some((section) => section.id === previous))
        sectionSelect.value = previous;
      else sectionSelect.value = '';
    }
    setHidden(
      this.query('[data-arrangement-new-section-row]'),
      sectionSelect.value !== NEW_SECTION_VALUE,
    );
    this.section
      .querySelectorAll<HTMLInputElement>('[data-arrangement-select]')
      .forEach((input) => {
        input.checked = ids.includes(input.dataset.arrangementSelect!);
      });
    this.query('[data-selection-count]').textContent =
      `${ids.length} sélectionné${ids.length > 1 ? 's' : ''}`;
    this.query<HTMLButtonElement>('[data-align]').disabled = ids.length < 2;
    this.query<HTMLButtonElement>('[data-distribute]').disabled = ids.length < 3;
    this.query<HTMLButtonElement>('[data-assign-section]').disabled = ids.length < 1;
  }

  private query<T extends HTMLElement = HTMLElement>(selector: string) {
    return this.section.querySelector<T>(selector)!;
  }

  private click = (event: Event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!button) return;
    if (button.hasAttribute('data-clear-selection')) {
      this.adapter.onSelection([]);
      this.render();
      return;
    }
    if (button.hasAttribute('data-assign-section')) {
      const ids = new Set(this.adapter.getSelectedIds());
      if (!ids.size) return;
      try {
        const select = this.query<HTMLSelectElement>('[data-arrangement-section]');
        const sections = this.adapter.getSections();
        let nextSections = sections;
        let targetSectionId: string | undefined;
        if (select.value === NEW_SECTION_VALUE) {
          const input = this.query<HTMLInputElement>('[data-arrangement-new-section]');
          const created = createFurnitureSection(input.value, sections);
          nextSections = [...sections, created];
          targetSectionId = created.id;
          input.value = '';
        } else if (select.value !== '') {
          if (!sections.some((section) => section.id === select.value))
            throw new Error('Section introuvable.');
          targetSectionId = select.value;
        }
        const nextItems = this.adapter.getItems().map((item) => {
          if (!ids.has(item.id)) return item;
          const copy = { ...item };
          if (targetSectionId) copy.sectionId = targetSectionId;
          else delete copy.sectionId;
          return copy;
        });
        if (this.adapter.onApply(nextItems, nextSections) === false)
          throw new Error('Attribution refusée.');
        this.query('[data-arrangement-status]').textContent =
          'Section appliquée. Vous pouvez l’annuler avec Ctrl Z.';
        this.render();
        if (targetSectionId) {
          select.value = targetSectionId;
          setHidden(this.query('[data-arrangement-new-section-row]'), true);
        }
      } catch (error) {
        this.query('[data-arrangement-status]').textContent =
          error instanceof Error ? error.message : 'Attribution impossible.';
      }
      return;
    }
    if (!button.hasAttribute('data-align') && !button.hasAttribute('data-distribute')) return;
    try {
      const axis = this.query<HTMLSelectElement>('[data-arrangement-axis]')
        .value as ArrangementAxis;
      const edge = this.query<HTMLSelectElement>('[data-alignment-edge]').value as AlignmentEdge;
      const args = [
        this.adapter.getItems(),
        this.adapter.getSelectedIds(),
        this.adapter.getLevel(),
        axis,
      ] as const;
      const next = button.hasAttribute('data-align')
        ? alignFurniture(...args, edge)
        : distributeFurniture(...args);
      if (this.adapter.onApply(next) === false)
        throw new Error('Placement refusé. Vérifiez les dimensions et les obstacles.');
      this.query('[data-arrangement-status]').textContent =
        'Placement appliqué. Vous pouvez l’annuler avec Ctrl Z.';
      this.render();
    } catch (error) {
      this.query('[data-arrangement-status]').textContent =
        error instanceof Error ? error.message : 'Placement impossible.';
    }
  };

  private change = (event: Event) => {
    const input = event.target as HTMLInputElement;
    if (input.dataset.arrangementSelect !== undefined) {
      const items = this.adapter.getItems();
      const clicked = items.find((item) => item.id === input.dataset.arrangementSelect);
      const affected = clicked?.groupId
        ? items.filter((item) => item.groupId === clicked.groupId).map((item) => item.id)
        : [input.dataset.arrangementSelect];
      const affectedSet = new Set(affected);
      const ids = this.adapter.getSelectedIds().filter((id) => !affectedSet.has(id));
      if (input.checked) ids.push(...affected);
      this.query('[data-arrangement-status]').textContent = '';
      this.adapter.onSelection(ids);
      this.render();
    }
    if (input.matches('[data-arrangement-section]')) {
      const creating = input.value === NEW_SECTION_VALUE;
      setHidden(this.query('[data-arrangement-new-section-row]'), !creating);
      if (creating) this.query<HTMLInputElement>('[data-arrangement-new-section]').focus();
      return;
    }
    if (input.matches('[data-snap-grid], [data-grid-size]')) {
      const grid = this.query<HTMLInputElement>('[data-grid-size]');
      const enabled = this.query<HTMLInputElement>('[data-snap-grid]').checked;
      const validSize = grid.checkValidity() && Number.isFinite(grid.valueAsNumber);
      if (enabled && !validSize) {
        grid.reportValidity();
        return;
      }
      this.settings = {
        grid: enabled,
        gridSize: validSize ? grid.valueAsNumber / 100 : this.settings.gridSize,
      };
      this.adapter.onSnapSettings(this.snapSettings);
    }
  };

  dispose() {
    this.section.removeEventListener('click', this.click);
    this.section.removeEventListener('change', this.change);
    this.section.remove();
  }
}
