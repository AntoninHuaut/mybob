import { control } from '../categoryForm';

export const numberField = (
  name: string,
  label: string,
  value: number,
  min = 0,
  max = 2000,
  unit = 'cm',
) =>
  `<label class="furniture-field">${label}${unit ? ` <span>${unit}</span>` : ''}<input type="number" class="input" name="${name}" value="${value}" min="${min}" max="${max}" step="0.1" required></label>`;

/** Field names follow the order of the rows, once some are gone. */
export function renumberRows(container: Element) {
  Array.from(container.children).forEach((row, i) =>
    row.querySelectorAll('input, select').forEach((input) => {
      const element = input as HTMLInputElement;
      element.name = element.name.replace(/\d+$/, String(i));
    }),
  );
}

/** Rows standing on a removed run go; those on the next runs follow theirs. */
export function removeRunRows(container: Element, runField: string, removed: number) {
  for (const row of Array.from(container.children)) {
    const field = row.querySelector<HTMLInputElement>(`input[name^="${runField}"]`)!;
    const run = Number(field.value) - 1;
    if (run === removed) row.remove();
    else if (run > removed) field.value = String(run);
  }
  renumberRows(container);
}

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
