/** Below this frame rate the counter is marked low, so a slow machine is visible at a glance. */
export const FRAME_RATE_FLOOR = 24;

/** Rounded, never negative: a stalled loop still reads as a cadence. */
export function frameRateText(fps: number): string {
  return `${Math.max(0, Math.round(fps))} fps`;
}

export function frameRateIsLow(fps: number): boolean {
  return fps < FRAME_RATE_FLOOR;
}
