import { userMessage } from '../errorMessage';
import { bounds, polygonArea } from '../model/geometry';
import {
  BOUNDARY_TYPES,
  DEFAULT_FACADE_COLOR,
  DEFAULT_ROOF_COLOR,
  SURFACE_KINDS,
  boundaryThickness,
  boundaryType,
  polylineLength,
  type BoundaryChange,
  type PlotChange,
  type SiteSelection,
  type SurfaceChange,
} from '../model/siteEdit';
import type { ProjectSite, SiteBoundary, SiteSurface } from '../model/types';
import { area, escapeHtml } from './format';

export interface SiteInspectorHost {
  onPlot(change: PlotChange): void;
  onSurface(id: string, change: SurfaceChange): void;
  onBoundary(id: string, change: BoundaryChange): void;
  onDelete(): void;
}

const centimetres = (metres: number) => String(Number((metres * 100).toFixed(1)));
const cmField = (name: string, label: string, metres: number | undefined, extra = '') =>
  `<label>${label}<span class="plan-inspector-unit"><input name="${name}" class="input" type="number" step="1"${extra} value="${metres === undefined ? '' : centimetres(metres)}"><span>cm</span></span></label>`;
const options = (entries: [string, string][], current: string) =>
  entries
    .map(
      ([value, label]) =>
        `<option value="${value}"${value === current ? ' selected' : ''}>${escapeHtml(label)}</option>`,
    )
    .join('');
const SURFACE_OPTIONS = Object.entries(SURFACE_KINDS);
const BOUNDARY_OPTIONS = Object.entries(BOUNDARY_TYPES).map(
  ([type, { label }]): [string, string] => [type, label],
);

type Target =
  | { kind: 'plot'; site: ProjectSite }
  | { kind: 'surface'; surface: SiteSurface }
  | { kind: 'boundary'; line: SiteBoundary };

/** Non-modal panel of the « Modifier l’extérieur » selection: each changed field is one edit. */
export class SiteInspector {
  private key = '';
  private target?: Target;

  constructor(
    private readonly root: HTMLElement,
    private readonly host: SiteInspectorHost,
  ) {
    root.hidden = true;
    root.addEventListener('change', (event) => this.onChange(event.target as HTMLInputElement));
    root.addEventListener('submit', (event) => event.preventDefault());
    root.addEventListener('click', (event) => {
      if (!(event.target as HTMLElement).closest('[data-action=delete]')) return;
      this.attempt(() => host.onDelete());
    });
  }

  show(site: ProjectSite | undefined, selection: SiteSelection | undefined) {
    const target = site && selection && find(site, selection);
    this.target = target;
    if (!target) {
      this.root.hidden = true;
      this.key = '';
      this.root.innerHTML = '';
      return;
    }
    this.root.hidden = false;
    // A retyped element keeps its selection but may need other fields.
    const key =
      JSON.stringify(selection) +
      (target.kind === 'surface'
        ? target.surface.kind
        : target.kind === 'boundary'
          ? target.line.kind
          : '');
    if (key !== this.key) {
      this.key = key;
      this.root.innerHTML = html(target);
    }
    this.refresh(target);
  }

