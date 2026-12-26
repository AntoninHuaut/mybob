/**
 * Which lights of the house are lit: all of them or none, except those a switch has set apart
 * since. A light it never heard of follows the others.
 */
export class LightSwitches {
  private allOn = true;
  private readonly apart = new Set<string>();

  isLit(id: string): boolean {
    return this.allOn !== this.apart.has(id);
  }

  /** What a switch does to one of its lights. */
  set(id: string, on: boolean) {
    if (on === this.allOn) this.apart.delete(id);
    else this.apart.add(id);
  }

  /** Sets every light; each switch is then free to change its own. */
  setAll(on: boolean) {
    this.allOn = on;
    this.apart.clear();
  }
}
