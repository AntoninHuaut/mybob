import { createFurniture, footprintParts, type FurnitureItem } from './model';
import { furnitureMapData } from '../scene/surfaceMaps';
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

const patterns = new Map<string, Float32Array>();

function samplePattern(surface: 'wood' | 'stone') {
  const cached = patterns.get(surface);
  if (cached) return cached;
  const map = furnitureMapData()[surface === 'wood' ? 'woodAlbedo' : 'stoneAlbedo'];
  const pattern = new Float32Array(48 * 32);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 48; x++) {
      const index = Math.floor((y * map.size) / 64) * map.size + Math.floor((x * map.size) / 64);
      pattern[y * 48 + x] = (map.data[index * 4] / 255) * Math.pow(map.gain ?? 1, 1 / 2.2);
    }
  }
  patterns.set(surface, pattern);
  return pattern;
}

export function updateSamples(form: HTMLFormElement) {
  if (typeof CanvasRenderingContext2D === 'undefined') return;
  for (const canvas of form.querySelectorAll<HTMLCanvasElement>('canvas[data-sample]')) {
    if (canvas.closest('[hidden]')) continue;
    const name = canvas.dataset.sample!;
    const surface = (form.elements.namedItem(name) as HTMLSelectElement).value;
    const tint = (
      form.elements.namedItem(name === 'surface' ? 'color' : 'worktopColor') as HTMLInputElement
    ).value;
    if (canvas.dataset.preview === surface + tint) continue;
    const context = canvas.getContext('2d');
    if (!context) continue;
    canvas.dataset.preview = surface + tint;
    const pattern = surface === 'wood' || surface === 'stone' ? samplePattern(surface) : undefined;
    const rgb = [1, 3, 5].map((i) => parseInt(tint.slice(i, i + 2), 16));
    const pixels = context.createImageData(48, 32);
    for (let i = 0; i < 48 * 32; i++) {
      const y = Math.floor(i / 48);
      const light = (pattern?.[i] ?? 1) * (1 - y / 180);
      const x = i % 48;
      const highlight =
        surface === 'gloss'
          ? Math.max(0, 1 - Math.abs(y - 9) / 4) * 0.65
          : surface === 'mirror'
            ? 0.55 + 0.35 * Number((x + y) % 40 < 12)
            : 0;
      for (let c = 0; c < 3; c++)
        pixels.data[i * 4 + c] = rgb[c] * light * (1 - highlight) + 255 * highlight;
      pixels.data[i * 4 + 3] = 255;
    }
    context.putImageData(pixels, 0, 0);
  }
}
