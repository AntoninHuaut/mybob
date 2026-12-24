import type { Level, Room } from '../model/types';
import { headroom } from '../model/ceiling';
import { polygonArea } from '../model/geometry';
import { PAINT_PALETTE } from '../model/paint';
import { setHidden } from './domWrites';
import { area, escapeHtml as esc, number } from './format';
import { AREA_GAP_TOLERANCE } from './sourcePanel';

/** Renders an SVG icon from the `ui/icons` module (optional size). */
export type PanelIcon = (name: string, size?: number) => string;

export const roomIcon = (room: Room) =>
  room.kind === 'garage'
    ? 'door'
    : room.kind === 'circulation'
      ? 'walk'
      : room.kind === 'storage'
        ? 'layers'
        : 'plan';

export const UNUSED_SPACE = 'Espace perdu';
const isUnused = (room: Room) => room.kind === 'unused';

/** Garages and storage rooms count on the floor, never as habitable. */
const isHabitableKind = (room: Room) =>
  room.kind !== 'garage' && room.kind !== 'storage' && !isUnused(room);

/** The rooms the list and the totals show: unused space is neither. */
export const listedRooms = (level: Level) => level.rooms.filter((room) => !isUnused(room));

/** Under sloping ceilings, only the floor under at least 1.80 m counts as habitable. */
const computedFromCeiling = (room: Room, level: Level) =>
  !!level.ceilingSlopes?.length && isHabitableKind(room);

/** A room's floor area: the one printed on the plan, else the drawn one. No deductions. */
const floorArea = (room: Room) => room.planArea ?? polygonArea(room.polygon);

/**
 * The area a room shows in the list, on the plan and in the PNG export: its habitable area
 * under sloping ceilings, else its floor area (also for a garage or a storage room).
 */
export const roomArea = (room: Room, level: Level) =>
  computedFromCeiling(room, level) ? headroom(level, room).area : floorArea(room);

/** The drawn floor differs from the floor area printed on the plan. */
const hasSurfaceDifference = (room: Room) =>
  room.planArea !== undefined &&
  Math.abs(polygonArea(room.polygon) - room.planArea) > AREA_GAP_TOLERANCE;

/**
 * Habitable and floor totals of one level, or of the whole house. A flat level adds the
 * figures its rooms show; under slopes the habitable part is computed, so the floor is
 * measured on the drawing too, as on the room cards, and the two stay comparable.
 */
export function areaTotals(levels: Level[]) {
  let habitable = 0;
  let floor = 0;
  for (const level of levels)
    for (const room of listedRooms(level)) {
      floor += level.ceilingSlopes?.length ? polygonArea(room.polygon) : floorArea(room);
      if (isHabitableKind(room)) habitable += roomArea(room, level);
    }
  return { habitable, floor };
}

/**
 * The computed areas a room's card and plan panel list. Under sloping ceilings, three lines
 * that add up as displayed: the part under 1.80 m is the difference of the rounded two.
 */
export function surfaceRows(room: Room, level: Level): [string, number][] {
  const floor = polygonArea(room.polygon);
  if (isUnused(room)) return [];
  if (!isHabitableKind(room)) return [['Surface au sol', floor]];
  if (!level.ceilingSlopes?.length) return [['Surface habitable', floor]];
  const shown = (value: number) => Math.round(value * 100) / 100;
  const habitable = shown(headroom(level, room).area);
  return [
    ['Surface habitable (≥ 1,80 m)', habitable],
    ['Sous 1,80 m', shown(shown(floor) - habitable)],
    ['Surface au sol', shown(floor)],
  ];
}

/** What the plan writes at the foot of a flight. */
export const STAIR_UP = 'Monte';

