import {
  EFFECT_TIERS,
  QUALITIES,
  RENDER_SCALES,
  upscaleCap,
  upscales,
  type Quality,
  type QualityStart,
} from '../scene/adaptiveResolution';

/** This screen's sharpest render scale (`upscaleCap`), from the browser's screen. */
export function screenCap(): number {
  if (typeof window === 'undefined') return 1;
  return upscaleCap(
    window.screen?.width ?? 0,
    window.screen?.height ?? 0,
    window.devicePixelRatio || 1,
  );
}

/** Per browser: the « Qualité » chosen, and where each view stood on this GPU. */
export const QUALITY_STORAGE = 'maison-atelier:quality:v1';

export interface QualitySettings {
  quality: Quality;
  /** The GPU the detected starts were measured on. */
  device?: string;
  /** Automatic: where each view stood last time, its start next time. */
  detected: Record<string, QualityStart>;
}

const VIEW_LABELS: Record<string, string> = {
  walk: 'Visite',
  overview: 'Vue 3D',
  'overview+exterior': 'Maison fermée',
  plan: 'Plan',
};

// Every ladder step on a 2K (125 % cap) or 4K (150 %) screen.
const SCALES = [...RENDER_SCALES, ...upscales(1.25), ...upscales(1.5)];
const validScale = (value: unknown): value is number =>
  typeof value === 'number' && SCALES.some((scale) => Math.abs(scale - value) < 1e-6);
const validTier = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= EFFECT_TIERS;

function readObject(raw: string | null): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(raw ?? 'null');
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

/** Tolerant read: anything unreadable means automatic, nothing detected yet. */
export function parseQuality(raw: string | null): QualitySettings {
  const record = readObject(raw);
  if (!record || !QUALITIES.includes(record.quality as Quality))
    return { quality: 'auto', detected: {} };
  const detected: Record<string, QualityStart> = {};
  if (record.detected && typeof record.detected === 'object')
    for (const [view, value] of Object.entries(record.detected as Record<string, unknown>)) {
      const start = value as Partial<QualityStart> | null;
      if (view in VIEW_LABELS && validScale(start?.scale) && validTier(start?.tier))
        detected[view] = { scale: start.scale, tier: start.tier };
    }
  const settings: QualitySettings = { quality: record.quality as Quality, detected };
  if (typeof record.device === 'string') settings.device = record.device;
  return settings;
}

/** Automatic starts measured on another GPU (a laptop switching graphics) are dropped. */
export function forDevice(settings: QualitySettings, device: string): QualitySettings {
  const other = settings.quality === 'auto' && settings.device !== undefined;
  return {
    ...settings,
    device,
    detected: other && settings.device !== device ? {} : settings.detected,
  };
}

const LABELS: Record<Quality, string> = {
  auto: 'Automatique',
  high: 'Haute',
  medium: 'Moyenne',
  low: 'Basse',
};

/** The header's select; what the choice does is its tooltip (`qualityNote`). */
export function qualityFieldHtml(): string {
  const options = QUALITIES.map(
    (quality) => `<option value="${quality}">${LABELS[quality]}</option>`,
  );
  return `<div class="group relative"><label data-testid="quality-field" class="flex h-[var(--control-height-sm)] items-center gap-1.5 rounded-[9px] bg-[var(--glass-track)] p-0.5 pl-2.5 text-[12.5px] font-medium text-[var(--muted-foreground)] max-[1050px]:p-0.5 max-[480px]:bg-transparent max-[480px]:p-0"><span class="max-[1050px]:sr-only">Qualité</span><select id="quality" class="select h-[28px] min-h-0 rounded-[7px] border-[rgb(32_49_46/9%)] bg-[rgb(255_255_255/75%)] [:open]:border-[var(--ring)] max-[480px]:max-w-[104px] max-[480px]:h-8 max-[480px]:pl-2 max-[480px]:pr-7 max-[480px]:text-[12px]" data-size="sm">${options.join('')}</select></label><span id="frame-rate" class="pointer-events-none absolute right-0 top-full z-10 mt-1 hidden whitespace-nowrap rounded-md glass px-2 py-1 text-[11px] tabular-nums group-hover:block group-focus-within:block [&.low]:text-[var(--warning)]" hidden></span></div>`;
}

const percent = (scale: number) => `${Math.round(scale * 100)} %`;
const TIER_NOTES = [
  '',
  ' sans ombres des angles',
  ' sans ombres des angles, ombres simplifiées',
  ' sans ombres des angles, ombres simplifiées, sans halo',
];

/** The line under the field: what the choice does, and what automatic found on this machine. */
export function qualityNote(settings: QualitySettings, cap = screenCap()): string {
  const sharper =
    cap > 1 ? `, plus nette jusqu’à ${percent(cap)} sur cet écran tant que l’image suit` : '';
  if (settings.quality === 'high')
    return `Haute : tous les effets, jamais sous 100 %${sharper}. Peut ralentir un petit ordinateur.`;
  if (settings.quality === 'medium')
    return 'Moyenne : tous les effets, image à 67 % : plus fluide, un peu moins nette.';
  if (settings.quality === 'low')
    return 'Basse : image à 67 %, sans ombres des angles, ombres simplifiées et sans halo. Pour un ordinateur très lent.';
  const found = Object.entries(settings.detected)
    .filter(([view]) => VIEW_LABELS[view])
    .map(
      ([view, start]) =>
        `${VIEW_LABELS[view]} ${percent(start.scale)}${TIER_NOTES[start.tier] ?? ''}`,
    );
  return `Automatique : sous 40 images/s, baisse d’abord la résolution, jusqu’à 67 %, puis les ombres des angles, les ombres douces et le halo${sharper}.${found.length ? ` Sur cet ordinateur : ${found.join(', ')}.` : ''}`;
}
