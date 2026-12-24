import { userMessage } from '../errorMessage';
import { wallLength } from '../model/geometry';
import {
  hasGlass,
  isFrenchWindow,
  isWindowOrBay,
  OPENING_CATALOGUE,
  OPENING_TYPES,
  openingType,
  type OpeningType,
} from '../model/openingCatalogue';
import type { Finishes, LevelChange } from '../model/levelEdit';
import { DEFAULT_PLASTER_COLOR } from '../model/paint';
import type { OpeningMeasurements } from '../model/openingEdit';
import {
  DEFAULT_QUARTER_TURN,
  isAxisAlignedRectangle,
  missesHatch,
  type StairChange,
} from '../model/stairEdit';
import type { OpeningFinish, PlanSelection, RoomChange } from '../model/planEdit';
import { stairWalkLength } from '../model/stairGeometry';
import type {
  Level,
  Opening,
  Point2,
  QuarterTurn,
  Room,
  RoomFloorFinish,
  Wall,
  WallTiles,
} from '../model/types';
import { tilesOnWall, wallFacesOf, type TilesPlace, type WallFace } from '../model/wallTiles';
import { setHidden } from './domWrites';
import { captureFocus, restoreFocus } from './focusKeeper';
import { area, centimetresLabel, escapeHtml } from './format';
import {
  centimetresValue,
  cmField as cmFieldBase,
  fold,
  options,
  pair,
  syncTileLook,
  tileLookFields,
  withTileLook,
} from './inspectorFields';
import { UNUSED_SPACE, surfaceRows } from './roomPanels';

export interface PlanInspectorHost {
  /** `height: null` gives the wall the level's ceiling height again. */
  onWall(
    id: string,
    change: { length?: number; thickness?: number; exterior?: boolean; height?: number | null },
  ): void;
  onRoom(id: string, change: RoomChange): void;
  /** Tiles one more zone of a wall, on the first room it faces. */
  onAddTiles(wallId: string): void;
  /** Replaces a zone, moved to the side of `roomId`. */
  onTiles(at: TilesPlace, zone: WallTiles, roomId: string): void;
  onDeleteTiles(at: TilesPlace): void;
  onFinishes(change: Partial<Finishes>): void;
  onOpening(wallId: string, id: string, change: Partial<OpeningMeasurements>): void;
  onOpeningFinish(wallId: string, id: string, change: OpeningFinish): void;
  /** Turns the opening into another catalogue type. */
  onType(wallId: string, id: string, type: OpeningType): void;
  onDelete(): void;
  /** Cuts the selected wall where it was clicked. */
  onSplit(): void;
  /** Rejoins the selected wall with a collinear touching neighbour, when one exists. */
  onJoin?(neighborId: string): void;
  onStair(id: string, change: StairChange): void;
  /** A hatch's new width or depth, in metres. */
  onHatch(index: number, change: { width?: number; depth?: number }): void;
  onLevel(change: LevelChange): void;
  onAddLevel(): void;
  onAddBasement?(): void;
  onDeleteLevel(): void;
}

const ROOM_KINDS: Record<Room['kind'], string> = {
  living: 'Pièce de vie',
  bedroom: 'Chambre',
  bathroom: 'Salle d’eau',
  circulation: 'Circulation',
  garage: 'Garage',
  storage: 'Rangement',
  unused: UNUSED_SPACE,
};
const STAIR_SHAPES: [string, string][] = [
  ['', 'Droit'],
  ['winders', 'Quart tournant balancé'],
  ['landing', 'Quart tournant avec palier'],
];
const STAIR_SIDES: [QuarterTurn['side'], string][] = [
  ['left', 'Gauche'],
  ['right', 'Droite'],
];
const STAIR_TURN_AT: [QuarterTurn['at'], string][] = [
  ['bottom', 'En bas'],
  ['middle', 'Au milieu'],
  ['top', 'En haut'],
  ['both', 'En bas et en haut'],
];
const TYPE_OPTIONS = OPENING_TYPES.map((type): [string, string] => [
  type,
  OPENING_CATALOGUE[type].label,
]);

/** A rectangular hatch's width (along x) and depth (along z), in metres. */
function hatchSize(polygon: Point2[]): [number, number] {
  const xs = polygon.map((p) => p[0]);
  const zs = polygon.map((p) => p[1]);
  return [Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)];
}

/** Finds a collinear touching neighbour that `joinWall` can merge back with `wall`. */
function joinableNeighbor(level: Level, wall: Wall): Wall | undefined {
  const same = (a: Point2, b: Point2) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-4;
  const dir = (w: Wall): Point2 => {
    const len = wallLength(w) || 1;
    return [(w.end[0] - w.start[0]) / len, (w.end[1] - w.start[1]) / len];
  };
  const d = dir(wall);
  return level.walls.find((other) => {
    if (other.id === wall.id) return false;
    if (Boolean(other.exterior) !== Boolean(wall.exterior)) return false;
    if (Math.abs(other.thickness - wall.thickness) > 1e-4) return false;
    if (other.height !== wall.height) return false;
    const touches =
      same(wall.end, other.start) ||
      same(wall.end, other.end) ||
      same(wall.start, other.start) ||
      same(wall.start, other.end);
    if (!touches) return false;
    const od = dir(other);
    return Math.abs(d[0] * od[1] - d[1] * od[0]) < 1e-3;
  });
}

