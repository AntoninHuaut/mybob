import { dialogActionsClass, dialogActionsStartClass } from '../ui/dialogLayout';
import { userMessage } from '../errorMessage';
import type { HouseProject } from '../model/types';
import { validateProject } from '../model/validate';
import { emptyHouse } from '../model/wallDraft';
import type { ShareDocument } from '../model/linkPacker';
import {
  clearQuarantine,
  persistQuarantine,
  quarantineExport,
  restoreProjects,
} from '../projectStorage';
import { escapeHtml as esc } from '../ui/format';
import { icon } from '../ui/icons';
import { confirmImportReplacement } from '../ui/confirmImport';
import { chooseProjectToReplace } from '../ui/chooseProjectToReplace';
import { askProjectName, exportFileName, importDefaultName } from '../ui/projectName';
import {
  emptyFurnishing,
  STALE_MESSAGE,
  readFurnishing,
  furnishingStorageKey,
  legacyFurnishingStorageKeys,
  type Furnishing,
} from '../furniture/layouts';
import {
  houseId,
  joinHouse,
  MAX_SUBPROJECT_NAME,
  MAX_SUBPROJECTS,
  plansOf,
  splitHouse,
  subprojectId,
  subprojectName,
  type HouseDocument,
} from '../model/subprojects';
import { closeDialog, downloadText, el, openDialog, pauseForDialog, toast } from './dom';
import { app, MAX_IMPORTED, READ_ONLY_TOAST, STORAGE } from './state';
import { deleteProjectTracings } from './tracingStore';
import { clearProjectHistories, setLayoutStatus } from './furnitureController';
import { loadProject, openSubproject, renderSubprojectOptions } from './projectView';
import { openWithFeedback } from './projectOpening';
import { scheduleLinkHashUpdate } from './shareLinkSync';
import { paintedProject, paintStorageKey } from './roomPaint';
import { solarStorageKey } from '../ui/solarPanel';

/*
 * The project list, one entry per sub-project of a house: bundled projects, projects imported
 * into this browser (localStorage), and the documents that move a project in or out — JSON
 * export, import and link installation.
 */

/** Bundled projects, then imported ones; an import with a bundled identifier replaces it. */
let projects: HouseProject[] = [];
let imported: HouseProject[] = [];
let builtins: HouseProject[] = [];
/** The project list as last read or written by this tab, to detect another tab's write. */
let projectsRaw: string | null = null;
let projectsStale = false;
/** Rejected entries that failed to write to the quarantine key and still rely on `STORAGE`. */
let unpersistedQuarantine: string[] = [];

export function findProject(id: string) {
  return projects.find((project) => project.id === id);
}

/** The sub-projects of a house, in their order. */
export const houseProjects = (house: string) =>
  projects.filter((project) => houseId(project) === house);

const activeSubprojectKey = (house: string) =>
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

/** The displayed house's sub-projects, whether it is owned or received by link. */
export const displayedSubprojects = () =>
  app.readOnlyLink ? app.receivedProjects : houseProjects(houseId(app.current));

/** The project to show when the requested one is gone. */
export function firstProject(): HouseProject | undefined {
  return projects[0];
}

export const importedProjects = (): readonly HouseProject[] => imported;

export function isImported(id: string) {
  return imported.some((project) => project.id === id);
}

const houseCount = (list: readonly HouseProject[]) => new Set(list.map(houseId)).size;
/** One line per house, by its identifier and name. */
const houses = (list: readonly HouseProject[]) => [
  ...new Map(list.map((project) => [houseId(project), project.name])),
];

/** Optional default arrangement shipped inside a bundled project JSON, used before any local edit. */
export function bundledFurnishing(project: HouseProject): Furnishing | undefined {
  const { furnishing } = project as ShareDocument;
  if (!furnishing) return undefined;
  try {
    return readFurnishing(
      furnishing,
      project.levels.map((level) => level.id),
    );
  } catch {
    /* Ignore malformed bundled furniture rather than blocking project load. */
    return undefined;
  }
}

