import type { Point2 } from '../model/types';
import type { PlanPointerKind } from '../scene/viewer';

export type PlanPointerHandler = (
  type: PlanPointerKind,
  at: Point2,
  event: PointerEvent,
) => boolean;

/** What one Plan tool gives the page: its clicks, its panel refresh and its overlay. */
export interface PlanToolDriver {
  name: string;
  /** Takes the Plan clicks while the tool is active. */
  pointer: PlanPointerHandler;
  /** Brings the tool's panels and overlay in line with the current state. */
  sync(): void;
  /** Redraws the tool's overlay after the camera moved. */
  render(): void;
  /** True while the tool owns the Plan clicks; at most one tool is active at a time. */
  isActive(): boolean;
  /** Draws a new shape: it takes the clicks away from selecting. */
  drawing?: boolean;
  /** Keeps its overlay drawn while another tool is active. */
  renderWhenIdle?: boolean;
}

/** The single dispatch point for the Plan tools: pointer, sync and render all go through it. */
export class PlanToolRegistry {
  private drivers: PlanToolDriver[] = [];

  register(...drivers: PlanToolDriver[]) {
    this.drivers = drivers;
  }
  /** The tool that owns the Plan clicks now. */
  active(): PlanToolDriver | undefined {
    return this.drivers.find((driver) => driver.isActive());
  }
  isActive(name: string) {
    return this.drivers.some((driver) => driver.name === name && driver.isActive());
  }
  /** True while a tool that draws a shape is active. */
  drawingActive() {
    return this.drivers.some((driver) => driver.drawing && driver.isActive());
  }
  pointer(): PlanPointerHandler | undefined {
    return this.active()?.pointer;
  }
  sync() {
    for (const driver of this.drivers) driver.sync();
  }
  render() {
    for (const driver of this.drivers)
      if (driver.renderWhenIdle || driver.isActive()) driver.render();
  }
}

export const planTools = new PlanToolRegistry();