/** Plan lengths are never negative unless they explicitly may be, such as a basement floor. */
const cmField = (name: string, label: string, metres: number, min = 0) =>
  cmFieldBase(name, label, metres, ` min="${min}"`);
const colorField = (name: string, label: string, value: string) =>
  `<label>${label}<input name="${name}" type="color" value="${value}"></label>`;
type LeafDesign = NonNullable<Opening['leafDesign']>;
const LEAF_DESIGN_OPTIONS: [string, string][] = [
  ['', 'Lisse'],
  ['grooves', 'Rainures verticales'],
  ['arc', 'Rainure en arc'],
  ['glazed-strip', 'Oculus vertical dépoli'],
];
/** The joinery colour a house has without `finishes.joineryColor`. */
const HOUSE_JOINERY_COLOR = '#f3f2ec';
const FLOOR_PATTERN_OPTIONS: [string, string][] = [
  ['', 'Sol de la maison'],
  ['planks', 'Lames'],
  ['tiles', 'Carreaux'],
];
const DEFAULT_FLOOR_FINISHES: Record<RoomFloorFinish['pattern'], RoomFloorFinish> = {
  planks: { pattern: 'planks', color: '#c8a27a', length: 1.2, width: 0.2 },
  tiles: { pattern: 'tiles', color: '#d9d6cf', length: 0.6, width: 0.6 },
};
const FLOOR_FIELDS = new Set(['floorPattern', 'floorColor', 'floorLength', 'floorWidth']);
const FLOOR_LOOK = 'floorLook:';

const TILE_SIZES = ['from', 'to', 'bottom', 'top', 'length', 'width'] as const;
const faceValue = ({ roomId, side }: Pick<WallFace, 'roomId' | 'side'>) => `${side}:${roomId}`;

/** A room's name, numbered when the wall stands in the middle of that room. */
function faceOptions(faces: WallFace[]): [string, string][] {
  return faces.map((face) => {
    const same = faces.filter((other) => other.roomId === face.roomId);
    return [
      faceValue(face),
      same.length > 1 ? `${face.name}, face ${same.indexOf(face) + 1}` : face.name,
    ];
  });
}

/** « Faïence » of a wall: its tiled zones, folded until it has one. */
function wallTilesHtml(level: Level, wall: Wall): string {
  const faces = faceOptions(wallFacesOf(level, wall.id));
  const placed = tilesOnWall(level, wall.id);
  const zones = placed.map(({ roomId, zone }, i) => {
    const name = (field: string) => `tiles${i}:${field}`;
    const current = faceValue({ roomId, side: zone.side });
    // A project file may tile a side the room no longer faces.
    const room = level.rooms.find((r) => r.id === roomId)!;
    const sides = faces.some(([value]) => value === current)
      ? faces
      : [...faces, [current, room.name] as [string, string]];
    return (
      `<fieldset class="plan-inspector-zone"><legend>Faïence ${i + 1}</legend>` +
      `<label>Côté<select name="${name('face')}" class="select" data-size="sm">${options(sides, current)}</select></label>` +
      `<div class="plan-inspector-pair">${cmField(name('from'), 'Début', zone.from)}${cmField(name('to'), 'Fin', zone.to)}` +
      `${cmField(name('bottom'), 'Bas', zone.bottom)}${cmField(name('top'), 'Haut', zone.top)}` +
      `${cmField(name('length'), 'Longueur du carreau', zone.length, 2)}${cmField(name('width'), 'Hauteur du carreau', zone.width, 2)}</div>` +
      colorField(name('color'), 'Couleur', zone.color) +
      tileLookFields(name(''), zone) +
      `<button type="button" class="btn text-button" data-variant="destructive-ghost" data-size="sm" data-action="delete-tiles" data-zone="${i}">Retirer cette faïence</button></fieldset>`
    );
  });
  return (
    `<details data-advanced${placed.length ? ' open' : ''}><summary>Faïence</summary>${zones.join('')}` +
    (placed.length
      ? '<p class="plan-inspector-value">Début et fin se mesurent depuis le début du mur, bas et haut depuis le sol de la pièce.</p>'
      : '') +
    (faces.length
      ? '<button type="button" class="btn plan-inspector-action" data-variant="outline" data-size="sm" data-action="add-tiles">Ajouter une faïence</button>'
      : '<p class="plan-inspector-value">Aucune pièce ne touche ce mur : il ne peut pas porter de faïence.</p>') +
    '</details>'
  );
}

/** The one-button side changes an opening offers: where it swings, hangs or slides from. */
function sideButtons(opening: Opening) {
  const button = (action: string, label: string) =>
    `<button type="button" class="btn" data-variant="outline" data-size="sm" data-action="${action}">${label}</button>`;
  const buttons =
    opening.kind === 'door'
      ? button('swing', 'Ouvrir de l’autre côté du mur') +
        (opening.leaves === 2 ? '' : button('hinge', 'Changer la charnière de côté'))
      : opening.kind === 'window'
        ? button('hinge', 'Changer la charnière de côté')
        : opening.kind === 'sliding'
          ? button('hinge', 'Changer le côté coulissant')
          : '';
  return buttons && `<div class="plan-inspector-actions">${buttons}</div>`;
}

