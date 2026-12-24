import { userMessage } from '../errorMessage';
import type { DormerChange } from '../model/roofDormer';
import {
  ceilingDrop,
  eaveSlopesCeiling,
  ROOF_TYPES,
  VENT_LABELS,
  type RoofEnd,
  type RoofSettings,
} from '../model/roofGenerate';
import type { RoofVent, RoofWindow } from '../model/types';
import { setHidden } from './domWrites';
import { centimetresValue, fold, options } from './inspectorFields';

export interface RoofInspectorHost {
  /** Builds the roof, or rebuilds it with the changed setting. */
  onSettings(settings: RoofSettings): void;
  onDeleteRoof(): void;
  onWindow(id: string, change: Partial<Pick<RoofWindow, 'width' | 'height'>>): void;
  onDeleteWindow(): void;
  onDormer(id: string, change: DormerChange): void;
  onDeleteDormer(): void;
  onVent(id: string, kind: RoofVent['kind']): void;
  onDeleteVent(): void;
}

/** A selected dormer as the panel shows it: sizes in metres, its roof's pitch in degrees. */
export interface DormerFields {
  id: string;
  width: number;
  depth: number;
  /** From the eave wall's outer face to the front's; 0 when the front is the eave wall. */
  setback: number;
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
      /** The wings' free ends, each a gable or a hip. */
      ends: RoofEnd[];
    }
  | { kind: 'window'; window: RoofWindow }
  | { kind: 'dormer'; dormer: DormerFields }
  | { kind: 'vent'; vent: RoofVent };

const RIDGES: [string, string][] = [
  ['auto', 'Automatique'],
  ['x', 'Gauche - droite du plan'],
  ['z', 'Haut - bas du plan'],
];

/** « Toit » panel: the generated roof's settings, or the selected roof window, dormer or vent. */
export class RoofInspector {
  private key = '';
  private panel?: RoofPanel;
  /** Settings typed before « Ajouter un toit ». */
  private draft?: RoofSettings;

