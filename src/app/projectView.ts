import type { HouseProject } from '../model/types';
import type { CameraView, ViewMode } from '../scene/viewer';
import { houseId } from '../model/subprojects';
import { projectFinishes } from '../scene/finishMaps';
import { setHidden } from '../ui/domWrites';
import { shortLevelName } from '../ui/format';
import { icon } from '../ui/icons';
import { minimap } from '../ui/minimap';
import {
  roomDetailHtml,
  roomHeightHtml,
  roomListNote,
  listedRooms,
  roomRowsHtml,
  roomSummaryHtml,
  sceneLabelsHtml,
} from '../ui/roomPanels';
import { activeButton, el, toast } from './dom';
import { app } from './state';
import { openWithFeedback } from './projectOpening';
import { mountFurniture, restFurniture, unmountFurniture } from './furnitureController';
import {
  bundledFurnishing,
  displayedSubprojects,
  findProject,
  firstProject,
  isImported,
  rememberSubproject,
  renderProjectOptions,
} from './projectLibrary';
import { applyNavigationPreferences, applyQuality } from './preferences';
import { scheduleLinkHashUpdate } from './shareLinkSync';
import { endWallBrush, mountRoomPaint, paintedProject } from './roomPaint';
import {
  renderSectionRange,
  setLevelMenu,
  setMode,
  setSidebar,
  setSidebarTab,
  syncDisplayControls,
} from './viewChrome';

/*
 * The displayed project and level: loading them into the viewer, and the room panels (list,
 * card, scene labels, mini-map) that follow the selected room.
 */

export function loadProject(
  id: string,
  levelId?: string,
  override?: HouseProject,
  /** The view to keep across a sub-project change; a project change starts in Vue 3D. */
  keep?: { mode: ViewMode; exterior: boolean; camera?: CameraView },
) {
  const { viewer } = app;
  // A project received by link is not in the project list: reloading it by its identifier
  // (sub-project change) must keep its document and its read-only state, instead of falling back
  // to the demonstration.
  const received =
    override ??
    (app.readOnlyLink ? app.receivedProjects.find((project) => project.id === id) : undefined);
  const stored = received ? undefined : (findProject(id) ?? firstProject());
  // A received project is shown as it was shared; an owned one as painted here.
  const p = received ?? (stored && paintedProject(stored));
  if (!p) return;
  app.readOnlyLink = Boolean(received);
  if (!received) {
    app.receivedShare = undefined;
    app.receivedProjects = [];
  }
  unmountFurniture();
  if (app.current?.id !== p.id) {
    app.display.lights = true;
    activeButton('#tool-lights', true);
  }
  app.current = p;
  app.layoutSession.register(
    p.id,
    p.levels.map((level) => level.id),
    bundledFurnishing(p),
  );
  const finishes = app.prepareFinishes?.(projectFinishes(p));
  viewer.load(p, levelId);
  // Without a view preparation (software rendering), the floors arrive after the first frame.
  void finishes?.then(() => viewer.requestRender());
  app.solarPanel.load(p, app.readOnlyLink);
  app.selectedRoom = undefined;
  viewer.setLights(app.display.lights);
  viewer.setDimensions(app.display.dimensions);
  mountFurniture();
  renderSectionRange(viewer.level.ceilingHeight);
  const projectSelect = el<HTMLSelectElement>('#project-select');
  if (received) {
    // The received project is not in the list: a dedicated entry, removed on the next
    // normal load by renderProjectOptions.
    if (!projectSelect.querySelector(`option[value="${CSS.escape(houseId(p))}"]`)) {
      const option = document.createElement('option');
      option.value = houseId(p);
      option.textContent = `${p.name} - reçu`;
      projectSelect.append(option);
    }
  } else {
    renderProjectOptions();
  }
  projectSelect.value = houseId(p);
  renderSubprojectOptions();
  el('#header-project').textContent = p.name;
  el('#project-description').textContent = p.description;
  setHidden(el('#demo-notice'), p.id !== 'studio-demo');
  setHidden(el('#received-banner'), !received);
  applyNavigationPreferences();
  applyQuality();
  const removable = isImported(p.id) && !app.readOnlyLink;
  el<HTMLButtonElement>('#remove-project').disabled = !removable;
  el<HTMLButtonElement>('#rename-project').disabled = !removable;
  el('#rename-project').title = removable
    ? 'Renommer ce projet'
    : app.readOnlyLink
      ? 'Ajoutez ce projet reçu à vos projets pour le renommer'
      : 'Les projets fournis ne peuvent pas être renommés';
  el('#remove-project').title = removable
    ? 'Supprimer ce projet de cet ordinateur'
    : app.readOnlyLink
      ? 'Ce projet reçu n’est pas enregistré sur cet ordinateur'
      : 'Les projets fournis ne peuvent pas être supprimés';
  renderLevelChrome();
  setMode('overview');
  // Changing sub-project keeps the view: maison fermée, Plan, or a visit from the level's
  // start (Vue 3D if no free point is found there).
  if (keep?.exterior) viewer.setExteriorView(true);
  else if (keep && keep.mode !== 'overview') setMode(keep.mode);
  if (keep?.camera) viewer.restoreCamera(keep.camera);
  syncSelection();
  if (!received) {
    try {
      localStorage.setItem('maison-atelier:last-project', p.id);
      rememberSubproject(p);
    } catch {
      /* browser storage may be unavailable */
    }
    scheduleLinkHashUpdate();
  }
}

