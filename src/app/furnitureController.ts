import { userMessage } from '../errorMessage';
import { pointInPolygon } from '../model/geometry';
import type { Point2, Room } from '../model/types';
import { escapeHtml as esc } from '../ui/format';
import { furnitureContextButtonClass } from '../ui/appTemplate';
import { FurnitureLayer, type FurnitureOverlays } from '../furniture/layer';
import { furnitureFinishes } from '../scene/materials';
import type { FurnitureViewState } from '../furniture/viewState';
import type { Placeable } from '../furniture/catalogueEntries';
import { FurniturePanel } from '../furniture/panel';
import { hangOnWall, hangsOnWall } from '../furniture/wallMount';
import { furniturePicture } from '../furniture/thumbnail';
import { STALE_MESSAGE } from '../furniture/layouts';
import {
  FurnitureSession,
  FurnitureSessions,
  MemoryLayoutStore,
  sessionKey,
  type Result,
} from '../furniture/session';
import { localLayoutStore } from './layoutStore';
import { ArrangementPanel } from '../ui/arrangementPanel';
import { FurnitureClipboard } from '../furniture/clipboard';
import { chairsAroundTable } from '../furniture/categories/tables/chairs';
import { offersAction } from '../furniture/categories/models';
import { wallLamps } from '../furniture/categories/wall-light/model';
import { plateTargets } from '../furniture/categories/wall-plate/controls';
import { snapDraggedFurniture, defaultSnapSettings } from '../furniture/arrangement';
import { FurnitureHistory, type FurnitureItem, type FurnitureSection } from '../furniture/model';
import { checkFurniture } from '../furniture/checks';
import { placementLevel } from '../furniture/placement';
import {
  flipAgainstPartition,
  moveFurnitureBetweenLevels,
  moveFurnitureToRoom,
  partitionBehind,
} from '../furniture/roomMove';
import { constrainGroupDrag, groupMembers } from '../furniture/groups';
import { activeButton, closeDialog, el, holdWalk, openDialog, toast } from './dom';
import {
  placingEntry,
  placingFurniture,
  placingKey,
  startPlacing,
  stopPlacing,
  wireFurniturePlacing,
} from './furniturePlacing';
import { setDisabled, setHidden, setText, setTitle } from '../ui/domWrites';
import { app, READ_ONLY_TOAST } from './state';
import { setMode, setSidebarTab, syncDisplayControls } from './viewChrome';
import { loadLevel } from './projectView';
import { scheduleLinkHashUpdate } from './shareLinkSync';
import { forgetPlanHistory } from './planHistory';
import {
  armedPart,
  armPlanPart,
  drawingToolArmed,
  ownedProject,
  putDownPart,
  restorePlan,
} from './planEditBar';
import {
  linkingKey,
  linkingPlate,
  linkingPost,
  startLinking,
  stopLinking,
  wirePlateLinking,
} from './plateLinking';
import { promptDuplicateDemo } from './projectLibrary';
import { editLight } from './lightEditing';
import { clearPlanSelection, planSelectionKey } from './planSelection';
import { closePlanSettings } from './planSettings';
import { clearSiteSelection } from './siteEditing';
import { borrowSidebar, returnSidebar } from './sidebarLoan';
import { forgetEditOrder, furnitureStepsFirst, recordEdit, recordStep } from './editOrder';

/*
 * The furniture of the displayed level: wires its `FurnitureSession` (items, Sections, history,
 * saving) to the selection, scene layer and panels, and turns refusals into toasts.
 */

// Before the first mount the session holds nothing and writes nowhere.
let session = new FurnitureSession(new FurnitureHistory(), new MemoryLayoutStore(), () =>
  furnitureLevel(),
);
const sessions = new FurnitureSessions();
const furnitureClipboard = new FurnitureClipboard();
let arrangementPanel: ArrangementPanel | undefined;
let arrangedIds: string[] = [];
let snapSettings = { ...defaultSnapSettings };
let magnetSuspended = false;
let furnitureLayer: FurnitureLayer | undefined;
let furnishedLevel = '';
/** Levels left in the present scene, still built; only the last one is kept. */
const restingLayers = new Map<string, FurnitureLayer>();
let furniturePanel: FurniturePanel | undefined;
let selectedFurnitureId: string | undefined;
let furnitureContextItem: FurnitureItem | undefined;
let furnitureContextMembers: FurnitureItem[] = [];
let previewFurniture: FurnitureItem[] | undefined;
let draggingFurniture = false;
let endGesture: (() => void) | undefined;
let overlays: FurnitureOverlays = { distances: true, clearances: false, openings: false };

/** The displayed level as the furniture rules read it: the ground floor reaches the plot. */
const furnitureLevel = () => placementLevel(app.current, app.viewer.level);

/** The arrangement on screen, including an uncommitted drag preview. */
export function currentFurniture() {
  return previewFurniture ?? session.items;
}

/** The committed arrangement of the displayed level: what is saved, exported and linked. */
export function committedFurniture() {
  return session.items;
}

export function setFurnitureView(state: FurnitureViewState) {
  // A visit starts free of settings; one paused by them resumes when it is left.
  if (state.mode === 'walk' && !openedInWalk) closeFurnitureEditor();
  if (state.mode !== 'walk' && openedInWalk) {
    openedInWalk = false;
    holdWalk(false);
  }
  furnitureLayer?.setView(state);
}

