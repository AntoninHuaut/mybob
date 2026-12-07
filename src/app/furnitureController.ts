import { userMessage } from '../errorMessage';
import { pointInPolygon } from '../model/geometry';
import { escapeHtml as esc } from '../ui/format';
import { furnitureContextButtonClass } from '../ui/appTemplate';
import { FurnitureLayer, type FurnitureOverlays } from '../furniture/layer';
import type { FurnitureViewState } from '../furniture/viewState';
import { FurniturePanel } from '../furniture/panel';
import { STALE_MESSAGE } from '../furniture/variants';
import { VariantsPanel } from '../ui/variantsPanel';
import { ArrangementPanel } from '../ui/arrangementPanel';
import { FurnitureClipboard } from '../furniture/clipboard';
import { chairsAroundTable } from '../furniture/categories/tables/chairs';
import { offersAction } from '../furniture/categories/models';
import { snapDraggedFurniture, defaultSnapSettings } from '../furniture/arrangement';
import { FurnitureHistory, type FurnitureItem, type FurnitureSection } from '../furniture/model';
import { checkFurniture } from '../furniture/checks';
import {
  findFurniturePlacement,
  getBuildingPlacementIssues,
  placementLevel,
} from '../furniture/placement';
import {
  flipAgainstPartition,
  moveFurnitureBetweenLevels,
  moveFurnitureToRoom,
  partitionBehind,
} from '../furniture/roomMove';
import {
  applyFurnitureTransform,
  constrainGroupDrag,
  linkFurniture,
  removeFurnitureItem,
  unlinkFurniture,
} from '../furniture/groups';
import { closeDialog, el, openDialog, pauseForDialog, toast } from './dom';
import { setDisabled, setHidden, setText, setTitle } from '../ui/domWrites';
import { app, READ_ONLY_TOAST } from './state';
import { setMode, setSidebar, syncDisplayControls } from './viewChrome';
import { loadLevel } from './projectView';
import { scheduleLinkHashUpdate } from './shareLinkSync';
import { planSelectionKey } from './planSelection';

/*
 * The furniture of the displayed level: its undo history, selection, scene layer and panels.
 * Every change goes through `commitFurniture`, which checks the building constraints, records
 * the history step and saves the variant.
 */

let furnitureHistory = new FurnitureHistory();
const furnitureClipboard = new FurnitureClipboard();
const furnitureHistories = new Map<string, FurnitureHistory>();
let variantsPanel: VariantsPanel | undefined;
let arrangementPanel: ArrangementPanel | undefined;
let arrangedIds: string[] = [];
let snapSettings = { ...defaultSnapSettings };
let magnetSuspended = false;
let furnitureLayer: FurnitureLayer | undefined;
let furniturePanel: FurniturePanel | undefined;
let selectedFurnitureId: string | undefined;
let furnitureContextItem: FurnitureItem | undefined;
let furnitureContextMembers: FurnitureItem[] = [];
let previewFurniture: FurnitureItem[] | undefined;
let draggingFurniture = false;
let overlays: FurnitureOverlays = { distances: true, clearances: false, openings: false };

/** The displayed level as the furniture rules read it: the ground floor reaches the plot. */
const furnitureLevel = () => placementLevel(app.current, app.viewer.level);

/** The arrangement on screen, including an uncommitted drag preview. */
export function currentFurniture() {
  return previewFurniture ?? furnitureHistory.items;
}

/** The committed arrangement of the displayed level: what is saved, exported and linked. */
export function committedFurniture() {
  return furnitureHistory.items;
}

export function setFurnitureView(state: FurnitureViewState) {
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
  const status = el('#layout-status');
  // Stay silent when local saving works; surface only warnings or read-only mode.
  const visible = unsaved || Boolean(label);
  status.hidden = !visible;
  status.textContent = visible ? (label ?? 'Non sauvegardé') : '';
  status.title = visible ? message : '';
  status.setAttribute('aria-label', visible ? message : '');
  status.classList.toggle('unsaved', unsaved);
}

function persistFurniture() {
  try {
    app.layoutSession.save(
      app.current.id,
      app.viewer.level.id,
      furnitureHistory.items,
      furnitureHistory.sections,
    );
    refreshLayoutStatus();
    scheduleLinkHashUpdate();
  } catch (error) {
    setLayoutStatus('Aménagement non sauvegardé · exportez le projet', true);
    toast(userMessage(error, 'Sauvegarde indisponible.'));
  }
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
  setLayoutStatus(
    app.layoutSession.hasUnsaved
      ? 'Des modifications restent en mémoire dans cette session · exportez les projets concernés avant de fermer'
      : undefined,
    app.layoutSession.hasUnsaved,
  );
}