/**
 * Start-up: the bundled projects, then the ones this browser kept. Returns how many stored
 * projects could not be read (kept aside, exportable from a banner).
 */
export function restoreLibrary(bundled: HouseProject[]): number {
  builtins = bundled;
  projectsRaw = localStorage.getItem(STORAGE);
  const restored = restoreProjects(localStorage, STORAGE, validateProject);
  unpersistedQuarantine = restored.unpersisted;
  imported.push(...restored.projects);
  if (!builtins.length && !imported.length) builtins = [emptyHouse('nouvelle-maison')];
  return restored.quarantined + restored.unpersisted.length;
}

export function renderProjectOptions() {
  const importedHouses = new Set(imported.map(houseId));
  projects = [...builtins.filter((p) => !importedHouses.has(houseId(p))), ...imported];
  el<HTMLSelectElement>('#project-select').innerHTML = houses(projects)
    .map(([id, name]) => `<option value="${esc(id)}">${esc(name)}</option>`)
    .join('');
  const quota = document.querySelector('#project-quota');
  if (quota)
    quota.textContent =
      houseCount(imported) >= Math.ceil(MAX_IMPORTED * 0.75)
        ? `${houseCount(imported)}/${MAX_IMPORTED}`
        : '';
}

/* ---------------------------------------------------------------------------------------------- */
/* Several tabs                                                                                   */
/* ---------------------------------------------------------------------------------------------- */

/** Another tab has written: this tab no longer saves anything until it is reloaded. */
function showStaleBanner() {
  if (document.querySelector('#stale-banner')) return;
  const banner = document.createElement('div');
  banner.id = 'stale-banner';
  banner.className = 'stale-banner';
  banner.setAttribute('role', 'alert');
  const text = document.createElement('span');
  text.textContent = 'Ce projet a été modifié dans un autre onglet. Rechargez avant de continuer.';
  const exportBtn = document.createElement('button');
  exportBtn.type = 'button';
  exportBtn.className = 'btn text-button';
  exportBtn.dataset.variant = 'outline';
  exportBtn.dataset.size = 'sm';
  exportBtn.textContent = 'Exporter';
  exportBtn.addEventListener('click', () => downloadProject());
  const reload = document.createElement('button');
  reload.type = 'button';
  reload.className = 'btn text-button';
  reload.dataset.variant = 'outline';
  reload.dataset.size = 'sm';
  reload.textContent = 'Recharger';
  reload.addEventListener('click', () => location.reload());
  banner.append(text, exportBtn, reload);
  document.body.prepend(banner);
  setLayoutStatus('Modifié dans un autre onglet · rechargez la page', true, 'À recharger');
}

/** Watches other tabs' writes to the project list and to the projects' furniture. */
export function wireProjectStorageWatch() {
  app.layoutSession.onStale = showStaleBanner;
  window.addEventListener('storage', (event) => {
    if (event.storageArea !== localStorage) return;
    if (event.key === null || event.key === furnishingStorageKey(app.current.id))
      app.layoutSession.markStale(app.current.id);
    else if (event.key === STORAGE) projectsStale = true;
    else {
      const other = projects.find(({ id }) => furnishingStorageKey(id) === event.key);
      if (other) app.layoutSession.reread(other.id);
      if (other && houseId(other) === houseId(app.current)) scheduleLinkHashUpdate();
    }
    if (projectsStale) showStaleBanner();
  });
}