export function setFurnitureCirculation(visible: boolean) {
  furnitureLayer?.setCirculation(visible);
}

export function furnitureLabelObstacles(
  project: Parameters<FurnitureLayer['getLabelObstacles']>[0],
) {
  return furnitureLayer?.getLabelObstacles(project) ?? [];
}

export function setLayoutStatus(
  message = 'Aménagement sauvegardé sur cet ordinateur',
  unsaved = false,
  label?: string,
) {
  const count = app.layoutSession.unsavedProjectIds.length;
  setHidden(el('#backup-projects'), count === 0);
  el('#backup-count').textContent = '(' + count + ')';
  const status = el('#layout-status');
  // Stay silent when local saving works; surface only warnings or read-only mode.
  const visible = unsaved || Boolean(label);
  setHidden(status, !visible);
  status.textContent = visible ? (label ?? 'Non sauvegardé') : '';
  status.title = visible ? message : '';
  status.setAttribute('aria-label', visible ? message : '');
  status.classList.toggle('unsaved', unsaved);
}

function refreshLayoutStatus() {
  if (app.readOnlyLink) {
    setLayoutStatus(
      'Projet reçu en lecture seule · ajoutez-le à vos projets pour enregistrer',
      false,
      'Lecture seule',
    );
    return;
  }
  if (app.layoutSession.isStale(app.current.id)) {
    setLayoutStatus('Modifié dans un autre onglet · rechargez la page', true, 'À recharger');
    return;
  }
  setLayoutStatus();
}

function syncFurnitureTabCount(count: number) {
  el('#furniture-tab-count').textContent = String(count);
  const railBadge = document.querySelector<HTMLElement>('#rail-furniture-count');
  if (railBadge) {
    railBadge.textContent = String(count);
    setHidden(railBadge, count === 0);
  }
}

const currentSessionKey = () => sessionKey(app.current.id, app.viewer.level.id);

function syncFurniture() {
  if (stepping) recordStep(currentSessionKey(), stepping);
  else recordEdit(currentSessionKey());
  previewFurniture = undefined;
  if (!session.items.some((item) => item.id === selectedFurnitureId))
    selectedFurnitureId = undefined;
  const left = arrangedIds.filter((id) => session.items.some((item) => item.id === id));
  if (left.length === 1) selectedFurnitureId = left[0];
  if (session.items.length < 2) setChoosing(false);
  furnitureLayer?.setItems(session.items);
  furnitureLayer?.select(selectedFurnitureId);
  furnitureContextItem = session.items.find((item) => item.id === selectedFurnitureId);
  furnitureContextMembers = furnitureContextItem?.groupId
    ? session.items.filter((item) => item.groupId === furnitureContextItem!.groupId)
    : [];
  showChosen(left);
  furniturePanel?.render();
  syncFurnitureTabCount(session.items.length);
  refreshLayoutStatus();
  scheduleLinkHashUpdate();
  if (linkingPlate()) syncDisplayControls();
}

/** Another tab has written this project: no more changes here. */
function furnitureStale(): boolean {
  if (!app.current || !app.layoutSession.isStale(app.current.id)) return false;
  toast(STALE_MESSAGE);
  return true;
}

/** Turns a session result into a toast, and puts the screen back on the committed layout. */
function report(result: Result): boolean {
  if (result.ok) {
    if (result.warning) toast(result.warning);
    return true;
  }
  previewFurniture = undefined;
  furnitureLayer?.setItems(session.items);
  furniturePanel?.render();
  toast(result.message);
  return false;
}

let stepping: 'undo' | 'redo' | undefined;

function stepFurniture(direction: 'undo' | 'redo') {
  if (!(direction === 'undo' ? session.canUndo : session.canRedo)) return;
  stepping = direction;
  try {
    report(direction === 'undo' ? session.undo() : session.redo());
  } finally {
    stepping = undefined;
  }
}
const undoFurniture = () => stepFurniture('undo');
const redoFurniture = () => stepFurniture('redo');

function commitFurniture(items: FurnitureItem[], sections?: FurnitureSection[]): boolean {
  return report(session.commit(items, sections));
}

function updateFurniture(item: FurnitureItem) {
  return report(session.update(item));
}

function rotateSelectedFurniture(degrees: number) {
  const item = currentFurniture().find((candidate) => candidate.id === selectedFurnitureId);
  if (!item || item.locked || app.viewer.mode === 'walk' || app.viewer.exteriorView) return;
  updateFurniture({ ...item, rotation: item.rotation + (degrees * Math.PI) / 180 });
}

const hereRoom = () =>
  app.selectedRoom ??
  app.viewer.level.rooms.find((room) => pointInPolygon(herePosition(), room.polygon));
const herePosition = (): Point2 =>
  app.selectedRoom?.viewpoint ?? app.selectedRoom?.label ?? app.viewer.level.spawn.position;

function placedToast(item: FurnitureItem, stays?: boolean) {
  toast(
    stays
      ? `« ${item.name} » : c’est posé. Échap pour finir, Ctrl Z pour enlever.`
      : app.display.furnitureLocked && app.viewer.mode === 'overview'
        ? `« ${item.name} » posé. Ctrl Z l’enlève.`
        : `« ${item.name} » posé. Glissez-le pour ajuster, Ctrl Z l’enlève.`,
  );
}