/** Non-modal side panel of the Plan selection: each changed field is one edit. */
export class PlanInspector {
  private key = '';
  private reference: 'start' | 'end' = 'start';
  private level?: Level;
  private selection?: PlanSelection;
  /** The panel shows the displayed level instead of a selected element. */
  private levelMode = false;

  constructor(
    private readonly root: HTMLElement,
    private readonly host: PlanInspectorHost,
  ) {
    setHidden(root, true);
    root.addEventListener('change', (event) => this.onChange(event.target as HTMLInputElement));
    root.addEventListener('submit', (event) => event.preventDefault());
    root.addEventListener('click', (event) => {
      const action = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
      if (!action) return;
      const error = root.querySelector('[role=alert]');
      if (error) error.textContent = '';
      try {
        if (action.dataset.action === 'delete') host.onDelete();
        else if (action.dataset.action === 'split') host.onSplit();
        else if (action.dataset.action === 'join' && action.dataset.neighbor)
          host.onJoin?.(action.dataset.neighbor);
        else if (action.dataset.action === 'quarter' || action.dataset.action === 'reverse') {
          if (this.selection?.kind === 'stair')
            host.onStair(this.selection.id, { turn: action.dataset.action });
        } else if (action.dataset.action === 'add-level') host.onAddLevel();
        else if (action.dataset.action === 'add-basement') host.onAddBasement?.();
        else if (action.dataset.action === 'delete-level') host.onDeleteLevel();
        else if (action.dataset.action === 'add-tiles') {
          if (this.selection?.kind === 'wall') host.onAddTiles(this.selection.id);
        } else if (action.dataset.action === 'delete-tiles') {
          const placed = this.placedTiles(Number(action.dataset.zone));
          if (placed) host.onDeleteTiles({ roomId: placed.roomId, index: placed.index });
        } else if (action.dataset.action === 'opening-color-reset') {
          if (this.selection?.kind === 'opening')
            host.onOpeningFinish(this.selection.wallId, this.selection.id, { color: null });
        } else this.flip(action.dataset.action);
      } catch (failure) {
        if (error) error.textContent = userMessage(failure, 'Modification impossible.');
      }
    });
  }

  /** « Niveau »: the displayed level's name and heights, and the levels themselves. */
  showLevel(level: Level, finishes: Finishes = {}) {
    this.level = level;
    this.selection = undefined;
    this.levelMode = true;
    setHidden(this.root, false);
    const key = `level:${level.id}`;
    if (key !== this.key) {
      this.key = key;
      this.root.innerHTML = `<form class="plan-inspector-form"><h2>Niveau</h2><div class="plan-inspector-card"><label>Nom<input name="levelName" class="input" type="text" maxlength="80" value="${escapeHtml(level.name)}"></label>${pair(cmField('ceilingHeight', 'Hauteur sous plafond', level.ceilingHeight), cmField('elevation', 'Hauteur du sol', level.elevation, -1000))}</div><button type="button" class="btn plan-inspector-action" data-variant="outline" data-size="sm" data-action="add-level">Ajouter un étage au-dessus de la maison</button>${this.host.onAddBasement ? '<button type="button" class="btn plan-inspector-action" data-variant="outline" data-size="sm" data-action="add-basement">Ajouter un sous-sol</button>' : ''}${fold(
        'Finitions de toute la maison',
        `${colorField('wallColor', 'Murs intérieurs', finishes.wallColor ?? DEFAULT_PLASTER_COLOR)}${colorField('floorTint', 'Teinte du parquet', finishes.floorTint ?? '#ffffff')}<label>Parquet<select name="floorFinish" class="select" data-size="sm">${options(
          [
            ['', 'Chêne naturel'],
            ['blond-parquet', 'Parquet blond'],
          ],
          finishes.floorFinish ?? '',
        )}</select></label>${colorField('joineryColor', 'Menuiseries', finishes.joineryColor ?? '#f3f2ec')}${colorField('garageColor', 'Sol du garage', finishes.garageColor ?? '#bcbdb6')}`,
      )}<p role="alert" class="plan-inspector-error"></p><button type="button" class="btn text-button plan-inspector-danger" data-variant="destructive-ghost" data-size="sm" data-action="delete-level">Supprimer ce niveau</button></form>`;
    }
    const set = (name: string, value: string) => {
      const field = this.root.querySelector<HTMLInputElement | HTMLSelectElement>(
        `[name="${name}"]`,
      );
      if (field && field !== document.activeElement && field.value !== value) field.value = value;
    };
    set('levelName', level.name);
    set('ceilingHeight', centimetresValue(level.ceilingHeight));
    set('elevation', centimetresValue(level.elevation));
    set('wallColor', finishes.wallColor ?? DEFAULT_PLASTER_COLOR);
    set('floorTint', finishes.floorTint ?? '#ffffff');
    set('floorFinish', finishes.floorFinish ?? '');
    set('joineryColor', finishes.joineryColor ?? '#f3f2ec');
    set('garageColor', finishes.garageColor ?? '#bcbdb6');
  }