/** Some local projects could not be opened: they are kept, and exportable in one click. */
export function showQuarantineBanner(count: number) {
  const banner = document.createElement('div');
  banner.id = 'quarantine-banner';
  banner.className = 'stale-banner';
  banner.setAttribute('role', 'status');
  const text = document.createElement('span');
  text.textContent =
    count === 1
      ? '1 projet local n’a pas pu être ouvert. Il est conservé : exportez-le pour le récupérer.'
      : `${count} projets locaux n’ont pas pu être ouverts. Ils sont conservés : exportez-les pour les récupérer.`;
  const download = document.createElement('button');
  download.type = 'button';
  download.className = 'btn text-button';
  download.dataset.variant = 'outline';
  download.dataset.size = 'sm';
  download.textContent = 'Télécharger';
  download.addEventListener('click', () =>
    downloadText(
      'projets-non-restaures.json',
      quarantineExport(localStorage, STORAGE, unpersistedQuarantine),
    ),
  );
  const discard = document.createElement('button');
  discard.type = 'button';
  discard.className = 'btn text-button';
  discard.dataset.variant = 'outline';
  discard.dataset.size = 'sm';
  discard.textContent = 'Supprimer la quarantaine';
  discard.addEventListener('click', () => {
    if (!clearQuarantine(localStorage, STORAGE)) {
      toast('Impossible de supprimer la quarantaine sur cet ordinateur.');
      return;
    }
    unpersistedQuarantine = [];
    banner.remove();
    toast('Projets non restaurés supprimés de cet ordinateur.');
  });
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'btn text-button';
  close.dataset.variant = 'outline';
  close.dataset.size = 'sm';
  close.textContent = 'Fermer';
  close.addEventListener('click', () => banner.remove());
  banner.append(text, download, discard, close);
  document.body.prepend(banner);
}

/** Refuses to overwrite the project list if another tab rewrote it since our read. */
function assertProjectsUnchanged() {
  if (projectsStale || localStorage.getItem(STORAGE) !== projectsRaw) {
    projectsStale = true;
    showStaleBanner();
    throw new Error(STALE_MESSAGE);
  }
}

/** Saves a geometry edit while leaving independently stored layouts and finishes intact. */
export function savePlanProject(before: HouseProject, after: HouseProject, showLevel?: string) {
  assertProjectsUnchanged();
  if (app.readOnlyLink || before.id !== app.current.id || !imported.includes(before))
    throw new Error('Le projet a changé. Rouvrez le plan.');
  validateProject(after);
  const previous = imported;
  const next = imported.map((project) => (project === before ? after : project));
  const levelId = showLevel ?? app.viewer.level.id;
  const view = showLevel ? undefined : app.viewer.planView();
  writeProjects(next);
  imported = next;
  try {
    renderProjectOptions();
    loadProject(after.id, levelId, undefined, { mode: 'plan', exterior: false });
    if (view) app.viewer.restorePlanView(view);
  } catch (error) {
    writeProjects(previous);
    imported = previous;
    renderProjectOptions();
    loadProject(before.id, levelId, undefined, { mode: 'plan', exterior: false });
    throw error;
  }
}

function writeProjects(list: HouseProject[]) {
  if (unpersistedQuarantine.length > 0) {
    if (!persistQuarantine(localStorage, STORAGE, unpersistedQuarantine)) {
      throw new Error(
        'Impossible d’enregistrer : des projets non restaurés n’ont pas pu être mis en quarantaine. Téléchargez-les avant de modifier la liste.',
      );
    }
    unpersistedQuarantine = [];
  }
  const text = JSON.stringify(list);
  localStorage.setItem(STORAGE, text);
  projectsRaw = text;
}

/* ---------------------------------------------------------------------------------------------- */
/* Documents: export, import, installation                                                        */
/* ---------------------------------------------------------------------------------------------- */

/** The displayed sub-project's current state, in the shape of an export. */
function currentDocument(): ShareDocument {
  const { current, layoutSession } = app;
  return {
    ...current,
    solar: app.solarPanel.settings,
    furnishing: layoutSession.furnishing(current.id),
  };
}

/**
 * The displayed house with all its sub-projects, opening on the one on screen. It is what the
 * link carries and what « Exporter » downloads — never the camera nor the navigation preferences.
 */
export const currentHouse = (): HouseDocument =>
  joinHouse(
    displayedSubprojects().map((project) =>
      project.id === app.current.id ? currentDocument() : storedDocumentFor(project),
    ),
    app.current.id,
  );

