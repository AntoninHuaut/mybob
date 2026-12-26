import type { HouseProject } from '../model/types';
import { userMessage } from '../errorMessage';
import { furnishingStorageKey } from '../furniture/layouts';
import {
  houseId,
  MAX_SUBPROJECT_NAME,
  MAX_SUBPROJECTS,
  subprojectId,
  subprojectName,
} from '../model/subprojects';
import { askProjectName } from '../ui/projectName';
import { closeDialog, pauseForDialog, toast } from './dom';
import {
  confirmRemoval,
  currentDocument,
  duplicateProject,
  forgetProjects,
  saveProjects,
  showAfterRemoval,
} from './projectLibrary';
import { houseProjects, importedProjects, isImported } from './projectStore';
import { openingFinished } from './projectOpening';
import { openSubproject, renderSubprojectOptions } from './projectView';
import { scheduleLinkHashUpdate } from './shareLinkSync';
import { app, READ_ONLY_TOAST } from './state';

/* Duplicate, rename and delete the displayed sub-project of an owned house. */

/** The displayed sub-project if it can be changed; says why otherwise. */
function editableSubproject(): HouseProject | undefined {
  if (app.readOnlyLink) toast(READ_ONLY_TOAST);
  return app.readOnlyLink ? undefined : importedProjects().find(({ id }) => id === app.current.id);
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
    await duplicateProject(
      () => void openingFinished().then(duplicateSubproject),
      'les sous-projets',
    );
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
    const next = importedProjects().flatMap((other) => {
      const kept = named.find(({ id }) => id === other.id) ?? other;
      return other === source ? [kept, project] : [kept];
    });
    const key = furnishingStorageKey(project.id);
    try {
      localStorage.setItem(key, JSON.stringify(furnishing));
      saveProjects(next);
    } catch (error) {
      localStorage.removeItem(key);
      throw error;
    }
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
    saveProjects(
      importedProjects().map((project) =>
        project === before ? { ...project, subproject } : project,
      ),
    );
    app.current = { ...app.current, subproject };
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
