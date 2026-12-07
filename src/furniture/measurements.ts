import { readCategoryFields } from './categories/forms';
import type { FormMeasurements } from './categories/categoryForm';
import { CATEGORY_FAMILIES } from './categories/models';
import type { FurnitureItem } from './model';

export { sofaDiagram } from './categories/sofa/diagram';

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
  // Fields of other categories are cleared, so an edit never keeps a stale shape.
  for (const family of CATEGORY_FAMILIES)
    for (const field of family.fields ?? []) measurements[field] = undefined;
  readCategoryFields(data, measurements, kind);
  return measurements;
}
