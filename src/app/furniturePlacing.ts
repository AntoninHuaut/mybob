import { findFurniturePlacement } from '../furniture/placement';
import { localToWorld } from '../furniture/localFrame';
import type { FurnitureItem } from '../furniture/model';
import { planSymbolLines } from '../furniture/planSymbols';
import { pointInPolygon } from '../model/geometry';
import type { Level, Point2 } from '../model/types';
import type { PlanPointerKind } from '../scene/viewer';
import { setHidden, setText } from '../ui/domWrites';
import { el } from './dom';
import { passageToolActive, setPassageTool } from './passageTool';
import { drawingToolArmed, setPlanTool } from './planEditBar';
import { setSiteTool, siteEditOpen } from './siteEditing';
import { app } from './state';
import { setMode, syncDisplayControls } from './viewChrome';

/** What the displayed arrangement offers a piece waiting for its place. */
export interface PlacingHost {
  level(): Level;
  items(): FurnitureItem[];
  /** The piece against the wall or the neighbour it is close to. */
  snap(item: FurnitureItem): FurnitureItem;
  add(item: FurnitureItem): boolean;
  /** Adds the piece where there is room for it, without a pointer. */
  addHere(item: FurnitureItem): boolean;
  /** The room `addHere` looks in first. */
  hereName(): string | undefined;
  /** Shows the piece in Vue 3D where a click would leave it. */
  ghost(item: FurnitureItem | undefined): void;
  /** A piece starts or stops waiting. */
  onChange(): void;
}

let host: PlacingHost;
let waiting: { item: FurnitureItem; shownIn: string } | undefined;
let at: Point2 | undefined;
/** Where a click would leave the piece; none when it does not fit in the room under the pointer. */
let landing: FurnitureItem | undefined;
/** The switch to Plan may take a moment: only leaving the view afterwards gives up. */
let viewSeen = false;
let ghosted = false;
let planSeen = false;

export const placingFurniture = () => !!waiting;
export const placingKind = () => waiting?.item.kind;

/** Vue 3D and Plan both show the floor a piece stands on; Visite and maison fermée do not. */
const floorShown = () => app.viewer.mode !== 'walk' && !app.viewer.exteriorView;

export function wireFurniturePlacing(placingHost: PlacingHost) {
  host = placingHost;
  el('#placing-turn').addEventListener('click', turn);
  el('#placing-here').addEventListener('click', () => {
    const item = waiting?.item;
    if (item && host.addHere(item)) stopPlacing();
  });
  el('#placing-end').addEventListener('click', () => stopPlacing());
}

/** The piece follows the pointer, in Vue 3D or Plan, until a click sets it down. */
export function startPlacing(item: FurnitureItem) {
  if (app.viewer.measureMode) app.viewer.setMeasureMode(false);
  if (app.viewer.goToMode) app.viewer.setGoToMode(false);
  setPassageTool(false);
  waiting = { item, shownIn: shownLevel() };
  at = landing = undefined;
  viewSeen = planSeen = false;
  if (!floorShown()) setMode('plan');
  syncDisplayControls();
  host.onChange();
}

export function stopPlacing() {
  forget();
  syncDisplayControls();
}

function forget() {
  waiting = at = landing = undefined;
  host.onChange();
}

function turn() {
  if (!waiting) return;
  waiting.item = { ...waiting.item, rotation: waiting.item.rotation - Math.PI / 2 };
  aim(at);
}

/** R turns the waiting piece, Échap gives it up; true when used. */
export function placingKey(event: KeyboardEvent): boolean {
  if (!waiting || event.ctrlKey || event.metaKey || event.altKey) return false;
  if (event.key === 'Escape') stopPlacing();
  else if (event.key.toLowerCase() === 'r') turn();
  else return false;
  return true;
}

function aim(point: Point2 | undefined) {
  at = point;
  landing = undefined;
  if (waiting && at) {
    const level = host.level();
    const room = level.rooms.find((candidate) => pointInPolygon(at!, candidate.polygon));
    const wanted = host.snap({ ...waiting.item, position: at });
    const found = findFurniturePlacement(wanted, level, host.items(), room);
    // Outside every room the search would send the piece anywhere in the house.
    const still = found && found.position.every((v, i) => Math.abs(v - wanted.position[i]) < 1e-6);
    if (room || still) landing = found;
  }
  syncPlacing();
}

export function placingPointer(type: PlanPointerKind, point: Point2, event: PointerEvent) {
  if (type === 'move') {
    // A drag turns or moves the view.
    if (event.buttons) return false;
    aim(point);
    return false;
  }
  if (type !== 'tap' || event.button !== 0) return false;
  aim(point);
  const placed = landing;
  if (placed && waiting && host.add(placed)) stopPlacing();
  return true;
}

const shownLevel = () => `${app.current.id}/${app.viewer.level.id}`;

/** The visitor turned to something else since: a visit, another level or tool. */
const abandoned = () =>
  waiting?.shownIn !== shownLevel() ||
  (viewSeen && !floorShown()) ||
  app.viewer.measureMode ||
  app.viewer.goToMode ||
  passageToolActive() ||
  (planSeen && drawingToolArmed());

/** Before the pointer is handed out: a tool chosen since takes it. */
export function dropAbandonedPiece() {
  viewSeen ||= floorShown();
  if (waiting && abandoned()) forget();
}

export function syncPlacing() {
  if (waiting && !planSeen && app.viewer.mode === 'plan') {
    planSeen = true;
    // Only now: the Plan tools refuse to change from another view.
    if (siteEditOpen()) setSiteTool('select');
    else setPlanTool('select');
  }
  dropAbandonedPiece();
  setHidden(el('#placing-bar'), !waiting);
  if (waiting) {
    const refused = !!at && !landing;
    const status = el('#placing-status');
    setText(
      status,
      refused
        ? `Pas de place ici pour « ${waiting.item.name} ».`
        : `Cliquez où poser « ${waiting.item.name} ».`,
    );
    status.toggleAttribute('data-refused', refused);
    const room = host.hereName();
    setHidden(el('#placing-here'), !room);
    setText(el('#placing-here'), `Poser dans « ${room} »`);
  }
  // In Vue 3D the piece itself shows where it would stand; the outline, that it does not fit.
  const solid = app.viewer.mode === 'overview' ? landing : undefined;
  if (solid || ghosted) host.ghost(solid);
  ghosted = !!solid;
  renderPlacing();
}

export function renderPlacing() {
  const svg = el('#placing-overlay');
  const shown = waiting && at && !ghosted && (landing ?? { ...waiting.item, position: at });
  svg.toggleAttribute('hidden', !shown);
  if (!shown) return;
  const project = app.viewer.projector();
  svg.classList.toggle('refused', !landing);
  svg.innerHTML = planSymbolLines(shown)
    .map((line) => {
      const points = line.map(([x, z]) => {
        const { x: px, y: py } = project(localToWorld(shown, x, z), 0);
        return `${px.toFixed(1)},${py.toFixed(1)}`;
      });
      return `<polyline points="${points.join(' ')}"/>`;
    })
    .join('');
}
