import type { HouseViewer } from '../scene/viewer';
import { bounds } from '../model/geometry';
import { labelRoom, layoutLabels, type LabelBox, type LabelRect } from './labelLayout';
import { area } from './format';
import { roomArea, STAIR_UP, UNUSED_SPACE } from './roomPanels';
import { stairMarker } from '../scene/planOpenings';
import { computeScaleBar } from './scaleBar';

export interface SceneImageOptions {
  labels: boolean;
  dimensions: boolean;
  projectName: string;
  levelName: string;
  subprojectName?: string;
  transparent?: boolean;
  header?: boolean;
  levelPhoto?: boolean;
}

export function exportImageSize(width: number, height: number) {
  if (![width, height].every((v) => Number.isFinite(v) && v > 0))
    throw new Error('La vue doit être visible pour exporter une image.');
  const scale = Math.min(1, 2400 / width, 1800 / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    sceneHeight: Math.max(1, Math.round(height * scale)),
    header: 64,
  };
}

export function imageExportFilename(
  options: Pick<SceneImageOptions, 'projectName' | 'levelName' | 'subprojectName'>,
) {
  const name = [options.projectName, options.levelName, options.subprojectName]
    .filter(Boolean)
    .join('-')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${name.slice(0, 140) || 'maison'}.png`;
}

export function fitHeaderText(text: string, width: number, measure: (text: string) => number) {
  if (measure(text) <= width) return text;
  if (measure('…') > width) return '';
  let prefix = '';
  for (const { segment } of new Intl.Segmenter('fr').segment(text)) {
    if (measure(prefix + segment + '…') > width) break;
    prefix += segment;
  }
  return prefix + '…';
}

/** Local PNG of the current camera, with annotations drawn independently of the UI panels. */
export async function exportSceneImage(
  viewer: HouseViewer,
  options: SceneImageOptions,
): Promise<Blob> {
  await viewer.prepareCapture(options.dimensions, !options.transparent);
  const captured = viewer.captureCanvas(
    options.dimensions,
    !options.transparent,
    options.levelPhoto,
  );
  const size = exportImageSize(captured.width, captured.height);
  const header = options.header === false ? 0 : size.header;
  const output = document.createElement('canvas');
  output.width = size.width;
  output.height = size.sceneHeight + header;
  const context = output.getContext('2d');
  if (!context) throw new Error('Export image indisponible dans ce navigateur.');
  if (!options.transparent) {
    context.fillStyle = viewer.mode === 'plan' && !viewer.planColors ? '#f4f4f0' : '#edf0e9';
    context.fillRect(0, 0, output.width, output.height);
  }
  context.drawImage(captured, 0, header, size.width, size.sceneHeight);
  if (header > 0) {
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, size.width, header);
  }
  const sx = size.width / viewer.canvas.clientWidth,
    sy = size.sceneHeight / viewer.canvas.clientHeight;
  const project = (point: [number, number], height?: number) => {
    const p = viewer.project(point, height);
    return { ...p, x: p.x * sx, y: p.y * sy };
  };
  let textRight = size.width - 18;
  if (viewer.mode === 'plan' && header > 0 && size.width >= 420) {
    const origin = project([0, 0], 0);
    const east = project([1, 0], 0);
    const bar = computeScaleBar(Math.hypot(east.x - origin.x, east.y - origin.y));
    if (bar && bar.pixels <= size.width - 280) {
      const right = size.width - 20;
      const left = right - bar.pixels;
      const barY = 24;
      const half = bar.pixels / 2;
      context.fillStyle = '#26312d';
      context.fillRect(left, barY, half, 6);
      context.fillStyle = '#ffffff';
      context.fillRect(left + half, barY, bar.pixels - half, 6);
      context.strokeStyle = '#26312d';
      context.lineWidth = 1;
      context.strokeRect(left + 0.5, barY + 0.5, bar.pixels - 1, 5);
      context.fillStyle = '#244c40';
      context.font = '600 11px sans-serif';
      textRight = Math.min(left, right - context.measureText(bar.label).width) - 16;
      context.textAlign = 'left';
      context.fillText('0', left, 46);
      context.textAlign = 'right';
      context.fillText(bar.label, right, 46);
      context.textAlign = 'left';
    }
  }
  if (header > 0) {
    const fit = (text: string) =>
      fitHeaderText(text, textRight - 18, (value) => context.measureText(value).width);
    context.fillStyle = '#244c40';
    context.font = '600 18px sans-serif';
    context.fillText(fit(options.projectName), 18, 26);
    context.font = '13px sans-serif';
    const mode = viewer.mode === 'plan' ? 'Plan' : viewer.mode === 'walk' ? 'Visite' : 'Vue 3D';
    context.fillText(
      fit([options.levelName, options.subprojectName, mode].filter(Boolean).join(' · ')),
      18,
      48,
    );
  }
  const obstacles: LabelRect[] = [];
  if (options.dimensions) {
    for (const mesh of viewer.scene.meshes) {
      if (mesh.name !== 'furniture:dimension-label' || !mesh.isEnabled() || !mesh.isVisible)
        continue;
      const world = mesh.getAbsolutePosition();
      const p = project([world.x, world.z], world.y - viewer.level.elevation);
      if (p.visible)
        obstacles.push({ x: p.x - 48 * sx, y: p.y - 12 * sy, width: 96 * sx, height: 24 * sy });
    }
  }
  const tag = (text: string, x: number, y: number) => {
    context.font = '600 13px sans-serif';
    const width = context.measureText(text).width + 16;
    context.fillStyle = '#ffffff';
    context.fillRect(x - width / 2, y - 12 + header, width, 24);
    context.fillStyle = '#174c3d';
    context.fillText(text, x - width / 2 + 8, y + 5 + header);
    return { x: x - width / 2, y: y - 12, width, height: 24 };
  };
  if (options.dimensions && viewer.mode !== 'walk') {
    const b = bounds(viewer.level.outline);
    for (const [point, value] of [
      [[b.center[0], b.maxZ + 0.6], b.width],
      [[b.maxX + 0.6, b.center[1]], b.depth],
    ] as [[number, number], number][]) {
      const p = project(point);
      if (p.visible)
        obstacles.push(
          tag(`${value.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} m`, p.x, p.y),
        );
    }
    if (viewer.measurement?.b && viewer.measurement.distance !== undefined) {
      const { a, b, distance } = viewer.measurement;
      const p = project([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
      if (p.visible)
        obstacles.push(
          tag(`${distance.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} m`, p.x, p.y),
        );
    }
  }
  if (viewer.mode === 'plan')
    for (const stair of viewer.level.stairs ?? []) {
      const p = project(stairMarker(stair).label, 0.04);
      if (p.visible) obstacles.push(tag(STAIR_UP, p.x, p.y));
    }
  if (options.labels && viewer.mode !== 'walk' && !viewer.exteriorView) {
    context.font = '600 13px sans-serif';
    const texts = new Map<string, string>();
    const boxes: LabelBox[] = viewer.level.rooms.flatMap((room) => {
      const p = project(room.label, (room.floorOffset ?? 0) + 0.04);
      if (!p.visible) return [];
      // The same figure as the plan's own labels.
      const text =
        room.kind === 'unused'
          ? UNUSED_SPACE
          : `${room.name} · ${area(roomArea(room, viewer.level))}`;
      texts.set(room.id, text);
      return [
        {
          id: room.id,
          x: p.x,
          y: p.y,
          room: viewer.mode === 'plan' ? labelRoom(room, p, project) : undefined,
          width: context.measureText(text).width + 16,
          height: 24,
        },
      ];
    });
    for (const label of layoutLabels(boxes, obstacles, {
      width: size.width,
      height: size.sceneHeight,
    }))
      if (label.visible) {
        context.save();
        context.translate(label.x, label.y + header);
        context.scale(label.scale, label.scale);
        tag(texts.get(label.id)!, 0, -header);
        context.restore();
      }
  }
  const blob = await new Promise<Blob>((resolve, reject) =>
    output.toBlob(
      (value) => (value ? resolve(value) : reject(new Error('Impossible de générer le PNG.'))),
      'image/png',
    ),
  );
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = imageExportFilename(options);
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return blob;
}
