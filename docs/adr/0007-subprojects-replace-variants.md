# Sub-projects replace furnishing variants

Status: accepted

A project held one plan and up to ten furnishing variants. Comparing two versions of a house that differ by a stair or an attic took two unrelated projects, and variants went unused. A project now holds up to ten sub-projects, each a complete and independent plan with one furnishing.

We rejected a shared base with overrides: an edit to a shared wall would need conflict, undo and deletion rules, for plans that a copy already handles.

## Consequences

- In this browser each sub-project is a stored plan of its own that names its house, so everything keyed by project identifier (furniture, paint, sun, tracing, histories) is separate without further work. Files and links gather them.
- A correction common to several sub-projects is made in each.
- `furnishing.version` goes to 3. From an older export or browser book, only the active variant is read; the others are dropped. The old browser keys are left in place until the project is removed or replaced.
- Share links become `#p4:` and carry every sub-project. `#p3:` links are refused, as [ADR-0001](0001-share-link-p2-clean-break.md) does for earlier ones.
