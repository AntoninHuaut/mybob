# Bump share links to `#p2:` and drop legacy migrations

Status: accepted

The application carried 23 share-pack revisions (`#p1:`) alongside storage and schema migrations from early prototypes (`furnishing.levels` mirrors, `maison-atelier:layout:v1:*`, `showerType`, `maison-atelier:render-scale:v1` + `navigation.occlusion`, and `maison-atelier:plan-photo`). We bumped share links to `#p2:` with `LINK_PACK_VERSION = 1` and removed all legacy compatibility branches before adding new furniture features.

## Consequences

- `#p1:` share links and pre-variants (`furnishing.levels` without `variants`) or `showerType` exports are intentionally rejected with clear French messages instead of maintaining 22 wire revisions and storage fallbacks.
- Legacy browser-local keys (`layout:v1`, `render-scale:v1`, `plan-photo`) are ignored rather than migrated on startup.

## Amendment: packs of version 2

Version 2 was not raised when its format changed, so it covers several formats. The last one is version 3's: such a pack is still read, and one of the others is refused as an older version. No other compatibility branch is kept.