  constructor(
    private readonly root: HTMLElement,
    private readonly host: RoofInspectorHost,
  ) {
    setHidden(root, true);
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
        else if (action === 'flip-shed' && panel.kind === 'roof') {
          const current = panel.exists ? panel.settings : this.draft!;
          const next: RoofSettings = { ...current, shedFlipped: !current.shedFlipped };
          if (!panel.exists) {
            this.draft = next;
            this.show(panel);
          } else host.onSettings(next);
        } else if (action === 'delete-roof') host.onDeleteRoof();
        else if (action === 'delete-window') host.onDeleteWindow();
        else if (action === 'delete-dormer') host.onDeleteDormer();
        else if (action === 'delete-vent') host.onDeleteVent();
      });
    });
  }

  show(panel: RoofPanel | undefined) {
    this.panel = panel;
    if (!panel) {
      setHidden(this.root, true);
      this.key = '';
      this.draft = undefined;
      this.root.innerHTML = '';
      return;
    }
    setHidden(this.root, false);
    const key =
      panel.kind === 'window'
        ? `window:${panel.window.id}`
        : panel.kind === 'dormer'
          ? `dormer:${panel.dormer.id}`
          : panel.kind === 'vent'
            ? `vent:${panel.vent.id}`
            : `roof:${panel.exists}:${panel.wings}:${panel.ends.map((e) => e.key)}`;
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
      set('width', centimetresValue(panel.window.width));
      set('height', centimetresValue(panel.window.height));
    } else if (panel.kind === 'dormer') {
      set('width', centimetresValue(panel.dormer.width));
      set('depth', centimetresValue(panel.dormer.depth));
      set('setback', centimetresValue(panel.dormer.setback));
      set('pitch', panel.dormer.pitch === undefined ? '' : String(panel.dormer.pitch));
      const window = this.root.querySelector<HTMLInputElement>('[name="window"]');
      if (window) window.checked = panel.dormer.window;
    } else if (panel.kind === 'vent') set('vent', panel.vent.kind);
    else {
      const settings = panel.exists ? panel.settings : this.draft!;
      this.showNoSlope(panel, settings);
      set('type', settings.type);
      set('pitch', String(settings.pitch));
      set('ridge', settings.ridge);
      set('eave', centimetresValue(settings.eave));
      set('thickness', centimetresValue(settings.thickness ?? 0));
      set('eaveOverhang', centimetresValue(settings.eaveOverhang ?? 0));
      set('gableOverhang', centimetresValue(settings.gableOverhang ?? 0));
      // A draft shows the ends its own type and choices give; a built roof, its geometry's.
      const base = settings.type === 'hip' ? 'hip' : 'gable';
      for (const end of panel.ends)
        set(`end:${end.key}`, panel.exists ? end.end : (settings.ends?.[end.key] ?? base));
      const ends = this.root.querySelector<HTMLElement>('[data-roof-ends]');
      if (ends) setHidden(ends, settings.type === 'shed' || settings.type === 'flat');
      const pitchRow = this.root.querySelector<HTMLElement>('[data-roof-pitch]');
      if (pitchRow) setHidden(pitchRow, settings.type === 'flat');
      const ridgeRow = this.root.querySelector<HTMLElement>('[data-roof-ridge]');
      if (ridgeRow) setHidden(ridgeRow, settings.type === 'flat');
      const flipRow = this.root.querySelector<HTMLElement>('[data-action="flip-shed"]');
      if (flipRow) setHidden(flipRow, settings.type !== 'shed');
    }
  }

  private showNoSlope(panel: { ceiling: number }, settings: RoofSettings) {
    const line = this.root.querySelector<HTMLElement>('[data-no-slope]');
    if (line)
      setHidden(
        line,
        settings.type !== 'flat' &&
          eaveSlopesCeiling(settings.eave - ceilingDrop(settings), panel.ceiling),
      );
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
      if (panel.kind === 'vent') {
        try {
          this.host.onVent(panel.vent.id, value as RoofVent['kind']);
        } catch (failure) {
          field.value = panel.vent.kind;
          throw failure;
        }
        return;
      }
      const current = panel.exists ? panel.settings : this.draft!;
      // A new type starts every end afresh.
      const change: Partial<RoofSettings> =
        name === 'pitch'
          ? { pitch: Number(value) }
          : ['eave', 'thickness', 'eaveOverhang', 'gableOverhang'].includes(name)
            ? { [name]: Number(value) / 100 }
            : name.startsWith('end:')
              ? { ends: { ...current.ends, [name.slice(4)]: value as 'gable' | 'hip' } }
              : { [name]: value };
      const next: RoofSettings = { ...current, ...change };
      if (name === 'type') {
        delete next.ends;
        if (next.type === 'flat') next.pitch = 0;
        else if (!(next.pitch >= 5)) next.pitch = 40;
      }
      if (!panel.exists) {
        this.draft = next;
        this.show(panel);
      } else this.host.onSettings(next);
    });
  }
}

const SIDE_LABELS: Record<RoofEnd['side'], string> = {
  north: 'nord',
  south: 'sud',
  west: 'ouest',
  east: 'est',
};

/** One choice per free end: a gable (pignon) or a hip (croupe). */
function endsHtml(panel: Extract<RoofPanel, { kind: 'roof' }>) {
  if (!panel.ends.length) return '';
  const several = panel.ends.some((e) => e.wing > 1);
  const rows = panel.ends
    .map(
      (e) =>
        `<label>${several ? `Aile ${e.wing}, côté ${SIDE_LABELS[e.side]}` : `Côté ${SIDE_LABELS[e.side]}`}<select name="end:${e.key}" class="select" data-size="sm">${options(
          [
            ['gable', 'Pignon'],
            ['hip', 'Croupe'],
          ],
          e.end,
        )}</select></label>`,
    )
    .join('');
  return `<div class="plan-inspector-card" data-roof-ends><h3>Bouts du toit</h3>${rows}</div>`;
}

