import { userMessage } from '../errorMessage';
import type { Placeable } from '../furniture/catalogueEntries';
import { findFurniturePlacement } from '../furniture/placement';
import { localToWorld } from '../furniture/localFrame';
import { hangOnWall, hangsOnWall } from '../furniture/wallMount';
import type { FurnitureItem } from '../furniture/model';
import { planSymbolLines } from '../furniture/planSymbols';
import { ceilingHeightAt } from '../model/ceiling';
import { pointInPolygon } from '../model/geometry';
import { LIGHT_RADIUS, lightAt, placeLight } from '../model/light';
import type { Level, Point2 } from '../model/types';
import type { PlanPointerKind } from '../scene/viewer';
import { setAttribute, setHidden, setText, setTitle } from '../ui/domWrites';
import { el, toast } from './dom';
import { passageToolActive, setPassageTool } from './passageTool';
import { drawingToolArmed, ownedProject, setPlanTool } from './planEditBar';
import { applyPlanEdit } from './planHistory';
import { clearPlanSelection } from './planSelection';
import { snapPoint } from './pointTool';
import { selectRoom } from './projectView';
import { setSiteTool, siteEditOpen } from './siteEditing';
import { app } from './state';
import { setMode, syncDisplayControls } from './viewChrome';

/** What the displayed arrangement offers a piece waiting for its place. */
export interface PlacingHost {
  level(): Level;
  items(): FurnitureItem[];
  /** The piece against the wall or the neighbour it is close to. */
  snap(item: FurnitureItem): FurnitureItem;
  add(item: FurnitureItem, stays?: boolean): boolean;
  /** Adds the piece where there is room for it, without a pointer. */
  addHere(item: FurnitureItem, stays?: boolean): boolean;
  /** Where the visitor is, or the middle of the chosen room. */
  here(): Point2;
  /** The room `here` is in. */
  hereName(): string | undefined;
  /** Shows the piece in Vue 3D where a click would leave it. */
  ghost(item: FurnitureItem | undefined): void;
  /** A piece starts or stops waiting. */
  onChange(): void;
}

let host: PlacingHost;
let waiting: (Placeable & { shownIn: string }) | undefined;
let at: Point2 | undefined;
/** Where a click would leave the piece; none when it does not fit in the room under the pointer. */
let landing: FurnitureItem | undefined;
/** Why a click would be refused. */
let refusal = '';
/** The last click that placed something: a second one on the same spot is a double click. */
let dropped: { x: number; y: number; time: number } | undefined;
const DOUBLE_CLICK_MS = 400;
/** The switch to Plan may take a moment: only leaving the view afterwards gives up. */
let viewSeen = false;
let ghosted = false;
let planSeen = false;

export const placingFurniture = () => !!waiting;
export const placingEntry = () => waiting?.entry;

/** Vue 3D and Plan both show the floor a piece stands on; Visite and maison fermée do not. */
export const floorShown = () => app.viewer.mode !== 'walk' && !app.viewer.exteriorView;

export function wireFurniturePlacing(placingHost: PlacingHost) {
  host = placingHost;
  el('#placing-turn').addEventListener('click', turn);
  el('#placing-here').addEventListener('click', () => {
    if (!waiting) return;
    const { item, stays } = waiting;
    if (item ? host.addHere(item, stays) : addLightHere()) placed();
  });
  el('#placing-end').addEventListener('click', () => stopPlacing());
}

/** The piece follows the pointer, in Vue 3D or Plan, until a click sets it down. */
export function startPlacing(chosen: Placeable) {
  if (app.viewer.measureMode) app.viewer.setMeasureMode(false);
  if (app.viewer.goToMode) app.viewer.setGoToMode(false);
  setPassageTool(false);
  clearPlanSelection();
  waiting = { ...chosen, shownIn: shownLevel() };
  at = landing = dropped = undefined;
  refusal = '';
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
  refusal = '';
  host.onChange();
}

/** The next one of the same waits on the pointer, or the click ends it. */
function placed() {
  if (!waiting?.stays) {
    stopPlacing();
    return;
  }
  const { item } = waiting;
  if (item) waiting.item = { ...item, id: crypto.randomUUID() };
  at = landing = undefined;
  refusal = '';
  syncDisplayControls();
}

/** A ceiling light belongs to the plan: one step of its history. */
function addLight(position: Point2): boolean {
  const project = ownedProject();
  if (!project) return false;
  try {
    const { id } = app.viewer.level;
    applyPlanEdit(project, placeLight(project, id, position, crypto.randomUUID()));
    toast('Plafonnier posé. Échap pour finir, Ctrl Z l’enlève.');
    return true;
  } catch (error) {
    toast(userMessage(error, 'Pose du plafonnier impossible.'));
    return false;
  }
}

/** Saving the plan reloads the house: the chosen room and the focus are put back for the next one. */
function addLightHere(): boolean {
  const here = host.here();
  const refused = lightRefusal(here);
  if (refused) {
    toast(refused);
    return false;
  }
  const room = app.selectedRoom?.id;
  if (!addLight(here)) return false;
  if (room) selectRoom(room, false);
  el('#placing-here').focus({ preventScroll: true });
  return true;
}

/** What keeps a ceiling light from hanging there. */
function lightRefusal(position: Point2): string {
  if (lightAt(app.viewer.level, position)) return 'Un plafonnier est déjà là.';
  try {
    placeLight(app.current, app.viewer.level.id, position, 'light');
    return '';
  } catch (error) {
    return userMessage(error, 'Pas de plafond ici.');
  }
}

