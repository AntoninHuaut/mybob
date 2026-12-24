/** Pictures of what belongs to the plan: no piece of furniture to build them from. */

const LINE = 'stroke="var(--muted-foreground)" stroke-width="1.5"';
const GLASS = `fill="var(--accent)" ${LINE}`;
const LEAF = `fill="var(--surface)" ${LINE}`;
const FLOOR = '<path d="M8 58h72" stroke="var(--line)" stroke-width="2"/>';

const picture = (content: string) => `<svg viewBox="0 0 88 64" aria-hidden="true">${content}</svg>`;
const handle = (x: number, y = 34) =>
  `<circle cx="${x}" cy="${y}" r="1.6" fill="var(--muted-foreground)"/>`;
const rect = (x: number, y: number, width: number, height: number, look: string) =>
  `<rect x="${x}" y="${y}" width="${width}" height="${height}" ${look}/>`;

/** Seen from above: treads across a flight, and the way up. */
const treads = (count: number) =>
  Array.from({ length: count }, (_, i) => `M${14 + i * 7.5} 22v20`).join('');

/** By catalogue entry. */
export const PLAN_PICTURES: Record<string, string> = {
  'ceiling-light': picture(
    '<path d="M20 12h48" stroke="var(--line)" stroke-width="2"/><path d="M36 12h16v5H36z" fill="var(--surface-soft)"/><path d="M28 27a16 10 0 0 1 32 0z" fill="var(--surface)" stroke="var(--muted-foreground)"/><path d="M28 27a16 13 0 0 0 32 0z" fill="#ffe9a8" stroke="#e2c871"/>',
  ),
  'opening-door': picture(FLOOR + rect(33, 12, 22, 46, LEAF) + handle(51)),
  'opening-double-door': picture(
    FLOOR + rect(24, 12, 20, 46, LEAF) + rect(44, 12, 20, 46, LEAF) + handle(41) + handle(47),
  ),
  'opening-french-window': picture(
    FLOOR + rect(32, 10, 24, 48, LEAF) + rect(36, 14, 16, 40, GLASS) + handle(54),
  ),
  'opening-garage': picture(
    `${FLOOR}${rect(18, 18, 52, 40, LEAF)}<path d="M18 28h52M18 38h52M18 48h52" ${LINE}/>`,
  ),
  'opening-passage': picture(
    `${FLOOR}${rect(33, 12, 22, 46, 'fill="var(--surface-soft)"')}<path d="M33 58V12h22v46" fill="none" ${LINE}/>`,
  ),
  'opening-window': picture(
    rect(24, 14, 40, 34, LEAF) +
      rect(28, 18, 15, 26, GLASS) +
      rect(45, 18, 15, 26, GLASS) +
      `<path d="M21 50h46" ${LINE}/>`,
  ),
  'opening-bay': picture(
    FLOOR +
      rect(12, 14, 64, 44, LEAF) +
      rect(16, 18, 27, 36, GLASS) +
      rect(45, 18, 27, 36, GLASS) +
      handle(45, 36),
  ),
  'stair-straight': picture(
    `${rect(14, 22, 60, 20, LEAF)}<path d="${treads(8)}M14 32h52m-5-4 5 4-5 4" fill="none" ${LINE}/>`,
  ),
  'stair-quarter': picture(
    `<path d="M14 36h40V8h20v48H14z" ${LEAF}/><path d="M22 36v20M30 36v20M38 36v20M46 36v20M54 36l5 20M54 36l20 20M54 36l20-5M54 26h20M54 18h20" fill="none" ${LINE}/>`,
  ),
  'stair-hatch': picture(
    `${rect(22, 12, 44, 40, 'fill="var(--surface-soft)" stroke="var(--muted-foreground)" stroke-width="1.5" stroke-dasharray="4 3"')}<path d="M22 12l44 40M66 12 22 52" stroke="var(--line)"/>`,
  ),
};
