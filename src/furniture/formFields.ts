import { escapeHtml as esc } from '../ui/format';
import { cm } from './categories/categoryForm';
import { depthField } from './categories/forms';
import {
  createFurnitureSection,
  minFurnitureDimension,
  type FurnitureItem,
  type FurnitureSection,
} from './model';

export const checked = (value: boolean) => (value ? ' checked' : '');
export const disabled = (value: boolean) => (value ? ' disabled' : '');

export const NEW_SECTION_VALUE = '__new__';

export function sectionField(sections: FurnitureSection[], selectedSectionId?: string) {
  const options = sections
    .map(
      (section) =>
        `<option value="${esc(section.id)}"${section.id === selectedSectionId ? ' selected' : ''}>${esc(section.name)}</option>`,
    )
    .join('');
  return `<div class="furniture-section-picker"><label class="furniture-field">Section<select name="sectionId" class="select"><option value=""${!selectedSectionId ? ' selected' : ''}>Aucune section</option>${options}<option value="${NEW_SECTION_VALUE}">+ Nouvelle section…</option></select></label><label class="furniture-field" data-new-section-field hidden>Nom de la nouvelle section<input name="newSectionName" class="input" maxlength="60" placeholder="Ex. Salon, Coin nuit…" disabled></label></div>`;
}

export function syncNewSectionField(form: HTMLFormElement) {
  const select = form.elements.namedItem('sectionId') as HTMLSelectElement | null;
  const row = form.querySelector<HTMLElement>('[data-new-section-field]');
  const input = form.elements.namedItem('newSectionName') as HTMLInputElement | null;
  if (!select || !row || !input) return;
  const creating = select.value === NEW_SECTION_VALUE;
  row.hidden = !creating;
  input.disabled = !creating;
  input.required = creating;
  if (creating) input.focus();
  else input.value = '';
}

/** The section a form asks for, and the new one to create with it. */
export function sectionFromForm(
  data: FormData,
  sections: FurnitureSection[],
): { sectionId?: string; created?: FurnitureSection } {
  const chosen = String(data.get('sectionId') ?? '');
  if (chosen === NEW_SECTION_VALUE) {
    const created = createFurnitureSection(String(data.get('newSectionName') ?? ''), sections);
    return { sectionId: created.id, created };
  }
  return sections.some((section) => section.id === chosen) ? { sectionId: chosen } : {};
}

/** Exact dimensions; a category's own size fields may fold them away. */
export function dimensionsFields(item: FurnitureItem) {
  const minCm = minFurnitureDimension(item.kind) * 100;
  const depth = depthField(item.kind);
  return `<div data-footprint class="mx-auto w-fit text-[var(--green)]" hidden></div><details class="furniture-dimensions mt-2.5" data-dimensions open><summary class="min-h-9 cursor-pointer px-0 py-2 text-[13px]" hidden>Dimensions exactes (facultatif)</summary><div class="furniture-field-grid"><label class="furniture-field">Largeur <span>cm</span><input name="width" class="input" type="number" min="${minCm}" max="2000" step="0.1" value="${cm(item.width)}" required${disabled(item.locked)}></label><label class="furniture-field"><span data-depth-label>${depth.label}</span><span>cm</span><input name="depth" class="input" type="number" min="${minCm}" max="2000" step="0.1" value="${cm(depth.value?.(item) ?? item.depth)}" required${disabled(item.locked)}></label><label class="furniture-field">Hauteur <span>cm</span><input name="height" class="input" type="number" min="${minCm}" max="1000" step="0.1" value="${cm(item.height)}" required${disabled(item.locked)}></label></div></details>`;
}
