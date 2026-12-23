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

interface Fading {
  copy: HTMLCanvasElement;
  timer: ReturnType<typeof setTimeout>;
  onEnd?: () => void;
}

/**
 * Keeps the picture on screen while the scene is rebuilt or crossfading: a copy of the canvas
 * covers it, under the overlays, until the new scene has drawn complete images. `done` drops
 * whatever overlay was held with it, in the same task as the copy, so no image shows neither.
 */
export class HeldFrame {
  private held?: Hold;
  private fading = new Set<Fading>();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly now: () => number = () => performance.now(),
  ) {}

  get active() {
    return !!this.held;
  }

  private copyCanvas() {
    const copy = this.canvas.ownerDocument.createElement('canvas');
    copy.className = 'held-frame';
    copy.setAttribute('aria-hidden', 'true');
    copy.width = this.canvas.width;
    copy.height = this.canvas.height;
    if (this.canvas.width > 0 && this.canvas.height > 0) {
      copy.getContext('2d')?.drawImage(this.canvas, 0, 0);
    }
    this.canvas.after(copy);
    return copy;
  }

  /** A replacement inherits the visible picture, never a partially prepared WebGL frame. */
  hold(done: () => void): (fadeMs?: number, onFaded?: () => void) => void {
    this.clearFading();
    const previous = this.held;
    const copy = previous?.copy ?? this.copyCanvas();
    const hold: Hold = { copy, done, complete: 0, since: this.now() };
    this.held = hold;
    previous?.done();
    return (fadeMs = 0, onFaded?: () => void) => {
      if (this.held === hold) this.release(fadeMs, onFaded);
      else onFaded?.();
    };
  }

  /** A complete frame has both its programs and its textures. */
  drawn(complete: boolean) {
    const held = this.held;
    if (!held) return;
    held.complete = complete ? held.complete + 1 : 0;
    if (held.complete >= COMPLETE_IMAGES || this.now() - held.since > MAX_HOLD_MS) this.release(0);
  }

  clearFading() {
    for (const entry of [...this.fading]) {
      clearTimeout(entry.timer);
      this.fading.delete(entry);
      entry.copy.remove();
    }
  }

  release(fadeMs = 0, onFaded?: () => void) {
    if (fadeMs <= 0) this.clearFading();
    const held = this.held;
    if (!held) {
      onFaded?.();
      return;
    }
    this.held = undefined;
    held.done();
    if (fadeMs <= 0) {
      held.copy.remove();
      onFaded?.();
      return;
    }
    held.copy.style.setProperty('--held-fade-ms', `${fadeMs}ms`);
    void held.copy.offsetWidth;
    held.copy.classList.add('held-frame-fading');
    const entry: Fading = {
      copy: held.copy,
      onEnd: onFaded,
      timer: setTimeout(() => {
        this.fading.delete(entry);
        entry.copy.remove();
        entry.onEnd?.();
      }, fadeMs + 24),
    };
    this.fading.add(entry);
  }
}
