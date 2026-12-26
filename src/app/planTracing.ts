import { userMessage } from '../errorMessage';
import {
  farEnoughToScale,
  insideTracing,
  placeTracing,
  scaleTracing,
  tracingPoint,
} from '../model/tracing';
import type { Point2 } from '../model/types';
import type { PlanPointerKind } from '../scene/viewer';
import { setHidden } from '../ui/domWrites';
import type { TracingStep } from '../ui/planHint';
import { activeButton, el } from './dom';
import {
  editableProject,
  planEditBarOpen,
  planNotice,
  renderPlanHint,
  setPlanCursor,
  setPlanTool,
} from './planEditing';
import { planTools } from './planTools';
import { app } from './state';
import { deleteTracing, loadTracing, saveTracing, type StoredTracing } from './tracingStore';

/*
 * « Calque »: the picture of an existing plan over the drawing, to trace walls from. It stays in
 * this browser, beside the project: it is not part of the house.
 */

/** How far off a click may land, in screen pixels. */
const AIM_PIXELS = 4;

let active = false;
/** The picture of the displayed level, and the address the page shows it from. */
let tracing: (StoredTracing & { url: string }) | undefined;
let shown = true;
/** The level the picture was read for. */
let owner: { projectId: string; levelId: string } | undefined;
/** « Mettre à l’échelle »: the ends of a dimension of known length. */
let ends: Point2[] | undefined;
let hover: Point2 | undefined;
let drag: { from: Point2; origin: Point2; release: () => void } | undefined;

export const tracingToolActive = () => active;
export const tracingStep = (): TracingStep =>
  !tracing ? 'empty' : !ends ? 'placed' : (['first', 'second', 'length'] as const)[ends.length];

export function setTracingTool(enabled: boolean) {
  active = enabled;
  if (!enabled) ends = undefined;
}

export function wireTracing() {
  el('#trace-tool').addEventListener('click', () => setPlanTool('trace'));
  const file = el<HTMLInputElement>('#trace-file');
  el('#trace-choose').addEventListener('click', () => file.click());
  file.addEventListener('change', () => {
    const [image] = file.files ?? [];
    file.value = '';
    if (image) void openTracing(image);
  });
  el('#trace-scale').addEventListener('click', () => {
    ends = ends ? undefined : [];
    shown = true;
    refresh();
  });
  el('#trace-show').addEventListener('click', () => {
    shown = !shown;
    ends = undefined;
    refresh();
  });
  el('#trace-remove').addEventListener('click', () => {
    if (!owner) return;
    deleteTracing(owner.projectId, owner.levelId).catch(() =>
      planNotice('L’image n’a pas pu être effacée de ce navigateur.', 'error'),
    );
    show(undefined);
    refresh();
  });
  const opacity = el<HTMLInputElement>('#trace-opacity');
  opacity.addEventListener('input', () => {
    if (!tracing) return;
    tracing.opacity = opacity.valueAsNumber / 100;
    renderTracing();
  });
  opacity.addEventListener('change', save);
  // Once dragged, the slider would keep the tool keys and Ctrl+Z to itself.
  opacity.addEventListener('click', () => el('#scene').focus({ preventScroll: true }));
  el('#trace-length').addEventListener('submit', (event) => {
    event.preventDefault();
    applyLength();
  });
  el('#trace-length').addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    ends = undefined;
    refresh();
    el('#scene').focus({ preventScroll: true });
  });
}

function show(next: StoredTracing | undefined) {
  if (tracing) URL.revokeObjectURL(tracing.url);
  tracing = next && { ...next, url: URL.createObjectURL(next.image) };
  ends = undefined;
  shown = true;
}

/** A new level may take the id of a deleted one, whose picture stays for undo. */
export const forgetTracing = (projectId: string, levelId: string) =>
  void deleteTracing(projectId, levelId).catch(() => {});

function refresh() {
  syncTracing();
  renderPlanHint();
}

