import { number } from '../../../ui/format';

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
  const fr = (value: number) => number(value, 0, 1);
  const ax = left ? x : x + w - a;
  return `<svg viewBox="0 0 380 235" role="img" aria-label="Vue de dessus : largeur ${fr(width)} cm, ${labels.body} ${fr(body)} cm, ${labels.total} ${fr(total)} cm, ${labels.arm} ${fr(arm)} cm"><path d="${path}" fill="#dfe9d8" stroke="#3d6c50" stroke-width="2"/><g fill="none" stroke="#82917d" stroke-width="1"><path d="M${x},${y - 8}v-7h${w}v7M${x - 9},${y}h-7v${b}h7M${x + w + 9},${y}h7v${d}h-7M${ax},${y + d + 9}v7h${a}v-7"/></g><g font-size="12" fill="#314c3c" font-family="system-ui,sans-serif"><text x="${x + w / 2}" y="14" text-anchor="middle">${fr(width)} cm de large</text><text x="8" y="${y + b / 2 + 4}">${fr(body)} cm</text><text x="${x + w + 22}" y="${y + d / 2 + 4}">${fr(total)} cm</text><text x="${ax + a / 2}" y="${y + d + 33}" text-anchor="middle">${fr(arm)} cm</text></g></svg>`;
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