function addPiece(item: FurnitureItem, stays?: boolean, fallbackRoom?: Room) {
  // Its place on the wall was checked under the pointer: looking for another would take it off.
  if (hangsOnWall(item)) {
    if (!commitFurniture([...session.items, item])) return false;
    selectFurniture(item.id);
  } else {
    const result = session.add(item, fallbackRoom);
    if (!report(result) || !result.ok) return false;
    selectFurniture(result.ids![0]);
  }
  placedToast(item, stays);
  return true;
}

/** Without a pointer: in the chosen room, or the one the visitor would start in. */
function addPieceHere(item: FurnitureItem, stays?: boolean) {
  const at = herePosition();
  if (!hangsOnWall(item)) return addPiece({ ...item, position: [...at] }, stays, app.selectedRoom);
  const room = hereRoom();
  const hung = room && hangOnWall(item, furnitureLevel(), currentFurniture(), at, room);
  if (hung) return addPiece(hung, stays);
  toast('Aucun mur libre dans cette pièce.');
  return false;
}

function duplicateFurniture(id: string) {
  const result = session.duplicate(id);
  if (report(result) && result.ok && result.ids) selectFurniture(result.ids[0]);
}

function placeFurnitureCopies(copies: FurnitureItem[]) {
  const result = session.placeCopies(copies);
  if (report(result) && result.ok && result.ids) selectFurniture(result.ids[0]);
}

/** « Déplacer vers… »: moves a piece (and its linked group) into another room or level. */
function openMoveToRoom(id: string) {
  if (app.readOnlyLink) {
    toast(READ_ONLY_TOAST);
    return;
  }
  const item = currentFurniture().find((candidate) => candidate.id === id);
  if (!item) return;
  const level = furnitureLevel();
  const currentRoom = level.rooms.find((room) => pointInPolygon(item.position, room.polygon));
  const partition = partitionBehind(item, level);
  const levels = app.current.levels;
  const multiLevel = levels.length > 1;
  const roomsHtml = levels
    .map((lvl) => {
      const walkable = lvl.rooms.filter((r) => r.kind !== 'unused');
      if (!walkable.length) return '';
      const heading = multiLevel ? `<h3 class="move-level-heading">${esc(lvl.name)}</h3>` : '';
      const buttons = walkable
        .map((room) => {
          const isCurrent = lvl.id === level.id && room.id === currentRoom?.id;
          return `<button type="button" class="btn move-room" data-variant="outline" data-move-level="${esc(lvl.id)}" data-move-room="${esc(room.id)}"${isCurrent ? ' disabled title="Le meuble est déjà dans cette pièce"' : ''}>${esc(room.name)}${isCurrent ? ' (pièce actuelle)' : ''}</button>`;
        })
        .join('');
      return `${heading}<div class="move-room-list mb-2 mt-3.5 grid gap-2" role="group" aria-label="Pièces de ${esc(lvl.name)}">${buttons}</div>`;
    })
    .join('');
  openDialog(
    'Déplacer le meuble',
    `<h2>Déplacer « ${esc(item.name)} » vers…</h2><p>Le meuble garde ses dimensions et prend la place libre de la pièce la plus proche de sa position actuelle. Un meuble lié emmène son ensemble. Vous pouvez aussi le glisser directement dans une autre pièce.</p>${
      partition
        ? '<button type="button" id="flip-partition" class="btn move-room" data-variant="outline">Retourner contre l’autre face de la cloison</button>'
        : ''
    }${roomsHtml ? `<div id="move-room-lists">${roomsHtml}</div>` : '<p>Cette maison ne décrit aucune pièce.</p>'}<p id="move-room-status" role="status" class="min-h-[1.4em] text-[13px] text-[var(--warning)]"></p><div class="mt-[21px] flex flex-wrap items-center justify-between gap-3"><button type="button" id="cancel-move-room" class="btn text-button" data-variant="outline">Annuler</button></div>`,
  );
  el('#cancel-move-room').addEventListener('click', closeDialog);
  document.querySelector('#flip-partition')?.addEventListener('click', () => {
    const result = flipAgainstPartition(currentFurniture(), level, id);
    if (!result.ok) {
      el('#move-room-status').textContent = result.reason;
      return;
    }
    if (!commitFurniture(result.items)) return;
    closeDialog();
    selectFurniture(id);
    toast('Meuble retourné contre l’autre face de la cloison. Annulez avec Ctrl Z.');
  });
  // The list container is freshly built per dialog, so its listener never piles up.
  document.querySelector('#move-room-lists')?.addEventListener('click', async (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-move-room]');
    if (!button || button.disabled) return;
    const targetLevelId = button.dataset.moveLevel ?? level.id;
    const targetRoomId = button.dataset.moveRoom!;
    if (targetLevelId === level.id) {
      const room = level.rooms.find((candidate) => candidate.id === targetRoomId);
      const result = moveFurnitureToRoom(currentFurniture(), level, id, targetRoomId);
      if (!result.ok) {
        el('#move-room-status').textContent = result.reason;
        return;
      }
      if (!commitFurniture(result.items)) return;
      closeDialog();
      selectFurniture(id);
      toast(`Meuble déplacé dans « ${room?.name ?? 'cette pièce'} ». Annulez avec Ctrl Z.`);
      return;
    }
    if (furnitureStale()) return;
    const destLevel = levels.find((candidate) => candidate.id === targetLevelId);
    if (!destLevel) return;
    const destPlacement = placementLevel(app.current, destLevel);
    const destItems = app.layoutSession.load(app.current.id, destLevel.id);
    const destSections = app.layoutSession.loadSections(app.current.id, destLevel.id);
    const result = moveFurnitureBetweenLevels(
      currentFurniture(),
      destItems,
      destPlacement,
      id,
      targetRoomId,
      session.sections,
      destSections,
    );
    if (!result.ok) {
      el('#move-room-status').textContent = result.reason;
      return;
    }
    const landed = new Set(destItems.map((candidate) => candidate.id));
    const transfer = {
      levelId: destLevel.id,
      items: result.targetItems.filter((candidate) => !landed.has(candidate.id)),
    };
    if (!report(session.commit(result.sourceItems, undefined, transfer))) return;
    const room = destLevel.rooms.find((candidate) => candidate.id === targetRoomId);
    closeDialog();
    if (!(await loadLevel(destLevel.id))) return;
    selectFurniture(id);
    toast(`Meuble déplacé au niveau « ${destLevel.name} » (${room?.name ?? 'pièce cible'}).`);
  });
}