function html(panel: RoofPanel) {
  if (panel.kind === 'window')
    return `<form class="plan-inspector-form"><h2>Fenêtre de toit</h2><div class="plan-inspector-card"><label>Largeur<span class="plan-inspector-unit"><input name="width" class="input" type="number" min="10" max="500" step="1"><span>cm</span></span></label><label>Hauteur le long du rampant<span class="plan-inspector-unit"><input name="height" class="input" type="number" min="10" max="500" step="1"><span>cm</span></span></label></div><p role="alert" class="plan-inspector-error"></p><button type="button" class="btn text-button" data-variant="destructive-ghost" data-size="sm" data-action="delete-window">Supprimer la fenêtre de toit (Suppr)</button></form>`;
  if (panel.kind === 'dormer')
    return `<form class="plan-inspector-form"><h2>Lucarne</h2><div class="plan-inspector-card"><label>Largeur<span class="plan-inspector-unit"><input name="width" class="input" type="number" min="30" max="600" step="1"><span>cm</span></span></label><label>Profondeur<span class="plan-inspector-unit"><input name="depth" class="input" type="number" min="30" step="1"><span>cm</span></span></label><label>Recul<span class="plan-inspector-unit"><input name="setback" class="input" type="number" min="0" max="300" step="1"><span>cm</span></span></label><p class="plan-inspector-value">Depuis la façade : à 0, la façade de la lucarne est le mur du dessous.</p><label>Pente de son toit<span class="plan-inspector-unit"><input name="pitch" class="input" type="number" min="0" max="80" step="1" placeholder="au fond"><span>°</span></span></label><p class="plan-inspector-value">Laissée vide, son toit rejoint le pan au fond de la lucarne.</p><label class="plan-inspector-check"><input name="window" class="input" type="checkbox"> Fenêtre dans sa façade</label></div><p role="alert" class="plan-inspector-error"></p><button type="button" class="btn text-button" data-variant="destructive-ghost" data-size="sm" data-action="delete-dormer">Supprimer la lucarne (Suppr)</button></form>`;
  if (panel.kind === 'vent')
    return `<form class="plan-inspector-form"><h2>Sortie de toit</h2><div class="plan-inspector-card"><label>Type<select name="vent" class="select" data-size="sm">${options(VENT_LABELS, panel.vent.kind)}</select></label></div><p role="alert" class="plan-inspector-error"></p><button type="button" class="btn text-button" data-variant="destructive-ghost" data-size="sm" data-action="delete-vent">Supprimer la sortie de toit (Suppr)</button></form>`;
  const note = !panel.exists
    ? ''
    : panel.wings > 1
      ? `<p class="plan-inspector-value">Toit en ${panel.wings} ailes, raccordées par des noues.</p>`
      : '';
  return `<form class="plan-inspector-form"><h2>Toit</h2><div class="plan-inspector-card"><label>Type<select name="type" class="select" data-size="sm">${options(Object.entries(ROOF_TYPES), panel.settings.type)}</select></label><label data-roof-pitch>Pente<span class="plan-inspector-unit"><input name="pitch" class="input" type="number" min="5" max="60" step="1"><span>°</span></span></label><label data-roof-ridge>Faîtage<select name="ridge" class="select" data-size="sm">${options(RIDGES, panel.settings.ridge)}</select></label><button type="button" class="btn text-button" data-variant="ghost" data-size="sm" data-action="flip-shed" hidden>Inverser le sens de pente</button><label>Hauteur de l’égout (bas du toit)<span class="plan-inspector-unit"><input name="eave" class="input" type="number" min="50" step="1"><span>cm</span></span></label></div>${fold('Épaisseur et débords', `<label>Épaisseur de la toiture<span class="plan-inspector-unit"><input name="thickness" class="input" type="number" min="0" max="100" step="1"><span>cm</span></span></label><p class="plan-inspector-value">Du dessus de la couverture au plafond des combles, d’équerre à la pente.</p><p class="plan-inspector-value" data-no-slope>Pas de rampant intérieur : égout au niveau du plafond</p><label>Débord côté gouttière<span class="plan-inspector-unit"><input name="eaveOverhang" class="input" type="number" min="0" step="1"><span>cm</span></span></label><label>Débord sur pignons<span class="plan-inspector-unit"><input name="gableOverhang" class="input" type="number" min="0" step="1"><span>cm</span></span></label>`)}${endsHtml(panel)}${note}<p role="alert" class="plan-inspector-error"></p><div class="plan-inspector-sticky">${
    panel.exists
      ? `<button type="button" class="btn text-button plan-inspector-danger" data-variant="destructive-ghost" data-size="sm" data-action="delete-roof">Supprimer le toit</button>`
      : `<button type="button" class="btn primary-button" data-action="add-roof">Ajouter un toit</button>`
  }</div></form>`;
}