  private refresh(target: Target) {
    const set = (name: string, value: string) => {
      const field = this.root.querySelector<HTMLInputElement>(`[name="${name}"]`);
      if (field && field !== document.activeElement && field.value !== value) field.value = value;
    };
    const write = (name: string, text: string) => {
      const node = this.root.querySelector(`[data-value="${name}"]`);
      if (node && node.textContent !== text) node.textContent = text;
    };
    const polygon =
      target.kind === 'plot'
        ? target.site.boundary
        : target.kind === 'surface'
          ? target.surface.polygon
          : target.line.points;
    const box = bounds(polygon);
    set('width', centimetres(box.width));
    set('depth', centimetres(box.depth));
    if (target.kind === 'plot') {
      set('elevation', centimetres(target.site.elevation));
      set('facadeColor', target.site.facadeColor ?? DEFAULT_FACADE_COLOR);
      set('roofColor', target.site.roofColor ?? DEFAULT_ROOF_COLOR);
      set(
        'declaredArea',
        target.site.declaredArea === undefined ? '' : String(target.site.declaredArea),
      );
      write('area', area(polygonArea(polygon)));
    } else if (target.kind === 'surface') {
      set('kind', target.surface.kind);
      set('surfaceHeight', centimetres(target.surface.height ?? 0));
      write('area', area(polygonArea(polygon)));
    } else {
      set('type', boundaryType(target.line));
      set('height', centimetres(target.line.height));
      set(
        'thickness',
        target.line.thickness === undefined ? '' : centimetres(target.line.thickness),
      );
      write('length', `${centimetres(polylineLength(polygon))} cm`);
    }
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
    const target = this.target;
    if (!target) return;
    const { name, value } = field;
    const metres = Number(value) / 100;
    const clearable = name === 'thickness' || name === 'declaredArea';
    if (field.type === 'number' && value === '' && !clearable) return;
    this.attempt(() => {
      if (target.kind === 'plot') {
        if (field.type === 'color') this.host.onPlot({ [name]: value });
        else if (name === 'declaredArea')
          this.host.onPlot({ declaredArea: value === '' ? null : Number(value) });
        else this.host.onPlot({ [name]: metres });
      } else if (target.kind === 'surface') {
        if (name === 'kind') this.host.onSurface(target.surface.id, { kind: value as never });
        else if (name === 'surfaceHeight')
          this.host.onSurface(target.surface.id, { height: metres });
        else this.host.onSurface(target.surface.id, { [name]: metres });
      } else if (name === 'type') this.host.onBoundary(target.line.id, { type: value as never });
      else if (name === 'thickness')
        this.host.onBoundary(target.line.id, { thickness: value === '' ? null : metres });
      else this.host.onBoundary(target.line.id, { [name]: metres });
    });
  }
}

function find(site: ProjectSite, selection: SiteSelection): Target | undefined {
  if (selection.kind === 'plot') return { kind: 'plot', site };
  if (selection.kind === 'surface') {
    const surface = site.surfaces?.find((s) => s.id === selection.id);
    return surface && { kind: 'surface', surface };
  }
  const line = site.boundaries?.find((l) => l.id === selection.id);
  return line && { kind: 'boundary', line };
}

function html(target: Target) {
  let title: string;
  let body: string;
  let remove = '';
  const size =
    cmField('width', 'Largeur', undefined, ' min="10"') +
    cmField('depth', 'Profondeur', undefined, ' min="10"');
  if (target.kind === 'plot') {
    title = 'Terrain';
    body =
      size +
      `<p class="plan-inspector-value">Surface <strong data-value="area"></strong></p>` +
      `<label>Surface déclarée<span class="plan-inspector-unit"><input name="declaredArea" class="input" type="number" min="0.01" step="0.01" placeholder="Non renseignée"><span>m²</span></span></label>` +
      cmField('elevation', 'Hauteur du terrain', undefined, ' min="-1000" max="500"') +
      `<h3>Couleurs de la maison</h3>` +
      `<label>Façade<input name="facadeColor" type="color" value="${DEFAULT_FACADE_COLOR}"></label>` +
      `<label>Toit<input name="roofColor" type="color" value="${DEFAULT_ROOF_COLOR}"></label>`;
  } else if (target.kind === 'surface') {
    title = SURFACE_KINDS[target.surface.kind];
    body =
      `<label>Type<select name="kind" class="select" data-size="sm">${options(SURFACE_OPTIONS, target.surface.kind)}</select></label>` +
      (target.surface.kind === 'terrace'
        ? cmField('surfaceHeight', 'Hauteur', undefined, ' min="0" max="150"')
        : '') +
      size +
      `<p class="plan-inspector-value">Surface <strong data-value="area"></strong></p>`;
    remove = 'Supprimer la surface (Suppr)';
  } else {
    title = BOUNDARY_TYPES[boundaryType(target.line)].label;
    body =
      `<label>Type<select name="type" class="select" data-size="sm">${options(BOUNDARY_OPTIONS, boundaryType(target.line))}</select></label>` +
      cmField('height', 'Hauteur', undefined, ' min="10" max="400"') +
      `<label>Épaisseur<span class="plan-inspector-unit"><input name="thickness" class="input" type="number" min="2" max="200" step="1" placeholder="${centimetres(boundaryThickness({ ...target.line, thickness: undefined }))}"><span>cm</span></span></label>` +
      size +
      `<p class="plan-inspector-value">Longueur <strong data-value="length"></strong></p>`;
    remove = 'Supprimer la limite (Suppr)';
  }
  return `<form class="plan-inspector-form"><h2>${escapeHtml(title)}</h2>${body}<p role="alert" class="plan-inspector-error"></p>${
    remove
      ? `<button type="button" class="btn text-button" data-variant="destructive-ghost" data-size="sm" data-action="delete">${remove}</button>`
      : ''
  }</form>`;
}
