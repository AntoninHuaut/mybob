import type { DressingRun, KitchenSlot } from '../../model';
import { dressingStrips } from './model';

const SLOT_LABELS: Record<KitchenSlot['kind'], [string, string]> = {
  sink: ['Évier', '#c5dff0'],
  hob: ['Plaque', '#f1d4c2'],
  oven: ['Four', '#e7cfbe'],
  fridge: ['Frigo', '#d3e5db'],
};

/** Draws the run chain from above, one rectangle per run, with numbers and optional kitchen slots. */
export function dressingDiagram(
  runDepth: number,
  runs: DressingRun[],
  options?: { kind?: 'dressing' | 'kitchen'; slots?: KitchenSlot[] },
) {
  const strips = dressingStrips(runDepth, runs);
  const points = strips.flat();
  const minX = Math.min(...points.map((point) => point[0]));
  const maxX = Math.max(...points.map((point) => point[0]));
  const minZ = Math.min(...points.map((point) => point[1]));
  const maxZ = Math.max(...points.map((point) => point[1]));
  const width = Math.max(maxX - minX, 0.01);
  const depth = Math.max(maxZ - minZ, 0.01);
  const scale = Math.min(300 / width, 150 / depth);
  const ox = 40,
    oy = 30;
  const toSvg = (px: number, pz: number): [number, number] => [
    ox + (px - minX) * scale,
    oy + (pz - minZ) * scale,
  ];
  const rects = strips.map((strip, index) => {
    const xs = strip.map((point) => point[0]);
    const zs = strip.map((point) => point[1]);
    const x = ox + (Math.min(...xs) - minX) * scale;
    const y = oy + (Math.min(...zs) - minZ) * scale;
    const w = (Math.max(...xs) - Math.min(...xs)) * scale;
    const h = (Math.max(...zs) - Math.min(...zs)) * scale;
    const cx = x + w / 2;
    const cy = y + h / 2;
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="#dfe9d8" stroke="#3d6c50" stroke-width="1.5"/><text x="${cx.toFixed(1)}" y="${(cy + 4).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="600" fill="#2c4e3a" font-family="system-ui,sans-serif">${index + 1}</text>`;
  });
  // Mark start of run 1 (0 cm) so equipment offsets have a visible origin.
  const [sx, sy] = toSvg(strips[0][0][0], strips[0][0][1]);
  const origin = `<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="3.5" fill="#295b48"/><text x="${(sx + 6).toFixed(1)}" y="${(sy - 5).toFixed(1)}" font-size="10" fill="#295b48" font-family="system-ui,sans-serif">0 cm</text>`;
  const slotShapes = (options?.slots ?? [])
    .map((slot) => {
      const strip = strips[slot.run];
      const run = runs[slot.run];
      if (!strip || !run || run.length <= 0) return '';
      // Along-run direction follows strip[0] → strip[1].
      const dx = strip[1][0] - strip[0][0];
      const dz = strip[1][1] - strip[0][1];
      const len = Math.hypot(dx, dz);
      if (len < 1e-6) return '';
      const t0 = Math.max(0, Math.min(1, slot.offset / len));
      const t1 = Math.max(t0, Math.min(1, (slot.offset + slot.width) / len));
      const nx = strip[3][0] - strip[0][0];
      const nz = strip[3][1] - strip[0][1];
      const poly = [
        [strip[0][0] + dx * t0, strip[0][1] + dz * t0],
        [strip[0][0] + dx * t1, strip[0][1] + dz * t1],
        [strip[0][0] + dx * t1 + nx, strip[0][1] + dz * t1 + nz],
        [strip[0][0] + dx * t0 + nx, strip[0][1] + dz * t0 + nz],
      ].map(([px, pz]) => toSvg(px, pz));
      const cx = poly.reduce((sum, p) => sum + p[0], 0) / 4;
      const cy = poly.reduce((sum, p) => sum + p[1], 0) / 4;
      const [name, fill] = SLOT_LABELS[slot.kind];
      return `<polygon points="${poly.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')}" fill="${fill}" stroke="#3d6c50" stroke-width="1"/><text x="${cx.toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" text-anchor="middle" font-size="9.5" fill="#233d30" font-family="system-ui,sans-serif">${name}</text>`;
    })
    .join('');
  const label = `${Math.round(width * 100)} × ${Math.round(depth * 100)} cm hors tout`;
  const subject = options?.kind === 'kitchen' ? 'de la cuisine' : 'du dressing';
  return `<svg viewBox="0 0 380 235" role="img" aria-label="Vue de dessus ${subject} : ${runs.length} tronçon${runs.length > 1 ? 's' : ''}, ${label}">${rects.join('')}${slotShapes}${origin}<text x="${ox}" y="${(oy + depth * scale + 24).toFixed(1)}" font-size="12" fill="#314c3c" font-family="system-ui,sans-serif">${label}</text></svg>`;
}
