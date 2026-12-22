import { userMessage } from '../errorMessage';
import type { HouseProject, Room, WallFacePaint } from '../model/types';
import {
  DEFAULT_PLASTER_COLOR,
  PAINT_COLOR,
  PAINT_PALETTE,
  parsePaintOverrides,
  prunePaintOverrides,
  restorePaintOverrides,
  wallFacePaint,
  withPaint,
  type PaintOverrides,
} from '../model/paint';
import { setHidden } from '../ui/domWrites';
import { roomPaintHtml, syncRoomPaint } from '../ui/roomPanels';
import { toast } from './dom';
import { app, READ_ONLY_TOAST } from './state';

/*
 * « Peinture des murs »: each room's wall colour. A choice made here is stored per project,
 * apart from the project itself (bundled projects are never rewritten), like the sun
 * settings; exports and links carry the painted project.
 */

export const paintStorageKey = (projectId: string) => `maison-atelier:paint:${projectId}`;

function readPaint(projectId: string): PaintOverrides {
  try {
    return parsePaintOverrides(
      JSON.parse(localStorage.getItem(paintStorageKey(projectId)) ?? '{}'),
    );
  } catch {
    return {}; // A malformed choice must not stop loading a house.
  }
}

/** A project as painted in this browser. */
export function paintedProject(project: HouseProject): HouseProject {
  return withPaint(project, readPaint(project.id));
}

function writePaint(projectId: string, overrides: PaintOverrides) {
  try {
    if (Object.keys(overrides).length)
      localStorage.setItem(paintStorageKey(projectId), JSON.stringify(overrides));
    else localStorage.removeItem(paintStorageKey(projectId));
  } catch {
    /* Non-fatal: withPaint also ignores missing wall IDs. */
  }
}

/** Removes stale local paint after a plan edit deletes rooms or walls; returns the choices before. */
export function prunePaintForProject(project: HouseProject): PaintOverrides {
  const before = readPaint(project.id);
  if (Object.keys(before).length) writePaint(project.id, prunePaintOverrides(project, before));
  return before;
}

/** Before a plan step from `left` brings rooms or walls back: their paint returns with them. */
export function restorePaintForProject(left: HouseProject, kept: PaintOverrides) {
  writePaint(left.id, restorePaintOverrides(left, kept, readPaint(left.id)));
}

/**
 * Paints a room of the displayed level, or brings it back to plaster (`undefined`). The
 * room object is the one the viewer shows, so the scene only rebuilds its paint.
 */
export function paintRoom(
  room: Room,
  color: string | undefined,
  face?: Pick<WallFacePaint, 'wallId' | 'side'>,
): boolean {
  if (app.readOnlyLink) {
    toast(READ_ONLY_TOAST);
    return false;
  }
  if (color !== undefined && !PAINT_COLOR.test(color)) return false;
  const next = color?.toLowerCase();
  const faces = room.wallFaces ?? [];
  const matches = (entry: WallFacePaint) =>
    entry.wallId === face?.wallId && entry.side === face.side;
  if ((face ? faces.find(matches)?.color : room.wallColor) === next) return true;
  const { current, viewer } = app;
  const overrides = readPaint(current.id);
  const choices = overrides[viewer.level.id] ?? {};
  const previous = choices[room.id];
  const detailed = typeof previous === 'object' && previous !== null;
  const remaining = face ? faces.filter((entry) => !matches(entry)) : faces;
  if (face && next) remaining.push({ ...face, color: next });
  const choice = face
    ? { color: detailed ? previous.color : previous, faces: remaining }
    : detailed
      ? { ...previous, color: next ?? null }
      : (next ?? null);
  overrides[viewer.level.id] = { ...choices, [room.id]: choice };
  try {
    localStorage.setItem(paintStorageKey(current.id), JSON.stringify(overrides));
  } catch (error) {
    toast(userMessage(error, 'Peinture non sauvegardée : la mémoire locale est indisponible.'));
    return false;
  }
  if (face) {
    if (remaining.length) room.wallFaces = remaining;
    else delete room.wallFaces;
  } else if (next) room.wallColor = next;
  else delete room.wallColor;
  viewer.repaintWalls();

  return true;
}

let brush: AbortController | undefined;

export function endWallBrush() {
  brush?.abort();
  brush = undefined;
}