/** The header's sub-project choice, shown from two on, and its actions in the « ⋯ » menu. */
export function renderSubprojectOptions() {
  const all = displayedSubprojects();
  const several = all.length > 1;
  setHidden(el('#subproject-wrap'), !several);
  const select = el<HTMLSelectElement>('#subproject-select');
  select.replaceChildren(
    ...all.map(({ id, subproject, name }) => {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = subproject?.name ?? name;
      return option;
    }),
  );
  select.value = app.current.id;
  setHidden(el('#rename-subproject'), !several);
  setHidden(el('#remove-subproject'), !several);
  for (const action of ['duplicate', 'rename', 'remove'])
    el<HTMLButtonElement>(`#${action}-subproject`).disabled = app.readOnlyLink;
}

/** Shows another sub-project of the house from the same place: view, level and camera stay. */
export function openSubproject(id: string) {
  const { viewer } = app;
  return openWithFeedback(
    () =>
      loadProject(id, viewer.level.id, undefined, {
        mode: viewer.mode,
        exterior: viewer.exteriorView,
        camera: viewer.cameraView(),
      }),
    'Ouverture du sous-projet…',
  );
}

/** Changes the displayed level of the current project, keeping the view. */
export function loadLevel(levelId: string) {
  return openWithFeedback(() => {
    const { viewer } = app;
    if (viewer.showLevel(levelId)) return;
    // Chosen on the computer during a headset session: a full load ends the session.
    loadProject(app.current.id, levelId, undefined, {
      mode: viewer.mode,
      exterior: viewer.exteriorView,
    });
  }, 'Changement de niveau…');
}

/** The displayed level changed inside the same scene: by a stair of the visit, or by its name. */
export function handleLevelChange(_levelId: string, byStair: boolean) {
  restFurniture();
  app.selectedRoom = undefined;
  mountFurniture();
  // A stair of the visit changes no view: the new furniture is told which one it stands in.
  syncDisplayControls();
  renderLevelChrome();
  syncSelection();
  if (!app.readOnlyLink) scheduleLinkHashUpdate();
  if (byStair) toast(`Niveau : ${app.viewer.level.name}`);
}

/** Everything in the chrome that describes the displayed level. */
function renderLevelChrome() {
  const level = app.viewer.level;
  renderSectionRange(level.ceilingHeight);
  const levelButton = el<HTMLButtonElement>('#header-level');
  levelButton.textContent = level.name;
  levelButton.setAttribute('aria-label', level.name);
  levelButton.dataset.short = shortLevelName(
    level.name,
    app.current.levels.map(({ name }) => name),
  );
  const multiLevel = app.current.levels.length > 1;
  levelButton.disabled = !multiLevel;
  levelButton.setAttribute('aria-expanded', 'false');
  levelButton.title = multiLevel ? 'Changer d’étage' : level.name;
  const menu = el('#header-level-menu');
  setHidden(menu, true);
  menu.replaceChildren();
  if (multiLevel) {
    const sorted = [...app.current.levels].sort((a, b) => b.elevation - a.elevation);
    for (const candidate of sorted) {
      const item = document.createElement('button');
      item.type = 'button';
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', String(candidate.id === level.id));
      item.className = candidate.id === level.id ? 'active' : '';
      const label = document.createElement('span');
      label.textContent = candidate.name;
      item.append(label);
      if (candidate.id === level.id) {
        const check = document.createElement('span');
        check.className = 'breadcrumb-level-check';
        check.setAttribute('aria-hidden', 'true');
        check.innerHTML = icon('check', 14);
        item.append(check);
      }
      item.addEventListener('click', () => {
        setLevelMenu(false);
        if (candidate.id !== level.id) void loadLevel(candidate.id);
      });
      menu.append(item);
    }
  }
  el('#room-count').textContent = String(listedRooms(level).length).padStart(2, '0');
  renderRooms();
  renderLabels();
  renderMinimap();
  renderRoomDetail();
}

