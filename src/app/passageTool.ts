import {
  checkPassageClearance,
  DEFAULT_PASSAGE_DIAMETER,
  MAX_PASSAGE_DIAMETER,
  MIN_PASSAGE_DIAMETER,
} from '../model/clearance';
import type { Point2 } from '../model/types';
import type { PlanPointerKind } from '../scene/viewer';
import { setHidden } from '../ui/domWrites';
import { el } from './dom';
import { app } from './state';

let active = false;
let diameter = DEFAULT_PASSAGE_DIAMETER;
let path: Point2[] = [];
let hoverPoint: Point2 | undefined;
let lastLevelId: string | undefined;

export const passageToolActive = () => active;

export function setPassageTool(enabled: boolean) {
  active = enabled;
  if (!enabled) {
    path = [];
    hoverPoint = undefined;
  } else {
    lastLevelId = app.viewer.level?.id;
  }
  syncPassageTool();
}

export function clearPassagePath() {
  path = [];
  hoverPoint = undefined;
  syncPassageTool();
}

export function wirePassageTool(onChange: () => void) {
  const input = el<HTMLInputElement>('#passage-diameter');
  input.value = String(Math.round(diameter * 100));
  input.addEventListener('input', () => {
    const cm = input.valueAsNumber;
    if (!Number.isFinite(cm)) return;
    const metres = Math.max(MIN_PASSAGE_DIAMETER, Math.min(MAX_PASSAGE_DIAMETER, cm / 100));
    diameter = metres;
    syncPassageTool();
  });
  el('#clear-passage').addEventListener('click', () => {
    clearPassagePath();
    onChange();
  });
  el('#end-passage').addEventListener('click', () => {
    setPassageTool(false);
    onChange();
  });
}

export function passagePointer(type: PlanPointerKind, at: Point2, event: PointerEvent): boolean {
  if (!active || app.viewer.mode !== 'plan') return false;
  if (type === 'move') {
    hoverPoint = at;
    renderPassageTool();
    return false;
  }
  if (type === 'tap') {
    if (event.button !== 0) return false;
    path = [...path, at];
    syncPassageTool();
    return true;
  }
  return false;
}

export function syncPassageTool() {
  const inPlan = app.viewer.mode === 'plan';
  if (active && (!inPlan || app.viewer.measureMode)) {
    active = false;
    path = [];
    hoverPoint = undefined;
  }
  if (active && app.viewer.level?.id !== lastLevelId) {
    lastLevelId = app.viewer.level?.id;
    path = [];
    hoverPoint = undefined;
  }
  const bar = el('#passage-bar');
  setHidden(bar, !active);
  setHidden(el('#clear-passage'), path.length === 0);

  if (active) {
    const status = el('#passage-status');
    const cmLabel = Math.round(diameter * 100);
    if (path.length === 0) {
      status.textContent = 'Cliquez sur le plan pour tracer un trajet 2D.';
      status.removeAttribute('data-tone');
    } else {
      const result = checkPassageClearance(app.viewer.level, path, diameter);
      if (result.fits) {
        status.textContent = `Passage libre (${cmLabel} cm sur ${result.totalLength.toFixed(2).replace('.', ',')} m) · contact exact toléré.`;
        status.setAttribute('data-tone', 'success');
      } else {
        const dist = result.firstObstacle!.distanceAlongPath.toFixed(2).replace('.', ',');
        status.textContent = `Premier obstacle à ${dist} m (disque de ${cmLabel} cm bloqué).`;
        status.setAttribute('data-tone', 'error');
      }
    }
  }
  renderPassageTool();
}

export function renderPassageTool() {
  const svg = el('#passage-overlay');
  const visible =
    active && app.viewer.mode === 'plan' && (path.length > 0 || hoverPoint !== undefined);
  svg.toggleAttribute('hidden', !visible);
  if (!visible) return;

  const projectPoint = app.viewer.projector();
  const toPx = (p: Point2) => projectPoint(p, 0);
  const radiusPx = (center: Point2) => {
    const c = toPx(center);
    const edge = toPx([center[0] + diameter / 2, center[1]]);
    return Math.max(3, Math.hypot(c.x - edge.x, c.y - edge.y));
  };

  const parts: string[] = [];
  if (path.length >= 2) {
    const pts = path
      .map((p) => {
        const { x, y } = toPx(p);
        return `${x},${y}`;
      })
      .join(' ');
    parts.push(`<polyline fill="none" stroke="#2f5e52" stroke-width="2.5" points="${pts}"/>`);
  }
  if (path.length >= 1 && hoverPoint) {
    const a = toPx(path[path.length - 1]);
    const b = toPx(hoverPoint);
    parts.push(
      `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#2f5e52" stroke-width="1.5" stroke-dasharray="5 4" opacity="0.7"/>`,
    );
  }
  for (const p of path) {
    const { x, y } = toPx(p);
    parts.push(
      `<circle cx="${x}" cy="${y}" r="4" fill="#2f5e52" stroke="#ffffff" stroke-width="1.5"/>`,
    );
  }

  if (path.length >= 1) {
    const result = checkPassageClearance(app.viewer.level, path, diameter);
    if (!result.fits && result.firstObstacle) {
      const c = toPx(result.firstObstacle.diskCenter);
      const r = radiusPx(result.firstObstacle.diskCenter);
      const hit = toPx(result.firstObstacle.contactPoint);
      parts.push(
        `<circle cx="${c.x}" cy="${c.y}" r="${r}" fill="rgba(196, 59, 43, 0.16)" stroke="#c43b2b" stroke-width="2" stroke-dasharray="5 3"/>`,
        `<circle cx="${hit.x}" cy="${hit.y}" r="5" fill="#c43b2b" stroke="#ffffff" stroke-width="1.5"/>`,
      );
    } else {
      const last = path[path.length - 1];
      const c = toPx(last);
      const r = radiusPx(last);
      parts.push(
        `<circle cx="${c.x}" cy="${c.y}" r="${r}" fill="rgba(47, 94, 82, 0.14)" stroke="#2f5e52" stroke-width="2"/>`,
      );
    }
  } else if (hoverPoint) {
    const c = toPx(hoverPoint);
    const r = radiusPx(hoverPoint);
    parts.push(
      `<circle cx="${c.x}" cy="${c.y}" r="${r}" fill="rgba(47, 94, 82, 0.08)" stroke="#2f5e52" stroke-width="1.5" stroke-dasharray="4 4"/>`,
    );
  }

  svg.innerHTML = parts.join('');
}
