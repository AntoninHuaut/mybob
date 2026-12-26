import type { SolarSettings } from '../model/types';
import { localDateTimeToInstant } from '../scene/solar';
import { setHidden } from './domWrites';
import { icon } from './icons';
import { syncRangeProgress } from './rangeSync';
import { solarDay, solarLocalDate, solarLocalTime, type SolarDay } from './solarDay';

/** Compact scene controls; native inputs stay mounted while the slider moves. */
export class SolarTimeline {
  readonly element = document.createElement('div');
  private settings?: SolarSettings;
  private offered = true;
  private opened = false;
  private instant = new Date();
  private day?: SolarDay;
  private dayKey = '';
  private animation?: {
    startMinutes: number;
    endMinutes: number;
    startedAt: number;
    lastBucket: number;
    frame: number;
  };
  constructor(
    host: HTMLElement,
    private onChange: (instant: Date) => void,
    onSettings: () => void,
    private onOpen: (open: boolean) => void,
  ) {
    this.element.className = 'solar-timeline';
    setHidden(this.element, true);
    this.element.innerHTML = `<div id="solar-timeline-options" class="solar-timeline-options" data-solar-timeline-options hidden>
        <div class="solar-timeline-row"><input type="date" class="solar-timeline-date" min="0001-01-01" max="9999-12-30" aria-label="Date sur place" data-solar-timeline-date><div class="solar-seasons" role="group" aria-label="Saison"><button type="button" data-solar-season="summer" aria-pressed="false">Été</button><button type="button" data-solar-season="winter" aria-pressed="false">Hiver</button></div><button type="button" class="solar-icon-button" data-solar-timeline-settings aria-label="Localisation et orientation du soleil" title="Localisation et orientation">${icon('sliders', 15)}</button></div>
        <p class="solar-timeline-day" data-solar-timeline-day></p>
      </div>
      <p class="m-0 px-1 pt-1 empty:hidden text-[var(--warning)]" data-solar-timeline-status role="status"></p>
      <div class="solar-timeline-row"><button type="button" class="solar-icon-button" data-solar-timeline-play></button><input type="range" class="input" min="0" step="1" aria-label="Heure sur place" data-solar-timeline-slider><span data-solar-timeline-time class="font-semibold tabular-nums"></span><button type="button" class="solar-icon-button" data-solar-timeline-more aria-controls="solar-timeline-options" aria-expanded="false" aria-label="Date et saison" title="Date et saison">${icon('chevron-up', 15)}</button></div>`;
    this.showPlaying(false);
    host.append(this.element);
    this.control<HTMLInputElement>('[data-solar-timeline-slider]').addEventListener('input', () => {
      this.stopAnimation();
      if (!this.day) return;
      const minutes = Number(this.control<HTMLInputElement>('[data-solar-timeline-slider]').value);
      this.change(new Date(this.day.start.getTime() + minutes * 60000));
    });
    this.control<HTMLInputElement>('[data-solar-timeline-date]').addEventListener('change', () => {
      this.stopAnimation();
      this.changeDate(this.control<HTMLInputElement>('[data-solar-timeline-date]').value);
    });
    this.control<HTMLButtonElement>('[data-solar-timeline-play]').addEventListener('click', () =>
      this.animation ? this.stopAnimation() : this.startAnimation(),
    );
    this.element.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
      if (!button) return;
      if (button.hasAttribute('data-solar-timeline-more')) {
        const options = this.control('[data-solar-timeline-options]');
        options.hidden = !options.hidden;
        button.setAttribute('aria-expanded', String(!options.hidden));
      }
      if (button.hasAttribute('data-solar-timeline-settings')) {
        this.stopAnimation();
        onSettings();
      }
      const season = button.dataset.solarSeason;
      if (season && this.settings) {
        this.stopAnimation();
        const year = solarLocalDate(this.instant, this.timeZone()).slice(0, 4);
        this.changeDate(`${year}-${this.seasonDay(season, this.settings)}`);
      }
    });
  }
  private control<T extends HTMLElement>(selector: string): T {
    return this.element.querySelector<T>(selector)!;
  }
  private timeZone() {
    return this.settings?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  }
  /** Away in Plan, whose light is neutral. */
  offer(offered: boolean) {
    if (this.offered === offered) return;
    this.offered = offered;
    if (!offered) this.stopAnimation();
    this.show();
  }
  get open() {
    return !this.element.hidden;
  }
  /** On demand: the sun keeps its hour while its bar is away. */
  setOpen(open: boolean) {
    this.opened = open;
    if (!open) this.stopAnimation();
    this.show();
  }
  private show() {
    setHidden(this.element, !this.settings || !this.offered || !this.opened);
    this.onOpen(this.open);
  }
  update(settings: SolarSettings | undefined, instant: Date) {
    this.settings = settings;
    this.instant = instant;
    this.show();
    if (!settings) {
      this.stopAnimation();
      return;
    }
    const zone = this.timeZone();
    const date = solarLocalDate(instant, zone);
    const dayKey = JSON.stringify([date, zone, settings.latitude, settings.longitude]);
    if (this.dayKey !== dayKey) {
      this.stopAnimation();
      this.day = solarDay(settings, date, zone);
      this.dayKey = dayKey;
    }
    const day = this.day!;
    const clock = new Intl.DateTimeFormat('fr-FR', {
      timeZone: zone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'shortOffset',
    }).format(instant);
    // Only a day that changes its clocks repeats hours: elsewhere the offset is noise.
    const changesClock = day.end.getTime() - day.start.getTime() !== 24 * 3600000;
    this.control('[data-solar-timeline-time]').textContent = changesClock
      ? clock
      : solarLocalTime(instant, zone);
    this.control<HTMLInputElement>('[data-solar-timeline-date]').value = date;
    const slider = this.control<HTMLInputElement>('[data-solar-timeline-slider]');
    slider.max = String(Math.ceil((day.end.getTime() - day.start.getTime()) / 60000) - 1);
    slider.value = String(Math.floor((instant.getTime() - day.start.getTime()) / 60000));
    syncRangeProgress(slider);
    slider.setAttribute('aria-valuetext', `${clock}, ${zone}`);
    this.control('[data-solar-timeline-day]').textContent =
      day.state === 'polar-day'
        ? 'Soleil au-dessus de l’horizon toute la journée'
        : day.state === 'polar-night'
          ? 'Soleil sous l’horizon toute la journée'
          : `Lever ${day.sunrise ? `vers ${solarLocalTime(day.sunrise, zone)}` : 'absent ce jour'} · Coucher ${day.sunset ? `vers ${solarLocalTime(day.sunset, zone)}` : 'absent ce jour'}`;
    for (const season of ['summer', 'winter']) {
      const day = this.seasonDay(season, settings);
      const button = this.control<HTMLButtonElement>(`[data-solar-season=${season}]`);
      button.title = `${day === '06-21' ? '21 juin' : '21 décembre'} · même heure locale, même caméra`;
      button.setAttribute('aria-pressed', String(date.endsWith(day)));
    }
  }
  private seasonDay(season: string, settings: SolarSettings): string {
    return (season === 'summer') === settings.latitude >= 0 ? '06-21' : '12-21';
  }
  private startAnimation() {
    if (!this.day || !this.settings) return;
    const slider = this.control<HTMLInputElement>('[data-solar-timeline-slider]');
    const endMinutes = Number(slider.max);
    const current = Number(slider.value);
    // A day already played to its end starts again.
    const startMinutes = current < endMinutes ? current : 0;
    const animation = {
      startMinutes,
      endMinutes,
      startedAt: performance.now(),
      lastBucket: Math.floor(startMinutes / 15),
      frame: 0,
    };
    this.animation = animation;
    this.showPlaying(true);
    const step = () => {
      if (this.animation !== animation) return;
      if (this.element.hidden) {
        this.stopAnimation();
        return;
      }
      const elapsed = performance.now() - animation.startedAt;
      const progress = Math.min(elapsed / 12000, 1);
      const minutes =
        animation.startMinutes + progress * (animation.endMinutes - animation.startMinutes);
      const bucket = Math.floor(minutes / 15);
      if (bucket !== animation.lastBucket || progress >= 1) {
        animation.lastBucket = bucket;
        this.change(new Date(this.day!.start.getTime() + minutes * 60000));
      }
      if (progress >= 1) this.stopAnimation();
      else animation.frame = this.scheduleFrame(step);
    };
    animation.frame = this.scheduleFrame(step);
  }
  private scheduleFrame(callback: () => void): number {
    return typeof requestAnimationFrame === 'function' ? requestAnimationFrame(callback) : 0;
  }
  stopAnimation() {
    if (!this.animation) return;
    if (this.animation.frame && typeof cancelAnimationFrame === 'function')
      cancelAnimationFrame(this.animation.frame);
    this.animation = undefined;
    this.showPlaying(false);
  }
  private showPlaying(playing: boolean) {
    const button = this.control<HTMLButtonElement>('[data-solar-timeline-play]');
    button.setAttribute('aria-pressed', String(playing));
    button.setAttribute('aria-label', playing ? 'Arrêter' : 'Animer la journée');
    button.title = playing ? 'Arrêter' : 'Dérouler la journée en 12 secondes';
    button.innerHTML = icon(playing ? 'pause' : 'play', 15);
  }
  private changeDate(date: string) {
    try {
      const instant = localDateTimeToInstant(
        date,
        solarLocalTime(this.instant, this.timeZone()),
        this.timeZone(),
      );
      this.change(instant);
    } catch (error) {
      this.showError(error);
    }
  }
  private change(instant: Date) {
    try {
      this.onChange(instant);
      this.control('[data-solar-timeline-status]').textContent = '';
    } catch (error) {
      this.showError(error);
    }
  }
  private showError(error: unknown) {
    this.update(this.settings, this.instant);
    this.control('[data-solar-timeline-status]').textContent =
      error instanceof Error ? error.message : 'Impossible de modifier le soleil.';
  }
}
