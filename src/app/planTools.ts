import type { Point2 } from '../model/types';
import type { PlanPointerKind } from '../scene/viewer';
import type { PlanHint, PlanTool } from '../ui/planHint';

export type PlanPointerHandler = (
  type: PlanPointerKind,
  at: Point2,
  event: PointerEvent,
) => boolean;

/** All the page knows of one Plan tool. */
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
  /** The choices of « Modifier le plan » it answers to; exactly one driver has each. */
  tools?: readonly PlanTool[];
  /** One of its `tools` was chosen, maybe again. */
  arm?(tool: PlanTool): void;
  /** Another tool was chosen: gives up its clicks and what it had begun. */
  putDown?(): void;
  /** Which of its `tools` is armed, whether or not the bar is open. */
  armed?(): PlanTool | undefined;
  /** Selector of its button on the bar, pressed while it is armed. */
  button?: string;
  /** What a click, a drag or a key does now. */
  hint?(): PlanHint;
  /** Only a tool that takes the clicks over the edit bars' own: gives them up, with what it had begun. */
  end?(): void;
  /** True while its clicks select instead of drawing. */
  isResting?(): boolean;
  /** The keys it takes for what it has selected; true when used. */
  key?(event: KeyboardEvent): boolean;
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
  isResting(name: string) {
    return this.drivers.some((driver) => driver.name === name && !!driver.isResting?.());
  }
  /** True while a tool that draws a shape is active. */
  drawingActive() {
    return this.drivers.some((driver) => driver.drawing && driver.isActive());
  }
  /** The tool of « Modifier le plan » that is armed; Sélection is the resting one. */
  current(): PlanTool {
    for (const driver of this.drivers) {
      const tool = driver.armed?.();
      if (tool) return tool;
    }
    return 'select';
  }
  /** Puts every other tool down first: a tool taking over never sees two armed. */
  arm(tool: PlanTool) {
    const chosen = this.drivers.find((driver) => driver.tools?.includes(tool));
    for (const driver of this.drivers) if (driver !== chosen) driver.putDown?.();
    chosen?.arm?.(tool);
  }
  /** The next click goes to `name`, or back to the edit bars' tool; true when that ended another. */
  take(name?: string): boolean {
    const ended = this.drivers.filter((d) => d.end && d.name !== name && d.isActive());
    for (const driver of ended) driver.end!();
    return ended.length > 0;
  }
  /** True while a tool that `take` can end has the clicks: the edit bars' own waits behind it. */
  borrowed() {
    return this.drivers.some((driver) => driver.end && driver.isActive());
  }
  /** Each tool's button on the bar, and whether it is pressed. */
  buttons(): { button: string; pressed: boolean }[] {
    return this.drivers.flatMap(({ button, armed }) =>
      button ? [{ button, pressed: !!armed?.() }] : [],
    );
  }
  /** The help of the active tool; Sélection's while the active one has none. */
  hint(): PlanHint | undefined {
    const active = this.drivers.find((driver) => driver.hint && driver.isActive());
    return (active ?? this.drivers.find((driver) => driver.tools?.includes('select')))?.hint?.();
  }
  /** The active tool has a selection of its own: only such a tool has a `key`. */
  keepsSelection() {
    return this.drivers.some((driver) => driver.key && driver.isActive());
  }
  key(event: KeyboardEvent): boolean {
    return this.drivers.some((driver) => driver.key?.(event));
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
