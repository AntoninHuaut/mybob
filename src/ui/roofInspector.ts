import { userMessage } from '../errorMessage';
import type { DormerChange } from '../model/roofDormer';
import { eaveSlopesCeiling, ROOF_TYPES, type RoofSettings } from '../model/roofGenerate';
import type { RoofWindow } from '../model/types';
import { escapeHtml } from './format';

export interface RoofInspectorHost {
  /** Builds the roof, or rebuilds it with the changed setting. */
  onSettings(settings: RoofSettings): void;
  onDeleteRoof(): void;
  onWindow(id: string, change: Partial<Pick<RoofWindow, 'width' | 'height'>>): void;
  onDeleteWindow(): void;
  /** What a click on a slope places. */
  onPlace(place: RoofPlace): void;
  onDormer(id: string, change: DormerChange): void;
  onDeleteDormer(): void;
}

export type RoofPlace = 'window' | 'dormer';

/** A selected dormer as the panel shows it: sizes in metres, its roof's pitch in degrees. */
export interface DormerFields {
  id: string;
  width: number;
  depth: number;
  /** Absent: the dormer roof meets the slope at the back. */
  pitch?: number;
  window: boolean;
}

export type RoofPanel =
  | {
      kind: 'roof';
      settings: RoofSettings;
      /** Height of the top level's ceiling above the ground floor, in metres. */
      ceiling: number;
      exists: boolean;
      wings: number;
      place: RoofPlace;
    }
  | { kind: 'window'; window: RoofWindow }
  | { kind: 'dormer'; dormer: DormerFields };

const centimetres = (metres: number) => String(Number((metres * 100).toFixed(1)));
const options = (entries: [string, string][], current: string) =>
  entries
    .map(
      ([value, label]) =>
        `<option value="${value}"${value === current ? ' selected' : ''}>${escapeHtml(label)}</option>`,
    )
    .join('');
const RIDGES: [string, string][] = [
  ['auto', 'Automatique'],
  ['x', 'Gauche – droite du plan'],
  ['z', 'Haut – bas du plan'],
];

/** « Toit » panel: the generated roof's settings, or the selected roof window or dormer. */
export class RoofInspector {
  private key = '';
  private panel?: RoofPanel;
  /** Settings typed before « Ajouter un toit ». */
  private draft?: RoofSettings;

  constructor(
    private readonly root: HTMLElement,
    private readonly host: RoofInspectorHost,
  ) {
    root.hidden = true;
    root.addEventListener('change', (event) => this.onChange(event.target as HTMLInputElement));
    root.addEventListener('submit', (event) => event.preventDefault());
    root.addEventListener('click', (event) => {
      const action = (event.target as HTMLElement).closest<HTMLElement>('[data-action]')?.dataset
        .action;
      const panel = this.panel;
      if (!action || !panel) return;
      this.attempt(() => {
        if (action === 'add-roof' && panel.kind === 'roof')
          host.onSettings(this.draft ?? panel.settings);
        else if (action === 'delete-roof') host.onDeleteRoof();
        else if (action === 'delete-window') host.onDeleteWindow();
        else if (action === 'delete-dormer') host.onDeleteDormer();
        else if (action === 'place-window') host.onPlace('window');
        else if (action === 'place-dormer') host.onPlace('dormer');
      });
    });
  }

  show(panel: RoofPanel | undefined) {
    this.panel = panel;
    if (!panel) {
      this.root.hidden = true;
      this.key = '';
      this.draft = undefined;
      this.root.innerHTML = '';
      return;
    }
    this.root.hidden = false;
    const key =
      panel.kind === 'window'
        ? `window:${panel.window.id}`
        : panel.kind === 'dormer'
          ? `dormer:${panel.dormer.id}`
          : `roof:${panel.exists}:${panel.wings}`;
    if (key !== this.key) {
      this.key = key;
      if (panel.kind === 'roof' && !panel.exists) this.draft = { ...panel.settings };
      this.root.innerHTML = html(panel);
    }
    const set = (name: string, value: string) => {
      const field = this.root.querySelector<HTMLInputElement>(`[name="${name}"]`);
      if (field && field !== document.activeElement && field.value !== value) field.value = value;
    };
    if (panel.kind === 'window') {
      set('width', centimetres(panel.window.width));
      set('height', centimetres(panel.window.height));
    } else if (panel.kind === 'dormer') {
      set('width', centimetres(panel.dormer.width));
      set('depth', centimetres(panel.dormer.depth));
      set('pitch', panel.dormer.pitch === undefined ? '' : String(panel.dormer.pitch));
      const window = this.root.querySelector<HTMLInputElement>('[name="window"]');
      if (window) window.checked = panel.dormer.window;
    } else {
      const settings = panel.exists ? panel.settings : this.draft!;
      this.showNoSlope(panel, settings);
      set('type', settings.type);
      set('pitch', String(settings.pitch));
      set('ridge', settings.ridge);
      set('eave', centimetres(settings.eave));
      set('eaveOverhang', centimetres(settings.eaveOverhang ?? 0));
      set('gableOverhang', centimetres(settings.gableOverhang ?? 0));
      for (const place of ['window', 'dormer'])
        this.root
          .querySelector(`[data-action="place-${place}"]`)
          ?.setAttribute('aria-pressed', String(panel.place === place));
    }
  }

