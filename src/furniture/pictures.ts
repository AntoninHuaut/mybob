import type { FurnitureItem } from './model';
import type { Picture } from './thumbnail';

export type DrawPicture = (item: FurnitureItem, width: number, height: number) => Picture;

/** In canvas pixels: twice the size on screen, for sharp edges. */
const [WIDTH, HEIGHT] = [176, 128];
const KEPT = 200;

/** What a picture depends on: a piece moved, renamed or turned keeps its own. */
export const look = ({ kind, width, depth, height, color, surface, ...item }: FurnitureItem) =>
  JSON.stringify([
    kind,
    width,
    depth,
    height,
    color,
    surface,
    'params' in item ? item.params : undefined,
  ]);

/** Drawn pictures, shared by the list and the catalogue. */
const drawn = new Map<string, Picture>();

/** Pictures of pieces, drawn one per frame once they are on screen, so a list opens at once. */
export class PictureShelf {
  private waiting = new Map<Element, FurnitureItem>();
  private seen = new Set<HTMLCanvasElement>();
  private frame = 0;
  private observer?: IntersectionObserver;

  constructor(private draw?: DrawPicture) {
    // None in the unit tests, and no engine to draw with.
    if (!draw || typeof IntersectionObserver === 'undefined') return;
    this.observer = new IntersectionObserver((entries) => {
      for (const { isIntersecting, target } of entries)
        if (isIntersecting) this.seen.add(target as HTMLCanvasElement);
        else this.seen.delete(target as HTMLCanvasElement);
      this.next();
    });
  }

  show(canvas: HTMLCanvasElement, item: FurnitureItem) {
    if (!this.observer) return;
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const known = drawn.get(look(item));
    if (known) this.put(canvas, known);
    else {
      this.waiting.set(canvas, item);
      this.observer.observe(canvas);
    }
  }

  /** Forgets the canvases shown before. */
  clear() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.observer?.disconnect();
    this.waiting.clear();
    this.seen.clear();
  }

  private next() {
    if (this.frame || !this.seen.size) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const [canvas] = this.seen;
      // Scrolled away since the frame was asked for.
      if (!canvas) return;
      this.seen.delete(canvas);
      this.observer!.unobserve(canvas);
      const item = this.waiting.get(canvas);
      this.waiting.delete(canvas);
      if (item) {
        const key = look(item);
        const picture = drawn.get(key) ?? this.draw!(item, WIDTH, HEIGHT);
        if (drawn.size >= KEPT) drawn.clear();
        drawn.set(key, picture);
        this.put(canvas, picture);
      }
      this.next();
    });
  }

  private put(canvas: HTMLCanvasElement, { data, width, height }: Picture) {
    canvas.getContext('2d')?.putImageData(new ImageData(data, width, height), 0, 0);
  }
}
