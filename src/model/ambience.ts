import type { SolarPosition } from './solar';

/** A ready-made light for Vue 3D and Visite, without a place or a date. */
export const AMBIENCES = ['day', 'golden', 'night'] as const;
export type Ambience = (typeof AMBIENCES)[number];

export const AMBIENCE_STORAGE = 'maison-atelier:ambience:v1';

export const parseAmbience = (raw: string | null): Ambience =>
  AMBIENCES.find((ambience) => ambience === raw) ?? 'day';

/** Same side as the standard sun, so the lit façades stay the same. */
const BEARING_DEG = 228;
const ALTITUDE_DEG = { golden: 10, night: -12 };
const GOLDEN_SUNLIGHT = { intensity: 3.2, color: '#ff9f55' };

/** The sun an ambience stands for; `day` leaves the standard light, or the solar preview. */
export function ambienceSun(ambience: Ambience): SolarPosition | undefined {
  if (ambience === 'day') return undefined;
  const altitudeDeg = ALTITUDE_DEG[ambience];
  const [altitude, bearing] = [altitudeDeg, BEARING_DEG].map((deg) => (deg * Math.PI) / 180);
  const directionToSun = {
    x: Math.cos(altitude) * Math.sin(bearing),
    y: Math.sin(altitude),
    z: -Math.cos(altitude) * Math.cos(bearing),
  };
  return {
    altitudeDeg,
    geometricAltitudeDeg: altitudeDeg,
    azimuthDeg: BEARING_DEG,
    directionToSun,
    lightDirection: { x: -directionToSun.x, y: -directionToSun.y, z: -directionToSun.z },
    daylight: altitudeDeg > 0,
    ...(ambience === 'golden' ? { sunlight: GOLDEN_SUNLIGHT } : {}),
  };
}
