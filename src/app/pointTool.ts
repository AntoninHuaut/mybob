import { userMessage } from '../errorMessage';
import { GRID_STEPS_PER_METRE } from '../model/wallDraft';
import type { HouseProject, Level, Point2 } from '../model/types';
import type { PlanPointerKind } from '../scene/viewer';
import type { PlanTool } from '../ui/planHint';
import { el } from './dom';
import {
  armTool,
  editableProject,
  planEditBarOpen,
  planNotice,
  setPlanCursor,
  setPlanTool,
} from './planEditBar';
import { applyPlanEdit } from './planHistory';
import { addPlanSettings } from './planSettings';
import { planTools } from './planTools';
import { app } from './state';
import { wallGridOn } from './wallDrawing';

interface PointToolSpec {
  tool: PlanTool;
  /** Selector of the panel that shows the selected element and its refusals. */
  panel: string;
  hit(project: HouseProject, level: Level, at: Point2): { id: string } | undefined;
  /** What a click beside every element adds; without it, that click goes back to Sélection. */
  place?(project: HouseProject, levelId: string, at: Point2, id: string): HouseProject;
  move(project: HouseProject, id: string, at: Point2): HouseProject;
  remove(project: HouseProject, id: string): HouseProject;
  notices: { placed?: string; moved: string; removed: string; failed: string };
  sync(): void;
  render(): void;
}

/** On the wall grid, or to the millimetre without it. */
export function snapPoint(at: Point2, shiftKey: boolean): Point2 {
  const steps = wallGridOn() && !shiftKey ? GRID_STEPS_PER_METRE : 1000;
  return [Math.round(at[0] * steps) / steps, Math.round(at[1] * steps) / steps];
}

/** A Plan tool for elements that stand at a point: a click picks or places one, a drag moves it. */
export class PointTool {
  active = false;
  selected: string | undefined;
  private pressed: { x: number; y: number; draggingId?: string } | undefined;
  private release?: () => void;
  private dragPos: Point2 | undefined;

  constructor(private spec: PointToolSpec) {
    addPlanSettings({
      panel: spec.panel,
      key: () => this.selected,
      close: () => setPlanTool('select'),
    });
  }

  setActive(enabled: boolean) {
    this.active = enabled;
    if (enabled) return;
    this.release?.();
    this.release = undefined;
    this.selected = this.pressed = this.dragPos = undefined;
  }

  /** Opens the tool on an element picked from Sélection or a list. */
  select(id: string) {
    armTool(this.spec.tool);
    this.selected = id;
    this.spec.sync();
  }

  /** The project this tool may edit now. */
  project() {
    return this.active && planEditBarOpen() && !app.viewer.measureMode
      ? editableProject()
      : undefined;
  }

  /** Where to draw an element: under the pointer while it is dragged. */
  drawnAt({ id, position }: { id: string; position: Point2 }): Point2 {
    return this.pressed?.draggingId === id && this.dragPos ? this.dragPos : position;
  }

  edit(change: (project: HouseProject) => HouseProject, success?: string, selectId?: string) {
    const project = this.project();
    if (!project) return;
    const errorBox = el(this.spec.panel).querySelector('[role=alert]');
    if (errorBox) errorBox.textContent = '';
    try {
      applyPlanEdit(project, change(project));
      if (selectId) this.selected = selectId;
      if (success) planNotice(success);
    } catch (error) {
      const message = userMessage(error, this.spec.notices.failed);
      if (errorBox) errorBox.textContent = message;
      planNotice(message, 'error');
    }
    this.spec.sync();
  }

  remove(id: string) {
    this.edit((project) => this.spec.remove(project, id), this.spec.notices.removed);
  }

  pointer(type: PlanPointerKind, at: Point2, event: PointerEvent): boolean {
    if (type === 'up' || type === 'down') {
      this.release?.();
      this.release = undefined;
    }
    const project = this.project();
    if (!project) return false;
    if (type === 'tap') return true;
    const { level } = app.viewer;
    const hit = this.spec.hit(project, level, at);
    if (type === 'move') {
      if (this.pressed?.draggingId) {
        this.dragPos = snapPoint(at, event.shiftKey);
        setPlanCursor('move');
        this.spec.render();
        return true;
      }
      setPlanCursor(hit ? 'move' : this.spec.place ? 'crosshair' : 'default');
      return false;
    }
    if (type === 'down') {
      if (event.button !== 0) return false;
      this.pressed = {
        x: event.clientX,
        y: event.clientY,
        draggingId: hit && hit.id === this.selected ? hit.id : undefined,
      };
      if (this.pressed.draggingId) this.release = app.viewer.beginGesture();
      return Boolean(this.pressed.draggingId);
    }
    if (type !== 'up') return false;
    const origin = this.pressed;
    const moved = this.dragPos;
    this.pressed = this.dragPos = undefined;
    if (!origin || event.button !== 0) return false;
    if (origin.draggingId && moved) {
      this.edit(
        (current) => this.spec.move(current, origin.draggingId!, moved),
        this.spec.notices.moved,
      );
      return true;
    }
    if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 10) return false;
    if (hit) {
      this.selected = hit.id;
      this.spec.sync();
    } else if (!this.spec.place) {
      setPlanTool('select');
      // The same click picks what is under it.
      const next = planTools.pointer();
      next?.('down', at, event);
      return next?.('up', at, event) ?? false;
    } else {
      const { place } = this.spec;
      const id = crypto.randomUUID();
      this.edit(
        (current) => place(current, level.id, snapPoint(at, event.shiftKey), id),
        this.spec.notices.placed,
        id,
      );
    }
    return true;
  }

  key(event: KeyboardEvent): boolean {
    if (!this.project()) return false;
    if (event.key === 'Escape') {
      setPlanTool('select');
      return true;
    }
    if (
      (event.key === 'Delete' || event.key === 'Backspace') &&
      this.selected &&
      !el(this.spec.panel).hidden
    ) {
      this.remove(this.selected);
      return true;
    }
    return false;
  }
}