export function roomRowsHtml(
  level: Level,
  selectedId: string | undefined,
  icon: PanelIcon,
): string {
  return listedRooms(level)
    .map(
      (r) =>
        `<button class="group/row flex min-h-10 w-full items-center gap-2 rounded-[var(--radius-sm)] border border-transparent px-[7px] py-2 text-left text-[var(--ink)] hover:bg-[var(--surface-soft)] aria-pressed:border-[var(--field-border)] aria-pressed:bg-[var(--surface-hover)] max-[760px]:min-h-11" aria-pressed="${r.id === selectedId}" data-testid="room-row" data-room="${esc(r.id)}"><span class="grid w-[22px] place-items-center text-[var(--muted-foreground)] group-aria-pressed/row:text-[var(--green)]">${icon(roomIcon(r), 17)}</span><span class="flex-1 text-[13.5px] text-[var(--ink)] group-aria-pressed/row:font-semibold group-aria-pressed/row:text-[var(--green)]">${esc(r.name)}</span><span class="whitespace-nowrap text-[13px] tabular-nums text-[var(--muted-foreground)]">${number(roomArea(r, level))}<small class="ml-[3px] text-[12px] text-[var(--muted-foreground)]">m²</small>${hasSurfaceDifference(r) ? '<sup class="ml-[3px] text-[12px] text-[var(--warning)]" title="Le contour reconstruit reste à vérifier">*<span class="sr-only">Contour reconstruit à vérifier</span></sup>' : ''}</span><span class="w-3 text-[var(--muted-foreground)] [&>svg]:w-3">${icon('chevron', 13)}</span></button>`,
    )
    .join('');
}

export function roomListNote(level: Level): string {
  const compared = level.rooms.some((room) => room.planArea !== undefined);
  const shown = level.ceilingSlopes?.length
    ? 'Surfaces habitables (≥ 1,80 m)'
    : compared
      ? 'Surfaces du plan'
      : 'Surfaces calculées depuis le modèle';
  return compared ? `${shown} · * contour à vérifier` : shown;
}

/** "The project at a glance" card when no room is selected. */
export function roomSummaryHtml(
  level: Level,
  options: {
    areasFromPlan: boolean;
    icon: PanelIcon;
    /** Every level of the house: with several, their total follows the level's. */
    house?: Level[];
  },
): string {
  const { habitable, floor } = areaTotals([level]);
  // Under sloping ceilings the totals are computed, never read off the plan.
  const fromPlan = options.areasFromPlan && !level.ceilingSlopes?.length ? ' au plan' : '';
  const garage = level.rooms
    .filter((r) => r.kind === 'garage')
    .reduce((sum, r) => sum + floorArea(r), 0);
  const stat = (testid: string, value: number, label: string) =>
    `<div data-testid="${testid}" class="flex flex-col gap-0.5"><strong class="font-sans text-[17px] font-[650] tracking-[-0.35px] text-[var(--ink)] tabular-nums">${number(value)}</strong><span class="text-[11px] leading-[1.25] text-[var(--muted-foreground)]">${label}</span></div>`;
  const house = options.house && options.house.length > 1 ? areaTotals(options.house) : undefined;
  return `<div class="eyebrow">LE PROJET EN UN REGARD</div><div class="mt-2 grid grid-cols-3 gap-2">${stat(
    'stat-habitable',
    habitable,
    `m² habitables${fromPlan}`,
  )}${stat('stat-floor', floor, `m² au sol${fromPlan}`)}${stat(
    'stat-ceiling',
    level.ceilingHeight,
    'm sous plafond',
  )}</div>${garage ? `<div data-testid="stat-garage" class="mt-[7px] flex items-center gap-[5px] text-[12px] text-[var(--muted-foreground)]">${options.icon('door', 15)} Garage <span class="ml-auto text-right font-medium whitespace-nowrap text-[var(--ink)] tabular-nums">${area(garage)}</span></div>` : ''}${house ? `<div data-testid="stat-house" class="mt-[7px] flex items-center gap-[5px] text-[12px] text-[var(--muted-foreground)]">${options.icon('house', 15)} Toute la maison<span class="ml-auto text-right font-medium whitespace-nowrap text-[var(--ink)] tabular-nums" title="Habitables / au sol">${area(house.habitable)} / ${area(house.floor)}</span></div>` : ''}`;
}