/** What leaves or is copied must be whole: an unreadable arrangement is an error, not an empty one. */
export function withFurniture(house: HouseDocument): HouseDocument {
  if (plansOf(house).some((plan) => !plan.furnishing))
    throw new Error('Impossible de lire les aménagements de ce projet.');
  return house;
}

/** The saved state of an owned house, without going through the view. */
export const storedHouse = (house: string): HouseDocument =>
  joinHouse(houseProjects(house).map(storedDocumentFor), lastShownProject(house)!.id);

/** The saved state of an owned project, without going through the view. */
function storedDocumentFor(stored: HouseProject): ShareDocument {
  const { layoutSession, solarPanel } = app;
  const project = paintedProject(stored);
  try {
    layoutSession.register(
      project.id,
      project.levels.map((level) => level.id),
      bundledFurnishing(project),
    );
    return {
      ...project,
      solar: solarPanel.settingsFor(project),
      furnishing: layoutSession.furnishing(project.id),
    };
  } catch {
    // Unreadable arrangement: the comparison will be on the project alone, the link
    // will be declared divergent rather than silently accepted.
    return { ...project, solar: solarPanel.settingsFor(project) };
  }
}

export function openProjectBackups() {
  const unsaved = app.layoutSession.unsavedProjectIds.map((id) => findProject(id));
  const list = houses(unsaved.filter((project) => project !== undefined));
  openDialog(
    'À SAUVEGARDER',
    '<p>Ces modifications restent en mémoire. Exportez chaque projet avant de fermer cette page.</p>' +
      list
        .map(([id, title]) => {
          const name = esc(title);
          return `<p class="flex items-center justify-between gap-2"><span class="min-w-0 wrap-anywhere">${name}</span><button type="button" class="btn" data-backup="${esc(id)}" aria-label="Exporter « ${name} »">Exporter</button></p>`;
        })
        .join(''),
  );
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    '#dialog-content [data-backup]',
  )) {
    button.addEventListener('click', () => exportHouseById(button.dataset.backup!));
  }
}

function exportHouseById(id: string) {
  if (houseId(app.current) === id) {
    downloadProject();
    return;
  }
  if (houseProjects(id).length) download(() => storedHouse(id));
}

export function downloadProject() {
  download(currentHouse);
}

function download(read: () => HouseDocument) {
  try {
    const house = withFurniture(read());
    downloadText(exportFileName(house.name), JSON.stringify(house, null, 2));
    toast(`Projet « ${house.name} » exporté au format JSON.`);
  } catch (error) {
    toast(userMessage(error, 'Export indisponible.'));
  }
}

/** A validated house: its sub-projects, each apart from its furniture. */
export interface House {
  activeId: string;
  projects: { project: HouseProject; furnishing?: Furnishing }[];
}

/**
 * Validates a complete export (file or link) and separates the arrangements awaiting
 * installation. Does not modify the received object: a link's document stays intact for
 * a later adoption.
 */
export function readHouse(input: unknown): House {
  const { activeId, plans } = splitHouse(input);
  return {
    activeId,
    projects: plans.map((plan) => {
      const { furnishing, ...project } = validateProject(structuredClone(plan)) as HouseProject & {
        furnishing?: unknown;
      };
      const levelIds = project.levels.map((level) => level.id);
      return {
        project,
        ...(furnishing === undefined ? {} : { furnishing: readFurnishing(furnishing, levelIds) }),
      };
    }),
  };
}

/** Registers a house's furniture in the session; `loadProject` can then show it. */
export function installFurnishing({ project, furnishing }: House['projects'][number]) {
  const levelIds = project.levels.map((level) => level.id);
  app.layoutSession.register(project.id, levelIds);
  app.layoutSession.install(project.id, furnishing ?? emptyFurnishing(levelIds));
}

/** Every localStorage key a project owns besides its entry in the project list. */
function projectStorageKeys(project: HouseProject) {
  return [
    furnishingStorageKey(project.id),
    ...legacyFurnishingStorageKeys(project.id),
    solarStorageKey(project.id),
    paintStorageKey(project.id),
  ];
}

