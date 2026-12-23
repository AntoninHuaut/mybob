# Furniture categories as layered folders behind three registries

Status: accepted

Everything specific to a furniture category (presets, validation, creation defaults, footprint, solid volumes, dialog fields, 3D geometry, extra actions) lives in one folder per family under `src/furniture/categories/`. Inside a folder, `model.ts` stays pure, `form.ts` holds the DOM fields and `geometry.ts` the Babylon parts. Three `Record<FurnitureKind, …>` registries (`models.ts`, `forms.ts`, `geometry.ts`) dispatch to them. Before this, each category's rules were spread across `if (kind === …)` branches in the model, the panel, the form reader, the checks and the render layer, so a change to one category touched five files. A folder per family keeps that change in one place. The layer split inside the folder means validation and unit tests never import the DOM or Babylon.

## Considered Options

- One file per category mixing model, form and geometry: fewer files, but importing validation would pull in Babylon and the DOM.
- One registry per concern, with code grouped by concern rather than by category: the `if` branches go, but a category change still spans four directories.

## Consequences

- Adding a category means writing its folder, then adding it to the three registries. The compiler rejects a `FurnitureKind` missing from any of them.
- A family's `model.ts` imports only types from `furniture/model.ts`, which itself derives `FURNITURE_PRESETS`, validation and footprints from the registry: never add a value import in the other direction, or the modules become circular.
- `FurnitureKind` and the stored `kind` field keep their names; only new code says "category", as the glossary does.

## Amendment: share-link codec in `model.ts`

A family that carries `params` declares their share-link wire next to its schema, in its `model.ts`, as a `ParamsCodec` exposed through `CategoryModel.codec` (no fourth registry). `linkPacker.ts` calls `CATEGORY_MODELS[kind].codec` and never branches on a kind. A codec sees only the `ParamsWriter` / `ParamsReader` interfaces from `categoryModel.ts`, which the link's packer implements.

Parameters added once links were shared go through `CategoryModel.extras` instead, at the end of the pack, so the codec and earlier links keep their bytes.

One exception: the links of a wall plate (`targets`) name lights, openings and pieces, whose identifiers a share link renumbers. A codec sees one item only, so `linkPacker.ts` writes them itself, as positions, in a block after every level (`plateLinks`).
