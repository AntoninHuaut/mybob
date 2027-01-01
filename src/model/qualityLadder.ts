/** A phone's short side, in CSS pixels, stays under this. */
export const PHONE_SIDE = 600;

/**
 * Render scales tried, from full resolution down, one step at a time in every view. Never
 * below two thirds: under that, textures turn visibly blurry.
 */
export const RENDER_SCALES = [1, 0.9, 0.8, 0.67] as const;
export const SCALE_FLOOR = 0.67;

/** Effect tiers, dropped in this order once the resolution is at its floor; each is whole or gone. */
export const OCCLUSION_TIER = 1;
export const SHADOW_TIER = 2;
export const BLOOM_TIER = 3;
export const EFFECT_TIERS = BLOOM_TIER;

/**
 * The « Qualité » select. `high` is the full look, sharper than 100 % where the screen allows
 * and the machine keeps up; `medium` is 67 % with every effect; `low` adds every effect tier;
 * `auto` walks the whole ladder, resolution first.
 */
export type Quality = 'auto' | 'high' | 'medium' | 'low';
export const QUALITIES: readonly Quality[] = ['auto', 'high', 'medium', 'low'];

/** Where a view stands on the ladder: its render scale and its effect tier. */
export interface QualityStart {
  scale: number;
  tier: number;
}

/** One image pixel per CSS pixel is visibly blurry on the dense screen of a phone or tablet. */
const HANDHELD_CAP = 2;

/**
 * How sharp a screen may be rendered (owner, 2026-11-13): 150 % on a 4K screen, 125 % on
 * a 2K one, never above 100 % under 2K. Measured on the screen's device pixels, so a 4K
 * screen scaled to 150 % (2560 CSS pixels wide) still counts as 4K. A phone goes to 200 %, and
 * so does any dense touch screen, whatever its brand. `touchPoints` rather than the main pointer:
 * a trackpad or a mouse makes a tablet's main pointer fine.
 */
export function upscaleCap(
  width: number,
  height: number,
  pixelRatio: number,
  touchPoints = 0,
): number {
  const pixels = Math.max(width, height) * (pixelRatio || 1);
  if (!Number.isFinite(pixels)) return 1;
  if (pixelRatio >= HANDHELD_CAP && (touchPoints > 1 || Math.min(width, height) < PHONE_SIDE))
    return HANDHELD_CAP;
  if (pixels >= 3800) return 1.5;
  if (pixels >= 2500) return 1.25;
  return 1;
}

/** This screen's sharpest render scale (`upscaleCap`), from the browser's screen. */
export function screenCap(): number {
  if (typeof window === 'undefined') return 1;
  return upscaleCap(
    window.screen?.width ?? 0,
    window.screen?.height ?? 0,
    window.devicePixelRatio || 1,
    navigator.maxTouchPoints,
  );
}

/**
 * Scales above full resolution up to `cap`, 10 % apart, the cap itself last. A phone or tablet
 * has twice the way to go: 25 % apart, for fewer resizes.
 */
export function upscales(cap: number): number[] {
  if (cap >= HANDHELD_CAP) return [1.25, 1.5, 1.75, HANDHELD_CAP];
  return [1.1, 1.2, 1.3, 1.4, 1.5]
    .filter((scale) => scale < cap - 1e-6)
    .concat(cap > 1 ? [cap] : []);
}