type Backup = [key: string, value: string | null][];
const backup = (keys: string[]): Backup => keys.map((key) => [key, localStorage.getItem(key)]);
function restoreBackup(entries: Backup) {
  // Near the quota, the old values only fit once the new ones are gone.
  for (const [key] of entries) if (key !== STORAGE) localStorage.removeItem(key);
  for (const [key, value] of entries) if (value !== null) localStorage.setItem(key, value);
}

function purgeProjectData(project: HouseProject) {
  for (const key of projectStorageKeys(project)) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* Orphan data with no consequence: the project is no longer listed. */
    }
  }
  app.layoutSession.forgetProject(project.id);
  clearProjectHistories(project.id);
  deleteProjectTracings(project.id).catch(() => {});
}

/**
 * Installs a validated house in this browser: local save, furniture, then loading. It replaces
 * the house of the same identifier with all its sub-projects. `confirmed` skips the replacement
 * prompt (choice already made by the divergence dialog or the adoption of a received project).
 * Falls back to the previous state if display fails.
 */
export async function installHouse(
  incoming: House,
  options: { confirmed?: boolean } = {},
): Promise<boolean> {
  const { layoutSession } = app;
  const added = incoming.projects.map(({ project }) => project);
  const house = houseId(added[0]);
  const existing = houseProjects(house);
  if (
    existing.length &&
    !options.confirmed &&
    !(await confirmImportReplacement(
      existing[0].name,
      pauseForDialog,
      houseId(app.current) === house ? downloadProject : undefined,
    ))
  )
    return false;
  const others = imported.filter((project) => houseId(project) !== house);
  let next = [...others, ...added];
  let replaced: HouseProject[] = [];
  if (houseCount(next) > MAX_IMPORTED) {
    // Limit reached: offer to replace a project rather than failing. Nothing is
    // deleted before the new one has been installed successfully.
    const choice = await chooseProjectToReplace(
      houses(others).map(([id, name]) => ({ id, name })),
      MAX_IMPORTED,
      pauseForDialog,
      exportHouseById,
    );
    replaced = others.filter((project) => houseId(project) === choice);
    if (!replaced.length) return false;
    next = [...others.filter((project) => !replaced.includes(project)), ...added];
  }
  return openWithFeedback(() => {
    assertProjectsUnchanged();
    const previous = imported;
    const previousProjectId = app.current.id;
    const previousLevelId = app.viewer.level.id;
    const touched = [...new Map([...existing, ...added].map((p) => [p.id, p])).values()];
    const entries = touched.map(({ id }) => [id, layoutSession.capture(id)] as const);
    const keys = [...touched.flatMap(projectStorageKeys), activeSubprojectKey(house)];
    const saved = backup(keys);
    const { readOnlyLink, receivedShare, receivedProjects } = app;
    try {
      // The document carries its paint and its sun: earlier local choices would override them.
      for (const key of keys) localStorage.removeItem(key);
      for (const { project, furnishing } of incoming.projects)
        localStorage.setItem(
          furnishingStorageKey(project.id),
          JSON.stringify(furnishing ?? emptyFurnishing(project.levels.map((level) => level.id))),
        );
      writeProjects(next);
    } catch {
      restoreBackup(saved);
      throw new Error(
        'La mémoire locale est indisponible ou pleine. Exportez vos projets avant de libérer de la place.',
      );
    }
    imported = next;
    incoming.projects.forEach(installFurnishing);
    for (const { id } of touched) clearProjectHistories(id);
    try {
      // The same house may be on screen as received by link: the installed one takes its place.
      app.readOnlyLink = false;
      renderProjectOptions();
      loadProject(incoming.activeId);
    } catch (error) {
      imported = previous;
      Object.assign(app, { readOnlyLink, receivedShare, receivedProjects });
      for (const key of keys) localStorage.removeItem(key);
      writeProjects(previous);
      restoreBackup(saved);
      for (const [id, entry] of entries) layoutSession.restore(id, entry);
      renderProjectOptions();
      loadProject(previousProjectId, previousLevelId);
      throw error;
    }
    const gone = existing.filter(({ id }) => !added.some((project) => project.id === id));
    for (const project of [...gone, ...replaced]) purgeProjectData(project);
    if (replaced.length) localStorage.removeItem(activeSubprojectKey(houseId(replaced[0])));
  });
}