  /** `above`: the level a selected flight climbs to. */
  show(level: Level | undefined, selection: PlanSelection | undefined, above?: Level) {
    this.levelMode = false;
    this.level = level;
    this.selection = selection;
    const target = level && selection && this.find(level, selection);
    if (!target) {
      setHidden(this.root, true);
      this.key = '';
      this.root.innerHTML = '';
      return;
    }
    setHidden(this.root, false);
    // A retyped opening keeps its selection but needs other fields.
    const key =
      JSON.stringify(selection) +
      (target.kind === 'opening'
        ? `:${openingType(target.opening)}:${target.opening.leaves ?? 1}:${!!target.opening.color}:${!!target.wall.exterior}`
        : target.kind === 'wall'
          ? `:${!!target.wall.exterior}:${tilesOnWall(level, target.wall.id).map(({ roomId, zone }) => faceValue({ roomId, side: zone.side }))}`
          : target.kind === 'stair'
            ? `:${!!target.stair.quarterTurn}`
            : target.kind === 'room'
              ? `:${target.room.floorFinish?.pattern ?? ''}`
              : '');
    const rebuilt = key !== this.key;
    // The same element with other fields keeps the keyboard where it was.
    const same = rebuilt && this.key.startsWith(JSON.stringify(selection));
    const focused = same ? captureFocus(this.root) : undefined;
    if (rebuilt) {
      const unfolded = same && this.root.querySelector('details')?.open;
      this.key = key;
      this.reference = 'start';
      this.root.innerHTML = this.html(target);
      const details = this.root.querySelector('details');
      if (details && unfolded) details.open = true;
    }
    this.refresh(target);
    if (focused) restoreFocus(this.root, focused, '[data-action="add-tiles"]');
    const status = this.root.querySelector<HTMLElement>('[data-stair-status]');
    if (status && target.kind === 'stair')
      setHidden(status, !above || !missesHatch(above, level, target.stair));
  }

  private find(level: Level, selection: PlanSelection) {
    if (selection.kind === 'room') {
      const room = level.rooms.find((r) => r.id === selection.id);
      return room && { kind: 'room' as const, room };
    }
    if (selection.kind === 'stair') {
      const stair = level.stairs?.find((s) => s.id === selection.id);
      return stair && { kind: 'stair' as const, stair };
    }
    if (selection.kind === 'boundary') {
      const boundary = level.roomBoundaries?.find((b) => b.id === selection.id);
      return boundary && { kind: 'boundary' as const, boundary };
    }
    if (selection.kind === 'hatch') {
      const polygon = level.floorVoids?.[selection.index];
      return polygon && { kind: 'hatch' as const, polygon };
    }
    const wall = level.walls.find(
      (w) => w.id === (selection.kind === 'wall' ? selection.id : selection.wallId),
    );
    if (!wall) return;
    if (selection.kind === 'wall') return { kind: 'wall' as const, wall };
    const opening = wall.openings?.find((o) => o.id === selection.id);
    return opening && { kind: 'opening' as const, wall, opening };
  }

