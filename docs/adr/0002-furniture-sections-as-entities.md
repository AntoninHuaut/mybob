# First-class furniture section entities per variant and level

Status: accepted. Variants are gone since [ADR-0007](0007-subprojects-replace-variants.md): sections are now per level of a sub-project. Settings apply at once since [ADR-0008](0008-settings-apply-at-once.md): there is no draft to cancel any more.

Furniture sections organize a long furniture list into collapsible groups without affecting 3D geometry, collision checks, or linked sets. We chose to store sections as an ordered list of `{ id, name }` entities per `(variant, level)` referenced by optional `sectionId` on each furniture piece, rather than storing `section?: string` tags directly on furniture items.

## Consequences

- Empty sections can be created ahead of time, reordered explicitly, and renamed in place without rewriting or drifting string tags across furniture items.
- Edit popups stage both furniture items and sections in a single transactional draft so creating and assigning a new section commits or cancels atomically in one undo step.
- Deleting a section ungroups its furniture items by clearing `sectionId` and never deletes the furniture itself.