const visitButton = (room: Room, icon: PanelIcon) =>
  room.viewpoint
    ? `<button id="visit-room" data-testid="visit-room" class="btn visit-room mt-3" data-variant="outline">Visiter cette pièce ${icon('arrow', 16)}</button>`
    : `<button id="visit-room" data-testid="visit-room" class="btn visit-room mt-3" data-variant="outline" disabled>Pas de visite : moins de 1,80 m de plafond partout</button>`;

export function roomDetailHtml(room: Room, level: Level, icon: PanelIcon): string {
  if (isUnused(room))
    return `<div class="eyebrow">Pièce sélectionnée <button id="clear-room" class="grid size-[30px] place-items-center rounded-[var(--radius-xs)] text-[var(--muted-foreground)] hover:bg-[var(--surface-soft)] hover:text-[var(--green)]" aria-label="Désélectionner la pièce">${icon('close', 14)}</button></div><h2 class="mt-2 text-lg">${UNUSED_SPACE}</h2><p>Hors des surfaces comptabilisées.</p><span id="room-paint-anchor" hidden></span>`;
  const computed = computedFromCeiling(room, level);
  const source = computed ? 'habitables' : room.planArea !== undefined ? 'au plan' : 'calculés';
  const surfaces = surfaceRows(room, level)
    .map(
      ([label, value]) =>
        `<div data-testid="detail-row" class="mt-3 flex justify-between gap-2 text-[13px] text-[var(--muted-foreground)]"><span>${label}</span><strong class="font-[550] text-[var(--ink)] tabular-nums">${area(value)}</strong></div>`,
    )
    .join('');
  const difference = hasSurfaceDifference(room)
    ? `<p data-testid="precision-note" class="rounded-[var(--radius-sm)] border border-[var(--warning-border)] bg-[var(--warning-soft)] px-2.5 py-[9px] text-[12px] leading-[1.55] text-[var(--warning)]">Contour à vérifier : le plan annonce ${area(room.planArea!)} au sol.</p>`
    : '';
  return `<div class="eyebrow">Pièce sélectionnée <button id="clear-room" class="grid size-[30px] place-items-center rounded-[var(--radius-xs)] text-[var(--muted-foreground)] hover:bg-[var(--surface-soft)] hover:text-[var(--green)]" aria-label="Désélectionner la pièce">${icon('close', 14)}</button></div><h2 class="mb-[5px] mt-2.5 font-sans text-lg font-semibold tracking-[-0.35px] text-[var(--ink)]">${esc(room.name)}</h2><div data-testid="room-area" class="text-[22px] font-semibold tracking-[-0.4px] text-[var(--green)] tabular-nums">${area(roomArea(room, level))} <span class="ml-1 text-[12px] font-normal tracking-normal text-[var(--muted-foreground)]">${source}</span></div>${surfaces}${difference}<p class="mb-[14px] mt-[11px] text-[12px] leading-[1.7] text-[var(--muted-foreground)]">${esc(room.note ?? 'Dimensions en mètres, entre les faces intérieures des murs finis.')}</p>${visitButton(room, icon)}`;
}

export function roomHeightHtml(room: Room, level: Level): string {
  return `<span>${level.ceilingSlopes?.length ? 'Hauteur de référence du niveau' : 'Hauteur libre'}</span><strong class="font-[550] text-[var(--ink)] tabular-nums">${number(level.ceilingHeight - (room.floorOffset ?? 0))} m</strong>`;
}

export function sceneLabelsHtml(level: Level, selectedId: string | undefined): string {
  const rooms = level.rooms
    .map(
      (r) =>
        `<button class="scene-label${r.id === selectedId ? ' selected' : ''}" data-label="${esc(r.id)}">${isUnused(r) ? `<span>${UNUSED_SPACE}</span>` : `<span>${esc(r.name)}</span><small>${area(roomArea(r, level))}</small>`}</button>`,
    )
    .join('');
  // The foot of each flight's walking line, shown in Plan only.
  const stairs = (level.stairs ?? [])
    .map(
      (s) =>
        `<span class="stair-mark absolute -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-xs)] bg-[var(--surface-floating)] px-[5px] py-px text-[11px] font-semibold whitespace-nowrap text-[var(--ink)]" data-stair-mark="${esc(s.id)}" hidden>${STAIR_UP}</span>`,
    )
    .join('');
  return rooms + stairs;
}

