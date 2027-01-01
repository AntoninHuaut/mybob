import type { Scene } from '@babylonjs/core/scene';
import { levelAbove, levelBelow } from '../model/stairs';
import type { HouseProject, Level, Point2 } from '../model/types';
import { buildHouse, type HouseScene } from './buildHouse';
import type { ExteriorScene } from './buildExterior';
import type { Materials } from './materials';
import { sectionPlane } from './navigation';
import type { PlanOpenings } from './planOpenings';
import {
  AUTO_CUT_HEIGHT,
  buildWallCutaway,
  type WallCutaway,
  type WallDisplay,
} from './wallCutaway';

export type CutawayViewMode = 'overview' | 'plan' | 'walk';

/** Whether the view shows another level stacked with the displayed one. */
export function showsOtherLevel(
  mode: CutawayViewMode,
  exteriorView: boolean,
  project: HouseProject | undefined,
  displayedLevel: Level,
  otherLevel: Level,
): boolean {
  // The visit keeps the floors above and below built, so a climb never meets an empty storey.
  if (mode === 'walk') {
    return (
      !!project &&
      (levelAbove(project, displayedLevel)?.id === otherLevel.id ||
        levelBelow(project, displayedLevel)?.id === otherLevel.id)
    );
  }
  return mode === 'overview' && (exteriorView || otherLevel.elevation < displayedLevel.elevation);
}

/**
 * Whether sun shadows are suppressed for the current view and cut state.
 * The headset has no sun shadows: their lookup is too costly for a Quest 2, and the
 * 1024 px map's soft, jagged edges show more in a headset than on a screen.
 */
export function shouldSuppressShadows(
  mode: CutawayViewMode,
  exteriorView: boolean,
  immersive: boolean,
  wallDisplay: WallDisplay,
  sectionHeight: number | undefined,
): boolean {
  const explicitSection = sectionHeight !== undefined && Number.isFinite(sectionHeight);
  return (
    immersive ||
    mode === 'plan' ||
    (mode === 'overview' && !exteriorView && !explicitSection && wallDisplay !== 'full')
  );
}

/**
 * Owns the viewer's façade cutaway, horizontal section plane, roof visibility, and lazy
 * multi-level stacking so `HouseViewer` stays a thin façade over scene state.
 */
export class CutawayController {
  wallDisplay: WallDisplay = 'auto';
  sectionHeight?: number;
  levelsPending = false;
  wallCutaway?: WallCutaway;
  private cutawaySelection = '';
  private otherLevels: { level: Level; house: HouseScene }[] = [];

  hasAutoCutaway(): boolean {
    return (this.wallDisplay ?? 'auto') === 'auto' && this.sectionHeight === undefined;
  }

  hasBuiltLevel(levelId: string): boolean {
    return this.otherLevels.some((built) => built.level.id === levelId);
  }

  applyTransitionDisplay(display: WallDisplay, camera: Point2): void {
    this.wallCutaway?.apply(display, camera);
  }

  resetSelection(): void {
    this.cutawaySelection = '';
  }

  resetOtherLevels(): void {
    this.otherLevels = [];
    this.levelsPending = false;
  }

  rebuildWallCutaway(scene: Scene, level: Level): void {
    this.wallCutaway = buildWallCutaway(scene, level);
  }

  disposeWallCutaway(): void {
    this.wallCutaway?.dispose();
    this.wallCutaway = undefined;
  }

  releaseLevels(): void {
    for (const { house } of this.otherLevels) house.root.dispose(false, false);
    this.otherLevels = [];
    this.disposeWallCutaway();
  }

  shouldSuppressShadows(mode: CutawayViewMode, exteriorView: boolean, immersive: boolean): boolean {
    return shouldSuppressShadows(
      mode,
      exteriorView,
      immersive,
      this.wallDisplay ?? 'auto',
      this.sectionHeight,
    );
  }