function syncFurniture(save = true) {
  previewFurniture = undefined;
  if (!furnitureHistory.items.some((item) => item.id === selectedFurnitureId))
    selectedFurnitureId = undefined;
  furnitureLayer?.setItems(furnitureHistory.items);
  furnitureLayer?.select(selectedFurnitureId);
  furnitureContextItem = furnitureHistory.items.find((item) => item.id === selectedFurnitureId);
  furnitureContextMembers = furnitureContextItem?.groupId
    ? furnitureHistory.items.filter((item) => item.groupId === furnitureContextItem!.groupId)
    : [];
  furniturePanel?.render();
  el('#furniture-tab-count').textContent = String(furnitureHistory.items.length);
  arrangedIds = arrangedIds.filter((id) => furnitureHistory.items.some((item) => item.id === id));
  arrangementPanel?.render();
  if (save) persistFurniture();
}

/** Another tab has written this project: no more changes here, popup draft included. */
function furnitureStale(): boolean {
  if (!app.current || !app.layoutSession.isStale(app.current.id)) return false;
  toast(STALE_MESSAGE);
  return true;
}

function undoFurniture() {
  if (!furnitureStale() && furnitureHistory.undo()) syncFurniture();
}

function redoFurniture() {
  if (!furnitureStale() && furnitureHistory.redo()) syncFurniture();
}

function commitFurniture(
  items: FurnitureItem[],
  sections: FurnitureSection[] = furnitureHistory.sections,
): boolean {
  if (furnitureStale()) {
    previewFurniture = undefined;
    furnitureLayer?.setItems(furnitureHistory.items);
    furniturePanel?.render();
    return false;
  }
  if (app.readOnlyLink) {
    previewFurniture = undefined;
    furnitureLayer?.setItems(furnitureHistory.items);
    furniturePanel?.render();
    toast(READ_ONLY_TOAST);
    return false;
  }
  try {
    // An unreadable saved book must be restored by import before editing an empty fallback.
    app.layoutSession.active(app.current.id);
    const previousItems = new Map(furnitureHistory.items.map((item) => [item.id, item]));
    for (const item of items) {
      const previous = previousItems.get(item.id);
      const geometryChanged =
        !previous ||
        previous.width !== item.width ||
        previous.depth !== item.depth ||
        previous.height !== item.height ||
        (previous.elevation ?? 0) !== (item.elevation ?? 0) ||
        JSON.stringify(previous.sofa) !== JSON.stringify(item.sofa) ||
        JSON.stringify(previous.dressing) !== JSON.stringify(item.dressing) ||
        JSON.stringify(previous.kitchen) !== JSON.stringify(item.kitchen) ||
        (previous.showerTray ?? 0.06) !== (item.showerTray ?? 0.06) ||
        JSON.stringify(previous.showerPanels) !== JSON.stringify(item.showerPanels) ||
        JSON.stringify(previous.showerPanelSpans) !== JSON.stringify(item.showerPanelSpans) ||
        previous.rotation !== item.rotation ||
        previous.position[0] !== item.position[0] ||
        previous.position[1] !== item.position[1];
      if (!geometryChanged) continue;
      const issue = getBuildingPlacementIssues(item, furnitureLevel())[0];
      if (issue) throw new Error(`Placement impossible : ${issue.message}`);
    }
    furnitureHistory.commit(items, sections);
  } catch (error) {
    previewFurniture = undefined;
    furnitureLayer?.setItems(furnitureHistory.items);
    furniturePanel?.render();
    toast(userMessage(error, 'Modification invalide.'));
    return false;
  }
  syncFurniture();
  return true;
}

function updateFurniture(item: FurnitureItem) {
  try {
    return commitFurniture(applyFurnitureTransform(currentFurniture(), item));
  } catch (error) {
    toast(userMessage(error, 'Déplacement de l’ensemble impossible.'));
    return false;
  }
}

function rotateSelectedFurniture(degrees: number) {
  const item = currentFurniture().find((candidate) => candidate.id === selectedFurnitureId);
  if (!item || item.locked || app.viewer.mode === 'walk' || app.viewer.exteriorView) return;
  updateFurniture({ ...item, rotation: item.rotation + (degrees * Math.PI) / 180 });
}

function duplicateFurniture(id: string) {
  const items = currentFurniture();
  if (!items.some((candidate) => candidate.id === id)) return;
  const clipboard = new FurnitureClipboard();
  clipboard.copyGroup(items, id);
  const copies = clipboard.pasteGroup();
  if (copies) placeFurnitureCopies(copies);
}

