// Project types, inferred from the schemas in `schema.ts`: edit the schema, not this file.
import type * as v from 'valibot';
import type {
  CeilingSlopeSchema,
  FlueSchema,
  HouseProjectSchema,
  LevelSchema,
  OpeningSchema,
  PointSchema,
  ProjectSiteSchema,
  QuarterTurnSchema,
  RoofDormerSchema,
  RoofVentSchema,
  RoofWindowSchema,
  RoomBoundarySchema,
  RoomFloorFinishSchema,
  RoomSchema,
  SiteBoundarySchema,
  SiteRoofSchema,
  SiteSurfaceSchema,
  SolarSettingsSchema,
  StairSchema,
  WallFacePaintSchema,
  WallSchema,
  WallTilesSchema,
} from './schema';

export type Point2 = v.InferOutput<typeof PointSchema>;
export type Opening = v.InferOutput<typeof OpeningSchema>;
export type OpeningKind = Opening['kind'];
export type Wall = v.InferOutput<typeof WallSchema>;
export type WallFacePaint = v.InferOutput<typeof WallFacePaintSchema>;
export type WallTiles = v.InferOutput<typeof WallTilesSchema>;
export type Room = v.InferOutput<typeof RoomSchema>;
export type RoomFloorFinish = v.InferOutput<typeof RoomFloorFinishSchema>;
export type QuarterTurn = v.InferOutput<typeof QuarterTurnSchema>;
export type Stair = v.InferOutput<typeof StairSchema>;
export type CeilingSlope = v.InferOutput<typeof CeilingSlopeSchema>;
export type RoomBoundary = v.InferOutput<typeof RoomBoundarySchema>;
export type Level = v.InferOutput<typeof LevelSchema>;
export type RoofDormer = v.InferOutput<typeof RoofDormerSchema>;
export type RoofWindow = v.InferOutput<typeof RoofWindowSchema>;
export type RoofVent = v.InferOutput<typeof RoofVentSchema>;
export type SiteRoof = v.InferOutput<typeof SiteRoofSchema>;
export type SiteSurface = v.InferOutput<typeof SiteSurfaceSchema>;
export type SiteSurfaceKind = SiteSurface['kind'];
export type SiteBoundary = v.InferOutput<typeof SiteBoundarySchema>;
export type SiteBoundaryKind = SiteBoundary['kind'];
export type ProjectSite = v.InferOutput<typeof ProjectSiteSchema>;
export type SolarSettings = v.InferOutput<typeof SolarSettingsSchema>;
export type Flue = v.InferOutput<typeof FlueSchema>;
export type HouseProject = v.InferOutput<typeof HouseProjectSchema>;
