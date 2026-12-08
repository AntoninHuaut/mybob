// Furnishing v1 kept each category's fields flat on the item; v2 gathers them in `params`.
// Drop this module, and its calls in `validateVariantBook` and `validateFurnitureList`, once no v1 data is left to read.
import { DEFAULT_SHOWER_PANELS, DEFAULT_SHOWER_TRAY } from './categories/shower/model';

const LEGACY_FIELDS = [
  'sofa',
  'dressing',
  'kitchen',
  'showerTray',
  'showerPanels',
  'showerPanelSpans',
  'tvDiagonalInches',
] as const;

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** True when an item still carries a v1 field, which v2 validation refuses. */
export const hasLegacyFields = (item: Record<string, unknown>) =>
  LEGACY_FIELDS.some((field) => item[field] !== undefined);

function paramsOf(item: Record<string, unknown>): unknown {
  switch (item.kind) {
    case 'sofa':
    case 'dressing':
    case 'kitchen':
      return item[item.kind];
    case 'shower':
      return {
        tray: item.showerTray ?? DEFAULT_SHOWER_TRAY,
        panels: item.showerPanels ?? [...DEFAULT_SHOWER_PANELS],
        ...(item.showerPanelSpans === undefined ? {} : { panelSpans: item.showerPanelSpans }),
      };
    case 'tv':
      return item.tvDiagonalInches === undefined
        ? undefined
        : { diagonalInches: item.tvDiagonalInches };
    default:
      return undefined;
  }
}

/** One v1 item as a v2 item; throws when a field belongs to another category than the item's. */
export function upgradeItemV1(item: unknown): unknown {
  if (!record(item)) return item;
  const params = paramsOf(item);
  const owned = new Set<string>(
    item.kind === 'shower'
      ? ['showerTray', 'showerPanels', 'showerPanelSpans']
      : item.kind === 'tv'
        ? ['tvDiagonalInches']
        : typeof item.kind === 'string'
          ? [item.kind]
          : [],
  );
  const upgraded: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(item)) {
    if ((LEGACY_FIELDS as readonly string[]).includes(key)) {
      if (value !== undefined && !owned.has(key))
        throw new Error('Les paramètres du meuble ne conviennent pas à sa catégorie.');
    } else upgraded[key] = value;
  }
  if (params !== undefined) upgraded.params = params;
  return upgraded;
}

/** A v1 variant book as a v2 one, not yet validated; any other input is returned untouched. */
export function upgradeVariantBookV1(input: unknown): unknown {
  if (!record(input) || input.version !== 1 || !Array.isArray(input.variants)) return input;
  return {
    ...input,
    version: 2,
    variants: input.variants.map((variant) => {
      if (!record(variant) || !record(variant.levels)) return variant;
      return {
        ...variant,
        levels: Object.fromEntries(
          Object.entries(variant.levels).map(([level, items]) => [
            level,
            Array.isArray(items) ? items.map(upgradeItemV1) : items,
          ]),
        ),
      };
    }),
  };
}
