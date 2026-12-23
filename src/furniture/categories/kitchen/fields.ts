import { control } from '../categoryForm';

/** First stretch of `width` left free by `taken`, run after run, above an island's units. */
export function freeSpan(
  form: HTMLFormElement,
  taken: readonly { run: number; offset: number; width: number }[],
  width: number,
): { run: number; offset: number; width: number } {
  const lengths: number[] = [];
  for (let i = 0; ; i++) {
    const input = control(form, `dressingRunLength${i}`);
    if (!input) break;
    lengths.push(Math.max(0.6, Number(input.value) / 100 || 0.6));
  }
  const overhang = (name: string) => {
    const field = control(form, name);
    return field && !field.disabled ? Number(field.value) / 100 || 0 : 0;
  };
  const [start, end] = [overhang('kitchenOverhangStart'), overhang('kitchenOverhangEnd')];
  for (let run = 0; run < Math.max(1, lengths.length); run++) {
    const onRun = taken.filter((s) => s.run === run).sort((a, b) => a.offset - b.offset);
    let cursor = start;
    for (const s of onRun) {
      if (s.offset - cursor >= width - 1e-4) return { run, offset: cursor, width };
      cursor = Math.max(cursor, s.offset + s.width);
    }
    if (cursor + width <= (lengths[run] ?? 3.2) - end + 1e-4) return { run, offset: cursor, width };
  }
  return { run: 0, offset: start, width };
}
