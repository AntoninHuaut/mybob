import type { HouseProject, Room } from '../model/types';
import type { DecodedShareLink } from '../model/shareLink';
import type { HouseViewer } from '../scene/viewer';
import type { PieceFinish } from '../scene/finishMaps';
import type { SolarPanel } from '../ui/solarPanel';
import { MeasureBar } from '../ui/measureBar';
import { LayoutSession } from '../furniture/layouts';
import { READ_ONLY_MESSAGE } from '../furniture/session';
import { parseOnboarding, type OnboardingState } from '../ui/onboarding';
import { MAX_IMPORTED_PROJECTS } from '../projectStorage';

/** Imported projects, as a JSON array; the key keeps its historical prefix on purpose. */
export const STORAGE = 'maison-atelier:projects:v1';
export const MAX_IMPORTED = MAX_IMPORTED_PROJECTS;
export const READ_ONLY_TOAST = READ_ONLY_MESSAGE;

/**
 * Screen state shared by the `src/app/` modules. Each field has one writer, named in its
 * comment; the others only read it. Furniture, project-list and link-hash state stay private
 * to their own module.
 */
export const app = {
  /** Created once by `start` (main.ts). */
  viewer: undefined as unknown as HouseViewer,
  /** Prepares floor and tile textures off the main thread. Set once by `start` (main.ts). */
  prepareFinishes: undefined as ((finishes: PieceFinish[]) => Promise<void>) | undefined,
  /** Created once by `start` (main.ts). */
  solarPanel: undefined as unknown as SolarPanel,
  /** The displayed project; written by `loadProject` (projectView.ts). Unset until the first load. */
  current: undefined as unknown as HouseProject,
  /** Written by the room panels (projectView.ts). */
  selectedRoom: undefined as Room | undefined,
  /**
   * Share link: a project received through #p4: lives in memory only, read-only until
   * « Ajouter à mes projets ». Written by `loadProject`.
   */
  readOnlyLink: false,
  /** Written by `loadProject` and `openReceivedShare` (shareLinkSync.ts). */
  receivedShare: undefined as DecodedShareLink | undefined,
  /** The sub-projects of the received house; same writers as `receivedShare`. */
  receivedProjects: [] as HouseProject[],
  /** Toolbar toggles; written by the viewport controls (controls.ts). */
  display: {
    labels: true,
    dimensions: false,
    circulation: false,
    lights: true,
    furnitureLocked: false,
  },
  /** Written by preferences.ts and `syncViewChrome` (viewChrome.ts). */
  onboarding: parseOnboarding(null) as OnboardingState,
  measureBar: new MeasureBar(),
  layoutSession: new LayoutSession(),
};
