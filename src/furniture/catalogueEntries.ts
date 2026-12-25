import { OPENING_CATALOGUE, OPENING_TYPES, type OpeningType } from '../model/openingCatalogue';
import type { StairTool } from '../model/stairEdit';
import { categoryPreset } from './categories/models';
import {
  createFurniture,
  FURNITURE_CATEGORIES,
  type FurnitureInput,
  type FurnitureItem,
  type FurnitureKind,
  type WallPlatePost,
} from './model';

/** What a Plan tool places on a click. */
export type PlanPart = { opening: OpeningType } | { stair: StairTool };

/** One card of the catalogue. */
export interface CatalogueEntry {
  id: string;
  label: string;
  /** Other words that find it. */
  words?: string;
  /** Usually wanted several times: it stays on the pointer until Échap. */
  stays?: boolean;
  /** None for the openings, the stairs and the ceiling light, which belong to the plan. */
  piece?: FurnitureInput;
  part?: PlanPart;
}

/** What a chosen card puts on the pointer. */
export interface Placeable {
  entry: string;
  name: string;
  stays?: boolean;
  /** None for what belongs to the plan. */
  item?: FurnitureItem;
  part?: PlanPart;
}

export const CEILING_LIGHT = 'ceiling-light';
export const ELECTRICITY = 'Électricité et lumières';
export const OPENINGS = 'Portes et fenêtres';

export const partEntry = (part: PlanPart) =>
  'opening' in part ? `opening-${part.opening}` : `stair-${part.stair}`;

const plate = (
  id: string,
  label: string,
  posts: WallPlatePost[],
  elevation: number,
  words: string,
): CatalogueEntry => ({
  id,
  label,
  words,
  stays: true,
  piece: { kind: 'wall-plate', name: label, elevation, params: { posts } },
});

/** Kinds offered as several ready-made pieces. */
const VARIANTS: Partial<Record<FurnitureKind, CatalogueEntry[]>> = {
  'wall-plate': [
    plate('socket', 'Prise simple', ['socket'], 0.26, 'courant'),
    plate('socket-double', 'Prise double', ['socket', 'socket'], 0.26, 'courant'),
    plate('switch', 'Interrupteur', ['switch'], 1.06, 'lumière'),
    plate('shutter', 'Commande de volet', ['shutter'], 1.06, 'interrupteur roulant'),
    plate('rj45', 'Prise RJ45', ['rj45'], 0.26, 'réseau internet ethernet'),
    plate('tv-socket', 'Prise TV', ['tv'], 0.26, 'antenne télévision'),
  ],
  'wall-light': [
    {
      id: 'wall-light',
      label: 'Applique',
      words: 'lampe',
      stays: true,
      piece: { kind: 'wall-light' },
    },
  ],
  tree: [
    { id: 'tree', label: 'Arbre', words: 'jardin feuillu', stays: true, piece: { kind: 'tree' } },
  ],
  conifer: [
    {
      id: 'conifer',
      label: 'Conifère',
      words: 'jardin arbre sapin',
      stays: true,
      piece: { kind: 'conifer' },
    },
  ],
  shrub: [
    {
      id: 'shrub',
      label: 'Arbuste',
      words: 'jardin buisson massif plante',
      stays: true,
      piece: { kind: 'shrub' },
    },
  ],
  'flower-bed': [
    {
      id: 'flower-bed',
      label: 'Massif de fleurs',
      words: 'jardin plante bordure',
      stays: true,
      piece: { kind: 'flower-bed' },
    },
  ],
  'vegetable-bed': [
    {
      id: 'vegetable-bed',
      label: 'Potager',
      words: 'jardin légumes carré bac tomates salades',
      piece: { kind: 'vegetable-bed' },
    },
  ],
  'garden-shed': [
    {
      id: 'garden-shed',
      label: 'Cabanon de jardin',
      words: 'abri remise outils',
      piece: { kind: 'garden-shed' },
    },
  ],
  'fiat-500e': [
    {
      id: 'fiat-500e',
      label: 'Fiat 500 électrique',
      words: 'voiture auto véhicule garage',
      piece: { kind: 'fiat-500e' },
    },
  ],
  'ford-fiesta': [
    {
      id: 'ford-fiesta',
      label: 'Ford Fiesta 2018',
      words: 'voiture auto véhicule garage',
      piece: { kind: 'ford-fiesta' },
    },
  ],
};

const entriesOf = (kind: FurnitureKind): CatalogueEntry[] =>
  VARIANTS[kind] ?? [{ id: kind, label: categoryPreset(kind).label, piece: { kind } }];

const partCard = (part: PlanPart, label: string, words: string): CatalogueEntry => ({
  id: partEntry(part),
  label,
  words,
  part,
});

const PLAN_FAMILIES: { title: string; entries: CatalogueEntry[] }[] = [
  {
    title: OPENINGS,
    entries: OPENING_TYPES.map((opening) =>
      partCard({ opening }, OPENING_CATALOGUE[opening].label, 'ouverture mur'),
    ),
  },
  {
    title: 'Escaliers',
    entries: [
      partCard({ stair: 'straight' }, 'Escalier droit', 'marches étage'),
      partCard({ stair: 'quarter' }, 'Quart tournant', 'escalier marches étage'),
      partCard({ stair: 'hatch' }, 'Trémie seule', 'escalier ouverture plancher'),
    ],
  },
];

const PIECE_FAMILIES = FURNITURE_CATEGORIES.map(({ title, kinds }) => ({
  title,
  entries: [
    ...kinds.flatMap(entriesOf),
    ...(title === ELECTRICITY
      ? [{ id: CEILING_LIGHT, label: 'Plafonnier', words: 'luminaire lampe plafond', stays: true }]
      : []),
  ] as CatalogueEntry[],
}));

export const CATALOGUE_FAMILIES = [...PIECE_FAMILIES, ...PLAN_FAMILIES];

export const catalogueEntry = (id: string) =>
  CATALOGUE_FAMILIES.flatMap(({ entries }) => entries).find((entry) => entry.id === id)!;

export function placeable(entry: CatalogueEntry, sectionId?: string): Placeable {
  const { id, label, stays, piece, part } = entry;
  return {
    entry: id,
    name: label,
    stays,
    part,
    ...(piece ? { item: createFurniture({ ...piece, ...(sectionId ? { sectionId } : {}) }) } : {}),
  };
}
