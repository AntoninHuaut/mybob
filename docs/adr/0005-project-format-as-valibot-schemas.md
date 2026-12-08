# Project format declared as Valibot schemas

Status: accepted

The Project format used to be written three times: the TypeScript types, the import validator and the Share Link packer each kept their own copy of every field and enum list, and four commits had to edit all three together. `src/model/schema.ts` now declares the format once with Valibot; `types.ts` infers its types from it, `validate.ts` runs the schemas entity by entity (keeping its French messages and its geometry rules as a second pass) and `linkPacker.ts` reads the enum lists from it.

## Considered Options

- Hand-written types and validator kept in sync by tests: no dependency, but the drift this ADR removes.
- Zod 4: better known, but a larger bundle than Valibot's tree-shakable functions (about 7 kB added here).
- One whole-project schema parse with custom messages: the messages name the entity id and depend on several fields at once, so the validator keeps its entity-by-entity order.

## Consequences

- `src/model/` has one runtime dependency, Valibot; it stays pure (no DOM, no Babylon).
- Enum lists in `schema.ts` are append only: a Share Link stores each value's index.
- `v.strictTuple` is used for points and vertices: `v.tuple` would silently accept extra items.
