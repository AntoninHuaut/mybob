import type { ViewMode } from '../scene/viewer';

export interface FurnitureViewState {
  mode: ViewMode;
  interactive: boolean;
  /** The pointer leaves the pieces alone; the panel still selects and edits them. */
  pointerLocked?: boolean;
  occlusionActive?: boolean;
  planColors?: boolean;
}

/** Camera projection and editing permission are independent. */
export function furnitureViewState(state: {
  mode: ViewMode;
  exterior: boolean;
  readOnly: boolean;
  measuring: boolean;
  pickingDestination: boolean;
  pointerLocked?: boolean;
  occlusionActive?: boolean;
  planColors?: boolean;
}): FurnitureViewState {
  return {
    mode: state.mode,
    interactive:
      state.mode !== 'walk' &&
      !state.exterior &&
      !state.readOnly &&
      !state.measuring &&
      !state.pickingDestination,
    pointerLocked: state.pointerLocked && state.mode === 'overview',
    occlusionActive: state.occlusionActive,
    planColors: state.planColors,
  };
}
