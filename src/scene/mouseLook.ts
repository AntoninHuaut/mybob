import type { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';

/** False in Safari on iPad, which has a mouse but lets no page capture it. */
export function canCaptureMouse(target: Element): boolean {
  return typeof target.requestPointerLock === 'function';
}

/** Width of the band along the view's edges where the look keeps turning, in pixels. */
const EDGE = 60;
/** Turning speed against the very edge, in rad/s: a half turn takes two seconds. */
const EDGE_SPEED = Math.PI / 2;

/** -1 against the near edge, 1 against the far one, 0 away from both. */
function edgePush(at: number, size: number): number {
  const band = Math.min(EDGE, size / 4);
  if (at < band) return Math.max(-1, at / band - 1);
  return Math.min(1, Math.max(0, 1 - (size - at) / band));
}

/**
 * Stands in for the pointer lock where there is none: the look follows the free pointer with no
 * button held, and keeps turning while it rests near an edge. A held button is Babylon's own drag.
 */
export class MouseLook {
  private on = false;
  private last?: { x: number; y: number };
  private push = { x: 0, y: 0 };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: () => UniversalCamera | undefined,
  ) {
    canvas.addEventListener('pointermove', this.move);
    canvas.addEventListener('pointerleave', this.leave);
    canvas.addEventListener('blur', this.stop);
  }

  get active() {
    return this.on;
  }
  start() {
    this.on = true;
  }
  /** Also when a panel takes the keyboard: the visitor is no longer looking around. */
  stop = () => {
    this.on = false;
    this.leave();
  };
  dispose() {
    this.canvas.removeEventListener('pointermove', this.move);
    this.canvas.removeEventListener('pointerleave', this.leave);
    this.canvas.removeEventListener('blur', this.stop);
  }

  /** One frame against an edge; true while the look turns by itself. */
  step(sensitivity: number, dt: number): boolean {
    const camera = this.camera();
    if (!camera || (!this.push.x && !this.push.y)) return false;
    const step = EDGE_SPEED * sensitivity * dt;
    this.turn(camera, this.push.x * step, this.push.y * step);
    return true;
  }

  private move = (event: PointerEvent) => {
    if (!this.on || event.pointerType !== 'mouse') return;
    const from = this.last;
    this.last = { x: event.clientX, y: event.clientY };
    this.push = { x: 0, y: 0 };
    if (event.buttons) return;
    const view = this.canvas.getBoundingClientRect();
    this.push = {
      x: edgePush(event.clientX - view.left, view.width),
      y: edgePush(event.clientY - view.top, view.height),
    };
    const camera = this.camera();
    if (!from || !camera) return;
    const pixels = camera.angularSensibility;
    this.turn(camera, (event.clientX - from.x) / pixels, (event.clientY - from.y) / pixels);
  };

  /** Over a button or out of the page: coming back elsewhere must not make the look jump. */
  private leave = () => {
    this.last = undefined;
    this.push = { x: 0, y: 0 };
  };

  /** Right and down are positive, as on screen; both angles run the other way in this scene. */
  private turn(camera: UniversalCamera, right: number, down: number) {
    camera.cameraRotation.y -= right;
    camera.cameraRotation.x -= down;
  }
}
