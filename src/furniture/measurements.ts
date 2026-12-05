import { kitchenSlotsFromForm } from './kitchenForm';
import { surfaceFromForm } from './surfaceField';
import {
  dressingBounds,
  dressingStrips,
  SHOWER_PANEL_SIDES,
  showerPanelField,
  showerPanelFromField,
  showerPanelLengthField,
  type ShowerPanelSide,
  type ShowerPanelSpan,
  type DressingRun,
  type FurnitureItem,
  type KitchenSlot,
} from './model';

/** Reads the run rows of a dressing form, whatever the field source. */
export function readDressingRuns(read: (name: string) => string | null): DressingRun[] {
  const runs: DressingRun[] = [];
  for (let index = 0; read(`dressingRunLength${index}`) !== null; index++) {
    const length = Number(read(`dressingRunLength${index}`)) / 100;
    const turn = read(`dressingRunTurn${index}`) ?? 'end';
    runs.push({
      length: Number.isFinite(length) && length > 0 ? length : 0.6,
      ...(turn === 'left' || turn === 'right' ? { turn } : {}),
    });
  }
  return runs.length ? runs : [{ length: 1.8 }];
}

/** UI measurements use centimetres; the model stores metres and overall depth. */
export function measurementsFromForm(
  data: FormData,
  kind: FurnitureItem['kind'],
): Pick<
  FurnitureItem,
  | 'width'
  | 'depth'
  | 'height'
  | 'elevation'
  | 'sofa'
  | 'dressing'
  | 'kitchen'
  | 'showerTray'
  | 'showerPanels'
  | 'showerPanelSpans'
  | 'tvDiagonalInches'
> {
  const height = Number(data.get('height')) / 100;
  const elevation = Number(data.get('elevation') ?? 0) / 100;
  if (kind === 'dressing' || kind === 'kitchen') {
    // Overall width and depth are derived from the runs, never typed directly.
    const runDepth = Number(data.get('dressingRunDepth')) / 100;
    const runs = readDressingRuns((name) => (data.has(name) ? String(data.get(name)) : null));
    const bounds = dressingBounds(Number.isFinite(runDepth) && runDepth > 0 ? runDepth : 0.6, runs);
    return {
      width: bounds.width,
      depth: bounds.depth,
      height,
      elevation,
      dressing: kind === 'dressing' ? { runDepth, runs } : undefined,
      kitchen:
        kind === 'kitchen'
          ? {
              runDepth,
              runs,
              worktopHeight: Number(data.get('worktopHeight')) / 100,
              worktopColor: String(data.get('worktopColor')),
              ...(surfaceFromForm(data.get('worktopSurface'))
                ? { worktopSurface: surfaceFromForm(data.get('worktopSurface')) }
                : {}),
              slots: kitchenSlotsFromForm(data),
              ...(data.has('kitchenWallUnits')
                ? {
                    wallUnits: {
                      bottom: Number(data.get('kitchenWallBottom')) / 100,
                      height: Number(data.get('kitchenWallHeight')) / 100,
                      depth: Number(data.get('kitchenWallDepth')) / 100,
                    },
                  }
                : {}),
            }
          : undefined,
      sofa: undefined,
      showerTray: undefined,
      showerPanels: undefined,
      showerPanelSpans: undefined,
      tvDiagonalInches: undefined,
    };
  }
  const width = Number(data.get('width')) / 100;
  const bodyDepth = Number(data.get('depth')) / 100;
  const shape = data.get('sofaShape');
  const shaped = kind === 'sofa' && (shape === 'corner' || shape === 'chaise');
  return {
    width,
    tvDiagonalInches:
      kind === 'tv' && Number(data.get('tvDiagonal')) > 0
        ? Number(data.get('tvDiagonal'))
        : undefined,
    depth: shaped ? Number(data.get('returnDepth')) / 100 : bodyDepth,
    height,
    elevation,
    sofa: shaped
      ? {
          shape,
          side: data.get('sofaSide') === 'right' ? ('right' as const) : ('left' as const),
          seatDepth: bodyDepth,
          returnWidth: Number(data.get('returnWidth')) / 100,
        }
      : undefined,
    dressing: undefined,
    kitchen: undefined,
    showerTray: kind === 'shower' ? Number(data.get('showerTray') ?? 0) / 100 : undefined,
    showerPanels:
      kind === 'shower'
        ? SHOWER_PANEL_SIDES.filter((side) => data.has(showerPanelField(side)))
        : undefined,
    showerPanelSpans: kind === 'shower' ? showerSpansFromForm(data) : undefined,
  };
}

