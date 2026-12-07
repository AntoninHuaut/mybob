import type { FurnitureSurface } from './model';

export class FurnitureValidationError extends Error {}
export const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);
export const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
export function fail(message: string): never {
  throw new FurnitureValidationError(message);
}
export const FURNITURE_SURFACES: FurnitureSurface[] = ['wood', 'stone', 'gloss'];
