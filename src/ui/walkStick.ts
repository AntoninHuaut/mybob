/** How far the walk stick is tilted, -1 to 1 on each axis, at most 1 overall. */
export interface StickAxes {
  forward: number;
  side: number;
}

/** Below this share of the radius a thumb is resting, not walking. */
const DEAD_ZONE = 0.12;

/** The tilt of a thumb `dx`, `dy` CSS pixels from the stick's centre; undefined at rest. */
export function stickAxes(dx: number, dy: number, radius: number): StickAxes | undefined {
  const reach = Math.hypot(dx, dy);
  if (!(radius > 0) || reach < radius * DEAD_ZONE) return undefined;
  const scale = 1 / Math.max(radius, reach);
  return { forward: 0 - dy * scale, side: dx * scale };
}

/**
 * Wires the on-screen stick to one thumb; `onTilt` gets undefined when it rests or lifts.
 * The returned function releases a held stick.
 */
export function mountWalkStick(
  stick: HTMLElement,
  onTilt: (axes: StickAxes | undefined) => void,
): () => void {
  let thumb: number | undefined;
  const tilt = (axes: StickAxes | undefined) => {
    stick.style.setProperty('--stick-x', String(axes?.side ?? 0));
    stick.style.setProperty('--stick-y', String(-(axes?.forward ?? 0)));
    onTilt(axes);
  };
  const follow = (event: PointerEvent) => {
    const box = stick.getBoundingClientRect();
    const radius = box.width / 2;
    tilt(stickAxes(event.clientX - box.left - radius, event.clientY - box.top - radius, radius));
  };
  const release = () => {
    if (thumb === undefined) return;
    thumb = undefined;
    tilt(undefined);
  };
  stick.addEventListener('pointerdown', (event) => {
    if (thumb !== undefined) return;
    event.preventDefault();
    thumb = event.pointerId;
    stick.setPointerCapture(event.pointerId);
    follow(event);
  });
  stick.addEventListener('pointermove', (event) => {
    if (event.pointerId === thumb) follow(event);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    stick.addEventListener(type, (event) => {
      if (event.pointerId === thumb) release();
    });
  return release;
}
