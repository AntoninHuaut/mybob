import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { bounds } from '../model/geometry';
import type { Level, Point2 } from '../model/types';
import { setPlanView } from './coordinates';
import { fitPlan, planFraming, type PlanReserve } from './framing';
import type { PlanView, ViewMode } from './viewer';

export interface PlanViewHost {
  readonly canvas: HTMLCanvasElement;
  getOrbit(): ArcRotateCamera | undefined;
  getLevel(): Level;
  getMode(): ViewMode;
  finishCameraTransition(): void;
  requestRender(): void;
  project(point: Point2, height?: number): { x: number; y: number; visible: boolean };
}

/** Manages Plan-mode framing, orthographic zoom, edit-bar reserve, and north-up angle. */
export class PlanViewController {
  private planZoom = 1;
  /** What an open edit bar covers; the default Plan framing avoids it. */
  private planReserve?: PlanReserve;
  /** The target of the last default Plan framing, to tell it from a view the visitor moved. */
  private planDefaultTarget?: Vector3;
  private planUp?: number;
  private planUpLevel?: Level;

  constructor(private readonly host: PlanViewHost) {}

  get reserve(): PlanReserve | undefined {
    return this.planReserve;
  }

  setOrthoSize() {
    const orbit = this.host.getOrbit();
    if (!orbit) return;
    fitPlan(
      orbit,
      this.host.getLevel(),
      this.host.canvas.clientWidth,
      this.host.canvas.clientHeight,
      this.planZoom,
      this.planReserve,
    );
  }

  /** The default Plan framing (and « Recentrer »): the level centred in the free area. */
  framePlan() {
    const orbit = this.host.getOrbit();
    if (!orbit) return;
    const level = this.host.getLevel();
    setPlanView(orbit, level);
    const { target } = planFraming(
      level,
      this.host.canvas.clientWidth,
      this.host.canvas.clientHeight,
      this.planReserve,
    );
    orbit.setTarget(new Vector3(target[0], level.elevation, target[1]), false, true, true);
    this.planDefaultTarget = orbit.target.clone();
    this.planZoom = 1;
    this.setOrthoSize();
    orbit.getViewMatrix(true);
    orbit.getProjectionMatrix(true);
  }

  /** True while the visitor has neither zoomed nor panned since the default framing. */
  planAtDefault(): boolean {
    const orbit = this.host.getOrbit();
    return (
      this.planZoom === 1 &&
      !!this.planDefaultTarget &&
      !!orbit &&
      orbit.target.equalsWithEpsilon(this.planDefaultTarget, 1e-6)
    );
  }

  /**
   * Screen space an open edit bar covers. The default framing moves into the space left free,
   * once per change; a view the visitor zoomed or panned keeps its target and scale.
   */
  setPlanReserve(reserve: PlanReserve | undefined) {
    const same = (a?: PlanReserve, b?: PlanReserve) =>
      a === b ||
      (!!a &&
        !!b &&
        (['top', 'right', 'bottom', 'left'] as const).every((side) => a[side] === b[side]));
    if (same(reserve, this.planReserve)) return;
    this.host.finishCameraTransition();
    const atDefault = this.host.getMode() === 'plan' && this.planAtDefault();
    this.planReserve = reserve;
    if (this.host.getMode() !== 'plan') return;
    if (atDefault) this.framePlan();
    else {
      // Keep the half height: the zoom is relative to the default framing, which just changed.
      const orbit = this.host.getOrbit();
      if (!orbit) return;
      const halfHeight = orbit.orthoTop!;
      this.planZoom = 1;
      this.setOrthoSize();
      this.planZoom = halfHeight / orbit.orthoTop!;
      this.setOrthoSize();
    }
    this.host.requestRender();
  }

  syncZoomAfterTransition() {
    const orbit = this.host.getOrbit();
    const level = this.host.getLevel();
    if (this.host.getMode() === 'plan' && orbit?.orthoTop && level && this.host.canvas) {
      const baseHalfHeight = planFraming(
        level,
        this.host.canvas.clientWidth,
        this.host.canvas.clientHeight,
        this.planReserve,
      ).halfHeight;
      if (baseHalfHeight > 0) this.planZoom = orbit.orthoTop / baseHalfHeight;
    }
  }

  /** The plan's north on screen, measured again only when the camera or the level changed. */
  planUpDegrees(cameraMoved: boolean): number {
    const level = this.host.getLevel();
    if (cameraMoved || this.planUp === undefined || this.planUpLevel !== level) {
      const center = bounds(level.outline).center;
      const origin = this.host.project(center);
      const up = this.host.project([center[0], center[1] - 1]);
      this.planUp = (Math.atan2(up.x - origin.x, origin.y - up.y) * 180) / Math.PI;
      this.planUpLevel = level;
    }
    return this.planUp;
  }

  /** The Plan framing, so that a plan edit, which reloads the project, does not reframe it. */
  planView(): PlanView | undefined {
    const orbit = this.host.getOrbit();
    if (this.host.getMode() !== 'plan' || !orbit) return;
    const { x, y, z } = orbit.target;
    return { target: [x, y, z], halfHeight: orbit.orthoTop ?? 0 };
  }

  restorePlanView(view: PlanView) {
    const orbit = this.host.getOrbit();
    if (this.host.getMode() !== 'plan' || !orbit || !(view.halfHeight > 0)) return;
    orbit.setTarget(new Vector3(...view.target), false, true, true);
    // The zoom is relative to the outline's own framing, which the edit may have changed.
    this.planZoom = 1;
    this.setOrthoSize();
    this.planZoom = view.halfHeight / orbit.orthoTop!;
    this.setOrthoSize();
    this.host.requestRender();
  }

  zoomPlan(factor: number) {
    if (this.host.getMode() !== 'plan' || !Number.isFinite(factor) || factor <= 0) return;
    this.planZoom = Math.max(0.18, Math.min(4, this.planZoom * factor));
    this.setOrthoSize();
  }
}