/** The document in an imported file; a file that holds none is the file's fault, not the storage's. */
function readProjectFile(text: string): House {
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    throw new Error(
      'Ce fichier est abîmé ou n’est pas une maison exportée par MyBob. Vos projets n’ont pas changé.',
    );
  }
  return readHouse(input);
}

export async function importProject(file: File) {
  try {
    if (file.size > 32 * 1024 * 1024) throw new Error('Le projet doit peser moins de 32 Mo.');
    const parsed = readProjectFile(await file.text());
    const name = await askProjectName(
      'Importer une maison',
      importDefaultName(file.name, parsed.projects[0].project.name),
      'Importer',
      pauseForDialog,
    );
    if (name === undefined) return;
    for (const { project } of parsed.projects) project.name = name;
    if (await installHouse(parsed)) toast('Maison importée et conservée dans ce navigateur.');
  } catch (error) {
    toast(userMessage(error, 'Impossible de lire ce projet.'));
  }
}

/** « Dupliquer »: clones the displayed project into an editable local copy. */
export async function duplicateProject(afterOpen?: () => void, target?: string): Promise<boolean> {
  if (!app.current) return false;
  const suggested = `${app.current.name} (copie)`.slice(0, 80);
  const name = await askProjectName(
    target ? 'Exemple en lecture seule' : 'Dupliquer le projet',
    suggested,
    target ? 'Dupliquer pour modifier' : 'Dupliquer',
    pauseForDialog,
    target
      ? `Pour modifier ${target}, créez une copie locale de « ${app.current.name} » avec ses meubles et ses finitions. L’exemple reste intact.`
      : undefined,
  );
  if (name === undefined) return false;
  try {
    const id = `projet-${crypto.randomUUID().slice(0, 8)}`;
    const parsed = readHouse({ ...withFurniture(currentHouse()), id, name });
    const installed = await installHouse(parsed, { confirmed: true });
    if (!installed) return false;
    afterOpen?.();
    toast('Copie locale créée et ouverte.');
    return true;
  } catch (error) {
    toast(userMessage(error, 'Duplication impossible.'));
    return false;
  }
}

/** Offers to duplicate a bundled example when the visitor asks to edit its plan or exterior. */
export function promptDuplicateDemo(kind: 'plan' | 'site', afterOpen: () => void) {
  void duplicateProject(afterOpen, kind === 'plan' ? 'le plan' : 'l’extérieur');
}

/** « Renommer »: the imported project on screen takes a new name; nothing else changes. */
export async function renameProject() {
  const before = imported.find((project) => project.id === app.current.id);
  if (!before || app.readOnlyLink) return;
  const name = await askProjectName('Renommer le projet', before.name, 'Renommer', pauseForDialog);
  if (name === undefined || name === before.name) return;
  try {
    assertProjectsUnchanged();
    const next = imported.map((project) =>
      houseId(project) === houseId(before) ? { ...project, name } : project,
    );
    writeProjects(next);
    imported = next;
    app.current = { ...app.current, name };
    renderProjectOptions();
    el<HTMLSelectElement>('#project-select').value = houseId(before);
    el('#header-project').textContent = name;
    scheduleLinkHashUpdate();
    toast('Projet renommé.');
  } catch (error) {
    toast(userMessage(error, 'Renommage impossible : la mémoire locale est indisponible.'));
  }
}

