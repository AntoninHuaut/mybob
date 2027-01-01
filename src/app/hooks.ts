import type { FurnitureItem } from '../furniture/model';
import type { FurnitureViewState } from '../furniture/viewState';
import type { HouseProject } from '../model/types';
import type { CameraView, ViewMode } from '../scene/viewer';

export interface AppHooks {
  syncPlanEditing: () => void;
  refitEditBars: () => void;
  syncPlanEditBar: () => void;
  closePlanSettings: () => void;
  placingFurniture: () => boolean;
  linkingPlate: () => boolean;
  wallToolLive: () => boolean;
  closeFurnitureEditor: () => void;
  setFurnitureView: (state: FurnitureViewState) => void;
  clearProjectHistories: (projectId: string) => void;
  setLayoutStatus: (message?: string, unsaved?: boolean, label?: string) => void;
  mountFurniture: () => void;
  restFurniture: () => void;
  unmountFurniture: () => void;
  clearSelectedFurniture: () => boolean;
  committedFurniture: () => readonly FurnitureItem[];
  openCatalogue: (chosen?: string, family?: string) => void;
  syncCatalogue: () => void;
  loadProject: (
    id: string,
    levelId?: string,
    override?: HouseProject,
    keep?: { mode: ViewMode; exterior: boolean; camera?: CameraView },
  ) => void;
  scheduleLinkHashUpdate: () => void;
  clearPlanSelection: () => void;
}

const noop = () => {};

/**
 * Cross-controller callbacks wired once in `wiring.ts` so `src/app/` forms a strict DAG
 * instead of mutual runtime import cycles.
 */
export const appHooks: AppHooks = {
  syncPlanEditing: noop,
  refitEditBars: noop,
  syncPlanEditBar: noop,
  closePlanSettings: noop,
  placingFurniture: () => false,
  linkingPlate: () => false,
  wallToolLive: () => false,
  closeFurnitureEditor: noop,
  setFurnitureView: noop,
  clearProjectHistories: noop,
  setLayoutStatus: noop,
  mountFurniture: noop,
  restFurniture: noop,
  unmountFurniture: noop,
  clearSelectedFurniture: () => false,
  committedFurniture: () => [],
  openCatalogue: noop,
  syncCatalogue: noop,
  loadProject: noop,
  scheduleLinkHashUpdate: noop,
  clearPlanSelection: noop,
};

export function wireAppHooks(hooks: AppHooks): void {
  Object.assign(appHooks, hooks);
}
