import { dialogActionsClass, dialogActionsStartClass } from '../ui/dialogLayout';
import { userMessage } from '../errorMessage';
import type { HouseProject } from '../model/types';
import { validateProject } from '../model/validate';
import type { ShareDocument } from '../model/linkPacker';
import { escapeHtml as esc } from '../ui/format';
import { icon } from '../ui/icons';
import { chooseItem, menuChoice } from '../ui/menuChoice';
import { confirmImportReplacement } from '../ui/confirmImport';
import { chooseProjectToReplace } from '../ui/chooseProjectToReplace';
import { askProjectName, exportFileName, importDefaultName } from '../ui/projectName';
import {
  emptyFurnishing,
  readFurnishing,
  furnishingStorageKey,
  legacyFurnishingStorageKeys,
  type Furnishing,
} from '../furniture/layouts';
import { houseId, joinHouse, plansOf, splitHouse, type HouseDocument } from '../model/subprojects';
import { closeDialog, downloadText, el, openDialog, pauseForDialog, toast } from './dom';
import {
  activeSubprojectKey,
  allProjects,
  assertProjectsUnchanged,
  discardUnreadableProjects,
  findProject,
  firstProject,
  houseProjects,
  importedProjects,
  lastShownProject,
  markProjectsStale,
  PROJECTS_KEY,
  saveImported,
  unreadableProjectsFile,
  watchStaleProjects,
} from './projectStore';
import { app, MAX_IMPORTED } from './state';
import { deleteProjectTracings } from './tracingStore';
import { clearProjectHistories, setLayoutStatus } from './furnitureController';
import { loadProject } from './projectView';
import { openWithFeedback } from './projectOpening';
import { scheduleLinkHashUpdate } from './shareLinkSync';
import { paintedProject, paintStorageKey } from './roomPaint';
import { solarStorageKey } from '../ui/solarPanel';

/*
 * What the visitor does with the projects of `projectStore`: the menu of houses, and the documents
 * that move a project in or out — JSON export, import and link installation.
 */

/** The displayed house's sub-projects, whether it is owned or received by link. */
export const displayedSubprojects = () =>
  app.readOnlyLink ? app.receivedProjects : houseProjects(houseId(app.current));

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

/** Houses in order of first appearance, each with its sub-projects in order. */
function groupedHouses(
  list: readonly HouseProject[],
): { id: string; name: string; projects: HouseProject[] }[] {
  const byHouse = new Map<string, { id: string; name: string; projects: HouseProject[] }>();
  for (const project of list) {
    const id = houseId(project);
    const group = byHouse.get(id);
    if (group) group.projects.push(project);
    else byHouse.set(id, { id, name: project.name, projects: [project] });
  }
  return [...byHouse.values()];
}

function renderHouseEntry({
  id,
  name,
  projects,
}: {
  id: string;
  name: string;
  projects: readonly HouseProject[];
}): HTMLElement[] {
  const houseButton = menuChoice('house', id, name);
  if (projects.length < 2) return [houseButton];
  const group = document.createElement('div');
  group.className = 'header-menu-subprojects';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', `Sous-projets de ${name}`);
  group.dataset.subprojectsOf = id;
  group.append(
    ...projects.map(({ id: projectId, subproject, name: projectName }) =>
      menuChoice('subproject', projectId, subproject?.name ?? projectName),
    ),
  );
  return [houseButton, group];
}