function placeFurnitureCopies(copies: FurnitureItem[]) {
  const anchor = copies[0];
  const level = furnitureLevel();
  const room = level.rooms.find((r) => pointInPolygon(anchor.position, r.polygon));
  const shifted = (placedAnchor: FurnitureItem, member: FurnitureItem): FurnitureItem => ({
    ...member,
    position: [
      member.position[0] + placedAnchor.position[0] - anchor.position[0],
      member.position[1] + placedAnchor.position[1] - anchor.position[1],
    ],
  });
  const setFits = (placedAnchor: FurnitureItem) =>
    copies.every(
      (member) => !getBuildingPlacementIssues(shifted(placedAnchor, member), level).length,
    );
  const placed = findFurniturePlacement(
    { ...anchor, position: [anchor.position[0] + 0.2, anchor.position[1] + 0.2] },
    level,
    currentFurniture(),
    room,
    copies.length > 1 ? setFits : undefined,
  );
  if (!placed) {
    toast(
      copies.length > 1
        ? 'Pas de place libre pour copier tout l’ensemble dans cette pièce.'
        : 'Pas de place libre pour la copie dans cette pièce.',
    );
    return;
  }
  const validSections = new Set(furnitureHistory.sections.map((section) => section.id));
  const placedAll = copies.map((member) => {
    const next = shifted(placed, member);
    if (next.sectionId && !validSections.has(next.sectionId)) delete next.sectionId;
    return next;
  });
  if (commitFurniture([...currentFurniture(), ...placedAll])) selectFurniture(placedAll[0].id);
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
  document.querySelector('#move-room-lists')?.addEventListener('click', (event) => {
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
      furnitureHistory.sections,
      destSections,
    );
    if (!result.ok) {
      el('#move-room-status').textContent = result.reason;
      return;
    }
    try {
      app.layoutSession.save(app.current.id, destLevel.id, result.targetItems, destSections);
      const destKey = JSON.stringify([
        app.current.id,
        app.layoutSession.active(app.current.id).id,
        destLevel.id,
      ]);
      furnitureHistories.delete(destKey);
    } catch (error) {
      el('#move-room-status').textContent = userMessage(error, 'Sauvegarde indisponible.');
      return;
    }
    if (!commitFurniture(result.sourceItems)) return;
    const room = destLevel.rooms.find((candidate) => candidate.id === targetRoomId);
    closeDialog();
    loadLevel(destLevel.id);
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
  setDisabled(el<HTMLButtonElement>('#undo-selected-furniture'), !furnitureHistory.canUndo);
  setDisabled(el<HTMLButtonElement>('#redo-selected-furniture'), !furnitureHistory.canRedo);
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
  if (!selectedFurnitureId) return false;
  selectFurniture(undefined);
  return true;
}

export function selectFurniture(id: string | undefined) {
  if (id && app.viewer.exteriorView) setMode('overview');
  selectedFurnitureId = id;
  furnitureContextItem = id ? currentFurniture().find((item) => item.id === id) : undefined;
  furnitureContextMembers = furnitureContextItem?.groupId
    ? currentFurniture().filter((item) => item.groupId === furnitureContextItem!.groupId)
    : [];
  furnitureLayer?.select(id);
  furniturePanel?.render();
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
  furnitureLayer?.dispose();
  furnitureLayer = undefined;
}

/** Loads the active variant of the displayed level into a new scene layer and the panels. */
/** How long the last `mountFurniture` spent building the pieces, for the start-up report. */
export let furnitureBuildMs = 0;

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
  const historyKey = JSON.stringify([
    current.id,
    restoreError ? '' : layoutSession.active(current.id).id,
    viewer.level.id,
  ]);
  furnitureHistory = furnitureHistories.get(historyKey) ?? new FurnitureHistory(items, sections);
  if (
    JSON.stringify(furnitureHistory.items) !== JSON.stringify(items) ||
    JSON.stringify(furnitureHistory.sections) !== JSON.stringify(sections)
  )
    furnitureHistory.reset(items, sections);
  if (!restoreError) furnitureHistories.set(historyKey, furnitureHistory);
  arrangedIds = [];
  selectedFurnitureId = undefined;
  previewFurniture = undefined;
  const buildStarted = performance.now();
  furnitureLayer = new FurnitureLayer(viewer.scene, furnitureLevel());
  furnitureLayer.setItems(items);
  furnitureBuildMs = performance.now() - buildStarted;
  furnitureLayer.setOverlays(overlays);
  furnitureLayer.setCirculation(app.display.circulation);
  furnitureLayer.onSelect = selectFurniture;
  furnitureLayer.onEdit = openFurnitureEditor;
  furnitureLayer.onDragBlocked = toast;
  furnitureLayer.onDropPreview = (room) =>
    toast(`Relâchez pour déposer le meuble dans « ${room.name} ».`);
  furnitureLayer.onDroppedInRoom = (room) =>
    toast(`Meuble déposé dans « ${room.name} ». Annulez avec Ctrl Z.`);
  furnitureLayer.snapPlacement = (item, candidates) =>
    snapDraggedFurniture(item, furnitureLevel(), candidates, snapSettings, !magnetSuspended);
  furnitureLayer.onDragState = (dragging) => {
    draggingFurniture = dragging;
    if (dragging) app.viewer.orbit.detachControl();
    else if (app.viewer.mode !== 'walk') app.viewer.orbit.attachControl(app.viewer.canvas, true);
  };
  furnitureLayer.onChange = (next, final) => {
    if (final) commitFurniture(next);
    else previewFurniture = next;
  };
  furniturePanel ??= createFurniturePanel();
  furniturePanel.render();
  arrangementPanel ??= new ArrangementPanel(el('#arrangement-panel'), {
    getItems: currentFurniture,
    getSections: () => furnitureHistory.sections,
    getSelectedIds: () => arrangedIds,
    getLevel: furnitureLevel,
    onApply: commitFurniture,
    onSelection: (ids) => {
      arrangedIds = ids;
    },
    onSnapSettings: (settings) => {
      snapSettings = settings;
    },
  });
  arrangementPanel.render();
  variantsPanel ??= new VariantsPanel(el('#variants-panel'), {
    getBook: () => app.layoutSession.book(app.current.id),
    getLevel: () => app.viewer.level,
    onSelect: (id) => changeVariant(() => app.layoutSession.select(app.current.id, id), true),
    onDuplicate: (name) =>
      changeVariant(() => app.layoutSession.duplicate(app.current.id, name), true),
    onRename: (name) => changeVariant(() => app.layoutSession.rename(app.current.id, name), false),
    onDelete: () => changeVariant(() => app.layoutSession.deleteActive(app.current.id), true),
    onError: toast,
  });
  variantsPanel.render();
  el('#furniture-tab-count').textContent = String(items.length);
  if (restoreError) setLayoutStatus('Aménagement non restauré · importez une sauvegarde', true);
  else refreshLayoutStatus();
}

