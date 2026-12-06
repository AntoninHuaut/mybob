import type { HouseProject, Level, Room } from '../model/types';
import { polygonArea } from '../model/geometry';
import { area, escapeHtml as esc } from './format';

/** A gap under this threshold is not significant at the scale of a plan. */
export const AREA_GAP_TOLERANCE = 0.1;

/** Gap between the reconstructed area and the one stated on the plan, in square metres. */
export function areaGap(room: Room, reconstructed: number): number | undefined {
  if (room.planArea === undefined) return undefined;
  return reconstructed - room.planArea;
}

/** « équivalent » rather than a noisy figure when the gap fits within the tolerance. */
export function gapLabel(gap: number | undefined): string {
  if (gap === undefined) return '-';
  if (Math.abs(gap) <= AREA_GAP_TOLERANCE) return 'équivalent';
  return `${gap > 0 ? '+' : '−'}${area(Math.abs(gap))}`;
}

function areaTableHtml(level: Level): string {
  const rooms = level.rooms;
  const compared = rooms.some((room) => room.planArea !== undefined);
  const cell = 'border-b border-[var(--line)] px-[9px] py-[11px]';
  const th = (label: string, alignRight: boolean) =>
    `<th class="${cell} bg-[var(--surface-subtle)] text-xs font-semibold text-[var(--ink)] ${
      alignRight ? 'text-right tabular-nums' : 'text-left'
    }">${label}</th>`;
  const td = (content: string, alignRight = false, extra = '') =>
    `<td class="${cell}${alignRight ? ' text-right tabular-nums' : ''}${extra}">${content}</td>`;
  const head = compared
    ? `<tr>${th('Pièce', false)}${th('Au plan', true)}${th('Reconstruite', true)}${th('Écart', true)}</tr>`
    : `<tr>${th('Pièce', false)}${th('Reconstruite', true)}</tr>`;
  const rows = rooms
    .map((room) => {
      // The plan states floor areas, on every level: no deductions, nothing under a slope.
      const measured = polygonArea(room.polygon);
      const reconstructed = area(measured);
      if (!compared) return `<tr>${td(esc(room.name))}${td(reconstructed, true)}</tr>`;
      const gap = areaGap(room, measured);
      const differs = gap !== undefined && Math.abs(gap) > AREA_GAP_TOLERANCE;
      const declared = room.planArea === undefined ? '-' : area(room.planArea);
      return `<tr>${td(esc(room.name))}${td(declared, true)}${td(reconstructed, true)}${td(
        gapLabel(gap),
        true,
        // A flagged gap stays greppable for the test through the differs class.
        ` area-gap whitespace-nowrap${differs ? ' differs font-semibold text-[var(--warning)]' : ''}`,
      )}</tr>`;
    })
    .join('');
  return `<table class="area-table mt-[17px] w-full border-collapse text-xs"><thead>${head}</thead><tbody>${rows}</tbody></table>`;
}

/**
 * Content of « Plans et précision ». Areas come first: that is what you come to
 * check, and the document notes stay available below.
 */
export function sourceDialogHtml(project: HouseProject, level: Level): string {
  const compared = level.rooms.some((room) => room.planArea !== undefined);
  const floorNote = level.ceilingSlopes?.length
    ? ' Surfaces au sol, parties sous 1,80 m comprises.'
    : '';
  const caveat = compared
    ? 'Écart = surface au sol reconstruite moins celle annoncée au plan. Contours enregistrés, pas un relevé sur chantier.'
    : 'Ce projet n’annonce pas de surface au plan : seule la surface reconstruite est affichée.';
  const site = project.site
    ? `<h3>Terrain et extérieur</h3><ul class="source-notes mb-5 mt-5 list-disc pl-[19px]">${project.site.notes.map((note) => `<li class="mb-[11px] mt-[11px] pl-[3px] text-[13px] leading-[1.75] text-[var(--muted-foreground)] marker:text-[var(--green)]">${esc(note)}</li>`).join('')}</ul>`
    : '';
  return `<h2>Les dimensions d’abord.</h2><p class="source-title mb-2.5">${esc(project.source.title)}${project.source.date ? ` · ${esc(project.source.date)}` : ''}</p><span class="badge status-pill" data-variant="secondary">${esc(project.source.status)}</span><h3>Surfaces au sol : plan et reconstruction</h3>${areaTableHtml(level)}<p class="area-note mb-0 mt-2.5 text-xs text-[var(--muted-foreground)]">${caveat}${floorNote}</p><h3>Ce que dit le document</h3><ul class="source-notes mb-5 mt-5 list-disc pl-[19px]">${project.source.notes.map((note) => `<li class="mb-[11px] mt-[11px] pl-[3px] text-[13px] leading-[1.75] text-[var(--muted-foreground)] marker:text-[var(--green)]">${esc(note)}</li>`).join('')}</ul>${site}`;
}
