import type { ShowerPanelSide, ShowerPanelSpan } from '../../model';

/** Top-down preview of a shower tray, its back wall (shower head) and its glass panels. */
export function showerDiagram(
  widthCm: number,
  depthCm: number,
  panels: ShowerPanelSide[],
  spans: Partial<Record<ShowerPanelSide, ShowerPanelSpan>>,
): string {
  const width = Number.isFinite(widthCm) && widthCm > 0 ? Math.min(widthCm, 2000) : 90;
  const depth = Number.isFinite(depthCm) && depthCm > 0 ? Math.min(depthCm, 2000) : 90;
  const scale = Math.min(200 / width, 130 / depth);
  const w = width * scale;
  const d = depth * scale;
  const x = (380 - w) / 2;
  const y = 42;
  const lines: string[] = [];
  for (const side of panels) {
    const span = spans[side];
    if (side === 'left' || side === 'right') {
      const lx = side === 'left' ? x : x + w;
      const len = span ? Math.min(d, span.length * 100 * scale) : d;
      lines.push(
        `<line x1="${lx.toFixed(1)}" y1="${y.toFixed(1)}" x2="${lx.toFixed(1)}" y2="${(y + len).toFixed(1)}" stroke="#2b7a9b" stroke-width="5" stroke-linecap="round"/>`,
      );
      const flap = span?.swing ? Math.min(span.swing * 100 * scale, d - len) : 0;
      if (flap > 0) lines.push(swingLine(side, lx, y + len, side === 'left' ? flap : -flap, 0));
    } else {
      const ly = side === 'back' ? y : y + d;
      const len = span ? Math.min(w, span.length * 100 * scale) : w;
      const x0 = span?.from === 'right' ? x + w - len : x;
      lines.push(
        `<line x1="${x0.toFixed(1)}" y1="${ly.toFixed(1)}" x2="${(x0 + len).toFixed(1)}" y2="${ly.toFixed(1)}" stroke="#2b7a9b" stroke-width="5" stroke-linecap="round"/>`,
      );
      const flap = span?.swing ? Math.min(span.swing * 100 * scale, w - len) : 0;
      const hinge = span?.from === 'right' ? x0 : x0 + len;
      if (flap > 0) lines.push(swingLine(side, hinge, ly, 0, side === 'back' ? flap : -flap));
    }
  }
  return `<svg viewBox="0 0 380 215" role="img" aria-label="Vue de dessus de la douche : ${Math.round(width)} × ${Math.round(depth)} cm, ${panels.length} paroi${panels.length > 1 ? 's' : ''}"><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${d.toFixed(1)}" fill="#edf4f2" stroke="#9eb2a8" stroke-width="1.5" stroke-dasharray="4 3"/>${lines.join('')}<circle cx="${(x + w / 2).toFixed(1)}" cy="${(y + 12).toFixed(1)}" r="5" fill="#3d6c50"/><text x="${(x + w / 2).toFixed(1)}" y="24" text-anchor="middle" font-size="11" fill="#314c3c" font-family="system-ui,sans-serif">Fond (pommeau) · ${Math.round(width)} cm</text><text x="${(x + w / 2).toFixed(1)}" y="${(y + d + 22).toFixed(1)}" text-anchor="middle" font-size="11" fill="#314c3c" font-family="system-ui,sans-serif">Avant · ${Math.round(depth)} cm de profondeur</text></svg>`;
}

/** A swing flap drawn open, 90° into the shower from its hinge. */
const swingLine = (side: ShowerPanelSide, x: number, y: number, dx: number, dy: number) =>
  `<line data-swing="${side}" x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${(x + dx).toFixed(1)}" y2="${(y + dy).toFixed(1)}" stroke="#2b7a9b" stroke-width="3" stroke-dasharray="5 3" stroke-linecap="round"/>`;
