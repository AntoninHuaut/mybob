import { userMessage } from '../errorMessage';
import './solarPanel.css';
import type { HouseProject, SolarSettings } from '../model/types';
import { validateSolarSettings } from '../model/solarSettings';
import { localDateTimeToInstant } from '../scene/solar';
import { escapeHtml as esc } from './format';
import { icon } from './icons';
import { SolarTimeline } from './solarTimeline';

interface SolarCallbacks {
  onApply(settings: SolarSettings | undefined, instant: Date): void;
  onDialogState(open: boolean): void;
  /** The visitor set the sun, unlike a project loading its own. */
  onChosen?(): void;
  /** The sun bar came or went. */
  onTimeline?(open: boolean): void;
}
export const solarStorageKey = (id: string) => `maison-atelier:solar:${id}`;

/** Location stays local; only an explicitly submitted town search reaches Open-Meteo. */
export class SolarPanel {
  readonly dialog = document.createElement('dialog');
  private project?: HouseProject;
  private readOnly = false;
  private value?: SolarSettings;
  private instant = new Date();
  private searchController?: AbortController;
  private timeline?: SolarTimeline;
  private candidates: { name: string; latitude: number; longitude: number; timezone: string }[] =
    [];
  constructor(private callbacks: SolarCallbacks) {
    this.dialog.className =
      'solar-dialog w-[min(560px,calc(100vw-32px))] max-h-[calc(100dvh-48px)] overflow-y-auto p-0';
    this.dialog.setAttribute('aria-labelledby', 'solar-title');
    document.body.append(this.dialog);
    this.dialog.addEventListener('close', () => {
      this.searchController?.abort();
      callbacks.onDialogState(false);
    });
    this.dialog.addEventListener('click', (event) => {
      if (event.target === this.dialog) {
        const r = this.dialog.getBoundingClientRect();
        if (
          event.clientX < r.left ||
          event.clientX > r.right ||
          event.clientY < r.top ||
          event.clientY > r.bottom
        ) {
          this.dialog.close();
          return;
        }
      }
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
      if (!button) return;
      if (button.dataset.solarClose !== undefined) this.dialog.close();
      if (button.dataset.solarSearch !== undefined) void this.search();
      if (button.dataset.solarResult !== undefined) {
        const result = this.candidates[Number(button.dataset.solarResult)];
        if (!result) return;
        this.input('latitude').value = String(result.latitude);
        this.input('longitude').value = String(result.longitude);
        this.input('timeZone').value = result.timezone;
        this.input('city').value = result.name;
        this.query('[data-solar-results]').replaceChildren();
        this.clearCoordinates();
        this.status('Localisation sélectionnée. Appliquez pour voir le soleil.');
      }
      if (button.dataset.solarReset !== undefined) this.reset();
    });
    this.dialog.addEventListener(
      'invalid',
      (event) => {
        if (!['latitude', 'longitude'].includes((event.target as HTMLInputElement).name)) return;
        event.preventDefault();
        this.coordinateError(true);
      },
      true,
    );
    this.dialog.addEventListener('submit', (event) => {
      event.preventDefault();
      this.apply();
    });
    this.dialog.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || (event.target as HTMLInputElement).name !== 'city') return;
      event.preventDefault();
      void this.search();
    });
    this.dialog.addEventListener('input', (event) => {
      if (this.dialog.querySelector('[aria-invalid="true"]')) this.coordinateError(false);
      if ((event.target as HTMLInputElement).name !== 'city') return;
      this.clearCoordinates();
      this.searchController?.abort();
      this.query<HTMLButtonElement>('[data-solar-search]').disabled = false;
      this.query('[data-solar-results]').replaceChildren();
      this.candidates = [];
      this.input('latitude').value = '';
      this.input('longitude').value = '';
      this.query<HTMLDetailsElement>('details').open = true;
      this.status('Recherchez et choisissez une commune, ou saisissez ses coordonnées.');
    });
  }
  get settings() {
    return this.value ? { ...this.value } : undefined;
  }
  mountTimeline(host: HTMLElement) {
    this.timeline?.element.remove();
    this.timeline = new SolarTimeline(
      host,
      (instant) => {
        if (this.value) this.commit(this.value, instant);
      },
      () => this.open(),
      (open) => this.callbacks.onTimeline?.(open),
    );
    this.timeline.update(this.settings, this.instant);
  }
  stopAnimation() {
    this.timeline?.stopAnimation();
  }
  /** Shows the sun bar where the sun lights the view. */
  offerTimeline(offered: boolean) {
    this.timeline?.offer(offered);
  }
  get timelineOpen() {
    return this.timeline?.open ?? false;
  }
  /** « Soleil »: the bar comes and goes; a house without a location asks for it first. */
  toggleTimeline() {
    if (this.value) this.timeline?.setOpen(!this.timelineOpen);
    else this.open();
  }
  private commit(settings: SolarSettings, instant: Date) {
    const next = { ...settings, instant: instant.toISOString() };
    if (!this.readOnly)
      localStorage.setItem(solarStorageKey(this.project!.id), JSON.stringify(next));
    this.value = next;
    this.instant = instant;
    this.callbacks.onChosen?.();
    this.callbacks.onApply(this.settings, instant);
    this.timeline?.update(this.settings, instant);
  }
  /**
   * Effective settings of a project: the local preference wins, otherwise the project's.
   * Used by the state link even before the project is loaded into the panel.
   */
  settingsFor(project: HouseProject): SolarSettings | undefined {
    let value: SolarSettings | undefined = project.solar;
    try {
      const saved = localStorage.getItem(solarStorageKey(project.id));
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        value = parsed === null ? undefined : validateSolarSettings(parsed);
      }
    } catch {
      /* A malformed preference must not stop loading a house. */
    }
    return value;
  }
  load(project: HouseProject, readOnly = false) {
    this.project = project;
    this.readOnly = readOnly;
    this.value = readOnly ? project.solar : this.settingsFor(project);
    this.instant = this.value?.instant ? new Date(this.value.instant) : new Date();
    this.callbacks.onApply(this.settings, this.instant);
    this.timeline?.update(this.settings, this.instant);
  }
  open() {
    this.searchController?.abort();
    this.candidates = [];
    const settings = this.value;
    const timeZone = settings?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    const parts = new Intl.DateTimeFormat('sv-SE', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(this.instant);
    const part = (name: string) => parts.find((p) => p.type === name)?.value ?? '';
    const date = `${part('year')}-${part('month')}-${part('day')}`;
    const time = `${part('hour')}:${part('minute')}`;
    this.dialog.innerHTML = `<form class="solar-form px-5 pb-5 pt-4">
      <div class="solar-heading flex items-center justify-between gap-4"><h2 id="solar-title" class="m-0 text-[18px] font-semibold text-[var(--ink)]">Soleil et orientation</h2><button type="button" class="btn" data-variant="ghost" data-size="icon-sm" data-solar-close aria-label="Fermer">${icon('close', 20)}</button></div>
      <p class="solar-intro mb-0 mt-1 text-[13px] leading-[1.5] text-[var(--muted-foreground)]">Situez la maison, puis choisissez un moment de la journée. Le mode Plan conserve un éclairage neutre.</p>
      <section class="mt-4 border-t border-[var(--line)] pt-3.5"><h3 class="mb-2 mt-0 text-[13px] font-semibold text-[var(--ink)]">Où se trouve la maison ?</h3><div class="solar-search flex items-end gap-2"><label class="flex min-w-0 flex-1 flex-col gap-1 text-[12px]">Commune<input name="city" class="input h-[var(--control-height)] w-full min-w-0 px-2.5 py-1 text-[13px]" value="${esc(settings?.label ?? '')}" placeholder="Rechercher une commune" autocomplete="off"></label><button type="button" class="btn" data-variant="outline" data-solar-search>Rechercher</button></div><p class="solar-note mb-0 mt-2 text-xs leading-[1.55] text-[var(--muted-foreground)]">Recherche <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> : seul le nom saisi est envoyé. Le plan reste sur cet ordinateur.</p><div data-solar-results class="solar-results grid gap-1"></div>
      <details ${settings ? '' : 'open'}><summary class="mt-1 cursor-pointer py-1 text-[13px]">Coordonnées et fuseau horaire</summary><div class="solar-grid mb-3 mt-2 grid grid-cols-2 gap-3 max-[480px]:grid-cols-1"><label class="flex min-w-0 flex-col gap-1 justify-end text-[12px]">Latitude<input name="latitude" class="input h-[var(--control-height)] w-full min-w-0 px-2.5 py-1 text-[13px]" type="number" min="-90" max="90" step="any" required value="${settings?.latitude ?? ''}" placeholder="Ex. 48,86"></label><label class="flex min-w-0 flex-col gap-1 justify-end text-[12px]">Longitude<input name="longitude" class="input h-[var(--control-height)] w-full min-w-0 px-2.5 py-1 text-[13px]" type="number" min="-180" max="180" step="any" required value="${settings?.longitude ?? ''}" placeholder="Ex. 2,35"></label></div><label class="mt-0 flex min-w-0 flex-col gap-1 text-[12px]">Fuseau horaire<input name="timeZone" class="input h-[var(--control-height)] w-full min-w-0 px-2.5 py-1 text-[13px]" required value="${esc(timeZone)}" placeholder="Europe/Paris"></label></details></section>
      <section class="mt-4 border-t border-[var(--line)] pt-3.5"><h3 class="mb-2 mt-0 text-[13px] font-semibold text-[var(--ink)]">Orientation du plan</h3><div class="solar-north-row grid grid-cols-2 gap-3 max-[480px]:grid-cols-1"><label class="flex min-w-0 flex-col gap-1 justify-end text-[12px]">Direction du nord<select name="northPreset" class="select h-[var(--control-height)] w-full min-w-0 text-[13px]"><option value="0">Vers le haut du plan</option><option value="90">Vers la droite</option><option value="180">Vers le bas</option><option value="270">Vers la gauche</option><option value="custom">Angle personnalisé</option></select></label><label class="flex min-w-0 flex-col gap-1 justify-end text-[12px]">Angle depuis le haut du plan<span class="solar-unit relative flex"><input name="northAngleDeg" class="input h-[var(--control-height)] w-full min-w-0 px-2.5 py-1 text-[13px] pr-[30px]" type="number" min="0" max="359.9" step="any" value="${settings?.northAngleDeg ?? 0}" required><span class="pointer-events-none absolute inset-y-0 right-3 grid place-items-center text-[var(--muted-foreground)]">°</span></span></label></div><p class="solar-note mb-0 mt-2 text-xs leading-[1.55] text-[var(--muted-foreground)]">Sens horaire : 0° = haut, 90° = droite. Reprenez la flèche nord du plan ; le haut de la feuille n’est pas forcément le nord.</p></section>
      <section class="mt-4 border-t border-[var(--line)] pt-3.5"><h3 class="mb-2 mt-0 text-[13px] font-semibold text-[var(--ink)]">Date et heure sur place</h3><div class="solar-grid grid grid-cols-2 gap-3 max-[480px]:grid-cols-1"><label class="flex min-w-0 flex-col gap-1 justify-end text-[12px]">Date<input type="date" class="input h-[var(--control-height)] w-full min-w-0 px-2.5 py-1 text-[13px]" name="date" required value="${date}"></label><label class="flex min-w-0 flex-col gap-1 justify-end text-[12px]">Heure<input type="time" class="input h-[var(--control-height)] w-full min-w-0 px-2.5 py-1 text-[13px]" name="time" required value="${time}"></label></div></section>
      <p class="solar-note mb-0 mt-2 text-xs leading-[1.55] text-[var(--muted-foreground)]">Aperçu de l’ensoleillement sur les volumes modélisés. Le relief, les bâtiments voisins et la météo ne sont pas simulés. La toiture et les murs visibles influencent les ombres.</p>
      <p class="solar-status mb-2 mt-1 min-h-[18px] text-xs leading-[1.5]" id="solar-status" data-solar-status role="status"></p>
      <footer class="solar-footer sticky bottom-0 -mx-5 -mb-5 flex flex-wrap items-center gap-2 border-t border-[var(--line)] bg-[var(--surface)] px-5 py-3"><button type="button" class="btn" data-variant="outline" data-solar-reset>Éclairage standard</button><span class="flex-1"></span><button type="button" class="btn" data-variant="outline" data-solar-close>Annuler</button><button type="submit" class="btn primary-button px-4">Appliquer</button></footer></form>`;
    const preset = this.query<HTMLSelectElement>('[name=northPreset]');
    const north = this.input('northAngleDeg');
    preset.value = ['0', '90', '180', '270'].includes(north.value) ? north.value : 'custom';
    preset.addEventListener('change', () => {
      if (preset.value !== 'custom') north.value = preset.value;
    });
    north.addEventListener('input', () => {
      preset.value = ['0', '90', '180', '270'].includes(north.value) ? north.value : 'custom';
    });
    this.dialog.showModal();
    this.callbacks.onDialogState(true);
    this.input('city').focus();
  }
  private query<T extends HTMLElement = HTMLElement>(selector: string) {
    return this.dialog.querySelector<T>(selector)!;
  }
  private input(name: string) {
    return this.query<HTMLInputElement>(`[name=${name}]`);
  }
  private clearCoordinates() {
    for (const field of [this.input('latitude'), this.input('longitude')]) {
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-describedby');
    }
  }
  private coordinateError(focus: boolean) {
    const lat = this.input('latitude'),
      lon = this.input('longitude');
    this.clearCoordinates();
    const invalid = [lat, lon].filter((field) => !field.validity.valid);
    for (const field of invalid) {
      field.setAttribute('aria-invalid', 'true');
      field.setAttribute('aria-describedby', 'solar-status');
    }
    const first = invalid[0];
    if (!first) {
      this.status('');
      return;
    }
    this.query<HTMLDetailsElement>('details').open = true;
    this.status(
      lat.validity.valueMissing && lon.validity.valueMissing
        ? 'Indiquez la latitude et la longitude.'
        : first === lat
          ? 'Indiquez la latitude entre -90 et 90.'
          : 'Indiquez la longitude entre -180 et 180.',
    );
    if (focus) first.focus();
  }
  private status(message: string) {
    this.query('[data-solar-status]').textContent = message;
  }
  private apply() {
    if (!this.query<HTMLFormElement>('form').reportValidity()) return;
    try {
      const settings = validateSolarSettings({
        latitude: Number(this.input('latitude').value),
        longitude: Number(this.input('longitude').value),
        northAngleDeg: Number(this.input('northAngleDeg').value),
        timeZone: this.input('timeZone').value.trim(),
        label: this.input('city').value.trim().slice(0, 160),
      });
      const instant = localDateTimeToInstant(
        this.input('date').value,
        this.input('time').value,
        settings.timeZone!,
      );
      this.commit(settings, instant);
      this.timeline?.setOpen(true);
      this.dialog.close();
    } catch (error) {
      this.status(userMessage(error, 'Réglages impossibles à appliquer.'));
    }
  }
  private reset() {
    try {
      // A null preference explicitly overrides a solar setting carried in an imported file.
      if (!this.readOnly) localStorage.setItem(solarStorageKey(this.project!.id), 'null');
      this.value = undefined;
      this.callbacks.onChosen?.();
      this.callbacks.onApply(undefined, this.instant);
      this.timeline?.update(undefined, this.instant);
      this.dialog.close();
    } catch {
      this.status('Sauvegarde locale indisponible.');
    }
  }
  private async search() {
    const name = this.input('city').value.trim();
    if (name.length < 2) {
      this.status('Saisissez au moins deux caractères.');
      return;
    }
    this.searchController?.abort();
    const controller = (this.searchController = new AbortController());
    const button = this.query<HTMLButtonElement>('[data-solar-search]');
    button.disabled = true;
    this.status('Recherche de la commune…');
    try {
      const response = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name, count: '5', language: 'fr', format: 'json' })}`,
        { signal: controller.signal },
      );
      if (!response.ok)
        throw new Error('Recherche indisponible. Vous pouvez saisir les coordonnées.');
      const data: unknown = await response.json();
      if (controller.signal.aborted || controller !== this.searchController || !this.dialog.open)
        return;
      const results = (data as { results?: unknown[] })?.results;
      this.candidates = Array.isArray(results)
        ? results
            .flatMap((entry) => {
              if (!entry || typeof entry !== 'object') return [];
              const row = entry as Record<string, unknown>;
              if (
                typeof row.name !== 'string' ||
                typeof row.latitude !== 'number' ||
                typeof row.longitude !== 'number' ||
                typeof row.timezone !== 'string'
              )
                return [];
              return [
                {
                  name: [row.name, row.admin1, row.country]
                    .filter((v) => typeof v === 'string')
                    .join(', '),
                  latitude: row.latitude,
                  longitude: row.longitude,
                  timezone: row.timezone,
                },
              ];
            })
            .slice(0, 5)
        : [];
      this.query('[data-solar-results]').innerHTML = this.candidates
        .map(
          (result, i) =>
            `<button type="button" class="solar-result rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface-subtle)] px-2.5 py-[9px] text-left text-xs text-[var(--ink)] hover:border-[var(--field-border-hover)] hover:bg-[var(--surface-soft)] hover:text-[var(--green)]" data-solar-result="${i}">${esc(result.name)}</button>`,
        )
        .join('');
      this.status(
        this.candidates.length
          ? 'Choisissez la commune dans les résultats.'
          : 'Aucune commune trouvée. Essayez un nom voisin ou les coordonnées.',
      );
    } catch (error) {
      if (!controller.signal.aborted) this.status(userMessage(error, 'Recherche indisponible.'));
    } finally {
      if (!controller.signal.aborted) button.disabled = false;
    }
  }
}
