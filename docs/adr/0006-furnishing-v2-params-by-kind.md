# Furnishing v2: category settings in typed `params`

Status: accepted. The version numbers and storage keys below are replaced by [ADR-0007](0007-subprojects-replace-variants.md).

Each category used to add its own flat fields to every furniture item (`sofa`, `dressing`, `kitchen`, `showerTray`, `showerPanels`, `showerPanelSpans`, `tvDiagonalInches`), and every shape comparison listed them by hand. `furnishing.version`, `variants.version` and the storage key go to 2: an item is a discriminated union by `kind`, with its settings in `params`.

## Consequences

- `sameShape` and `visualSignature` compare `params` as a whole, so a new category needs no edit to them.
- The house `schemaVersion` stays 1: only the furnishing part of the format breaks.
- A v1 export, or a book under the `variants:v1:` key, is upgraded on read by `upgradeV1.ts`, and rejected when a legacy field belongs to another category. New saves go to `variants:v2:`; the v1 key is only read as a fallback.
- The `#p2` share link wire was unchanged here; `#p3` (#525) replaced it with per-category codecs.