/** The room card's paint controls, inserted before `before`. */
export function mountRoomPaint(room: Room, before: Element, onPaint: () => void) {
  const host = document.createElement('div');
  host.innerHTML = roomPaintHtml(room);
  const group = host.firstElementChild!;
  before.before(group);
  const button = group.querySelector<HTMLButtonElement>('[data-paint-brush]')!;
  const hint = group.querySelector<HTMLElement>('[data-brush-hint]')!;
  const sample = group.querySelector<HTMLButtonElement>('[data-paint-sample]')!;
  const paintHint = hint.textContent;
  let brushMode = false;
  let sampling = false;
  const setSampling = (active: boolean) => {
    sampling = active;
    sample.setAttribute('aria-pressed', String(active));
    hint.textContent = active
      ? 'Cliquez sur un mur ou un meuble pour en prélever la teinte.'
      : paintHint;
  };
  const clear = group.querySelector<HTMLButtonElement>('[data-paint-clear]')!;
  let brushColor: string | undefined;
  const syncBrush = () => {
    syncRoomPaint(group, brushColor);
    setHidden(clear, false);
    clear.textContent = 'Couleur de la pièce';
    clear.setAttribute('aria-pressed', String(brushColor === undefined));
  };
  const sampleAt = (clientX: number, clientY: number): string | undefined => {
    const { viewer } = app;
    const defaultWallColor = app.current.finishes?.wallColor ?? DEFAULT_PLASTER_COLOR;
    if (typeof viewer.pickSurfaceColor === 'function')
      return viewer.pickSurfaceColor(clientX, clientY, defaultWallColor);
    const face = viewer.pickWallFace(clientX, clientY);
    const source = face && viewer.level.rooms.find((candidate) => candidate.id === face.roomId);
    return face && source
      ? (wallFacePaint(source, face.wallId, face.side) ?? defaultWallColor)
      : undefined;
  };
  const startInteraction = (mode: 'brush' | 'sample') => {
    if (app.readOnlyLink) {
      toast(READ_ONLY_TOAST);
      return;
    }
    const { viewer } = app;
    if (
      (viewer.mode !== 'overview' ||
        viewer.exteriorView ||
        viewer.measureMode ||
        viewer.goToMode) &&
      !viewer.setMode('overview')
    )
      return;
    brush = new AbortController();
    const { signal } = brush;
    brushMode = mode === 'brush';
    if (brushMode) {
      brushColor = room.wallColor ?? PAINT_PALETTE[0].color;
      syncBrush();
      button.setAttribute('aria-pressed', 'true');
      button.textContent = 'Terminer';
      setSampling(false);
    } else {
      setSampling(true);
    }
    setHidden(hint, false);
    viewer.canvas.classList.add('painting');
    signal.addEventListener('abort', () => {
      brushMode = false;
      setSampling(false);
      setHidden(hint, true);
      button.setAttribute('aria-pressed', 'false');
      button.textContent = 'Peindre un mur';
      clear.textContent = 'Retirer';
      clear.removeAttribute('aria-pressed');
      viewer.canvas.classList.remove('painting');
      syncRoomPaint(group, room.wallColor);
    });
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') {
          event.stopImmediatePropagation();
          event.preventDefault();
          endWallBrush();
        }
      },
      { capture: true, signal },
    );
    let start: [number, number] | undefined;
    window.addEventListener(
      'pointerdown',
      (event) => {
        if (event.target !== viewer.canvas) {
          if (!group.contains(event.target as Node)) endWallBrush();
          return;
        }
        if (event.button !== 0 && event.button !== 2) return;
        event.stopImmediatePropagation();
        event.preventDefault();
        if (event.button === 2) {
          endWallBrush();
          return;
        }
        start = [event.clientX, event.clientY];
      },
      { capture: true, signal },
    );
    window.addEventListener(
      'pointerup',
      (event) => {
        if (!start || event.button !== 0) return;
        const click =
          event.target === viewer.canvas &&
          Math.hypot(event.clientX - start[0], event.clientY - start[1]) < 6;
        start = undefined;
        event.stopImmediatePropagation();
        if (!click) return;
        if (sampling) {
          const picked = sampleAt(event.clientX, event.clientY);
          if (!picked) {
            toast('Cliquez sur un mur ou un meuble pour en prélever la teinte.');
            return;
          }
          if (brushMode) {
            brushColor = picked;
            setSampling(false);
            syncBrush();
          } else {
            if (paintRoom(room, picked)) onPaint();
            endWallBrush();
          }
          return;
        }
        const face = viewer.pickWallFace(event.clientX, event.clientY);
        if (face?.roomId === room.id) {
          if (paintRoom(room, brushColor, { wallId: face.wallId, side: face.side })) onPaint();
        } else toast('Cliquez sur la face d’un mur de la pièce sélectionnée.');
      },
      { capture: true, signal },
    );
  };
  sample.addEventListener('click', () => {
    if (brushMode) setSampling(!sampling);
    else if (brush) endWallBrush();
    else startInteraction('sample');
  });
  button.addEventListener('click', () => {
    if (brushMode) {
      endWallBrush();
      return;
    }
    if (brush) endWallBrush();
    startInteraction('brush');
  });
  const apply = (color: string | undefined) => {
    if (brushMode) {
      setSampling(false);
      brushColor = color;
      syncBrush();
      return;
    }
    if (brush) endWallBrush();
    if (paintRoom(room, color)) onPaint();
    syncRoomPaint(group, room.wallColor);
  };
  group.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    const swatch = target.closest<HTMLElement>('[data-paint]');
    if (swatch) apply(swatch.dataset.paint);
    else if (target.closest('[data-paint-clear]')) apply(undefined);
  });
}