/** A ticked side with a length in centimetres is a short panel; a blank length is the whole side. */
function showerSpansFromForm(
  data: FormData,
): Partial<Record<ShowerPanelSide, ShowerPanelSpan>> | undefined {
  const spans: Partial<Record<ShowerPanelSide, ShowerPanelSpan>> = {};
  for (const side of SHOWER_PANEL_SIDES) {
    if (!data.has(showerPanelField(side))) continue;
    const raw = String(data.get(showerPanelLengthField(side)) ?? '').trim();
    if (!raw) continue;
    const span: ShowerPanelSpan = { length: Number(raw) / 100 };
    if ((side === 'front' || side === 'back') && data.get(showerPanelFromField(side)) === 'right')
      span.from = 'right';
    spans[side] = span;
  }
  return Object.keys(spans).length ? spans : undefined;
}

interface CornerDiagramLabels {
  /** Name of the select holding the return side. */
  sideKey: string;
  /** Names of the two return measurements. */
  depthKey: string;
  widthKey: string;
  body: string;
  total: string;
  arm: string;
}

/** A local, live diagram. No product images or external requests are used. */
export function cornerDiagram(data: FormData, labels: CornerDiagramLabels) {
  const n = (key: string, fallback: number) => {
    const value = Number(data.get(key));
    return Number.isFinite(value) && value > 0 ? Math.min(value, 2000) : fallback;
  };
  const width = n('width', 210),
    body = n('depth', 90),
    total = Math.max(body, n(labels.depthKey, 180));
  const arm = Math.min(width, n(labels.widthKey, 90));
  const scale = Math.min(220 / width, 145 / total);
  const x = 70,
    y = 36,
    w = width * scale,
    b = body * scale,
    d = total * scale,
    a = arm * scale;
  const left = data.get(labels.sideKey) !== 'right';
  const path = left
    ? `M${x},${y}h${w}v${b}h${a - w}v${d - b}h${-a}Z`
    : `M${x},${y}h${w}v${d}h${-a}v${b - d}h${a - w}Z`;
  const ax = left ? x : x + w - a;
  return `<svg viewBox="0 0 380 235" role="img" aria-label="Vue de dessus : largeur ${width} cm, ${labels.body} ${body} cm, ${labels.total} ${total} cm, ${labels.arm} ${arm} cm"><path d="${path}" fill="#dfe9d8" stroke="#3d6c50" stroke-width="2"/><g fill="none" stroke="#82917d" stroke-width="1"><path d="M${x},${y - 8}v-7h${w}v7M${x - 9},${y}h-7v${b}h7M${x + w + 9},${y}h7v${d}h-7M${ax},${y + d + 9}v7h${a}v-7"/></g><g font-size="12" fill="#314c3c" font-family="system-ui,sans-serif"><text x="${x + w / 2}" y="14" text-anchor="middle">${width} cm de large</text><text x="8" y="${y + b / 2 + 4}">${body} cm</text><text x="${x + w + 22}" y="${y + d / 2 + 4}">${total} cm</text><text x="${ax + a / 2}" y="${y + d + 33}" text-anchor="middle">${arm} cm</text></g></svg>`;
}

export const sofaDiagram = (data: FormData) =>
  cornerDiagram(data, {
    sideKey: 'sofaSide',
    depthKey: 'returnDepth',
    widthKey: 'returnWidth',
    body: 'profondeur du corps',
    total: 'profondeur totale',
    arm: 'largeur du retour',
  });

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
    } else {
      const ly = side === 'back' ? y : y + d;
      const len = span ? Math.min(w, span.length * 100 * scale) : w;
      const x0 = span?.from === 'right' ? x + w - len : x;
      lines.push(
        `<line x1="${x0.toFixed(1)}" y1="${ly.toFixed(1)}" x2="${(x0 + len).toFixed(1)}" y2="${ly.toFixed(1)}" stroke="#2b7a9b" stroke-width="5" stroke-linecap="round"/>`,
      );
    }
  }
  return `<svg viewBox="0 0 380 215" role="img" aria-label="Vue de dessus de la douche : ${Math.round(width)} × ${Math.round(depth)} cm, ${panels.length} paroi${panels.length > 1 ? 's' : ''}"><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${d.toFixed(1)}" fill="#edf4f2" stroke="#9eb2a8" stroke-width="1.5" stroke-dasharray="4 3"/>${lines.join('')}<circle cx="${(x + w / 2).toFixed(1)}" cy="${(y + 12).toFixed(1)}" r="5" fill="#3d6c50"/><text x="${(x + w / 2).toFixed(1)}" y="24" text-anchor="middle" font-size="11" fill="#314c3c" font-family="system-ui,sans-serif">Fond (pommeau) · ${Math.round(width)} cm</text><text x="${(x + w / 2).toFixed(1)}" y="${(y + d + 22).toFixed(1)}" text-anchor="middle" font-size="11" fill="#314c3c" font-family="system-ui,sans-serif">Avant · ${Math.round(depth)} cm de profondeur</text></svg>`;
}
