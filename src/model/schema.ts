// The Project format: types are inferred from these schemas, and `validate.ts` runs the
// shape schemas entity by entity, keeping its French messages and geometry rules.
import * as v from 'valibot';

export const FiniteSchema = v.pipe(
  v.number(),
  v.finite(),
  v.check((x) => Math.abs(x) < 10000),
);
const finite = FiniteSchema;
const positive = v.pipe(finite, v.gtValue(0));
const text = v.pipe(v.string(), v.minLength(1), v.maxLength(500));
const color = v.pipe(v.string(), v.regex(/^#[0-9a-fA-F]{6}$/));

export const PointSchema = v.strictTuple([finite, finite]);
/** A plan polygon of 3 to 500 points; its simplicity is a geometry rule. */
export const PolygonSchema = v.pipe(v.array(PointSchema), v.minLength(3), v.maxLength(500));

// Enum lists are append only: a Share Link stores each value's index.
/** Most sloping parts on one level: a roof with wings splits its faces into pieces. */
export const MAX_CEILING_SLOPES = 60;
export const OPENING_KINDS = ['door', 'window', 'sliding', 'garage', 'passage'] as const;
export const ROOM_KINDS = [
  'living',
  'bedroom',
  'bathroom',
  'circulation',
  'garage',
  'storage',
  'unused',
] as const;
export const TURN_KINDS = ['winders', 'landing'] as const;
export const TURN_SIDES = ['left', 'right'] as const;
export const TURN_AT = ['bottom', 'middle', 'top', 'both'] as const;
export const SURFACE_KINDS = ['gravel', 'path', 'terrace', 'lawn'] as const;
export const BOUNDARY_KINDS = ['wall', 'fence', 'hedge', 'gate'] as const;
export const FENCE_INFILLS = ['mesh', 'slats', 'chain-link'] as const;
/** A solid door's face: three vertical grooves, one groove curving to the top, a frosted strip. */
export const LEAF_DESIGNS = ['grooves', 'arc', 'glazed-strip'] as const;
export const FLOOR_PATTERNS = ['planks', 'tiles'] as const;
/** Tile glaze: `satin` (the default) or `mineral`, a matte stone/concrete grain. */
export const TILE_SURFACES = ['satin', 'mineral'] as const;

/** `passage`: a bay with a casing and no leaf. */
export const OpeningSchema = v.object({
  id: text,
  kind: v.picklist(OPENING_KINDS),
  offset: v.pipe(finite, v.minValue(0)),
  width: positive,
  height: positive,
  sill: v.optional(v.pipe(finite, v.minValue(0))),
  hinge: v.optional(v.picklist(['start', 'end'])),
  swing: v.optional(v.picklist([1, -1])),
  exterior: v.optional(v.boolean()),
  /** A `door` leaf built as a glazed French window instead of a solid slab. */
  glazed: v.optional(v.boolean()),
  /** A `door` that hangs one leaf per jamb, meeting at the middle stile. */
  leaves: v.optional(v.picklist([1, 2])),
  /** Frame and leaf colour of this opening, both faces, instead of `finishes.joineryColor`. */
  color: v.optional(color),
  /** The face of a solid (not glazed) `door` leaf; plain when absent. */
  leafDesign: v.optional(v.picklist(LEAF_DESIGNS)),
  /** Sandblasted panes: light passes, shapes do not. Only on an opening with glass. */
  frosted: v.optional(v.literal(true)),
  /** A window or bay left out of the house's roller shutters (`site.shutterColor`). */
  noShutter: v.optional(v.literal(true)),
  /** A french window given one of the house's roller shutters. */
  shutter: v.optional(v.literal(true)),
});
export const WallShapeSchema = v.object({
  id: text,
  start: PointSchema,
  end: PointSchema,
  thickness: positive,
  exterior: v.optional(v.boolean()),
  height: v.optional(positive),
});
export const WallSchema = v.object({
  ...WallShapeSchema.entries,
  openings: v.optional(v.pipe(v.array(OpeningSchema), v.maxLength(100))),
});
export const WallFacePaintSchema = v.object({
  wallId: v.string(),
  side: v.picklist([-1, 1]),
  /** Paint of one side of a wall, `#rrggbb`. */
  color,
});
/** A room's own floor covering: boards or tiles of one size, their length along the plan's x. */
export const RoomFloorFinishSchema = v.object({
  pattern: v.picklist(FLOOR_PATTERNS),
  color,
  length: v.pipe(finite, v.minValue(0.05), v.maxValue(3)),
  width: v.pipe(finite, v.minValue(0.05), v.maxValue(3)),
  surface: v.optional(v.picklist(TILE_SURFACES)),
  /** Joint colour; derived from the tile colour when absent. */
  groutColor: v.optional(color),
});
export const RoomShapeSchema = v.object({
  id: text,
  name: text,
  /** `unused`: floor nobody uses (behind a knee wall), counted and listed nowhere. */
  kind: v.picklist(ROOM_KINDS),
  polygon: v.pipe(v.array(PointSchema), v.minLength(3), v.maxLength(1000)),
  label: PointSchema,
  /** Where the visit stands. Absent for a room whose whole floor is under 1.80 m of ceiling. */
  viewpoint: v.optional(PointSchema),
  planArea: v.optional(positive),
  note: v.optional(v.string()),
  /** Paint of the room's side of its walls, `#rrggbb`; plain plaster when absent. */
  wallColor: v.optional(color),
  /** Finished floor elevation relative to the level datum (metres). */
  floorOffset: v.optional(finite),
  /** Replaces the house floor of `finishes` in this room. */
  floorFinish: v.optional(RoomFloorFinishSchema),
});
/**
 * A tiled zone (faïence) on one side of a wall: `from`/`to` in metres along the wall from its
 * start, `bottom`/`top` above the room's floor, and the size of one tile.
 */
export const WallTilesSchema = v.object({
  wallId: v.string(),
  side: v.picklist([-1, 1]),
  from: v.pipe(finite, v.minValue(0)),
  to: positive,
  bottom: v.pipe(finite, v.minValue(0)),
  top: positive,
  color,
  length: v.pipe(finite, v.minValue(0.02), v.maxValue(3)),
  width: v.pipe(finite, v.minValue(0.02), v.maxValue(3)),
  surface: v.optional(v.picklist(TILE_SURFACES)),
  groutColor: v.optional(color),
});
export const MAX_WALL_TILES = 50;
export const RoomSchema = v.object({
  ...RoomShapeSchema.entries,
  wallFaces: v.optional(v.array(WallFacePaintSchema)),
  wallTiles: v.optional(v.pipe(v.array(WallTilesSchema), v.maxLength(MAX_WALL_TILES))),
});
/** A flight that turns a quarter, once or twice, its corner square filled with winders or a landing. */
export const QuarterTurnSchema = v.object({
  kind: v.picklist(TURN_KINDS),
  /** The way it turns for someone climbing it. */
  side: v.picklist(TURN_SIDES),
  /** Where the corner sits along the flight; `both`: one at the bottom and one at the top. */
  at: v.picklist(TURN_AT),
});
export const StairShapeSchema = v.object({
  id: text,
  /**
   * Axis of the flight as if it were straight, from the first riser to the last: its
   * direction is the way it starts climbing, its length over `steps` is the going.
   */
  start: PointSchema,
  end: PointSchema,
  /** Clear width, centred on the axis. */
  width: positive,
  /** Number of risers; the last one lands on the level above. */
  steps: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(40)),
  /** Total rise from this level's floor to the level above, in metres. */
  rise: v.pipe(positive, v.maxValue(10)),
  note: v.optional(v.string()),
});
export const StairSchema = v.object({
  ...StairShapeSchema.entries,
  /** Absent: a straight flight. */
  quarterTurn: v.optional(QuarterTurnSchema),
  /** Wooden boards between two stringers, with room below; absent: solid down to the floor. */
  open: v.optional(v.boolean()),
});
/**
 * A sloping part of a level's ceiling, under a roof slope. Along the foot line the ceiling
 * stands `height` above the level floor, and it rises by `rise` metres per metre on the
 * left of `start → end` as drawn on the plan (x to the right, z downwards), until it meets
 * the flat `ceilingHeight`. It runs the whole length of the level unless `extent` limits
 * it; `gaps` interrupt it where a dormer opens the roof.
 */
export const CeilingSlopeSchema = v.object({
  id: text,
  start: PointSchema,
  end: PointSchema,
  /** Ceiling height above the level floor along the foot line, in metres. */
  height: positive,
  /** Rise per metre of horizontal distance from the foot line (1 for 45°). */
  rise: v.pipe(positive, v.maxValue(20)),
  /** Intervals along the foot line, in metres from `start`, where the slope does not apply:
   * under a dormer the ceiling stays at the flat height. */
  gaps: v.optional(v.pipe(v.array(v.strictTuple([finite, finite])), v.maxLength(20))),
  /** Convex plan polygon the slope is limited to; absent: the whole level. */
  extent: v.optional(v.pipe(v.array(PointSchema), v.minLength(3), v.maxLength(20))),
});
/** A room division without a wall: nothing to see or bump into, only two rooms instead of one. */
export const RoomBoundarySchema = v.object({ id: text, start: PointSchema, end: PointSchema });
export const LightSchema = v.object({
  id: text,
  position: PointSchema,
  provisional: v.optional(v.boolean()),
});
export const SpawnSchema = v.object({ position: PointSchema, yaw: finite });
export const LevelShapeSchema = v.object({
  id: text,
  name: text,
  elevation: finite,
  /** Flat ceiling height above the level floor; a sloping part lowers it locally. */
  ceilingHeight: v.pipe(positive, v.maxValue(20)),
  outline: v.pipe(v.array(PointSchema), v.minLength(3), v.maxLength(1000)),
});
export const LevelSchema = v.object({
  ...LevelShapeSchema.entries,
  /** Sloping parts of the ceiling, under the roof slopes of an attic level. */
  ceilingSlopes: v.optional(v.pipe(v.array(CeilingSlopeSchema), v.maxLength(MAX_CEILING_SLOPES))),
  walls: v.pipe(v.array(WallSchema), v.maxLength(2000)),
  rooms: v.pipe(v.array(RoomSchema), v.maxLength(500)),
  /** Straight flights rising from this level to the one above. */
  stairs: v.optional(v.pipe(v.array(StairSchema), v.maxLength(20))),
  /** Openings in this level's floor and slab, such as the stairwell arriving from below. */
  floorVoids: v.optional(v.pipe(v.array(PolygonSchema), v.maxLength(20))),
  /** Lines that divide rooms where no wall stands, such as the edge of an open kitchen. */
  roomBoundaries: v.optional(v.pipe(v.array(RoomBoundarySchema), v.maxLength(200))),
  lights: v.pipe(v.array(LightSchema), v.maxLength(500)),
  spawn: SpawnSchema,
});
/**
 * Dormer pierced in a roof face: the renderer opens the slope over the footprint and
 * builds the cheeks and the roof. The front face stays carried by the back wall of the
 * crossed level, which keeps its height and its window.
 */
export const RoofDormerSchema = v.object({
  id: text,
  /** Footprint in plan (x, z): two opposite corners of the rectangle, in the project frame. */
  start: PointSchema,
  end: PointSchema,
  /** Back wall of the crossed level: it carries the front face and its window. */
  wallId: text,
  /**
   * Pitch of the dormer roof towards the ridge, as rise per metre of setback.
   * Without a value, the roof meets the covering at the back of the footprint.
   */
  slope: v.optional(finite),
});
/**
 * Roof window set on a roof face, without a dormer volume: the renderer opens the
 * slope over the window and sets the frame in the plane of the rafter. Its depth
 * position is read on the section, not on the horizontal plan.
 */
export const RoofWindowSchema = v.object({
  id: text,
  /** Centre of the window in plan (x, z): a point of the roof face projected to the ground. */
  center: PointSchema,
  /** Width of the window, horizontal, in metres. */
  width: positive,
  /** Height of the window measured in the roof face plane, along the rafter, in metres. */
  height: positive,
});
export const MAX_ROOF_VENTS = 60;
/** Append-only: share links store the index. */
export const ROOF_VENT_KINDS = ['slate', 'outlet'] as const;
export const RoofVentSchema = v.object({
  id: text,
  /** `slate`: a small attic vent; `outlet`: the hood of a ventilation duct. */
  kind: v.picklist(ROOF_VENT_KINDS),
  center: PointSchema,
});
const roofVertex = v.pipe(
  v.strictTuple([finite, finite, finite]),
  v.check(([, y]) => y >= 0 && y <= 30),
);
export const SiteRoofShapeSchema = v.object({
  id: text,
  /** Metres in the level coordinate system: x, height above level datum, z. */
  vertices: v.pipe(v.array(roofVertex), v.minLength(3), v.maxLength(500)),
  /** Planar polygon faces; indices into vertices. */
  faces: v.pipe(v.array(v.array(v.number())), v.minLength(1), v.maxLength(500)),
  /** Rendered with the exterior plaster instead of the roof material. */
  gables: v.optional(v.pipe(v.array(v.array(v.number())), v.maxLength(500))),
  /** From the covering's top to the ceiling under it, square to the slope, in metres. */
  thickness: v.optional(v.pipe(positive, v.maxValue(1))),
});
export const SiteRoofSchema = v.object({
  ...SiteRoofShapeSchema.entries,
  /** Dormers pierced in the faces of this roof. */
  dormers: v.optional(v.pipe(v.array(RoofDormerSchema), v.maxLength(30))),
  /** Roof windows pierced in the faces of this roof. */
  windows: v.optional(v.pipe(v.array(RoofWindowSchema), v.maxLength(60))),
  /** Vents and duct outlets standing on the faces of this roof. */
  vents: v.optional(v.pipe(v.array(RoofVentSchema), v.maxLength(60))),
});
export const SiteSurfaceSchema = v.object({
  id: text,
  /** `gravel` also stands for a "tout-venant" drive; `lawn` is the default ground made explicit. */
  kind: v.picklist(SURFACE_KINDS),
  polygon: v.pipe(v.array(PointSchema), v.minLength(3), v.maxLength(500)),
  /** Terrace only: slab top above the terrain, in metres. Absent means flush with the ground. */
  height: v.optional(v.pipe(finite, v.minValue(0), v.maxValue(1.5))),
  /** Terrace only: decking boards instead of slabs. */
  finish: v.optional(v.literal('wood')),
});
export const SiteBoundarySchema = v.object({
  id: text,
  /** A `gate` is drawn like a fence but lets the visitor through. */
  kind: v.picklist(BOUNDARY_KINDS),
  /** Open polyline in plan (x, z), at least two points, inside or on the parcel. */
  points: v.pipe(v.array(PointSchema), v.minLength(2), v.maxLength(200)),
  /** Height above the terrain, in metres. */
  height: v.pipe(finite, v.minValue(0.1), v.maxValue(4)),
  /** Width across the line; defaults per kind (`BOUNDARY_THICKNESS`). */
  thickness: v.optional(v.pipe(finite, v.minValue(0.02), v.maxValue(2))),
  /** Fence or gate only: a rigid wire `mesh` (default), soft `chain-link`, or `slats` with gaps. */
  infill: v.optional(v.picklist(FENCE_INFILLS)),
  /** Fence or gate only: posts and infill. */
  color: v.optional(color),
});
/** The house's exterior colours, all optional. */
export const SITE_COLORS = [
  'facadeColor',
  'roofColor',
  'gutterColor',
  'surroundColor',
  'shutterColor',
] as const;
export const ProjectSiteShapeSchema = v.object({
  /** Parcel in the same x/z coordinate system as the floor plan. */
  boundary: v.pipe(v.array(PointSchema), v.minLength(3), v.maxLength(500)),
  /** Simplified flat ground height relative to the first level datum. */
  elevation: v.pipe(finite, v.minValue(-10), v.maxValue(5)),
  declaredArea: v.optional(positive),
  facadeColor: v.optional(color),
  roofColor: v.optional(color),
  /** Hanging gutters and downpipes, drawn on every roof. */
  gutterColor: v.optional(color),
  /** Band around the façade's openings; absent means none. */
  surroundColor: v.optional(color),
  /** Roller shutters on windows and sliding windows; absent means none. */
  shutterColor: v.optional(color),
  notes: v.pipe(v.array(text), v.maxLength(100)),
});
export const ProjectSiteSchema = v.object({
  ...ProjectSiteShapeSchema.entries,
  surfaces: v.optional(v.pipe(v.array(SiteSurfaceSchema), v.maxLength(100))),
  /** Linear garden elements: boundary walls, fences, hedges. */
  boundaries: v.optional(v.pipe(v.array(SiteBoundarySchema), v.maxLength(100))),
  roofs: v.optional(v.pipe(v.array(SiteRoofSchema), v.maxLength(30))),
});
export const SolarSettingsSchema = v.object({
  latitude: v.pipe(v.number(), v.minValue(-90), v.maxValue(90)),
  longitude: v.pipe(v.number(), v.minValue(-180), v.maxValue(180)),
  /** Clockwise from the top of the plan (-Z); 90 degrees points toward +X. */
  northAngleDeg: v.pipe(v.number(), v.finite()),
  /** Explicit IANA time zone, when provided; never inferred from personal context. */
  timeZone: v.optional(v.string()),
  /** Optional place label supplied by the user. */
  label: v.optional(v.string()),
  /** Optional selected solar instant, serialized by Date.toISOString(). */
  instant: v.optional(v.string()),
});
export const FlueSchema = v.object({
  id: text,
  levelId: text,
  position: PointSchema,
  diameter: v.number(),
  casing: v.number(),
  stack: v.number(),
  aboveRidge: v.number(),
  stackColor: v.optional(color),
});
export const FlueShapeSchema = v.pick(FlueSchema, ['levelId', 'position']);
export const FinishesSchema = v.object({
  wallColor: v.optional(color),
  floorTint: v.optional(color),
  floorFinish: v.optional(v.picklist(['blond-parquet'])),
  garageColor: v.optional(color),
  joineryColor: v.optional(color),
});
export const SourceSchema = v.object({
  title: text,
  date: v.optional(v.string()),
  status: text,
  notes: v.array(v.string()),
});
export const HouseProjectSchema = v.object({
  schemaVersion: v.literal(1),
  id: text,
  name: text,
  /** The house this plan is a sub-project of, whose name is `name`; files write it differently. */
  subproject: v.optional(v.object({ house: text, name: text })),
  description: v.string(),
  units: v.literal('m'),
  site: v.optional(ProjectSiteSchema),
  flues: v.optional(v.array(FlueSchema)),
  /** User-supplied geographic/orientation settings; absent unless configured. */
  solar: v.optional(SolarSettingsSchema),
  finishes: v.optional(FinishesSchema),
  source: SourceSchema,
  levels: v.pipe(v.array(LevelSchema), v.minLength(1), v.maxLength(20)),
});
