import type { HouseProject, Level, Point2, Stair } from '../model/types';
import { stairMidpoint } from '../model/stairGeometry';
import {
  levelAbove,
  levelBelow,
  stairPassage,
  stairsDown,
  type StairDirection,
} from '../model/stairs';
import type { HouseViewer } from '../scene/viewer';
import { icon } from './icons';
import { setHidden } from './domWrites';

type StairView = Pick<HouseViewer, 'level' | 'mode' | 'exteriorView' | 'measureMode' | 'projector'>;
interface StairButton {
  element: HTMLButtonElement;
  point: Point2;
  height: number;
}

/**
 * Camera-projected stair shortcuts, separate from optional room labels, and the floor control
 * under the view tabs: a chevron up, the level name, a chevron down.
 */
export class StairNavigation {
  private project?: HouseProject;
  private level?: Level;
  private buttons: StairButton[] = [];
  private visible = false;
  private floorControl = false;

  constructor(
    private readonly container: HTMLElement,
    private readonly changeLevel: (levelId: string) => void,
    private readonly floorContainer: HTMLElement,
  ) {}

  /**
   * Same shape on every floor: a direction without a floor shows a disabled chevron. A
   * single-level house has no control; the header already names its level.
   */
  private mountFloors(project: HouseProject, level: Level): void {
    this.floorControl = project.levels.length > 1;
    if (!this.floorControl) {
      this.floorContainer.replaceChildren();
      return;
    }
    const document = this.floorContainer.ownerDocument;
    const chevron = (direction: StairDirection, target: Level | undefined) => {
      const element = document.createElement('button');
      element.type = 'button';
      element.className = 'floor-level-button';
      element.dataset.floorDirection = direction;
      element.innerHTML = icon(`chevron-${direction}`, 20);
      if (target) {
        element.title = `Voir ${target.name}`;
        element.addEventListener('click', (event) => {
          event.stopPropagation();
          if (!this.floorContainer.hidden) this.changeLevel(target.id);
        });
      } else {
        element.disabled = true;
        element.title = direction === 'up' ? 'Aucun niveau au-dessus' : 'Aucun niveau en dessous';
      }
      element.setAttribute('aria-label', element.title);
      return element;
    };
    const name = document.createElement('span');
    name.className = 'floor-navigation-name';
    name.textContent = level.name;
    name.title = level.name;
    this.floorContainer.replaceChildren(
      chevron('up', levelAbove(project, level)),
      name,
      chevron('down', levelBelow(project, level)),
    );
  }

  private mount(project: HouseProject, level: Level): void {
    this.container.replaceChildren();
    this.mountFloors(project, level);
    this.buttons = [];
    const addStair = (stair: Stair, direction: StairDirection) => {
      const passage = stairPassage(project, level, stair.id, direction);
      const target =
        passage && project.levels.find((candidate) => candidate.id === passage.levelId);
      if (!target) return;
      const element = this.container.ownerDocument.createElement('button');
      element.type = 'button';
      element.className = 'stair-level-button';
      setHidden(element, true);
      element.title = `${direction === 'up' ? 'Monter' : 'Descendre'} vers ${target.name}`;
      element.setAttribute('aria-label', element.title);
      element.innerHTML = icon(`stairs-${direction}`, 24);
      element.addEventListener('click', (event) => {
        event.stopPropagation();
        if (!this.container.hidden && !element.hidden) this.changeLevel(target.id);
      });
      this.container.append(element);
      this.buttons.push({
        element,
        point: stairMidpoint(stair),
        height: direction === 'up' ? stair.rise / 2 + 0.12 : 0.12,
      });
    };
    for (const stair of level.stairs ?? []) addStair(stair, 'up');
    for (const { stair } of stairsDown(project, level)) addStair(stair, 'down');
  }

  update(project: HouseProject, viewer: StairView, cameraMoved = true): void {
    const changed = project !== this.project || viewer.level !== this.level;
    if (changed) {
      this.mount(project, viewer.level);
      this.project = project;
      this.level = viewer.level;
    }
    const visible =
      viewer.mode === 'overview' &&
      !viewer.exteriorView &&
      !viewer.measureMode &&
      this.buttons.length > 0;
    const becameVisible = visible && !this.visible;
    this.visible = visible;
    setHidden(this.container, !visible);
    setHidden(this.floorContainer, !this.floorControl);
    if (!visible || (!changed && !cameraMoved && !becameVisible)) return;
    const projectPoint = viewer.projector();
    for (const { element, point, height } of this.buttons) {
      const position = projectPoint(point, height);
      setHidden(element, !position.visible);
      element.style.left = `${position.x}px`;
      element.style.top = `${position.y}px`;
    }
  }
}
