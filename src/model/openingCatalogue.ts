import type { Opening } from './types';

/** The opening types offered in « Modifier le plan », each stored as a model `kind` and flags. */
export type OpeningType =
  'door' | 'double-door' | 'french-window' | 'garage' | 'passage' | 'window' | 'bay';

/** The two placing tools: Porte and Fenêtre, each offering its own types. */
export type OpeningFamily = 'door' | 'window';

type Template = Omit<Opening, 'id' | 'offset' | 'exterior'>;

interface CatalogueEntry {
  label: string;
  /** With its article, for « Cliquez sur un mur pour y placer … ». */
  noun: string;
  family: OpeningFamily;
  template: Template;
}

/** Whether the opening has panes: a window, a glazed door, or a bay on the outside. */
export function hasGlass(opening: Opening): boolean {
  return (
    opening.kind === 'window' ||
    (opening.kind === 'door' && opening.glazed === true) ||
    (opening.kind === 'sliding' && opening.exterior === true)
  );
}

/** The openings that get an exterior sill and the house's roller shutters. */
export const isWindowOrBay = ({ kind }: Pick<Opening, 'kind'>) =>
  kind === 'window' || kind === 'sliding';

/** Whether the opening takes a roller shutter, on a house that has them (`site.shutterColor`). */
export const hasShutter = (
  opening: Pick<Opening, 'kind' | 'glazed' | 'noShutter' | 'shutter'>,
): boolean => (isWindowOrBay(opening) ? !opening.noShutter : !!opening.shutter);

export const isFrenchWindow = ({ kind, glazed }: Pick<Opening, 'kind' | 'glazed'>) =>
  kind === 'door' && glazed === true;

export const OPENING_CATALOGUE: Record<OpeningType, CatalogueEntry> = {
  door: {
    label: 'Porte',
    noun: 'la porte',
    family: 'door',
    template: { kind: 'door', width: 0.9, height: 2.05, hinge: 'start', swing: 1 },
  },
  'double-door': {
    label: 'Porte double',
    noun: 'la porte double',
    family: 'door',
    template: { kind: 'door', width: 1.4, height: 2.05, swing: 1, leaves: 2 },
  },
  'french-window': {
    label: 'Porte-fenêtre',
    noun: 'la porte-fenêtre',
    family: 'door',
    template: { kind: 'door', width: 0.9, height: 2.15, hinge: 'start', swing: 1, glazed: true },
  },
  garage: {
    label: 'Porte de garage',
    noun: 'la porte de garage',
    family: 'door',
    template: { kind: 'garage', width: 2.4, height: 2 },
  },
  passage: {
    label: 'Passage',
    noun: 'le passage',
    family: 'door',
    template: { kind: 'passage', width: 0.9, height: 2.05 },
  },
  window: {
    label: 'Fenêtre',
    noun: 'la fenêtre',
    family: 'window',
    template: { kind: 'window', width: 1.2, height: 1.2, sill: 0.9 },
  },
  bay: {
    label: 'Baie vitrée',
    noun: 'la baie vitrée',
    family: 'window',
    template: { kind: 'sliding', width: 2.4, height: 2.15, sill: 0 },
  },
};

export const OPENING_TYPES = Object.keys(OPENING_CATALOGUE) as OpeningType[];

/** The catalogue type an opening shows as, whatever file it came from. */
export function openingType(opening: Opening): OpeningType {
  switch (opening.kind) {
    case 'window':
      return 'window';
    case 'sliding':
      return 'bay';
    case 'garage':
      return 'garage';
    case 'passage':
      return 'passage';
    case 'door':
      return opening.glazed ? 'french-window' : opening.leaves === 2 ? 'double-door' : 'door';
  }
}

/** Kinds whose `hinge` names a side: a leaf's jamb, or where a bay's leaf slides from. */
const HINGED: Opening['kind'][] = ['door', 'window', 'sliding'];

/**
 * The opening turned into another type: its id, place, width and exterior side are kept, and
 * its hinge side between door, window and bay; the rest comes from the type, except a height
 * that still suits it (a door's height for a door).
 */
export function retypeOpening(opening: Opening, type: OpeningType): Opening {
  const { template } = OPENING_CATALOGUE[type];
  const sameKind = template.kind === opening.kind;
  const next: Opening = {
    id: opening.id,
    offset: opening.offset,
    ...template,
    width: opening.width,
    ...(sameKind ? { height: opening.height } : {}),
  };
  if (opening.exterior !== undefined) next.exterior = opening.exterior;
  if (opening.color !== undefined) next.color = opening.color;
  if (opening.leafDesign !== undefined && next.kind === 'door' && !next.glazed)
    next.leafDesign = opening.leafDesign;
  if (opening.frosted && hasGlass(next)) next.frosted = true;
  if (opening.noShutter && isWindowOrBay(next)) next.noShutter = true;
  if (opening.shutter && isFrenchWindow(next)) next.shutter = true;
  if (sameKind && template.sill !== undefined && opening.sill !== undefined)
    next.sill = opening.sill;
  if (template.kind === 'door' && opening.kind === 'door' && opening.swing !== undefined)
    next.swing = opening.swing;
  if (
    opening.hinge !== undefined &&
    HINGED.includes(opening.kind) &&
    HINGED.includes(next.kind) &&
    next.leaves !== 2
  )
    next.hinge = opening.hinge;
  return next;
}
