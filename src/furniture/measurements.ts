import { readCategoryFields } from './categories/forms';
import type { FormMeasurements } from './categories/categoryForm';
import type { FurnitureItem } from './model';

/** UI measurements use centimetres; the model stores metres and overall depth. */
export function measurementsFromForm(
  data: FormData,
  kind: FurnitureItem['kind'],
): FormMeasurements {
  const measurements: FormMeasurements = {
    width: Number(data.get('width')) / 100,
    depth: Number(data.get('depth')) / 100,
    height: Number(data.get('height')) / 100,
    elevation: Number(data.get('elevation') ?? 0) / 100,
  };
  // A category that sets no parameters clears the previous ones, so an edit never keeps a stale shape.
  measurements.params = undefined;
  readCategoryFields(data, measurements, kind);
  return measurements;
}