/**
 * « Peinture des murs » of the room card: suggested paints, a dynamic swatch when an
 * off-palette colour is sampled or loaded, and « Retirer » back to plain plaster.
 */
export function roomPaintHtml(room: Room): string {
  const current = room.wallColor?.toLowerCase();
  const swatches = PAINT_PALETTE.map(
    ({ color, name }) =>
      `<button type="button" class="relative size-8 cursor-pointer rounded-full border border-black/18 bg-[var(--swatch)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] aria-pressed:outline-2 aria-pressed:outline-offset-2 aria-pressed:outline-[var(--focus-ring)]" data-paint="${color}" style="--swatch: ${color}" title="${esc(name)}" aria-label="${esc(name)}" aria-pressed="${current === color}"></button>`,
  ).join('');
  const custom = current !== undefined && !PAINT_PALETTE.some(({ color }) => color === current);
  const swatchClasses =
    'relative size-8 cursor-pointer rounded-full border border-black/18 bg-[var(--swatch)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] aria-pressed:outline-2 aria-pressed:outline-offset-2 aria-pressed:outline-[var(--focus-ring)]';
  const sampled = custom
    ? `<button type="button" class="${swatchClasses}" data-paint="${esc(current)}" data-paint-sampled style="--swatch: ${esc(current)}" title="Teinte personnalisée (${esc(current)})" aria-label="Teinte personnalisée (${esc(current)})" aria-pressed="true"></button>`
    : `<button type="button" class="${swatchClasses}" data-paint-sampled aria-pressed="false" hidden></button>`;
  return `<div class="mt-3.5" role="group" aria-labelledby="room-paint-title"><div class="flex min-h-7 items-center justify-between gap-2 text-[13px] text-[var(--muted-foreground)]"><span id="room-paint-title">Peinture des murs</span><button type="button" class="btn text-button" data-variant="ghost" data-size="sm" data-paint-clear${current ? '' : ' hidden'}>Retirer</button></div><div class="mt-1.5 flex flex-wrap gap-1.5">${swatches}${sampled}</div><div class="mt-2.5 flex gap-1.5"><button type="button" class="btn" data-variant="outline" data-size="sm" data-paint-brush aria-pressed="false">Peindre un mur</button><button type="button" class="btn" data-variant="outline" data-size="sm" data-paint-sample aria-pressed="false" title="Prélever la teinte réelle d’un mur ou d’un meuble en 3D">Prélever une teinte</button></div><p class="mt-2 text-[12px] leading-[1.5] text-[var(--muted-foreground)]" data-brush-hint hidden>Choisissez une teinte puis cliquez sur un mur de cette pièce. Échap ou clic droit pour terminer.</p></div>`;
}

/** Updates the paint controls in place, showing the sampled swatch only for off-palette colours. */
export function syncRoomPaint(host: ParentNode, color: string | undefined) {
  const current = color?.toLowerCase();
  const custom = current !== undefined && !PAINT_PALETTE.some((paint) => paint.color === current);
  const sampled = host.querySelector<HTMLButtonElement>('[data-paint-sampled]');
  if (sampled) {
    setHidden(sampled, !custom);
    if (custom) {
      const label = `Teinte personnalisée (${current})`;
      sampled.dataset.paint = current;
      sampled.style.setProperty('--swatch', current);
      sampled.title = label;
      sampled.setAttribute('aria-label', label);
    } else {
      delete sampled.dataset.paint;
      sampled.style.removeProperty('--swatch');
      sampled.removeAttribute('title');
      sampled.removeAttribute('aria-label');
      sampled.setAttribute('aria-pressed', 'false');
    }
  }
  host.querySelectorAll<HTMLElement>('[data-paint]').forEach((swatch) => {
    swatch.setAttribute('aria-pressed', String(swatch.dataset.paint === current));
  });
  const clear = host.querySelector<HTMLElement>('[data-paint-clear]');
  if (clear) setHidden(clear, !current);
}
