import { togglePlateTarget, type PlateTarget } from '../furniture/categories/wall-plate/controls';
import { isControlPost } from '../furniture/categories/wall-plate/model';
import type { FurnitureItem, ItemOf } from '../furniture/model';
import { floorElevationAt } from '../model/geometry';
import type { PlanPointerKind } from '../scene/viewer';
import type { Point2 } from '../model/types';
import { setAttribute, setHidden, setText } from '../ui/domWrites';
import { el } from './dom';
import { floorShown, placingFurniture, shownLevel } from './furniturePlacing';
import { passageToolActive, setPassageTool } from './passageTool';
import { drawingToolArmed, setPlanCursor, setPlanTool } from './planEditBar';
import { setSiteTool, siteEditOpen } from './siteEditing';
import { app } from './state';
import { setMode, syncDisplayControls } from './viewChrome';

/*
 * A switch or a shutter control is linked by clicking, in the house, the lamps or the shutters it
 * operates: each one wears a ring, joined to the plate once linked.
 */

export interface LinkingHost {
  /** The piece whose settings are open. */
  selected(): FurnitureItem | undefined;
  targets(): PlateTarget[];
  update(item: FurnitureItem): boolean;
  onChange(): void;
}

let host: LinkingHost;
let linking: { id: string; post: number; shownIn: string } | undefined;
/** Finger or mouse, how close to a ring a click counts, in pixels. */
const REACH = { mouse: 24, touch: 38 };

export const linkingPlate = () => !!linking;
export const linkingPost = () => linking?.post;

export function wirePlateLinking(linkingHost: LinkingHost) {
  host = linkingHost;
  el('#linking-end').addEventListener('click', stopLinking);
}

export function startLinking(id: string, post: number) {
  if (app.viewer.measureMode) app.viewer.setMeasureMode(false);
  if (app.viewer.goToMode) app.viewer.setGoToMode(false);
  setPassageTool(false);
  if (!floorShown()) setMode('plan');
  if (siteEditOpen()) setSiteTool('select');
  else setPlanTool('select');
  linking = { id, post, shownIn: shownLevel() };
  syncDisplayControls();
  host.onChange();
}

export function stopLinking() {
  if (!linking) return;
  linking = undefined;
  setPlanCursor('');
  syncDisplayControls();
  host.onChange();
}

/** Échap ends the linking; true when used. */
export function linkingKey(event: KeyboardEvent): boolean {
  if (!linking || event.key !== 'Escape') return false;
  stopLinking();
  return true;
}

function plate(): ItemOf<'wall-plate'> | undefined {
  const item = host.selected();
  return item?.kind === 'wall-plate' && item.id === linking?.id ? item : undefined;
}

const targets = () => {
  const post = plate()?.params.posts[linking!.post];
  return host.targets().filter((target) => target.post === post);
};

/** Before the pointer is handed out: something else chosen since takes it. */
export function dropAbandonedLinking() {
  if (!linking) return;
  const post = plate()?.params.posts[linking.post];
  if (
    post &&
    isControlPost(post) &&
    linking.shownIn === shownLevel() &&
    floorShown() &&
    !placingFurniture() &&
    !app.viewer.measureMode &&
    !app.viewer.goToMode &&
    !passageToolActive() &&
    !drawingToolArmed()
  )
    return;
  linking = undefined;
  setPlanCursor('');
  host.onChange();
}

/** The target whose ring is under the pointer. */
function targetAt(event: PointerEvent): PlateTarget | undefined {
  const project = app.viewer.projector();
  const { left, top } = app.viewer.canvas.getBoundingClientRect();
  const reach = event.pointerType === 'touch' ? REACH.touch : REACH.mouse;
  const [nearest] = targets()
    .map((target) => {
      const { x, y } = project(target.at, target.height);
      return { target, distance: Math.hypot(event.clientX - left - x, event.clientY - top - y) };
    })
    .sort((a, b) => a.distance - b.distance);
  return nearest && nearest.distance <= reach ? nearest.target : undefined;
}

export function linkingPointer(type: PlanPointerKind, _at: Point2, event: PointerEvent) {
  if (type === 'move') {
    if (!event.buttons) setPlanCursor(targetAt(event) ? 'pointer' : 'default');
    return false;
  }
  if (type !== 'tap' || event.button !== 0) return false;
  const [item, target] = [plate(), targetAt(event)];
  if (item && target) host.update(togglePlateTarget(item, linking!.post, target.id));
  return true;
}

export function syncLinking() {
  setHidden(el('#linking-bar'), !linking);
  if (linking) {
    const lamp = plate()?.params.posts[linking.post] === 'switch';
    const none = !targets().length;
    setText(
      el('#linking-status'),
      lamp
        ? none
          ? 'Aucune lampe à ce niveau.'
          : 'Cliquez une lampe pour la relier ou la délier.'
        : none
          ? 'Aucun volet roulant à ce niveau.'
          : 'Cliquez un volet pour le relier ou le délier.',
    );
  }
  renderLinking();
}

export function renderLinking() {
  const svg = el('#linking-overlay');
  const item = linking && plate();
  svg.toggleAttribute('hidden', !item);
  if (!item) return;
  const project = app.viewer.projector();
  const { level } = app.viewer;
  const linked = item.params.targets?.[linking!.post] ?? [];
  const from = project(
    item.position,
    floorElevationAt(level, item.position) -
      level.elevation +
      (item.elevation ?? 0) +
      item.height / 2,
  );
  const px = (value: number) => value.toFixed(1);
  const shapes = targets().map((target) => {
    const { x, y } = project(target.at, target.height);
    const on = linked.includes(target.id);
    const bend = Math.min(60, Math.hypot(x - from.x, y - from.y) / 4);
    const curve = `M${px(from.x)} ${px(from.y)}Q${px((from.x + x) / 2)} ${px((from.y + y) / 2 - bend)} ${px(x)} ${px(y)}`;
    return `${on ? `<path d="${curve}"/>` : ''}<circle class="${on ? 'linked' : ''}" cx="${px(x)}" cy="${px(y)}" r="13"/>`;
  });
  setAttribute(svg, 'data-linked', String(linked.length));
  svg.innerHTML = `${shapes.join('')}<circle class="plate" cx="${px(from.x)}" cy="${px(from.y)}" r="6"/>`;
}
