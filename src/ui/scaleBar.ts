export const METRIC_SCALE_STEPS = [0.2, 0.5, 1, 2, 5, 10, 20, 50] as const;

export interface ScaleBarMetrics {
  meters: number;
  pixels: number;
  label: string;
}

export function formatScaleMeters(meters: number): string {
  return meters < 1 ? `${Math.round(meters * 100)} cm` : `${meters} m`;
}

/**
 * Picks a clean metric step near `targetPx` (preferring [minPx, maxPx]) so the Plan scale
 * bar adapts dynamically as the visitor zooms in or out.
 */
export function computeScaleBar(
  pixelsPerMeter: number,
  targetPx = 100,
  minPx = 56,
  maxPx = 150,
): ScaleBarMetrics | undefined {
  if (!Number.isFinite(pixelsPerMeter) || pixelsPerMeter <= 0) return undefined;
  const inRange = METRIC_SCALE_STEPS.filter((step) => {
    const px = step * pixelsPerMeter;
    return px >= minPx && px <= maxPx;
  });
  const pool = inRange.length ? inRange : METRIC_SCALE_STEPS;
  let chosen: number = pool[0];
  let bestDist = Infinity;
  for (const step of pool) {
    const dist = Math.abs(step * pixelsPerMeter - targetPx);
    if (dist < bestDist) {
      bestDist = dist;
      chosen = step;
    }
  }
  const pixels = Math.max(12, Math.round(chosen * pixelsPerMeter));
  return { meters: chosen, pixels, label: formatScaleMeters(chosen) };
}
