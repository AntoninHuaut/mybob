import type { SurfaceMapData } from './surfaceMaps';

/** A map a worker is still generating: only its size is known. */
export interface LateMap {
  size: number;
  pending: Promise<SurfaceMapData>;
}
export type MapSource = SurfaceMapData | LateMap;

/** Procedural maps computed once per session, here or in a worker. */
export class MapSet<T extends { [K in keyof T]: SurfaceMapData }> {
  private maps?: T;
  private pending?: Promise<T>;

  constructor(
    private readonly generate: () => T,
    private readonly sizes: Record<keyof T, number>,
  ) {}

  /** The pixels now, generated here if need be. */
  get(): T {
    return (this.maps ??= this.generate());
  }

  /** Adopts maps generated elsewhere; without an answer they are generated here. */
  expect(answer: Promise<T | undefined>): Promise<T> {
    const pending = answer.then((maps) => {
      this.maps ??= maps ?? this.generate();
      this.pending = undefined;
      return this.maps;
    });
    return (this.pending = pending);
  }

  /** What a texture needs: the pixels, or their size and the promise of them. */
  source(name: keyof T): MapSource {
    if (this.maps || !this.pending) return this.get()[name];
    return { size: this.sizes[name], pending: this.pending.then((maps) => maps[name]) };
  }
}
