import { createFurniture, footprintParts, type FurnitureItem } from './model';
import { measurementsFromForm } from './measurements';

export function updateFootprint(
  form: HTMLFormElement,
  kind: FurnitureItem['kind'],
  locked?: FurnitureItem,
) {
  const host = form.querySelector<HTMLElement>('[data-footprint]');
  if (!host) return;
  host.hidden = !['sofa', 'table', 'ottoman'].includes(kind);
  if (host.hidden) return;
  let item: FurnitureItem;
  try {
    item = locked?.locked
      ? { ...locked, position: [0, 0], rotation: 0 }
      : createFurniture({
          kind,
          id: 'preview',
          ...measurementsFromForm(new FormData(form), kind),
        });
  } catch {
    // Incomplete dimensions keep the last valid outline while the visitor types.
    return;
  }
  const scale = Math.min(106 / item.width, 62 / item.depth);
  const shapes = footprintParts(item)
    .map((part) => {
      const points = part.map(([x, z]) => [56 + x * scale, 34 + z * scale].join(',')).join(' ');
      return `<polygon points="${points}"/>`;
    })
    .join('');
  host.innerHTML = `<svg width="112" height="76" viewBox="0 0 112 76" role="img" aria-label="Vue de dessus, avant vers le bas" fill="currentColor">${shapes}<path d="M51 69h10l-5 5z"/></svg>`;
}
