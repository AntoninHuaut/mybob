import { FURNITURE_SURFACES, type FurnitureSurface } from './model';

const LABELS: Record<FurnitureSurface, string> = {
  wood: 'Bois',
  stone: 'Pierre ou ardoise',
  gloss: 'Brillant ou laqué',
  mirror: 'Miroir',
};

/** A select of the furniture materials; the empty value is plain matte. */
export function surfaceField(name: string, label: string, value?: FurnitureSurface): string {
  const options = [
    `<option value=""${value ? '' : ' selected'}>Uni mat</option>`,
    ...FURNITURE_SURFACES.map(
      (surface) =>
        `<option value="${surface}"${surface === value ? ' selected' : ''}>${LABELS[surface]}</option>`,
    ),
  ];
  return `<label class="furniture-field">${label}<span class="col-span-full flex min-w-0 items-center gap-2"><select name="${name}" class="select min-w-0 flex-1">${options.join('')}</select><canvas data-sample="${name}" aria-hidden="true" width="48" height="32" class="pointer-events-none shrink-0 rounded-md border border-[var(--line)]"></canvas></span>${name === 'surface' ? '<small class="col-span-full text-[var(--muted-foreground)]">Aperçu indicatif</small>' : ''}</label>`;
}

/** The form value as a surface, or undefined for plain matte and unknown values. */
export function surfaceFromForm(value: FormDataEntryValue | null): FurnitureSurface | undefined {
  return FURNITURE_SURFACES.find((surface) => surface === value);
}