function openTableChairs() {
  const tableId = selectedFurnitureId;
  if (
    !currentFurniture().some(
      (item) => item.id === tableId && offersAction(item.kind, 'table-chairs'),
    )
  )
    return;
  openDialog(
    'Chaises autour de la table',
    `<h2>Installer des chaises</h2><p>Ajoutez des chaises orientées vers la table, réparties sur ses quatre côtés. Les meubles existants restent en place.</p><form id="table-chairs-form"><div class="furniture-field-grid two"><label class="furniture-field">Nombre de chaises<input name="count" class="input" type="number" min="1" max="16" step="1" value="8" required></label><label class="furniture-field">Écart à la table <span>cm</span><input name="gap" class="input" type="number" min="0" max="100" step="1" value="5" required></label><label class="furniture-field">Largeur d’une chaise <span>cm</span><input name="width" class="input" type="number" min="5" max="2000" step="0.1" value="45" required></label><label class="furniture-field">Profondeur d’une chaise <span>cm</span><input name="depth" class="input" type="number" min="5" max="2000" step="0.1" value="50" required></label></div><label class="furniture-lock"><input name="linked" class="input" type="checkbox" checked> Lier les chaises à la table</label><p id="table-chairs-status" role="status" class="min-h-[1.4em] text-[13px] text-[var(--warning)] empty:hidden"></p><div class="mt-[21px] flex flex-wrap items-center justify-between gap-3"><button type="button" id="cancel-table-chairs" class="btn text-button" data-variant="outline">Annuler</button><button type="submit" class="btn primary-button">Ajouter les chaises</button></div></form>`,
  );
  el('#cancel-table-chairs').addEventListener('click', closeDialog);
  el('#table-chairs-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    try {
      const next = chairsAroundTable(
        currentFurniture(),
        tableId!,
        Number(data.get('count')),
        furnitureLevel(),
        {
          width: Number(data.get('width')) / 100,
          depth: Number(data.get('depth')) / 100,
          gap: Number(data.get('gap')) / 100,
          linked: data.get('linked') === 'on',
        },
      );
      if (!commitFurniture(next)) throw new Error('Les chaises ne peuvent pas être placées ici.');
      closeDialog();
      toast('Chaises ajoutées. Ctrl Z annule l’ensemble.');
    } catch (error) {
      el('#table-chairs-status').textContent = userMessage(error, 'Ajout impossible.');
    }
  });
}

/** The floating bar over the selected piece; called on every frame, writes only when shown. */
export function updateFurnitureContext() {
  const toolbar = el('#furniture-context-toolbar');
  const item = furnitureContextItem;
  const viewer = app.viewer;
  if (
    app.readOnlyLink ||
    !selectedFurnitureId ||
    !item ||
    viewer.mode === 'walk' ||
    viewer.exteriorView ||
    draggingFurniture ||
    placingFurniture() ||
    linkingPlate() ||
    viewer.measureMode ||
    viewer.goToMode ||
    document.querySelector('dialog[open]')
  ) {
    setHidden(toolbar, true);
    return;
  }
  // Called on every frame while a piece is selected: only changed values are written.
  setText(el('#furniture-context-name'), item.name);
  setHidden(el('#furniture-group-count'), furnitureContextMembers.length < 2);
  setText(el('#furniture-group-count'), `${furnitureContextMembers.length} liés`);
  setTitle(
    el('#furniture-context-name'),
    furnitureContextMembers.length > 1
      ? furnitureContextMembers.map((member) => member.name).join(' + ')
      : item.name,
  );
  const groupLocked = item.locked || furnitureContextMembers.some((member) => member.locked);
  toolbar
    .querySelectorAll<HTMLButtonElement>('[data-rotate-selected]')
    .forEach((button) => setDisabled(button, groupLocked));
  setDisabled(el<HTMLButtonElement>('#undo-selected-furniture'), !session.canUndo);
  setDisabled(el<HTMLButtonElement>('#redo-selected-furniture'), !session.canRedo);
  setHidden(el('#table-chairs'), !offersAction(item.kind, 'table-chairs'));
  setDisabled(el<HTMLButtonElement>('#move-selected-furniture'), groupLocked);
  const delBtn = el<HTMLButtonElement>('#delete-selected-furniture');
  setDisabled(delBtn, item.locked);
  setTitle(
    delBtn,
    item.locked ? 'Meuble verrouillé : déverrouillez-le pour le retirer' : 'Retirer le meuble',
  );
  setHidden(toolbar, false);
}