  /**
   * Vue 3D stacks the levels under the displayed one, which stays on top with its
   * cutaway; the maison fermée state shows every level, seen through the windows and roof windows.
   * Plan and Visite keep the displayed level alone.
   */
  updateOtherLevels(options: {
    mode: CutawayViewMode;
    exteriorView: boolean;
    project: HouseProject | undefined;
    displayedLevel: Level;
    house: HouseScene | undefined;
    invalidateShadows: () => void;
  }): void {
    const { mode, exteriorView, project, displayedLevel, house, invalidateShadows } = options;
    house?.stairsDown?.forEach((step) => step.setEnabled(mode === 'walk'));
    for (const { level, house: otherHouse } of this.otherLevels) {
      otherHouse.root.setEnabled(
        showsOtherLevel(mode, exteriorView, project, displayedLevel, level),
      );
      // In the visit, the floor above is seen up the stairwell: it is a room with its ceiling.
      otherHouse.ceiling.setEnabled(mode === 'walk');
    }
    this.levelsPending = Boolean(
      project?.levels.some(
        (level) =>
          level.id !== displayedLevel.id &&
          showsOtherLevel(mode, exteriorView, project, displayedLevel, level) &&
          !this.hasBuiltLevel(level.id),
      ),
    );
    invalidateShadows();
  }

  buildPendingLevels(options: {
    mode: CutawayViewMode;
    exteriorView: boolean;
    project: HouseProject | undefined;
    displayedLevel: Level;
    house: HouseScene | undefined;
    scene: Scene;
    materials: Materials | undefined;
    invalidateShadows: () => void;
  }): void {
    const { mode, exteriorView, project, displayedLevel, scene, materials } = options;
    if (!project || !materials) return;
    for (const other of project.levels) {
      if (
        other.id === displayedLevel.id ||
        !showsOtherLevel(mode, exteriorView, project, displayedLevel, other)
      )
        continue;
      if (this.hasBuiltLevel(other.id)) continue;
      const builtHouse = buildHouse(other, scene, materials, {
        project,
        fixtureLights: false,
      });
      for (const mesh of builtHouse.root.getChildMeshes()) {
        mesh.isPickable = false;
        mesh.checkCollisions = false;
        // Floor picks use their own predicate, which ignores `isPickable`.
        mesh.metadata = { otherLevel: other.id };
      }
      this.otherLevels.push({ level: other, house: builtHouse });
    }
    this.updateOtherLevels(options);
  }

  updateRoofVisibility(
    mode: CutawayViewMode,
    exteriorView: boolean,
    exterior: ExteriorScene | undefined,
    invalidateShadows: () => void,
  ): void {
    const visible = mode === 'walk' || (exteriorView && mode === 'overview');
    exterior?.roofMeshes.forEach((mesh) => mesh.setEnabled(visible));
    invalidateShadows();
  }

  updateSection(options: {
    scene: Scene;
    mode: CutawayViewMode;
    exteriorView: boolean;
    level: Level;
    planOpenings: PlanOpenings | undefined;
    planColors: boolean;
  }): void {
    const { scene, mode, exteriorView, level, planOpenings, planColors } = options;
    const height =
      this.sectionHeight ??
      (mode === 'plan' ? Math.min(1.2, level.ceilingHeight - 0.1) : undefined);
    scene.clipPlane = mode === 'walk' || exteriorView ? null : sectionPlane(level, height);
    planOpenings?.setVisible(mode === 'plan', height, {
      poche: !planColors,
    });
  }

  updateCutaway(options: {
    scene: Scene | undefined;
    level: Level | undefined;
    camera: Point2 | undefined;
    mode: CutawayViewMode;
    exteriorView: boolean;
    planOpenings: PlanOpenings | undefined;
    invalidateShadows: () => void;
  }): void {
    const { scene, level, camera, mode, exteriorView, planOpenings, invalidateShadows } = options;
    if (!scene || !level || !camera) return;
    this.wallCutaway ??= buildWallCutaway(scene, level);
    const active = mode === 'overview' && !exteriorView;
    const explicitSection = this.sectionHeight !== undefined && Number.isFinite(this.sectionHeight);
    let selected: ReadonlySet<string>;
    if (scene.clipPlane && (!active || explicitSection)) {
      this.wallCutaway.holdForSection(scene.clipPlane);
      selected = new Set();
    } else {
      selected = this.wallCutaway.apply(
        active && !explicitSection ? (this.wallDisplay ?? 'auto') : 'full',
        camera,
      );
    }
    // Only a different set of cut walls changes the casters.
    const selection = [...selected].join('|');
    if (selection !== this.cutawaySelection) {
      this.cutawaySelection = selection;
      invalidateShadows();
    }
    if (mode !== 'plan') {
      planOpenings?.setVisible(
        active && (explicitSection || selected.size > 0),
        explicitSection ? this.sectionHeight : AUTO_CUT_HEIGHT,
        {
          markers: false,
          wallIds: explicitSection ? undefined : selected,
          continuous: true,
        },
      );
    }
  }
}