/** Takes projects and all they own out of this browser; false, with nothing changed, if it fails. */
function forgetProjects(gone: HouseProject[]) {
  const keys = [STORAGE, ...gone.flatMap(projectStorageKeys)];
  let saved: Backup = [];
  const next = imported.filter((project) => !gone.includes(project));
  try {
    assertProjectsUnchanged();
    saved = backup(keys);
    writeProjects(next);
    for (const key of keys.slice(1)) localStorage.removeItem(key);
  } catch {
    try {
      restoreBackup(saved);
    } catch {
      /* Keep reporting the failed operation if storage remains unavailable. */
    }
    toast(
      'Suppression impossible : la mémoire locale est indisponible. Votre projet reste ouvert.',
    );
    return false;
  }
  imported = next;
  gone.forEach(purgeProjectData);
  renderProjectOptions();
  return true;
}

/** « Supprimer »: an imported house leaves this browser, after confirmation. */
export function openRemoveProject() {
  const project = imported.find((project) => project.id === app.current.id);
  if (!project) return;
  const all = houseProjects(houseId(project));
  const contents =
    all.length > 1
      ? `Ce projet et ses ${all.length} sous-projets seront supprimés`
      : 'Ce projet et les aménagements de ses niveaux seront supprimés';
  confirmRemoval(
    'SUPPRIMER CE PROJET',
    `Supprimer « ${project.name} » ?`,
    `${contents} de cet ordinateur. Exportez une copie pour les conserver.`,
    'Supprimer le projet',
    async () => {
      if (!forgetProjects(all)) return;
      localStorage.removeItem(activeSubprojectKey(houseId(project)));
      closeDialog();
      await showAfterRemoval(projects[0].id, 'Projet et aménagements supprimés de cet ordinateur.');
    },
  );
}

function confirmRemoval(
  eyebrow: string,
  title: string,
  text: string,
  action: string,
  remove: () => Promise<void>,
) {
  openDialog(
    eyebrow,
    `<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="${dialogActionsClass}"><button type="button" class="btn text-button ${dialogActionsStartClass}" data-variant="ghost" id="export-before-delete">${icon('export', 17)} Exporter une copie</button><button type="button" class="btn text-button" data-variant="outline" id="cancel-delete-project">Annuler</button><button type="button" class="btn danger-button" data-variant="destructive" id="confirm-delete-project">${esc(action)}</button></div>`,
  );
  el('#export-before-delete').addEventListener('click', downloadProject);
  el('#cancel-delete-project').addEventListener('click', closeDialog);
  el('#confirm-delete-project').addEventListener('click', () => void remove());
}

async function showAfterRemoval(id: string, message: string) {
  try {
    await openWithFeedback(() => loadProject(id));
    toast(message);
  } catch (error) {
    toast(
      error instanceof Error
        ? error.message
        : 'Le projet a été supprimé, mais la vue suivante n’a pas pu être chargée.',
    );
  }
}

/* ---------------------------------------------------------------------------------------------- */
/* Sub-projects of the displayed house                                                            */
/* ---------------------------------------------------------------------------------------------- */

/** The displayed sub-project if it can be changed; says why otherwise. */
function editableSubproject(): HouseProject | undefined {
  if (app.readOnlyLink) toast(READ_ONLY_TOAST);
  return app.readOnlyLink ? undefined : imported.find(({ id }) => id === app.current.id);
}

/** A name no other sub-project of the house has. */
function freeSubprojectName(name: string, others: HouseProject[]) {
  const title = subprojectName(name);
  const same = (other: string) => other.toLocaleLowerCase() === title.toLocaleLowerCase();
  if (others.some(({ subproject }) => subproject && same(subproject.name)))
    throw new Error('Ce nom de sous-projet est déjà utilisé.');
  return title;
}

const FIRST_SUBPROJECT = 'Projet initial';
const NAME_FIELD = { label: 'Nom du sous-projet', max: MAX_SUBPROJECT_NAME };