/** Clears the current furniture selection; returns true if a piece was selected. */
export function clearSelectedFurniture(): boolean {
  if (!selectedFurnitureId && !arrangedIds.length && !choosing) return false;
  setChoosing(false);
  selectFurniture(undefined);
  return true;
}

/** Two pieces or more chosen together; one is a plain selection. */
function showChosen(ids: string[]) {
  arrangedIds = ids.length > 1 ? ids : [];
  furnitureLayer?.choose(arrangedIds);
  const pane = document.querySelector('#arrangement-panel');
  const focused = pane?.contains(document.activeElement);
  arrangementPanel?.render();
  if (focused && !arrangedIds.length)
    document.querySelector<HTMLElement>('[data-furniture-action=choose]')?.focus();
}

/** On a touch screen, each press adds a piece as Maj + clic would. */
let choosing = false;
function setChoosing(on: boolean) {
  choosing = on;
  if (furnitureLayer) furnitureLayer.choosing = on;
}

/** Adds pieces, with their linked sets, to those chosen together; takes them out if all are in. */
function chooseMore(ids: string[]) {
  const items = currentFurniture();
  const sets = (of: string[]) =>
    new Set(of.flatMap((id) => groupMembers(items, id).map((member) => member.id)));
  const before = arrangedIds.length
    ? new Set(arrangedIds)
    : sets(selectedFurnitureId ? [selectedFurnitureId] : []);
  const pressed = sets(ids);
  const next = ids.every((id) => before.has(id))
    ? [...before].filter((id) => !pressed.has(id))
    : [...new Set([...before, ...pressed])];
  if (next.length > 1) {
    clearPlanSelection();
    clearSiteSelection();
  }
  showSelection(next.length === 1 ? next[0] : undefined, next);
}

export function selectFurniture(id: string | undefined, more = false) {
  if (id && more) {
    chooseMore([id]);
    return;
  }
  showSelection(id);
}

function showSelection(id: string | undefined, chosen: string[] = []) {
  if (id && app.viewer.exteriorView) setMode('overview');
  showChosen([]);
  selectedFurnitureId = id;
  if (id) {
    clearPlanSelection();
    clearSiteSelection();
  }
  furnitureContextItem = id ? currentFurniture().find((item) => item.id === id) : undefined;
  furnitureContextMembers = furnitureContextItem?.groupId
    ? currentFurniture().filter((item) => item.groupId === furnitureContextItem!.groupId)
    : [];
  furnitureLayer?.select(id);
  if (chosen.length) showChosen(chosen);
  furniturePanel?.render();
}

let openedInWalk = false;

function showInspector(open: boolean) {
  if (open) {
    openedInWalk = app.viewer.mode === 'walk';
    if (openedInWalk) holdWalk(true);
    borrowSidebar('furniture');
    setSidebarTab('furniture');
    return;
  }
  if (openedInWalk) holdWalk(false);
  openedInWalk = false;
  returnSidebar('furniture');
}

export function closeFurnitureEditor() {
  furniturePanel?.closeAll();
}

export function openFurnitureEditor(id: string) {
  if (app.readOnlyLink) {
    toast(READ_ONLY_TOAST);
    return;
  }
  selectFurniture(id);
  furniturePanel?.openEdit(id);
}

/** Releases the scene layer before the level or the project it belongs to goes away. */
export function unmountFurniture() {
  for (const layer of [furnitureLayer, ...restingLayers.values()]) layer?.dispose();
  restingLayers.clear();
  furnitureLayer = undefined;
}

/** Before another level's furniture is mounted in the same scene. */
export function restFurniture() {
  if (!furnitureLayer) return;
  furnitureLayer.rest();
  restingLayers.set(furnishedLevel, furnitureLayer);
  furnitureLayer = undefined;
}

/** The level's own layer when it was left built, else a new one. */
function layerOfLevel(): FurnitureLayer {
  const { viewer, current } = app;
  furnishedLevel = viewer.level.id;
  const kept = restingLayers.get(furnishedLevel);
  restingLayers.delete(furnishedLevel);
  for (const [id, layer] of [...restingLayers].slice(0, -1)) {
    layer.dispose();
    restingLayers.delete(id);
  }
  kept?.wake(furnitureLevel());
  return kept ?? new FurnitureLayer(viewer.scene, furnitureLevel(), current.site);
}

/** How long the last `mountFurniture` spent building the pieces, for the start-up report. */
export let furnitureBuildMs = 0;

