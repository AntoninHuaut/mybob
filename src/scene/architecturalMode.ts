import type { LightingMode } from './sceneLighting';

export interface RenderProfile {
  readonly exposure: number;
  readonly contrast: number;
  readonly occlusionStrength: number;
  readonly sunIntensity: number;
  /** The visit's sun: only what comes through a bay reaches the floor, so it can be frank. */
  readonly walkSunIntensity: number;
  readonly overviewHemisphericIntensity: number;
  readonly walkHemisphericIntensity: number;
  /** Light the visit's floor sends back up, mostly read on the ceiling. */
  readonly walkGroundColor: string;
  readonly shadowDarkness: number;
}

export const STANDARD_RENDER_PROFILE: RenderProfile = {
  exposure: 1.15,
  contrast: 1.02,
  occlusionStrength: 0.6,
  sunIntensity: 1.35,
  walkSunIntensity: 1.5,
  overviewHemisphericIntensity: 0.58,
  walkHemisphericIntensity: 0.55,
  walkGroundColor: '#aca9a0',
  shadowDarkness: 0.2,
};

/** The visit on screen: paler walls and softer corners, so rooms read less cramped. */
export const WALK_RENDER_PROFILE: RenderProfile = {
  ...STANDARD_RENDER_PROFILE,
  exposure: 1.275,
  occlusionStrength: 0.475,
  walkGroundColor: '#c4c1b9',
};

/**
 * Editorial architectural photo grading using only existing uniform and light levers
 * (zero additional GPU passes and no shader define toggles).
 */
export const ARCHITECTURAL_RENDER_PROFILE: RenderProfile = {
  exposure: 1.18,
  contrast: 1.16,
  occlusionStrength: 0.85,
  sunIntensity: 1.55,
  walkSunIntensity: 1.9,
  overviewHemisphericIntensity: 0.46,
  walkHemisphericIntensity: 0.45,
  walkGroundColor: '#aca9a0',
  shadowDarkness: 0.12,
};

/** Architectural photo mode applies to desktop 3D views only (never Plan or VR). */
export function isArchitecturalActive(
  enabled: boolean,
  mode: LightingMode,
  immersive: boolean,
): boolean {
  return enabled && mode !== 'plan' && !immersive;
}

export function activeRenderProfile(
  enabled: boolean,
  mode: LightingMode,
  immersive: boolean,
): RenderProfile {
  if (isArchitecturalActive(enabled, mode, immersive)) return ARCHITECTURAL_RENDER_PROFILE;
  return mode === 'walk' && !immersive ? WALK_RENDER_PROFILE : STANDARD_RENDER_PROFILE;
}