  private html(target: NonNullable<ReturnType<PlanInspector['find']>>) {
    let title: string;
    let body: string;
    let remove = '';
    if (target.kind === 'wall') {
      const neighbor = this.level ? joinableNeighbor(this.level, target.wall) : undefined;
      title = target.wall.exterior ? 'Mur extérieur' : 'Cloison';
      body =
        '<div class="plan-inspector-card">' +
        `<label class="plan-inspector-check"><input name="exterior" class="input" type="checkbox"${target.wall.exterior ? ' checked' : ''}> Mur extérieur (façade)</label>` +
        pair(
          cmField('length', 'Longueur', wallLength(target.wall)),
          cmField('thickness', 'Épaisseur', target.wall.thickness),
        ) +
        `<label>Hauteur<span class="plan-inspector-unit"><input name="wallHeight" class="input" type="number" min="50" max="${centimetresValue(this.level?.ceilingHeight ?? 2.5)}" step="1" placeholder="${centimetresValue(this.level?.ceilingHeight ?? 2.5)}" value="${target.wall.height === undefined ? '' : centimetresValue(target.wall.height)}"><span>cm</span></span></label>` +
        '</div>' +
        `<div class="plan-inspector-actions"><button type="button" class="btn" data-variant="outline" data-size="sm" data-action="split" title="Coupe le mur en deux au trait marqué sur le plan, pour en déplacer une partie.">Couper le mur au trait marqué</button>` +
        (neighbor && this.host.onJoin
          ? `<button type="button" class="btn" data-variant="outline" data-size="sm" data-action="join" data-neighbor="${escapeHtml(neighbor.id)}" title="Réunit ce mur avec son prolongement aligné.">Réunir avec le mur voisin</button>`
          : '') +
        '</div>' +
        wallTilesHtml(this.level!, target.wall);
      remove = 'Supprimer le mur (Suppr)';
    } else if (target.kind === 'hatch') {
      const [width, depth] = hatchSize(target.polygon);
      const resizable = isAxisAlignedRectangle(target.polygon);
      title = 'Trémie';
      body = resizable
        ? '<p class="plan-inspector-value">Un vide dans le plancher, sans escalier : son coin nord-ouest reste en place.</p>' +
          cmField('hatchWidth', 'Largeur', width) +
          cmField('hatchDepth', 'Profondeur', depth)
        : '<p class="plan-inspector-value">Cette trémie n’est pas un rectangle aligné sur les axes : ses dimensions sont en lecture seule pour préserver sa forme.</p>' +
          `<p class="plan-inspector-value">Largeur (emprise) <strong>${centimetresLabel(width)}</strong></p>` +
          `<p class="plan-inspector-value">Profondeur (emprise) <strong>${centimetresLabel(depth)}</strong></p>`;
      remove = 'Supprimer la trémie (Suppr)';
    } else if (target.kind === 'boundary') {
      title = 'Séparation de pièces';
      body =
        '<p class="plan-inspector-value">Divise deux pièces sans mur : rien à voir ni à contourner dans la visite.</p>';
      remove = 'Supprimer la séparation (Suppr)';
    } else if (target.kind === 'stair') {
      const { stair } = target;
      const turn = stair.quarterTurn;
      title = 'Escalier';
      body =
        '<div class="plan-inspector-card">' +
        `<label>Forme<select name="stairShape" class="select" data-size="sm">${options(STAIR_SHAPES, turn?.kind ?? '')}</select></label>` +
        (turn
          ? `<label>Sens<select name="stairSide" class="select" data-size="sm">${options(STAIR_SIDES, turn.side)}</select></label>` +
            `<label>Tournant<select name="stairTurnAt" class="select" data-size="sm">${options(STAIR_TURN_AT, turn.at)}</select></label>`
          : '') +
        cmField('stairWidth', 'Largeur', stair.width) +
        '</div>' +
        '<p class="plan-inspector-value" data-stair-status hidden>Arrive sous le plancher : agrandissez la trémie ou déplacez l’escalier.</p>' +
        `<div class="plan-inspector-actions"><button type="button" class="btn" data-variant="outline" data-size="sm" data-action="quarter">Tourner d’un quart de tour</button><button type="button" class="btn" data-variant="outline" data-size="sm" data-action="reverse">Monter dans l’autre sens</button></div>` +
        '<div class="plan-inspector-card"><h3>Montée</h3>' +
        `<label class="plan-inspector-check"><input name="open" class="input" type="checkbox"${stair.open ? ' checked' : ''}> Ouvert, en bois</label>` +
        `<label>Marches<input name="steps" class="input" type="number" min="2" max="40" step="1" value="${stair.steps}"></label>` +
        `<p class="plan-inspector-value">Hauteur de marche <strong data-value="riser"></strong></p>` +
        // A straight flight's length sets its going; a turning one's follows its winders.
        (turn
          ? `<p class="plan-inspector-value">Longueur <strong data-value="run"></strong></p>`
          : cmField('stairLength', 'Longueur', stairWalkLength(stair))) +
        '</div>';
      remove = 'Supprimer l’escalier (Suppr)';
    } else if (target.kind === 'room') {
      const { room } = target;
      title = 'Pièce';
      body =
        '<div class="plan-inspector-card">' +
        `<label>Nom<input name="name" class="input" type="text" maxlength="80" value="${escapeHtml(room.name)}"></label>` +
        // `refresh` fills the areas: the lines change with the room's type and its ceiling.
        `<label>Type<select name="kind" class="select" data-size="sm">${options(Object.entries(ROOM_KINDS), room.kind)}</select></label>` +
        '<div class="plan-inspector-areas" data-areas></div>' +
        (room.planArea !== undefined
          ? `<p class="plan-inspector-value">Surface au sol sur le plan <strong data-value="plan-area"></strong></p>`
          : '') +
        '</div><div class="plan-inspector-card"><h3>Sol</h3>' +
        `<label>Niveau du sol<span class="plan-inspector-unit"><input name="floorOffset" class="input" type="number" min="-100" max="0" step="1" value="${centimetresValue(room.floorOffset ?? 0)}"><span>cm</span></span></label>` +
        `<label>Revêtement de sol<select name="floorPattern" class="select" data-size="sm">${options(FLOOR_PATTERN_OPTIONS, room.floorFinish?.pattern ?? '')}</select></label>` +
        (room.floorFinish
          ? colorField('floorColor', 'Couleur', room.floorFinish.color) +
            cmField(
              'floorLength',
              room.floorFinish.pattern === 'planks'
                ? 'Longueur des lames'
                : 'Longueur des carreaux',
              room.floorFinish.length,
            ) +
            cmField(
              'floorWidth',
              room.floorFinish.pattern === 'planks' ? 'Largeur des lames' : 'Largeur des carreaux',
              room.floorFinish.width,
            ) +
            (room.floorFinish.pattern === 'tiles'
              ? tileLookFields(FLOOR_LOOK, room.floorFinish)
              : '')
          : '') +
        '</div>';
    } else {
      const { opening } = target;
      const type = openingType(opening);
      title = OPENING_CATALOGUE[type].label;
      body =
        '<div class="plan-inspector-card">' +
        `<label>Type<select name="type" class="select" data-size="sm">${options(TYPE_OPTIONS, type)}</select></label>` +
        (type === 'french-window'
          ? `<label>Vantaux<select name="leaves" class="select" data-size="sm">${options(
              [
                ['1', 'Un vantail'],
                ['2', 'Deux vantaux'],
              ],
              String(opening.leaves ?? 1),
            )}</select></label>`
          : '') +
        pair(
          cmField('width', 'Largeur', opening.width),
          cmField('height', 'Hauteur', opening.height),
        ) +
        (opening.kind === 'window' || opening.kind === 'sliding'
          ? cmField('sill', 'Hauteur d’allège', opening.sill ?? 0)
          : '') +
        (target.wall.exterior && isWindowOrBay(opening)
          ? `<label class="plan-inspector-check"><input name="noShutter" class="input" type="checkbox"${opening.noShutter ? ' checked' : ''}> Sans volet roulant</label>`
          : '') +
        (target.wall.exterior && isFrenchWindow(opening)
          ? `<label class="plan-inspector-check"><input name="shutter" class="input" type="checkbox"${opening.shutter ? ' checked' : ''}> Volet roulant</label>`
          : '') +
        '</div>' +
        sideButtons(opening) +
        fold(
          'Apparence',
          (opening.kind === 'door' && !opening.glazed
            ? `<label>Modèle<select name="leafDesign" class="select" data-size="sm">${options(LEAF_DESIGN_OPTIONS, opening.leafDesign ?? '')}</select></label>`
            : '') +
            (hasGlass(opening)
              ? `<label class="plan-inspector-check"><input name="frosted" class="input" type="checkbox"${opening.frosted ? ' checked' : ''}> Vitrage dépoli</label>`
              : '') +
            colorField('openingColor', 'Couleur', opening.color ?? HOUSE_JOINERY_COLOR) +
            (opening.color
              ? `<button type="button" class="btn text-button" data-variant="ghost" data-size="sm" data-action="opening-color-reset">Couleur de la maison</button>`
              : ''),
        ) +
        fold(
          'Placement',
          `<label>Mesurer depuis<select name="reference" class="select" data-size="sm">${options(
            [
              ['start', 'Le début du mur'],
              ['end', 'La fin du mur'],
            ],
            'start',
          )}</select></label>` +
            cmField('distance', 'Distance au jambage', this.distance(target.wall, opening)),
        );
      remove = 'Supprimer l’ouverture (Suppr)';
    }
    return `<form class="plan-inspector-form"><h2>${escapeHtml(title)}</h2>${body}<p role="alert" class="plan-inspector-error"></p>${
      remove
        ? `<button type="button" class="btn text-button" data-variant="destructive-ghost" data-size="sm" data-action="delete">${remove}</button>`
        : ''
    }</form>`;
  }

