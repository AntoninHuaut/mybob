import { syncPlanEditing } from './planEditing';
import { app } from './state';

/** Pointer travel, in CSS pixels, beyond which a press is a pan, not a click. */
const CLICK_PIXELS = 10;

/**
 * One left press of a Plan tool, up to its release: a click, a pan, or the drag of what it
 * holds. The camera rests during a drag; one the browser cancels ends there, and its release
 * finds nothing to do.
 */
export class PlanGesture<T extends object> {
  /** What is being dragged, for the tool to keep up to date. */
  held: T | undefined;
  private from: { x: number; y: number } | undefined;
  private freeCamera: (() => void) | undefined;

  /** `undo` takes back what the drag had already changed. */
  constructor(private undo?: (held: T) => void) {}

  /** True when the press holds what `pick` found: the camera must not have it. */
  press(event: PointerEvent, pick: () => T | undefined): boolean {
    this.end();
    if (event.button !== 0) return false;
    this.from = { x: event.clientX, y: event.clientY };
    // Babylon reports a cancelled pointer as a plain `pointerup`: only the browser tells.
    window.addEventListener('pointercancel', this.cancel, true);
    this.held = pick();
    if (!this.held) return false;
    this.freeCamera = app.viewer.beginGesture();
    return true;
  }

  /** What the press held, moved or not, and whether it was a click. */
  release(event: PointerEvent): { dragged?: T; clicked: boolean } {
    const { from } = this;
    const dragged = this.end();
    const clicked =
      event.button === 0 &&
      !!from &&
      Math.hypot(event.clientX - from.x, event.clientY - from.y) <= CLICK_PIXELS;
    return { dragged, clicked };
  }

  /** Lets go without a release, when the tool is put down; returns what was held. */
  end(): T | undefined {
    const { held } = this;
    this.freeCamera?.();
    window.removeEventListener('pointercancel', this.cancel, true);
    this.held = this.from = this.freeCamera = undefined;
    return held;
  }

  private cancel = () => {
    const held = this.end();
    if (!held) return;
    this.undo?.(held);
    syncPlanEditing();
  };
}
