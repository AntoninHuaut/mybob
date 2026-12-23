import { record } from '../furniture/validation';
import type { ShareDocument } from './linkPacker';
import type { HouseProject } from './types';

/*
 * A house holds one or more sub-projects, each a complete and independent plan. In memory and in
 * `localStorage` every sub-project is a `HouseProject` of its own whose `subproject` names its
 * house; a file or a link gathers them.
 */

export const MAX_SUBPROJECTS = 10;
export const MAX_SUBPROJECT_NAME = 60;

/** A house of several sub-projects in a file: each entry keeps its own identifier and name. */
export interface HouseFile {
  schemaVersion: 1;
  id: string;
  name: string;
  activeId: string;
  subprojects: ShareDocument[];
}
/** What a file or a link holds: a plan alone, or a house of several sub-projects. */
export type HouseDocument = ShareDocument | HouseFile;

const text = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;

export const isHouseFile = (document: HouseDocument): document is HouseFile =>
  'subprojects' in document;
/** Every plan of the document, whether it holds one or several. */
export const plansOf = (document: HouseDocument): ShareDocument[] =>
  isHouseFile(document) ? document.subprojects : [document];

export const houseId = (project: HouseProject) => project.subproject?.house ?? project.id;

export function subprojectName(value: unknown): string {
  if (!text(value, MAX_SUBPROJECT_NAME))
    throw new Error(`Donnez au sous-projet un nom de 1 à ${MAX_SUBPROJECT_NAME} caractères.`);
  return value.trim();
}

/** The first sub-project keeps the house's identifier, the others extend it. */
export const subprojectId = (house: string, id: string) => (id === house ? id : `${house}/${id}`);
/** The identifier a sub-project has inside its house's file. */
export const entryId = (house: string, id: string) =>
  id.startsWith(`${house}/`) ? id.slice(house.length + 1) : id;

/** Gathers the sub-projects of one house into what a file or a link holds. */
export function joinHouse(documents: ShareDocument[], activeId: string): HouseDocument {
  const id = houseId(documents[0]);
  const entries = documents.map(({ subproject, ...document }) => ({
    ...document,
    id: entryId(id, document.id),
    name: subproject?.name ?? document.name,
  }));
  const { name } = documents[0];
  if (entries.length === 1) return { ...entries[0], id, name };
  const active = documents.findIndex((document) => document.id === activeId);
  return {
    schemaVersion: 1,
    id,
    name,
    activeId: entries[Math.max(0, active)].id,
    subprojects: entries,
  };
}

/** Separates a house into its plans, not yet validated, with the identifiers they are stored under. */
export function splitHouse(input: unknown): { activeId: string; plans: unknown[] } {
  if (!record(input) || input.subprojects === undefined) {
    if (!record(input)) return { activeId: '', plans: [input] };
    const { subproject: _, ...plan } = input;
    return { activeId: String(plan.id), plans: [plan] };
  }
  const { id: house, name, activeId, subprojects } = input;
  if (
    input.schemaVersion !== 1 ||
    !text(house, 200) ||
    !text(name, 500) ||
    !Array.isArray(subprojects) ||
    !subprojects.length ||
    subprojects.length > MAX_SUBPROJECTS
  )
    throw new Error(`Les sous-projets de cette maison sont invalides (1 à ${MAX_SUBPROJECTS}).`);
  const ids = new Set<string>();
  const plans = subprojects.map((entry: unknown) => {
    if (!record(entry) || !text(entry.id, 200) || ids.has(entry.id))
      throw new Error('Identifiant de sous-projet invalide.');
    ids.add(entry.id);
    return {
      ...entry,
      id: subprojectId(house, entry.id),
      name,
      subproject: { house, name: subprojectName(entry.name) },
    };
  });
  if (typeof activeId !== 'string' || !ids.has(activeId))
    throw new Error('Le sous-projet affiché est introuvable.');
  return { activeId: subprojectId(house, activeId), plans };
}