/** « Dupliquer le sous-projet »: a complete, independent copy of the one on screen joins the house. */
export async function duplicateSubproject(): Promise<void> {
  if (!app.readOnlyLink && !isImported(app.current.id)) {
    await duplicateProject(() => void duplicateSubproject(), 'les sous-projets');
    return;
  }
  const source = editableSubproject();
  if (!source) return;
  const house = houseId(source);
  const siblings = houseProjects(house);
  if (siblings.length >= MAX_SUBPROJECTS) {
    toast(`Une maison contient jusqu’à ${MAX_SUBPROJECTS} sous-projets.`);
    return;
  }
  const name = await askProjectName(
    'Dupliquer le sous-projet',
    `Sous-projet ${siblings.length + 1}`,
    'Dupliquer',
    pauseForDialog,
    source.subproject
      ? 'La copie est indépendante : murs, extérieur, meubles et finitions.'
      : `La copie est indépendante : murs, extérieur, meubles et finitions. L’original s’appellera « ${FIRST_SUBPROJECT} ».`,
    NAME_FIELD,
  );
  if (name === undefined) return;
  try {
    const named = siblings.map((project) => ({
      ...project,
      subproject: project.subproject ?? { house, name: FIRST_SUBPROJECT },
    }));
    const title = freeSubprojectName(name, named);
    const { furnishing, ...plan } = currentDocument();
    const project: HouseProject = {
      ...plan,
      id: subprojectId(house, crypto.randomUUID().slice(0, 8)),
      subproject: { house, name: title },
    };
    assertProjectsUnchanged();
    const next = imported.flatMap((other) => {
      const kept = named.find(({ id }) => id === other.id) ?? other;
      return other === source ? [kept, project] : [kept];
    });
    const key = furnishingStorageKey(project.id);
    try {
      localStorage.setItem(key, JSON.stringify(furnishing));
      writeProjects(next);
    } catch (error) {
      localStorage.removeItem(key);
      throw error;
    }
    imported = next;
    renderProjectOptions();
    await openSubproject(project.id);
    toast(`Sous-projet « ${title} » créé et ouvert.`);
  } catch (error) {
    toast(userMessage(error, 'Duplication impossible : la mémoire locale est indisponible.'));
  }
}

/** « Renommer le sous-projet ». */
export async function renameSubproject() {
  const before = editableSubproject();
  if (!before?.subproject) return;
  const { house, name: current } = before.subproject;
  const typed = await askProjectName(
    'Renommer le sous-projet',
    current,
    'Renommer',
    pauseForDialog,
    undefined,
    NAME_FIELD,
  );
  if (typed === undefined || typed === current) return;
  try {
    const others = houseProjects(house).filter((project) => project !== before);
    const subproject = { house, name: freeSubprojectName(typed, others) };
    assertProjectsUnchanged();
    const next = imported.map((project) =>
      project === before ? { ...project, subproject } : project,
    );
    writeProjects(next);
    imported = next;
    app.current = { ...app.current, subproject };
    renderProjectOptions();
    renderSubprojectOptions();
    scheduleLinkHashUpdate();
    toast('Sous-projet renommé.');
  } catch (error) {
    toast(userMessage(error, 'Renommage impossible : la mémoire locale est indisponible.'));
  }
}

/** « Supprimer le sous-projet »: the others stay; a house always keeps one. */
export function openRemoveSubproject() {
  const project = editableSubproject();
  if (!project?.subproject) return;
  const all = houseProjects(project.subproject.house);
  if (all.length < 2) return;
  const index = all.indexOf(project);
  const neighbour = all[index + 1] ?? all[index - 1];
  confirmRemoval(
    'SUPPRIMER CE SOUS-PROJET',
    `Supprimer « ${project.subproject.name} » ?`,
    'Son plan, son extérieur et ses meubles seront supprimés de cet ordinateur. Les autres sous-projets de la maison restent.',
    'Supprimer le sous-projet',
    async () => {
      if (!forgetProjects([project])) return;
      closeDialog();
      await showAfterRemoval(neighbour.id, 'Sous-projet supprimé.');
    },
  );
}
