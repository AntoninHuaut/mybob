import { setHidden } from './domWrites';
import { FRAME_RATE_FLOOR, frameRateIsLow, frameRateText } from '../model/frameRate';

export { FRAME_RATE_FLOOR, frameRateIsLow, frameRateText };

export const SHOW_FPS_STORAGE = 'maison-atelier:show-fps:v1';

export function parseShowFps(raw: string | null): boolean {
  return raw === '1' || raw === 'true';
}

export function serializeShowFps(enabled: boolean): string {
  return enabled ? '1' : '0';
}

/** A diagnostic, not an animation: four DOM writes a second is already generous. */
export const FRAME_RATE_REFRESH_MS = 250;

/**
 * Writes the frame rate into one small element, at most four times a second.
 * Reading the engine every frame and writing the DOM every frame would make the
 * counter part of the problem it is meant to measure.
 */
export class FrameRateMeter {
  private nextAt = 0;
  private shown = '';
  private visible = false;

  constructor(private readonly element: HTMLElement) {}

  update(now: number, fps: number): void {
    if (now < this.nextAt) return;
    this.nextAt = now + FRAME_RATE_REFRESH_MS;
    const text = frameRateText(fps);
    if (text !== this.shown) {
      this.shown = text;
      this.element.textContent = text;
    }
    this.element.classList.toggle('low', frameRateIsLow(fps));
    if (!this.visible) {
      this.visible = true;
      setHidden(this.element, false);
    }
  }
}