export function syncSelection() {
  const selectedId = app.selectedRoom?.id;
  document.querySelectorAll<HTMLButtonElement>('[data-room], [data-label]').forEach((button) => {
    const selected = (button.dataset.room ?? button.dataset.label) === selectedId;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  document.querySelectorAll<SVGElement>('[data-map-room]').forEach((item) => {
    const room = app.viewer.level.rooms.find((room) => room.id === item.dataset.mapRoom);
    item.setAttribute(
      'fill',
      room?.id === selectedId ? '#cfdfd3' : room?.kind === 'garage' ? '#e5e6df' : '#f1ebdf',
    );
    item.setAttribute('aria-pressed', String(room?.id === selectedId));
  });
}

function renderRooms() {
  el('#room-list').innerHTML = roomRowsHtml(app.viewer.level, app.selectedRoom?.id, icon);
  const note = document.createElement('p');
  note.className =
    'mx-[7px] mb-[3px] mt-[9px] text-[11px] leading-[1.55] text-[var(--muted-foreground)]';
  note.textContent = roomListNote(app.viewer.level);
  el('#room-list').append(note);
  document
    .querySelectorAll<HTMLButtonElement>('[data-room]')
    .forEach((button) => button.addEventListener('click', () => selectRoom(button.dataset.room!)));
}

export function selectRoom(id: string, move = true) {
  app.selectedRoom = app.viewer.level.rooms.find((r) => r.id === id);
  if (!app.selectedRoom) return;
  if (move) setSidebarTab('house');
  if (move && app.viewer.exteriorView) setMode('overview');
  if (move) app.viewer.focusRoom(id);
  syncSelection();
  renderRoomDetail();
}

function renderRoomDetail() {
  endWallBrush();
  const { viewer } = app;
  const room = app.selectedRoom;
  if (!room) {
    el('#room-detail').innerHTML = roomSummaryHtml(viewer.level, {
      areasFromPlan: viewer.level.rooms.some((r) => r.planArea !== undefined),
      house: app.current.levels,
      icon,
    });
    return;
  }
  el('#room-detail').innerHTML = roomDetailHtml(room, viewer.level, icon);
  if (room.kind !== 'unused') {
    el('#visit-room').addEventListener('click', () => {
      if (setMode('walk')) {
        viewer.focusRoom(room.id);
        setSidebar(false, false);
      }
    });
    const height = document.createElement('div');
    height.className = 'mt-3 flex justify-between gap-2 text-[13px] text-[var(--muted-foreground)]';
    height.setAttribute('data-testid', 'detail-row');
    height.innerHTML = roomHeightHtml(room, viewer.level);
    el('#visit-room').before(height);
  }
  mountRoomPaint(
    room,
    el(room.kind === 'unused' ? '#room-paint-anchor' : '#visit-room'),
    scheduleLinkHashUpdate,
  );
  el('#clear-room').addEventListener('click', () => {
    const previous = app.selectedRoom?.id;
    app.selectedRoom = undefined;
    viewer.house.highlights.forEach((m) => m.setEnabled(false));
    syncSelection();
    renderRoomDetail();
    if (previous)
      document.querySelector<HTMLButtonElement>(`[data-room="${CSS.escape(previous)}"]`)?.focus();
  });
}

function renderLabels() {
  el('#scene-labels').innerHTML = sceneLabelsHtml(app.viewer.level, app.selectedRoom?.id);
  document
    .querySelectorAll<HTMLButtonElement>('[data-label]')
    .forEach((b) => b.addEventListener('click', () => selectRoom(b.dataset.label!)));
}

function renderMinimap() {
  el('#minimap').innerHTML = minimap(app.viewer.level, app.selectedRoom?.id);
  document.querySelectorAll<SVGElement>('[data-map-room]').forEach((item) => {
    const select = () => selectRoom(item.dataset.mapRoom!);
    item.addEventListener('click', select);
    item.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        select();
      }
    });
  });
  el('#mini-caption').textContent = app.viewer.level.name;
}