/** Loads the furniture of the displayed level into a new scene layer and the panels. */
export function mountFurniture() {
  const { current, viewer, layoutSession } = app;
  let items: FurnitureItem[] = [];
  let sections: FurnitureSection[] = [];
  let restoreError = false;
  try {
    items = layoutSession.load(current.id, viewer.level.id);
    sections = layoutSession.loadSections(current.id, viewer.level.id);
  } catch (error) {
    restoreError = true;
    toast(userMessage(error, 'Aménagement illisible.'));
  }
  session = sessions.open(
    restoreError ? undefined : currentSessionKey(),
    { items, sections },
    localLayoutStore(current.id, viewer.level.id),
    furnitureLevel,
  );
  session.onChange(syncFurniture);
  selectedFurnitureId = undefined;
  previewFurniture = undefined;
  const buildStarted = performance.now();
  const finishes = furnitureFinishes(items);
  if (finishes.length) void app.prepareFinishes?.(finishes).then(() => viewer.requestRender());
  furnitureLayer = layerOfLevel();
  furnitureLayer.onLamps = (lamps) => viewer.setWallLamps(lamps);
  furnitureLayer.setItems(items);
  furnitureBuildMs = performance.now() - buildStarted;
  furnitureLayer.setOverlays(overlays);
  showChosen([]);
  setChoosing(false);
  furnitureLayer.setCirculation(app.display.circulation);
  furnitureLayer.onSelect = selectFurniture;
  furnitureLayer.onEdit = openFurnitureEditor;
  furnitureLayer.claims = (hit) => viewer.answersPost(hit);
  furnitureLayer.onDragBlocked = toast;
  furnitureLayer.onDropPreview = (room) =>
    toast(`Relâchez pour déposer le meuble dans « ${room.name} ».`);
  furnitureLayer.onDroppedInRoom = (room) =>
    toast(`Meuble déposé dans « ${room.name} ». Annulez avec Ctrl Z.`);
  furnitureLayer.snapPlacement = (item, candidates) =>
    snapDraggedFurniture(item, furnitureLevel(), candidates, snapSettings, !magnetSuspended);
  furnitureLayer.onDragState = (dragging) => {
    draggingFurniture = dragging;
    endGesture?.();
    endGesture = dragging ? app.viewer.beginGesture() : undefined;
  };
  furnitureLayer.onChange = (next, final) => {
    if (final) commitFurniture(next);
    else previewFurniture = next;
  };
  furniturePanel ??= createFurniturePanel();
  furniturePanel.render();
  arrangementPanel ??= new ArrangementPanel(el('#arrangement-panel'), {
    getItems: currentFurniture,
    getSections: () => session.sections,
    getSelectedIds: () => arrangedIds,
    getLevel: furnitureLevel,
    onApply: commitFurniture,
    onSelection: (ids) => {
      setChoosing(false);
      showChosen(ids);
      furniturePanel?.render();
    },
  });
  arrangementPanel.render();
  syncFurnitureTabCount(items.length);
  if (restoreError)
    setLayoutStatus('Aménagement non restauré · importez une sauvegarde', true, 'Non restauré');
  else refreshLayoutStatus();
}

const plateTargetsHere = () =>
  plateTargets(app.viewer.level, app.current.site, wallLamps(currentFurniture()));

/** The catalogue over whatever the left panel shows; `chosen` goes straight on the pointer. */
export function openCatalogue(chosen?: string, family?: string) {
  // Its settings, asked for and not shown yet, would take the panel back.
  clearPlanSelection();
  closePlanSettings();
  furniturePanel?.openAdd(undefined, chosen, family);
}

/** Marks the card on the pointer, whichever tool holds it. */
export const syncCatalogue = () => furniturePanel?.syncCatalogue();

function putOnPointer(chosen: Placeable) {
  if (chosen.part) armPlanPart(chosen.part);
  else startPlacing(chosen);
}

function createFurniturePanel() {
  return new FurniturePanel(el('#furniture-panel'), {
    getItems: currentFurniture,
    getSections: () => session.sections,
    getSelectedId: () => selectedFurnitureId,
    getLevel: furnitureLevel,
    getPlateTargets: plateTargetsHere,
    canUndo: () => session.canUndo,
    canRedo: () => session.canRedo,
    getPlacing: () => placingEntry() ?? armedPart(),
    getLinkingPost: linkingPost,
    onLinkPost: (id, post) => (post === undefined ? stopLinking() : startLinking(id, post)),
    onPlace: (chosen) => {
      if (app.readOnlyLink) toast(READ_ONLY_TOAST);
      else if (!chosen.item && !ownedProject())
        promptDuplicateDemo('plan', () => putOnPointer(chosen));
      else putOnPointer(chosen);
    },
    onStopPlacing: (closing) => (placingFurniture() ? stopPlacing() : putDownPart(closing)),
    drawPicture: (item, width, height) => furniturePicture(app.viewer.engine, item, width, height),
    onApplyDraft: (items, selectedId, sections) => {
      if (!report(session.applyDraft(items, sections))) return false;
      if (selectedId !== selectedFurnitureId) selectFurniture(selectedId);
      return true;
    },
    onCommitLayout: commitFurniture,
    onSelect: selectFurniture,
    getChosenIds: () => arrangedIds,
    onChoose: chooseMore,
    isChoosing: () => choosing,
    onChoosing: (on) => {
      if (on) setChoosing(true);
      else clearSelectedFurniture();
      furniturePanel?.render();
    },
    onEdit: openFurnitureEditor,
    getLights: () => app.viewer.level.lights,
    onEditLight: (id) => {
      if (app.readOnlyLink) toast(READ_ONLY_TOAST);
      else if (ownedProject()) editLight(id);
      else promptDuplicateDemo('plan', () => editLight(id));
    },
    onUndo: undoFurniture,
    onRedo: redoFurniture,
    getChecks: () =>
      checkFurniture(currentFurniture(), furnitureLevel()).filter(
        (issue) =>
          (overlays.clearances || issue.code !== 'clearance') &&
          (overlays.openings || issue.code !== 'opening'),
      ),
    onToast: toast,
    onInspect: showInspector,
    onPreview: (items) => {
      previewFurniture = items;
      furnitureLayer?.setItems(items ?? session.items);
    },
  });
}