export function renderProjectOptions() {
  const list = groupedHouses(allProjects());
  if (app.readOnlyLink && app.current) {
    const received = app.receivedProjects.length ? app.receivedProjects : [app.current];
    const id = houseId(received[0]);
    if (!list.some((group) => group.id === id)) {
      list.push({ id, name: `${received[0].name} - reçu`, projects: [...received] });
    }
  }
  el('#project-list').replaceChildren(...list.flatMap(renderHouseEntry));
  const quota = document.querySelector('#project-quota');
  const count = houseCount(importedProjects());
  if (quota)
    quota.textContent = count >= Math.ceil(MAX_IMPORTED * 0.75) ? `${count}/${MAX_IMPORTED}` : '';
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

// From the start: a link opened then may already find another tab's write.
watchStaleProjects(showStaleBanner);

/** Watches other tabs' writes to the project list and to the projects' furniture. */
export function wireProjectStorageWatch() {
  app.layoutSession.onStale = showStaleBanner;
  window.addEventListener('storage', (event) => {
    if (event.storageArea !== localStorage) return;
    if (event.key === null || event.key === furnishingStorageKey(app.current.id))
      app.layoutSession.markStale(app.current.id);
    else if (event.key === PROJECTS_KEY) markProjectsStale();
    else {
      const other = allProjects().find(({ id }) => furnishingStorageKey(id) === event.key);
      if (other) app.layoutSession.reread(other.id);
      if (other && houseId(other) === houseId(app.current)) scheduleLinkHashUpdate();
    }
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
    downloadText('projets-non-restaures.json', unreadableProjectsFile()),
  );
  const discard = document.createElement('button');
  discard.type = 'button';
  discard.className = 'btn text-button';
  discard.dataset.variant = 'outline';
  discard.dataset.size = 'sm';
  discard.textContent = 'Supprimer la quarantaine';
  discard.addEventListener('click', () => {
    if (!discardUnreadableProjects()) {
      toast('Impossible de supprimer la quarantaine sur cet ordinateur.');
      return;
    }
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

/** Saves a changed project list, the displayed house staying selected. */
export function saveProjects(next: HouseProject[]) {
  saveImported(next);
  renderProjectOptions();
  const houseList = el('#project-list');
  chooseItem(houseList, 'house', houseId(app.current));
  chooseItem(houseList, 'subproject', app.current.id);
}

/* ---------------------------------------------------------------------------------------------- */
/* Documents: export, import, installation                                                        */
/* ---------------------------------------------------------------------------------------------- */

/** The displayed sub-project's current state, in the shape of an export. */
export function currentDocument(): ShareDocument {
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

/** A validated house awaiting installation: its sub-projects, each apart from its furniture. */
export interface IncomingHouse {
  activeId: string;
  projects: { project: HouseProject; furnishing?: Furnishing }[];
}

/**
 * Validates a complete export (file or link) and separates the arrangements awaiting
 * installation. Does not modify the received object: a link's document stays intact for
 * a later adoption.
 */
export function readHouse(input: unknown): IncomingHouse {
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
export function installFurnishing({ project, furnishing }: IncomingHouse['projects'][number]) {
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
  incoming: IncomingHouse,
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
  const others = importedProjects().filter((project) => houseId(project) !== house);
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
    const previousProjectId = app.current.id;
    const previousLevelId = app.viewer.level.id;
    const touched = [...new Map([...existing, ...added].map((p) => [p.id, p])).values()];
    const entries = touched.map(({ id }) => [id, layoutSession.capture(id)] as const);
    const keys = [...touched.flatMap(projectStorageKeys), activeSubprojectKey(house)];
    const { readOnlyLink, receivedShare, receivedProjects } = app;
    let undo: () => void;
    try {
      undo = saveImported(next, keys, () => {
        // The document carries its paint and its sun: earlier local choices would override them.
        for (const key of keys) localStorage.removeItem(key);
        for (const { project, furnishing } of incoming.projects)
          localStorage.setItem(
            furnishingStorageKey(project.id),
            JSON.stringify(furnishing ?? emptyFurnishing(project.levels.map((level) => level.id))),
          );
      });
    } catch {
      throw new Error(
        'La mémoire locale est indisponible ou pleine. Exportez vos projets avant de libérer de la place.',
      );
    }
    incoming.projects.forEach(installFurnishing);
    for (const { id } of touched) clearProjectHistories(id);
    try {
      // The same house may be on screen as received by link: the installed one takes its place.
      app.readOnlyLink = false;
      renderProjectOptions();
      loadProject(incoming.activeId);
    } catch (error) {
      Object.assign(app, { readOnlyLink, receivedShare, receivedProjects });
      undo();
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
function readProjectFile(text: string): IncomingHouse {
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
  const before = importedProjects().find(({ id }) => id === app.current.id);
  if (!before || app.readOnlyLink) return;
  const name = await askProjectName('Renommer le projet', before.name, 'Renommer', pauseForDialog);
  if (name === undefined || name === before.name) return;
  try {
    saveProjects(
      importedProjects().map((project) =>
        houseId(project) === houseId(before) ? { ...project, name } : project,
      ),
    );
    app.current = { ...app.current, name };
    el('#header-project').textContent = name;
    scheduleLinkHashUpdate();
    toast('Projet renommé.');
  } catch (error) {
    toast(userMessage(error, 'Renommage impossible : la mémoire locale est indisponible.'));
  }
}

/** Takes projects and all they own out of this browser; false, with nothing changed, if it fails. */
export function forgetProjects(gone: HouseProject[]) {
  const keys = gone.flatMap(projectStorageKeys);
  try {
    saveImported(
      importedProjects().filter((project) => !gone.includes(project)),
      keys,
      () => keys.forEach((key) => localStorage.removeItem(key)),
    );
  } catch {
    toast(
      'Suppression impossible : la mémoire locale est indisponible. Votre projet reste ouvert.',
    );
    return false;
  }
  gone.forEach(purgeProjectData);
  renderProjectOptions();
  return true;
}

/** « Supprimer »: an imported house leaves this browser, after confirmation. */
export function openRemoveProject() {
  const project = importedProjects().find(({ id }) => id === app.current.id);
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
      await showAfterRemoval(
        firstProject()!.id,
        'Projet et aménagements supprimés de cet ordinateur.',
      );
    },
  );
}

export function confirmRemoval(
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

export async function showAfterRemoval(id: string, message: string) {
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