  private showNoSlope(panel: { ceiling: number }, settings: RoofSettings) {
    const line = this.root.querySelector<HTMLElement>('[data-no-slope]');
    if (line) line.hidden = eaveSlopesCeiling(settings.eave, panel.ceiling);
  }

  private attempt(action: () => void) {
    const error = this.root.querySelector('[role=alert]');
    if (error) error.textContent = '';
    try {
      action();
    } catch (failure) {
      if (error) error.textContent = userMessage(failure, 'Modification impossible.');
    }
  }

  private onChange(field: HTMLInputElement | HTMLSelectElement) {
    const panel = this.panel;
    if (!panel) return;
    const { name, value } = field;
    if (panel.kind === 'dormer') {
      const id = panel.dormer.id;
      this.attempt(() => {
        if (name === 'window')
          this.host.onDormer(id, { window: (field as HTMLInputElement).checked });
        // An empty pitch lets the dormer roof meet the slope at the back again.
        else if (name === 'pitch')
          this.host.onDormer(id, {
            slope: value === '' ? null : Math.tan((Number(value) * Math.PI) / 180),
          });
        else if (value !== '') this.host.onDormer(id, { [name]: Number(value) / 100 });
      });
      return;
    }
    if (field.type === 'number' && value === '') return;
    this.attempt(() => {
      if (panel.kind === 'window') {
        this.host.onWindow(panel.window.id, { [name]: Number(value) / 100 });
        return;
      }
      const change: Partial<RoofSettings> =
        name === 'pitch'
          ? { pitch: Number(value) }
          : name === 'eave' || name === 'eaveOverhang' || name === 'gableOverhang'
            ? { [name]: Number(value) / 100 }
            : { [name]: value };
      if (!panel.exists) {
        this.draft = { ...this.draft!, ...change };
        this.showNoSlope(panel, this.draft);
      } else this.host.onSettings({ ...panel.settings, ...change });
    });
  }
}

function html(panel: RoofPanel) {
  if (panel.kind === 'window')
    return `<form class="plan-inspector-form"><h2>Fenêtre de toit</h2><label>Largeur<span class="plan-inspector-unit"><input name="width" type="number" min="10" max="500" step="1"><span>cm</span></span></label><label>Hauteur le long du rampant<span class="plan-inspector-unit"><input name="height" type="number" min="10" max="500" step="1"><span>cm</span></span></label><p role="alert" class="plan-inspector-error"></p><button type="button" class="text-button" data-action="delete-window">Supprimer la fenêtre de toit (Suppr)</button></form>`;
  if (panel.kind === 'dormer')
    return `<form class="plan-inspector-form"><h2>Lucarne</h2><label>Largeur<span class="plan-inspector-unit"><input name="width" type="number" min="30" max="600" step="1"><span>cm</span></span></label><label>Profondeur<span class="plan-inspector-unit"><input name="depth" type="number" min="30" step="1"><span>cm</span></span></label><label>Pente de son toit<span class="plan-inspector-unit"><input name="pitch" type="number" min="0" max="80" step="1" placeholder="au fond"><span>°</span></span></label><p class="plan-inspector-value">Laissée vide, son toit rejoint le pan au fond de la lucarne.</p><label class="plan-inspector-check"><input name="window" type="checkbox"> Fenêtre dans sa façade</label><p role="alert" class="plan-inspector-error"></p><button type="button" class="text-button" data-action="delete-dormer">Supprimer la lucarne (Suppr)</button></form>`;
  const note = !panel.exists
    ? ''
    : panel.wings > 1
      ? `<p class="plan-inspector-value">Toit en ${panel.wings} ailes, raccordées par des noues.</p>`
      : '';
  const place = panel.exists
    ? `<p class="plan-inspector-value">Un clic sur un pan place :</p><div class="plan-inspector-choice" role="group" aria-label="Un clic sur un pan place"><button type="button" data-action="place-window" aria-pressed="${panel.place === 'window'}">Fenêtre de toit</button><button type="button" data-action="place-dormer" aria-pressed="${panel.place === 'dormer'}">Lucarne</button></div>`
    : '';
  return `<form class="plan-inspector-form"><h2>Toit</h2>${place}<label>Type<select name="type">${options(Object.entries(ROOF_TYPES), panel.settings.type)}</select></label><label>Pente<span class="plan-inspector-unit"><input name="pitch" type="number" min="5" max="60" step="1"><span>°</span></span></label><label>Faîtage<select name="ridge">${options(RIDGES, panel.settings.ridge)}</select></label><label>Hauteur de l’égout (bas du toit)<span class="plan-inspector-unit"><input name="eave" type="number" min="50" step="1"><span>cm</span></span></label><p class="plan-inspector-value" data-no-slope>Pas de rampant intérieur : égout au niveau du plafond</p><label>Débord côté gouttière<span class="plan-inspector-unit"><input name="eaveOverhang" type="number" min="0" step="1"><span>cm</span></span></label><label>Débord sur pignons<span class="plan-inspector-unit"><input name="gableOverhang" type="number" min="0" step="1"><span>cm</span></span></label>${note}<p role="alert" class="plan-inspector-error"></p>${
    panel.exists
      ? `<button type="button" class="text-button" data-action="delete-roof">Supprimer le toit</button>`
      : `<button type="button" class="primary-button" data-action="add-roof">Ajouter un toit</button>`
  }</form>`;
}