  /** Writes current values into the fields the visitor is not editing. */
  private refresh(target: NonNullable<ReturnType<PlanInspector['find']>>, force = false) {
    const set = (name: string, value: string) => {
      const field = this.root.querySelector<HTMLInputElement | HTMLSelectElement>(
        `[name="${name}"]`,
      );
      if (field && (force || field !== document.activeElement) && field.value !== value)
        field.value = value;
    };
    if (target.kind === 'wall') {
      const ext = this.root.querySelector<HTMLInputElement>('[name="exterior"]');
      if (ext && (force || ext !== document.activeElement))
        ext.checked = Boolean(target.wall.exterior);
      set('length', centimetresValue(wallLength(target.wall)));
      set('thickness', centimetresValue(target.wall.thickness));
      set(
        'wallHeight',
        target.wall.height === undefined ? '' : centimetresValue(target.wall.height),
      );
      tilesOnWall(this.level!, target.wall.id).forEach(({ roomId, zone }, i) => {
        set(`tiles${i}:face`, faceValue({ roomId, side: zone.side }));
        for (const size of TILE_SIZES) set(`tiles${i}:${size}`, centimetresValue(zone[size]));
        set(`tiles${i}:color`, zone.color);
        syncTileLook(this.root, `tiles${i}:`, zone);
      });
    } else if (target.kind === 'hatch') {
      const [width, depth] = hatchSize(target.polygon);
      set('hatchWidth', centimetresValue(width));
      set('hatchDepth', centimetresValue(depth));
    } else if (target.kind === 'stair') {
      const { stair } = target;
      set('stairShape', stair.quarterTurn?.kind ?? '');
      if (stair.quarterTurn) {
        set('stairSide', stair.quarterTurn.side);
        set('stairTurnAt', stair.quarterTurn.at);
      }
      set('stairWidth', centimetresValue(stair.width));
      set('steps', String(stair.steps));
      this.root.querySelector<HTMLInputElement>('[name="open"]')!.checked = !!stair.open;
      const write = (name: string, text: string) => {
        const node = this.root.querySelector(`[data-value="${name}"]`);
        if (node && node.textContent !== text) node.textContent = text;
      };
      write('riser', centimetresLabel(stair.rise / stair.steps));
      write('run', centimetresLabel(stairWalkLength(stair)));
      set('stairLength', centimetresValue(stairWalkLength(stair)));
    } else if (target.kind === 'room') {
      set('name', target.room.name);
      set('kind', target.room.kind);
      set('floorOffset', centimetresValue(target.room.floorOffset ?? 0));
      const finish = target.room.floorFinish;
      set('floorPattern', finish?.pattern ?? '');
      if (finish) {
        set('floorColor', finish.color);
        set('floorLength', centimetresValue(finish.length));
        set('floorWidth', centimetresValue(finish.width));
        syncTileLook(this.root, FLOOR_LOOK, finish);
      }
      const write = (name: string, text: string) => {
        const node = this.root.querySelector(`[data-value="${name}"]`);
        if (node && node.textContent !== text) node.textContent = text;
      };
      const areas = this.root.querySelector('[data-areas]');
      const lines = (this.level ? surfaceRows(target.room, this.level) : [])
        .map(
          ([label, value]) =>
            `<p class="plan-inspector-value">${label} <strong>${area(value)}</strong></p>`,
        )
        .join('');
      if (areas && areas.innerHTML !== lines) areas.innerHTML = lines;
      if (target.room.planArea !== undefined) write('plan-area', area(target.room.planArea));
    } else if (target.kind === 'opening') {
      const { opening } = target;
      set('type', openingType(opening));
      if (openingType(opening) === 'french-window') set('leaves', String(opening.leaves ?? 1));
      set('width', centimetresValue(opening.width));
      set('height', centimetresValue(opening.height));
      set('sill', centimetresValue(opening.sill ?? 0));
      set('distance', centimetresValue(this.distance(target.wall, opening)));
      const noShutter = this.root.querySelector<HTMLInputElement>('[name="noShutter"]');
      if (noShutter) noShutter.checked = !!opening.noShutter;
      const shutter = this.root.querySelector<HTMLInputElement>('[name="shutter"]');
      if (shutter) shutter.checked = !!opening.shutter;
    }
  }