function createFurniturePanel() {
  return new FurniturePanel(el('#furniture-panel'), {
    getItems: currentFurniture,
    getSections: () => furnitureHistory.sections,
    getSelectedId: () => selectedFurnitureId,
    getLevel: furnitureLevel,
    getAddPosition: () =>
      app.selectedRoom?.viewpoint ?? app.selectedRoom?.label ?? app.viewer.level.spawn.position,
    getAddRoomName: () =>
      app.selectedRoom?.name ??
      app.viewer.level.rooms.find((room) =>
        pointInPolygon(app.viewer.level.spawn.position, room.polygon),
      )?.name,
    canUndo: () => furnitureHistory.canUndo,
    canRedo: () => furnitureHistory.canRedo,
    onAdd: (item, linkedTo, newSection) => {
      if (app.viewer.exteriorView) setMode('overview');
      const level = furnitureLevel();
      const room =
        level.rooms.find((room) => pointInPolygon(item.position, room.polygon)) ?? app.selectedRoom;
      const placed = findFurniturePlacement(item, level, currentFurniture(), room);
      if (!placed)
        throw new Error(
          'Aucune place disponible pour ces dimensions dans cette pièce. Choisissez une autre pièce ou ajustez les dimensions.',
        );
      if (
        linkedTo &&
        Math.hypot(placed.position[0] - item.position[0], placed.position[1] - item.position[1]) >
          0.001
      )
        throw new Error('Pas de place sur ce meuble : retirez ou déplacez l’objet déjà présent.');
      const next = [...currentFurniture(), placed];
      const nextSections = newSection
        ? [...furnitureHistory.sections, newSection]
        : furnitureHistory.sections;
      if (
        !commitFurniture(linkedTo ? linkFurniture(next, placed.id, linkedTo) : next, nextSections)
      )
        throw new Error(
          app.layoutSession.isStale(app.current.id)
            ? STALE_MESSAGE
            : 'Ce meuble ne peut pas être placé ici. Vérifiez ses dimensions.',
        );
      selectFurniture(placed.id);
      if (!matchMedia('(min-width: 761px)').matches) setSidebar(false);
    },
    onUpdate: updateFurniture,
    onApplyDraft: (items, selectedId, sections) => {
      if (!commitFurniture(items, sections)) return false;
      selectFurniture(selectedId);
      return true;
    },
    onCommitLayout: commitFurniture,
    onLink: (id, other) => {
      try {
        if (commitFurniture(linkFurniture(currentFurniture(), id, other)))
          toast('Meubles liés : déplacez ou tournez l’un pour déplacer l’ensemble.');
      } catch (error) {
        toast(userMessage(error, 'Liaison impossible.'));
      }
    },
    onUnlink: (id) => {
      if (commitFurniture(unlinkFurniture(currentFurniture(), id)))
        toast('Les meubles sont maintenant indépendants.');
    },
    onDelete: (id) => commitFurniture(currentFurniture().filter((item) => item.id !== id)),
    onDuplicate: duplicateFurniture,
    onSelect: selectFurniture,
    onEdit: openFurnitureEditor,
    onUndo: undoFurniture,
    onRedo: redoFurniture,
    onOverlays: (options) => {
      overlays = options;
      furnitureLayer?.setOverlays(options);
      furniturePanel?.render();
    },
    getChecks: () =>
      checkFurniture(currentFurniture(), furnitureLevel()).filter(
        (issue) =>
          (overlays.clearances || issue.code !== 'clearance') &&
          (overlays.openings || issue.code !== 'opening'),
      ),
    onToast: toast,
    onDialogState: pauseForDialog,
  });
}

