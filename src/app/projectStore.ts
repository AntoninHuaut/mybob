import { STALE_MESSAGE } from '../furniture/layouts';
import { houseId } from '../model/subprojects';
import type { HouseProject } from '../model/types';
import { validateProject } from '../model/validate';
import { emptyHouse } from '../model/wallDraft';
import {
  clearQuarantine,
  persistQuarantine,
  quarantineExport,
  restoreProjects,
} from '../projectStorage';

/*
 * The projects this tab knows, and the only writer of the imported ones. It shows nothing:
 * whoever changes the list draws it again.
 */

/** Imported projects, as a JSON array; the key keeps its historical prefix on purpose. */
export const PROJECTS_KEY = 'maison-atelier:projects:v1';

let builtins: HouseProject[] = [];
let imported: HouseProject[] = [];
/** Bundled projects, then imported ones; an import with a bundled identifier replaces it. */
let projects: HouseProject[] = [];
/** The project list as last read or written by this tab, to detect another tab's write. */
let lastRaw: string | null = null;
let stale = false;
let reportStale = () => {};
/** Rejected entries that failed to write to the quarantine key and still rely on `PROJECTS_KEY`. */
let unpersistedQuarantine: string[] = [];

function setImported(list: HouseProject[]) {
  imported = list;
  const houses = new Set(imported.map(houseId));
  projects = [...builtins.filter((project) => !houses.has(houseId(project))), ...imported];
}

/**
 * Start-up: the bundled projects, then the ones this browser kept. Returns how many stored
 * projects could not be read (kept aside, exportable from a banner).
 */
export function restoreLibrary(bundled: HouseProject[]): number {
  stale = false;
  lastRaw = localStorage.getItem(PROJECTS_KEY);
  const restored = restoreProjects(localStorage, PROJECTS_KEY, validateProject);
  unpersistedQuarantine = restored.unpersisted;
  builtins = bundled.length || restored.projects.length ? bundled : [emptyHouse('nouvelle-maison')];
  setImported(restored.projects);
  return restored.quarantined + restored.unpersisted.length;
}

export const allProjects = (): readonly HouseProject[] => projects;
export const importedProjects = (): readonly HouseProject[] => imported;

export function findProject(id: string) {
  return projects.find((project) => project.id === id);
}

/** The project to show when the requested one is gone. */
export function firstProject(): HouseProject | undefined {
  return projects[0];
}

export function isImported(id: string) {
  return imported.some((project) => project.id === id);
}

/** The sub-projects of a house, in their order. */
export const houseProjects = (house: string) =>
  projects.filter((project) => houseId(project) === house);

export const activeSubprojectKey = (house: string) =>
  `maison-atelier:active-subproject:${encodeURIComponent(house)}`;

/** Remembers which sub-project a house opens on. */
export function rememberSubproject(project: HouseProject) {
  if (project.subproject)
    localStorage.setItem(activeSubprojectKey(project.subproject.house), project.id);
}

/** The sub-project a house opens on: the last one shown, else its first. */
export function lastShownProject(house: string): HouseProject | undefined {
  const all = houseProjects(house);
  const last = localStorage.getItem(activeSubprojectKey(house));
  return all.find((project) => project.id === last) ?? all[0];
}

/** Called each time another tab's write is found: this one saves nothing until it is reloaded. */
export function watchStaleProjects(listener: () => void) {
  reportStale = listener;
}

export function markProjectsStale() {
  stale = true;
  reportStale();
}

/** Refuses to overwrite the project list if another tab rewrote it since our read. */
export function assertProjectsUnchanged() {
  if (!stale && localStorage.getItem(PROJECTS_KEY) === lastRaw) return;
  markProjectsStale();
  throw new Error(STALE_MESSAGE);
}

/**
 * Saves another list of imported projects, with what `writeOwned` changes under the `owned` keys:
 * all of it, or nothing when it throws. The function returned puts everything back.
 */
export function saveImported(
  next: HouseProject[],
  owned: string[] = [],
  writeOwned = () => {},
): () => void {
  assertProjectsUnchanged();
  const previous = imported;
  // The project list first: once the others are removed, each old value fits again.
  const saved = [PROJECTS_KEY, ...owned].map((key) => [key, localStorage.getItem(key)] as const);
  const undo = () => {
    setImported(previous);
    putBack(saved);
    lastRaw = localStorage.getItem(PROJECTS_KEY);
  };
  try {
    writeOwned();
    writeList(next);
  } catch (error) {
    undo();
    throw error;
  }
  setImported(next);
  return undo;
}

function writeList(list: HouseProject[]) {
  if (unpersistedQuarantine.length > 0) {
    if (!persistQuarantine(localStorage, PROJECTS_KEY, unpersistedQuarantine)) {
      throw new Error(
        'Impossible d’enregistrer : des projets non restaurés n’ont pas pu être mis en quarantaine. Téléchargez-les avant de modifier la liste.',
      );
    }
    unpersistedQuarantine = [];
  }
  const text = JSON.stringify(list);
  localStorage.setItem(PROJECTS_KEY, text);
  lastRaw = text;
}

function putBack(saved: (readonly [key: string, value: string | null])[]) {
  // An untouched key is not written again: another tab would take it for an edit.
  const entries = saved.filter(([key, value]) => localStorage.getItem(key) !== value);
  // Near the quota, the old values only fit once the new ones are gone.
  for (const [key] of entries) if (key !== PROJECTS_KEY) localStorage.removeItem(key);
  for (const [key, value] of entries) if (value !== null) localStorage.setItem(key, value);
}

/** The rescue file of the projects that could not be read. */
export const unreadableProjectsFile = () =>
  quarantineExport(localStorage, PROJECTS_KEY, unpersistedQuarantine);

/** False when the browser refuses. */
export function discardUnreadableProjects(): boolean {
  if (!clearQuarantine(localStorage, PROJECTS_KEY)) return false;
  unpersistedQuarantine = [];
  return true;
}