export function clearProjectHistories(projectId: string) {
  sessions.forgetProject(projectId);
  forgetPlanHistory(projectId);
  forgetEditOrder(projectId);
}

/** « Affichage et réglages »: the marks around the selected piece, and the grid it is dragged on. */
function wireFurnitureAids() {
  for (const chip of document.querySelectorAll<HTMLElement>('[data-furniture-overlay]'))
    chip.addEventListener('click', () => {
      const name = chip.dataset.furnitureOverlay as keyof FurnitureOverlays;
      overlays = { ...overlays, [name]: !overlays[name] };
      activeButton(`[data-furniture-overlay=${name}]`, overlays[name]);
      furnitureLayer?.setOverlays(overlays);
      furniturePanel?.render();
    });
  const [grid, size] = [
    el<HTMLInputElement>('#snap-grid'),
    el<HTMLInputElement>('#snap-grid-size'),
  ];
  const apply = () => {
    if (!size.reportValidity()) return;
    snapSettings = { grid: grid.checked, gridSize: size.valueAsNumber / 100 };
  };
  grid.addEventListener('change', apply);
  size.addEventListener('change', apply);
}

/** The floating bar over the selected piece, and the guard against closing with unsaved work. */
export function wireFurnitureToolbar() {
  wireFurniturePlacing({
    level: furnitureLevel,
    items: currentFurniture,
    snap: (item) =>
      snapDraggedFurniture(
        item,
        furnitureLevel(),
        [...currentFurniture(), item],
        snapSettings,
        !magnetSuspended,
      ).item,
    add: addPiece,
    addHere: addPieceHere,
    here: herePosition,
    hereName: () => hereRoom()?.name,
    ghost: (item) => {
      furnitureLayer?.setWaiting(item);
      app.viewer.requestRender();
    },
    onChange: syncCatalogue,
  });
  wirePlateLinking({
    selected: () => currentFurniture().find((item) => item.id === selectedFurnitureId),
    targets: plateTargetsHere,
    update: updateFurniture,
    onChange: () => furniturePanel?.syncLinking(),
  });
  wireFurnitureAids();
  const groupCount = document.createElement('span');
  groupCount.id = 'furniture-group-count';
  groupCount.className =
    'shrink-0 rounded-[var(--radius-pill)] bg-[var(--surface-soft)] px-[7px] py-[3px] text-[11px] font-semibold text-[var(--green)]';
  setHidden(groupCount, true);
  el('#furniture-context-name').insertAdjacentElement('afterend', groupCount);
  const chairsButton = document.createElement('button');
  chairsButton.id = 'table-chairs';
  chairsButton.type = 'button';
  chairsButton.className = furnitureContextButtonClass;
  setHidden(chairsButton, true);
  chairsButton.textContent = 'Chaises';
  chairsButton.title = 'Ajouter des chaises autour de la table';
  chairsButton.setAttribute('aria-label', chairsButton.title);
  el('#furniture-context-toolbar').insertBefore(chairsButton, el('#delete-selected-furniture'));
  chairsButton.addEventListener('click', openTableChairs);
  window.addEventListener('beforeunload', (event) => {
    if (!app.layoutSession.hasUnsaved) return;
    event.preventDefault();
    event.returnValue = '';
  });
  el('#edit-selected-furniture').addEventListener('click', () => {
    if (selectedFurnitureId) openFurnitureEditor(selectedFurnitureId);
  });
  el('#duplicate-selected-furniture').addEventListener('click', () => {
    if (selectedFurnitureId) duplicateFurniture(selectedFurnitureId);
  });
  el('#move-selected-furniture').addEventListener('click', () => {
    if (selectedFurnitureId) openMoveToRoom(selectedFurnitureId);
  });
  el('#delete-selected-furniture').addEventListener('click', () => {
    if (!selectedFurnitureId) return;
    const item = currentFurniture().find((candidate) => candidate.id === selectedFurnitureId);
    if (!item) return;
    if (item.locked) {
      toast(`« ${item.name} » est verrouillé. Déverrouillez-le pour le supprimer.`);
      return;
    }
    if (report(session.remove(item.id)))
      toast('Meuble retiré. Annulez depuis Meubles ou avec Ctrl Z.');
  });
  document
    .querySelectorAll<HTMLButtonElement>('[data-rotate-selected]')
    .forEach((button) =>
      button.addEventListener('click', () =>
        rotateSelectedFurniture(Number(button.dataset.rotateSelected)),
      ),
    );
  el('#undo-selected-furniture').addEventListener('click', undoFurniture);
  el('#redo-selected-furniture').addEventListener('click', redoFurniture);
}