/** A quarter turn means nothing to what follows its wall or hangs from the ceiling. */
const turns = () => !!waiting?.item && !hangsOnWall(waiting.item);

function turn() {
  if (!waiting?.item || !turns()) return;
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
  refusal = '';
  if (waiting && at) {
    if (waiting.item) {
      landing = land(waiting.item, at);
      if (!landing)
        refusal = hangsOnWall(waiting.item)
          ? `Pas de mur libre ici pour « ${waiting.name} ».`
          : `Pas de place ici pour « ${waiting.name} ».`;
    } else refusal = lightRefusal(at);
  }
  syncPlacing();
}

function land(item: FurnitureItem, point: Point2): FurnitureItem | undefined {
  const level = host.level();
  if (hangsOnWall(item)) return hangOnWall(item, level, host.items(), point);
  const room = level.rooms.find((candidate) => pointInPolygon(point, candidate.polygon));
  const wanted = host.snap({ ...item, position: point });
  const found = findFurniturePlacement(wanted, level, host.items(), room);
  // Outside every room the search would send the piece anywhere in the house.
  const still = found?.position.every((v, i) => Math.abs(v - wanted.position[i]) < 1e-6);
  return room || still ? found : undefined;
}

export function placingPointer(type: PlanPointerKind, point: Point2, event: PointerEvent) {
  if (!waiting) return false;
  const target = waiting.item ? point : snapPoint(point, event.shiftKey);
  if (type === 'move') {
    // A drag turns or moves the view.
    if (event.buttons) return false;
    if (dropped && onDrop(event)) return false;
    dropped = undefined;
    aim(target);
    return false;
  }
  if (type !== 'tap' || event.button !== 0) return false;
  if (dropped && onDrop(event) && performance.now() - dropped.time < DOUBLE_CLICK_MS) return true;
  aim(target);
  if (refusal) return true;
  const { stays } = waiting;
  if (landing ? host.add(landing, stays) : addLight(target)) {
    dropped = { x: event.clientX, y: event.clientY, time: performance.now() };
    placed();
  }
  return true;
}

const onDrop = ({ clientX, clientY }: PointerEvent) =>
  Math.hypot(clientX - dropped!.x, clientY - dropped!.y) < 6;

export const shownLevel = () => `${app.current.id}/${app.viewer.level.id}`;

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
    const { name, stays } = waiting;
    const status = el('#placing-status');
    setText(status, refusal || `Cliquez où poser « ${name} ».${stays ? ' Échap pour finir.' : ''}`);
    status.toggleAttribute('data-refused', !!refusal);
    setHidden(el('#placing-turn'), !turns());
    const end = stays ? 'Terminer' : 'Ne pas poser ce meuble';
    setAttribute(el('#placing-end'), 'aria-label', end);
    setTitle(el('#placing-end'), `${end} (Échap)`);
    const room = host.hereName();
    setHidden(el('#placing-here'), !room);
    if (room) setText(el('#placing-here'), `Poser dans « ${room} »`);
  }
  // In Vue 3D the piece itself shows where it would stand; the outline, that it does not fit.
  const solid = app.viewer.mode === 'overview' ? landing : undefined;
  if (solid || ghosted) host.ghost(solid);
  ghosted = !!solid;
  renderPlacing();
}

export function renderPlacing() {
  const svg = el('#placing-overlay');
  const item = waiting?.item && at && !ghosted && (landing ?? { ...waiting.item, position: at });
  const light = waiting && !waiting.item ? at : undefined;
  svg.toggleAttribute('hidden', !item && !light);
  if (!item && !light) return;
  const project = app.viewer.projector();
  const at2d = (point: Point2, height = 0) => {
    const { x, y } = project(point, height);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  };
  svg.classList.toggle('refused', !!refusal);
  svg.innerHTML = (item ? itemLines(item) : lightLines(light!))
    .map((line) => `<polyline points="${line.map(([x, y, z]) => at2d([x, z], y)).join(' ')}"/>`)
    .join('');
}

type Point3 = [x: number, y: number, z: number];

const itemLines = (item: FurnitureItem): Point3[][] =>
  planSymbolLines(item).map((line) =>
    line.map(([x, z]) => {
      const [worldX, worldZ] = localToWorld(item, x, z);
      return [worldX, 0, worldZ];
    }),
  );

/** The crossed circle of an electrical plan; in Vue 3D, at the ceiling over a plumb line. */
function lightLines([x, z]: Point2): Point3[][] {
  const { level, mode } = app.viewer;
  const height = mode === 'overview' ? ceilingHeightAt(level, [x, z]) : 0;
  const radius = mode === 'overview' ? LIGHT_RADIUS * 1.6 : LIGHT_RADIUS;
  const rim = (turn: number): Point3 => {
    const angle = turn * 2 * Math.PI;
    return [x + Math.cos(angle) * radius, height, z + Math.sin(angle) * radius];
  };
  return [
    Array.from({ length: 25 }, (_, i) => rim(i / 24)),
    [rim(1 / 8), rim(5 / 8)],
    [rim(3 / 8), rim(7 / 8)],
    ...(height
      ? [
          [
            [x, 0, z],
            [x, height, z],
          ] as Point3[],
        ]
      : []),
  ];
}