function changeVariant(action: () => void, remount: boolean) {
  if (app.readOnlyLink) {
    toast(READ_ONLY_TOAST);
    return;
  }
  const before = JSON.stringify(app.layoutSession.book(app.current.id));
  try {
    action();
  } catch (error) {
    toast(userMessage(error, 'Variante indisponible.'));
  }
  const changed = JSON.stringify(app.layoutSession.book(app.current.id)) !== before;
  if (changed) {
    variantsPanel?.finishEditing();
    if (remount) {
      unmountFurniture();
      mountFurniture();
      syncDisplayControls();
    }
    scheduleLinkHashUpdate();
  }
  refreshLayoutStatus();
}

export function clearProjectHistories(projectId: string) {
  for (const key of furnitureHistories.keys())
    if (JSON.parse(key)[0] === projectId) furnitureHistories.delete(key);
}

/** The floating bar over the selected piece, and the guard against closing with unsaved work. */
export function wireFurnitureToolbar() {
  const groupCount = document.createElement('span');
  groupCount.id = 'furniture-group-count';
  groupCount.className =
    'shrink-0 rounded-[var(--radius-pill)] bg-[var(--surface-soft)] px-[7px] py-[3px] text-[11px] font-semibold text-[var(--green)]';
  groupCount.hidden = true;
  el('#furniture-context-name').insertAdjacentElement('afterend', groupCount);
  const chairsButton = document.createElement('button');
  chairsButton.id = 'table-chairs';
  chairsButton.type = 'button';
  chairsButton.className = furnitureContextButtonClass;
  chairsButton.hidden = true;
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
    if (commitFurniture(removeFurnitureItem(currentFurniture(), item.id)))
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
  // While « Modifier le plan » is open, undo, Delete and Esc act on the plan first.
  if (planSelectionKey(event)) {
    event.preventDefault();
    event.stopImmediatePropagation();
    return;
  }
  const modifier = event.ctrlKey || event.metaKey;
  const shortcut = event.key.toLowerCase();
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
  if (modifier && !event.altKey && ['z', 'y'].includes(shortcut)) {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (furnitureStale()) return;
    const changed =
      shortcut === 'y' || event.shiftKey ? furnitureHistory.redo() : furnitureHistory.undo();
    if (changed) syncFurniture();
    return;
  }
  if (viewer.mode === 'walk' || viewer.exteriorView) return;
  const item = currentFurniture().find((candidate) => candidate.id === selectedFurnitureId);
  if (!item) return;
  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (item.locked) {
      if (!event.repeat)
        toast(`« ${item.name} » est verrouillé. Déverrouillez-le pour le supprimer.`);
    } else commitFurniture(removeFurnitureItem(currentFurniture(), item.id));
    return;
  }
  if (
    event.target instanceof HTMLElement &&
    event.target.closest('button,a,summary,[role=tab],#navigation-panel') &&
    !event.target.closest('#furniture-context-toolbar,[data-furniture-select]')
  )
    return;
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
