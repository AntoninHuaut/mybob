/** Complete images in a row the rebuilt scene draws before it is shown. */
const COMPLETE_IMAGES = 2;
/** Given up after this long: a shader that never links must not freeze the picture. */
const MAX_HOLD_MS = 20000;

interface Hold {
  copy: HTMLCanvasElement;
  done(): void;
  complete: number;
  since: number;
}

/**
 * Keeps the picture on screen while the scene is rebuilt: a copy of the canvas covers it,
 * under the overlays, until the new scene has drawn complete images. `done` drops whatever
 * overlay was held with it, in the same task as the copy, so no image shows neither.
 */
export class HeldFrame {
  private held?: Hold;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly now: () => number = () => performance.now(),
  ) {}

  get active() {
    return !!this.held;
  }

  /**
   * Call right after drawing: a WebGL canvas can only be copied in the task that drew it.
   * Returns a function that drops this hold at once, and nothing if a later one replaced it.
   */
  hold(done: () => void): () => void {
    this.release();
    const copy = this.canvas.ownerDocument.createElement('canvas');
    copy.className = 'held-frame';
    copy.setAttribute('aria-hidden', 'true');
    copy.width = this.canvas.width;
    copy.height = this.canvas.height;
    copy.getContext('2d')?.drawImage(this.canvas, 0, 0);
    this.canvas.after(copy);
    const hold: Hold = { copy, done, complete: 0, since: this.now() };
    this.held = hold;
    return () => {
      if (this.held === hold) this.release();
    };
  }

  /** After each image the render loop drew; `complete` when no shader was still linking. */
  drawn(complete: boolean) {
    const held = this.held;
    if (!held) return;
    held.complete = complete ? held.complete + 1 : 0;
    if (held.complete >= COMPLETE_IMAGES || this.now() - held.since > MAX_HOLD_MS) this.release();
  }

  release() {
    const held = this.held;
    if (!held) return;
    this.held = undefined;
    held.copy.remove();
    held.done();
  }
}