  /** A door's swing or an opening's hinge, each turned to its other side as one edit. */
  private flip(action: string | undefined) {
    const { level, selection } = this;
    const target = level && selection && this.find(level, selection);
    if (target?.kind !== 'opening' || selection?.kind !== 'opening') return;
    const { opening } = target;
    if (action === 'swing')
      this.host.onOpening(selection.wallId, selection.id, {
        swing: (opening.swing ?? 1) === 1 ? -1 : 1,
      });
    else if (action === 'hinge')
      this.host.onOpening(selection.wallId, selection.id, {
        hinge: (opening.hinge ?? 'start') === 'start' ? 'end' : 'start',
      });
  }

  /** The selected wall's zone of that rank in the panel. */
  private placedTiles(rank: number) {
    const { level, selection } = this;
    return level && selection?.kind === 'wall' ? tilesOnWall(level, selection.id)[rank] : undefined;
  }

  private onTilesChange(field: HTMLInputElement | HTMLSelectElement, rank: number, name: string) {
    const placed = this.placedTiles(rank);
    if (!placed || (field.type === 'number' && field.value === '')) return;
    const { index, zone } = placed;
    let { roomId } = placed;
    let next: WallTiles = { ...zone };
    if (name === 'face') {
      const cut = field.value.indexOf(':');
      next.side = field.value.slice(0, cut) === '1' ? 1 : -1;
      roomId = field.value.slice(cut + 1);
    } else if (name === 'color') next.color = field.value;
    else if (field.type === 'number')
      next[name as (typeof TILE_SIZES)[number]] = Number(field.value) / 100;
    else next = withTileLook(next, name, field);
    this.host.onTiles({ roomId: placed.roomId, index }, next, roomId);
  }

  private distance(wall: Wall, opening: Opening) {
    return this.reference === 'end'
      ? wallLength(wall) - opening.width - opening.offset
      : opening.offset;
  }