/** Lays the chosen picture over what the plan shows, and asks for its scale at once. */
async function openTracing(image: Blob) {
  const target = owner;
  if (!target || !editableProject()) return;
  const url = URL.createObjectURL(image);
  try {
    const picture = new Image();
    picture.src = url;
    await picture.decode();
    const { naturalWidth: width, naturalHeight: height } = picture;
    if (!width || !height) throw new Error('empty');
    if (owner !== target || !editableProject()) return;
    layTracing(image, width, height);
  } catch {
    planNotice('Image illisible. Choisissez une photo ou un scan : PNG, JPEG ou WebP.', 'error');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function layTracing(image: Blob, width: number, height: number) {
  const { viewer } = app;
  const { clientWidth, clientHeight } = viewer.canvas;
  const center = viewer.groundPoint(clientWidth / 2, clientHeight / 2);
  const span = viewer.planMetresPerPixel() * Math.min(clientWidth, clientHeight) * 0.85;
  show({ image, frame: placeTracing(width, height, center ?? [0, 0], span || 10), opacity: 0.6 });
  ends = [];
  save();
  refresh();
}

function save() {
  if (!tracing || !owner) return;
  const { image, frame, opacity } = tracing;
  saveTracing(owner.projectId, owner.levelId, { image, frame, opacity }).catch(() =>
    planNotice(
      'Ce navigateur n’a pas pu garder l’image : elle disparaîtra au changement de niveau ou de page.',
      'error',
    ),
  );
}

function applyLength() {
  const field = el<HTMLInputElement>('#trace-length input');
  if (!tracing || ends?.length !== 2) return;
  try {
    const aim = AIM_PIXELS * app.viewer.planMetresPerPixel();
    tracing.frame = scaleTracing(tracing.frame, ends[0], ends[1], field.valueAsNumber / 100, aim);
    ends = undefined;
    save();
    refresh();
    planNotice('Image à l’échelle. Choisissez Murs pour tracer par-dessus.');
    el('#scene').focus({ preventScroll: true });
  } catch (error) {
    planNotice(userMessage(error, 'Échelle impossible.'), 'error');
  }
}

function endDrag(keep: boolean) {
  if (!drag) return;
  drag.release();
  if (keep) save();
  else if (tracing) tracing.frame = { ...tracing.frame, origin: drag.origin };
  drag = undefined;
}

export function tracingPointer(type: PlanPointerKind, at: Point2, event: PointerEvent): boolean {
  if (!tracing || planTools.borrowed()) return false;
  if (ends) {
    hover = at;
    if (type === 'tap' && event.button === 0 && ends.length < 2) {
      if (ends.length && !farEnoughToScale(tracing.frame, ends[0], at)) {
        planNotice('Ces deux points sont trop proches : prenez une cote plus longue.', 'error');
        return true;
      }
      ends = [...ends, at];
      refresh();
      if (ends.length === 2) el<HTMLInputElement>('#trace-length input').select();
      return true;
    }
    setPlanCursor('crosshair');
    renderTracing();
    return type === 'tap';
  }
  const over = shown && insideTracing(tracing.frame, at);
  if (type === 'down' && event.button === 0 && over) {
    drag = { from: at, origin: tracing.frame.origin, release: app.viewer.beginGesture() };
    return true;
  }
  if (type === 'move') {
    setPlanCursor(over ? 'move' : '');
    if (!drag) return false;
    const { from, origin } = drag;
    tracing.frame = {
      ...tracing.frame,
      origin: [origin[0] + at[0] - from[0], origin[1] + at[1] - from[1]],
    };
    renderTracing();
    return true;
  }
  if (type === 'up' && drag) {
    endDrag(event.type !== 'pointercancel');
    renderTracing();
    return true;
  }
  return type === 'tap';
}

/** Échap gives up the scale, then the tool; true when used. */
export function tracingKey(event: KeyboardEvent): boolean {
  if (!active || event.key !== 'Escape') return false;
  if (ends) {
    ends = undefined;
    refresh();
  } else setPlanTool('select');
  return true;
}

export function syncTracing() {
  if (!active) endDrag(true);
  const [projectId, levelId] = [app.current.id, app.viewer.level.id];
  if (owner && (owner.projectId !== projectId || owner.levelId !== levelId)) {
    endDrag(true);
    owner = undefined;
    show(undefined);
  }
  if (!owner && planEditBarOpen() && editableProject()) {
    const asked = (owner = { projectId, levelId });
    loadTracing(projectId, levelId)
      .then((found) => {
        if (!found || owner !== asked || tracing) return;
        show(found);
        refresh();
      })
      .catch(() => {});
  }
  const step = tracingStep();
  for (const id of ['#trace-scale', '#trace-show', '#trace-opacity-field', '#trace-remove'])
    setHidden(el(id), step === 'empty');
  el('#trace-choose').textContent = step === 'empty' ? 'Choisir une image…' : 'Changer d’image…';
  activeButton('#trace-scale', !!ends);
  activeButton('#trace-show', shown);
  setHidden(el('#trace-length'), step !== 'length');
  if (tracing)
    el<HTMLInputElement>('#trace-opacity').value = String(Math.round(tracing.opacity * 100));
  renderTracing();
}

export function renderTracing() {
  const svg = el('#trace-overlay');
  const visible = !!tracing && shown && planEditBarOpen() && !!editableProject();
  svg.toggleAttribute('hidden', !visible);
  const line = el('#trace-line');
  line.toggleAttribute('hidden', !visible || !ends?.length);
  if (!visible || !tracing) return;
  const project = app.viewer.projector();
  const { frame, url, opacity } = tracing;
  const pixel = (x: number, y: number) => project(tracingPoint(frame, [x, y]), 0);
  const [o, right, down] = [pixel(0, 0), pixel(frame.width, 0), pixel(0, frame.height)];
  const matrix = [
    (right.x - o.x) / frame.width,
    (right.y - o.y) / frame.width,
    (down.x - o.x) / frame.height,
    (down.y - o.y) / frame.height,
    o.x,
    o.y,
  ].map((v) => v.toFixed(5));
  let image = svg.querySelector('image');
  if (image?.getAttribute('href') !== url) {
    svg.innerHTML = `<image href="${url}" width="${frame.width}" height="${frame.height}"/>`;
    image = svg.querySelector('image')!;
  }
  image!.setAttribute('transform', `matrix(${matrix.join(' ')})`);
  svg.style.opacity = String(opacity);
  if (!ends?.length) return;
  const [a, b] = [ends[0], ends[1] ?? hover ?? ends[0]].map((p) => project(p, 0));
  const at = `x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}"`;
  line.innerHTML = `<line ${at}/><circle cx="${a.x}" cy="${a.y}" r="4"/><circle cx="${b.x}" cy="${b.y}" r="4"/>`;
}