/** Copy/paste, undo/redo, delete, arrow nudges and R rotation of the selected piece. */
export function wireFurnitureShortcuts() {
  // Snapping is suspended by holding Alt while dragging; no effect elsewhere.
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Alt') return;
    magnetSuspended = true;
    if (draggingFurniture) event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    if (event.key !== 'Alt') return;
    magnetSuspended = false;
    if (draggingFurniture) event.preventDefault();
  });
  window.addEventListener('blur', () => {
    magnetSuspended = false;
  });
  window.addEventListener('keydown', handleFurnitureKey, true);
}

function handleFurnitureKey(event: KeyboardEvent) {
  const viewer = app.viewer;
  if (
    draggingFurniture ||
    document.querySelector('dialog[open]') ||
    (event.target instanceof HTMLElement &&
      (event.target.closest('input,textarea,select') || event.target.isContentEditable))
  )
    return;
  if (placingKey(event) || linkingKey(event)) {
    event.preventDefault();
    event.stopImmediatePropagation();
    return;
  }
  const modifier = event.ctrlKey || event.metaKey;
  const shortcut = event.key.toLowerCase();
  const direction =
    modifier && !event.altKey && ['z', 'y'].includes(shortcut)
      ? shortcut === 'y' || event.shiftKey
        ? 'redo'
        : 'undo'
      : undefined;
  const furnitureStep =
    direction &&
    (direction === 'undo' ? session.canUndo : session.canRedo) &&
    furnitureStepsFirst(currentSessionKey(), direction);
  // While « Modifier le plan » is open, undo, Delete and Esc act on the plan first, unless the
  // last edit was to the furniture.
  if (!furnitureStep && planSelectionKey(event)) {
    event.preventDefault();
    event.stopImmediatePropagation();
    return;
  }
  if (
    modifier &&
    !event.altKey &&
    !event.shiftKey &&
    viewer.mode !== 'walk' &&
    !viewer.exteriorView
  ) {
    if (shortcut === 'c') {
      const item = currentFurniture().find((item) => item.id === selectedFurnitureId);
      if (item && !window.getSelection()?.toString()) {
        event.preventDefault();
        event.stopImmediatePropagation();
        furnitureClipboard.copy(item);
        toast('Meuble copié. Ctrl V pour le coller.');
        return;
      }
    } else if (shortcut === 'v') {
      const copy = furnitureClipboard.paste();
      if (copy) {
        event.preventDefault();
        event.stopImmediatePropagation();
        placeFurnitureCopies([copy]);
        return;
      }
    }
  }
  if (direction) {
    event.preventDefault();
    event.stopImmediatePropagation();
    // The last edit was to the plan, a ceiling light for one: its history does not need its bar.
    if (!furnitureStep && viewer.mode !== 'walk' && !viewer.exteriorView && restorePlan(direction))
      return;
    stepFurniture(direction);
    return;
  }
  if (viewer.mode === 'walk' || viewer.exteriorView || drawingToolArmed() || placingFurniture())
    return;
  if (linkingPlate()) return;
  const item = currentFurniture().find((candidate) => candidate.id === selectedFurnitureId);
  if (!item) return;
  if (
    event.target instanceof HTMLElement &&
    event.target.closest('button,a,summary,[role=tab],#navigation-panel') &&
    !event.target.closest('#furniture-context-toolbar,[data-furniture-select]')
  )
    return;
  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (item.locked) {
      if (!event.repeat)
        toast(`« ${item.name} » est verrouillé. Déverrouillez-le pour le supprimer.`);
    } else report(session.remove(item.id));
    return;
  }
  if (item.locked) {
    if (!event.repeat && (event.code.startsWith('Arrow') || shortcut === 'r'))
      toast(`« ${item.name} » est verrouillé. Déverrouillez-le pour le déplacer.`);
    return;
  }
  const step = event.shiftKey ? 0.1 : 0.01;
  const delta: Record<string, [number, number]> = {
    ArrowLeft: [-step, 0],
    ArrowRight: [step, 0],
    ArrowUp: [0, -step],
    ArrowDown: [0, step],
  };
  if (delta[event.code]) {
    event.preventDefault();
    event.stopImmediatePropagation();
    const d = delta[event.code];
    try {
      const next = constrainGroupDrag(
        currentFurniture(),
        item.id,
        [item.position[0] + d[0], item.position[1] + d[1]],
        furnitureLevel(),
      );
      const moved = next.find((member) => member.id === item.id)!;
      if (
        Math.hypot(moved.position[0] - item.position[0], moved.position[1] - item.position[1]) <
        1e-7
      ) {
        if (!event.repeat) toast('Déplacement bloqué par le bâtiment ou un meuble de l’ensemble.');
      } else commitFurniture(next);
    } catch (error) {
      if (!event.repeat) toast(userMessage(error, 'Déplacement impossible.'));
    }
  } else if (shortcut === 'r' && !modifier) {
    event.preventDefault();
    updateFurniture({
      ...item,
      rotation: item.rotation + ((event.shiftKey ? -1 : 1) * Math.PI) / 12,
    });
  }
}