  private onChange(field: HTMLInputElement | HTMLSelectElement) {
    if (this.levelMode) {
      const error = this.root.querySelector('[role=alert]')!;
      error.textContent = '';
      if (field.type === 'color' || field.name === 'floorFinish') {
        try {
          this.host.onFinishes({ [field.name]: field.value });
        } catch (failure) {
          error.textContent = userMessage(failure, 'Modification impossible.');
        }
        return;
      }
      if (field.value === '') return;
      try {
        this.host.onLevel(
          field.name === 'levelName'
            ? { name: field.value }
            : { [field.name]: Number(field.value) / 100 },
        );
      } catch (failure) {
        const { level } = this;
        if (level)
          field.value =
            field.name === 'levelName'
              ? level.name
              : centimetresValue(level[field.name as 'ceilingHeight' | 'elevation']);
        error.textContent = userMessage(failure, 'Modification impossible.');
      }
      return;
    }
    const { level, selection } = this;
    const target = level && selection && this.find(level, selection);
    if (!target || !selection || selection.kind === 'boundary') return;
    if (selection.kind === 'hatch') {
      const error = this.root.querySelector('[role=alert]')!;
      error.textContent = '';
      if (field.value === '') return;
      try {
        const value = Number(field.value) / 100;
        this.host.onHatch(
          selection.index,
          field.name === 'hatchWidth' ? { width: value } : { depth: value },
        );
      } catch (failure) {
        error.textContent = userMessage(failure, 'Modification impossible.');
      }
      return;
    }
    const error = this.root.querySelector('[role=alert]')!;
    error.textContent = '';
    const name = field.name;
    if (selection.kind === 'opening' && (name === 'type' || name === 'leaves')) {
      try {
        if (name === 'type')
          this.host.onType(selection.wallId, selection.id, field.value as OpeningType);
        else
          this.host.onOpening(selection.wallId, selection.id, {
            leaves: field.value === '2' ? 2 : 1,
          });
      } catch (failure) {
        this.refresh(target, true);
        error.textContent = userMessage(failure, 'Modification impossible.');
      }
      return;
    }
    if (
      selection.kind === 'opening' &&
      (name === 'openingColor' ||
        name === 'leafDesign' ||
        name === 'frosted' ||
        name === 'noShutter' ||
        name === 'shutter')
    ) {
      try {
        this.host.onOpeningFinish(
          selection.wallId,
          selection.id,
          name === 'openingColor'
            ? { color: field.value }
            : name === 'frosted' || name === 'noShutter' || name === 'shutter'
              ? { [name]: (field as HTMLInputElement).checked }
              : { leafDesign: field.value === '' ? null : (field.value as LeafDesign) },
        );
      } catch (failure) {
        this.refresh(target, true);
        error.textContent = userMessage(failure, 'Modification impossible.');
      }
      return;
    }
    const tiles = /^tiles(\d+):(.+)$/.exec(name);
    if (tiles) {
      try {
        this.onTilesChange(field, Number(tiles[1]), tiles[2]);
      } catch (failure) {
        this.refresh(target, true);
        error.textContent = userMessage(failure, 'Modification impossible.');
      }
      return;
    }
    if (target.kind === 'room' && (FLOOR_FIELDS.has(name) || name.startsWith(FLOOR_LOOK))) {
      const current = target.room.floorFinish;
      let floorFinish: RoomFloorFinish | null;
      if (name === 'floorPattern')
        floorFinish =
          field.value === ''
            ? null
            : { ...DEFAULT_FLOOR_FINISHES[field.value as RoomFloorFinish['pattern']] };
      else if (!current || field.value === '') return;
      else if (name.startsWith(FLOOR_LOOK))
        floorFinish = withTileLook(current, name.slice(FLOOR_LOOK.length), field);
      else if (name === 'floorColor') floorFinish = { ...current, color: field.value };
      else
        floorFinish = {
          ...current,
          [name === 'floorLength' ? 'length' : 'width']: Number(field.value) / 100,
        };
      try {
        this.host.onRoom(selection.id, { floorFinish });
      } catch (failure) {
        this.refresh(target, true);
        error.textContent = userMessage(failure, 'Modification impossible.');
      }
      return;
    }
    if (selection.kind === 'wall' && name === 'exterior') {
      try {
        this.host.onWall(selection.id, { exterior: (field as HTMLInputElement).checked });
      } catch (failure) {
        this.refresh(target, true);
        error.textContent = userMessage(failure, 'Modification impossible.');
      }
      return;
    }
    if (selection.kind === 'stair' && name === 'open') {
      try {
        this.host.onStair(selection.id, { open: (field as HTMLInputElement).checked });
      } catch (failure) {
        this.refresh(target, true);
        error.textContent = userMessage(failure, 'Modification impossible.');
      }
      return;
    }
    if (
      target.kind === 'stair' &&
      name.startsWith('stair') &&
      name !== 'stairWidth' &&
      name !== 'stairLength'
    ) {
      // From « Droit », a quarter turn takes the default turn of a new flight.
      const turn: QuarterTurn = target.stair.quarterTurn ?? DEFAULT_QUARTER_TURN;
      try {
        this.host.onStair(target.stair.id, {
          quarterTurn:
            name === 'stairShape'
              ? field.value === ''
                ? null
                : { ...turn, kind: field.value as QuarterTurn['kind'] }
              : name === 'stairSide'
                ? { ...turn, side: field.value as QuarterTurn['side'] }
                : { ...turn, at: field.value as QuarterTurn['at'] },
        });
      } catch (failure) {
        // A refused shape leaves the select showing the stair as it still is.
        field.value =
          name === 'stairShape'
            ? (target.stair.quarterTurn?.kind ?? '')
            : name === 'stairSide'
              ? turn.side
              : turn.at;
        error.textContent = userMessage(failure, 'Modification impossible.');
      }
      return;
    }
    if (name === 'reference') {
      this.reference = field.value as 'start' | 'end';
      this.refresh(target);
      return;
    }
    // Dividing keeps 15 cm as the nearest double to 0.15 m.
    const value = Number(field.value) / 100;
    if (name === 'wallHeight' && selection.kind === 'wall') {
      try {
        this.host.onWall(selection.id, { height: field.value === '' ? null : value });
      } catch (failure) {
        this.refresh(target, true);
        error.textContent = userMessage(failure, 'Modification impossible.');
      }
      return;
    }
    if (field.type === 'number' && field.value === '') return;
    try {
      if (selection.kind === 'stair')
        this.host.onStair(
          selection.id,
          name === 'steps'
            ? { steps: Number(field.value) }
            : name === 'stairLength'
              ? { length: value }
              : { width: value },
        );
      else if (selection.kind === 'wall') this.host.onWall(selection.id, { [name]: value });
      else if (selection.kind === 'room')
        this.host.onRoom(selection.id, { [name]: name === 'floorOffset' ? value : field.value });
      else if (name === 'distance')
        this.host.onOpening(selection.wallId, selection.id, {
          reference: this.reference,
          distance: value,
        });
      else
        this.host.onOpening(selection.wallId, selection.id, {
          [name]: value,
        });
    } catch (failure) {
      this.refresh(target, true);
      error.textContent = userMessage(failure, 'Modification impossible.');
    }
  }
}
