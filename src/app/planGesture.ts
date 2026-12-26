import { syncPlanEditing } from './planEditing';
import { app } from './state';

/** Pointer travel, in CSS pixels, beyond which a press is a pan, not a click. */
const CLICK_PIXELS = 10;

/** The one drag under way, whichever tool it belongs to. */
let current: { drop(): void } | undefined;

/** Another tool takes over: the drag under way is given up. */
export const dropGesture = () => current?.drop();

/**
 * One left press of a Plan tool, up to its release: a click, a pan, or the drag of what it
 * holds. The camera rests during a drag; one the browser cancels ends there, and its release
 * finds nothing to do. Other fingers and buttons leave it alone.
 */
export class PlanGesture<T extends object> {
  /** What is being dragged, for the tool to keep up to date. */
  held: T | undefined;
  private from: { x: number; y: number; pointerId: number } | undefined;
  private freeCamera: (() => void) | undefined;

  /** `undo` takes back what the drag had already changed. */
  constructor(private undo?: (held: T) => void) {}

  /** True when the press holds what `pick` found: the camera must not have it. */
  press(event: PointerEvent, pick: () => T | undefined): boolean {
    if (this.held && !this.owns(event)) return true;
    this.drop();
    if (event.button !== 0) return false;
    this.from = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
    // Babylon reports a cancelled pointer as a plain `pointerup`: only the browser tells.
    window.addEventListener('pointercancel', this.cancel, true);
    this.held = pick();
    if (!this.held) return false;
    this.freeCamera = app.viewer.beginGesture();
    current = this;
    return true;
  }

  /** What the press held, moved or not, and whether it was a click. */
  release(event: PointerEvent): { dragged?: T; clicked: boolean } {
    const { from } = this;
    if (!from || event.button !== 0 || !this.owns(event)) return { clicked: false };
    const dragged = this.end();
    const clicked = Math.hypot(event.clientX - from.x, event.clientY - from.y) <= CLICK_PIXELS;
    return { dragged, clicked };
  }

  /** Gives the drag up, when the tool is put down. */
  drop() {
    const held = this.end();
    if (held) this.undo?.(held);
    return !!held;
  }

  private owns = ({ pointerId }: PointerEvent) => this.from?.pointerId === pointerId;

  private end(): T | undefined {
    const { held } = this;
    this.freeCamera?.();
    window.removeEventListener('pointercancel', this.cancel, true);
    this.held = this.from = this.freeCamera = undefined;
    if (current === this) current = undefined;
    return held;
  }

  private cancel = (event: PointerEvent) => {
    if (this.owns(event) && this.drop()) syncPlanEditing();
  };
}
