/** Frame of one row of the settings: an appliance, a front module, a dressing's frame. */
export const CARD =
  'kitchen-slot-card mt-2.5 rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface-subtle)] p-2.5';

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
