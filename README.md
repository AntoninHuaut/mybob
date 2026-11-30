# Maison — Atelier 3D (MyBob)

MyBob is available under the [PolyForm Noncommercial License 1.0.0](LICENCE.md).

3D house walkthrough application for desktop, built with **Babylon.js 9**, TypeScript and Vite. The engine is independent of the projects: an imported plan and the fictitious studio use exactly the same code. The interface is in French; code, documentation and tooling are in English.

## Picking up with a new agent

Read [AGENTS.md](AGENTS.md), then [the code map](docs/ARCHITECTURE.md) and [the maintenance skill](.agents/skills/mybob-maintenance/SKILL.md). **Export your project from the current browser before switching to local**: the repository does not contain the arrangement saved in that browser.

Furniture can be plain matte, wood, stone or gloss, and includes counter stools. Parametric kitchens support corner runs, separate worktop and front colours and materials, wall units and equipment markers, including an optional microwave above the oven. See [furniture configurations](docs/FURNITURE.md#types-and-configurations).

Personal projects can select blond parquet for their wood-effect floors through the [project finishes](docs/PROJECT-FORMAT.md).

Rendering preparation and automatic quality adjustment are described in the [architecture invariants](docs/ARCHITECTURE.md#invariants-not-to-break). Measured costs and rejected optimisations: [docs/PERFORMANCE.md](docs/PERFORMANCE.md).

## Getting started

Node.js 26.13.0 and pnpm 12.18.0.

```sh
pnpm install --frozen-lockfile
pnpm run dev
```

Open the address printed by Vite. By default only the demonstration studio is bundled; import your house locally. `pnpm run dev:private` loads a local personal plan. The application renders with WebGL 2; browser graphics acceleration is required. Chrome or Edge render it best; Firefox is told so once. No account nor data server is needed locally.

```sh
pnpm test
pnpm run build
pnpm run format:check
```

The `dist/` folder contains the deployable static version. Dependencies and house data are bundled or served locally; Google Fonts is optional and has system fallback fonts.

Automated browser tests run in CI; local reproduction is restricted by [AGENTS.md](AGENTS.md#local-browser-verification-policy). See [the E2E guide](docs/E2E.md).

The normal build is **public and limited to the demonstration**. `pnpm run ci` runs every check and verifies that no personal plan is present in the artefact. Cloudflare Pages and GitHub Actions configuration: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

V2 adds a configurable terrain and roof, adjustable navigation and tone-mapped lighting. The Soleil button adds a preview based on the town, the plan's north, the date and the local time; Plan view stays neutral. Details and limits: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/EXTERIOR.md](docs/EXTERIOR.md).

## Usage

Interface names are given in French, as shown in the application.

- **Premiers pas**: on first launch, a card offers to orbit around the house, open the plan or enter the walk. It blocks nothing, stays until closed and remains reachable from the sidebar.
- A room card’s **Peinture des murs** applies smooth matte paint to the room. For an accent wall, select **Peindre un mur**, choose a colour and click its face in **Vue 3D**. To reuse an existing paint, choose **Prélever une teinte**, click the source wall, then click the destination face in the selected room. Right-click or press Escape to finish. See [room finishes](docs/PROJECT-FORMAT.md#rooms).
- The floor arrows below the view tabs switch to the level above or below while keeping the current view.
- **Vue 3D**: drag with the left button to rotate; wheel to zoom; right button to pan.
- Framing adapts to the window and keeps a margin for the interface. **Recentrer** shows the whole house again after a zoom or a pan.
- **Extérieur**: if the project contains a terrain (imported, or drawn with **Modifier l’extérieur**), shows the plot, façades and roof; the 3D view keeps the roof open for arranging.
- **Nouvelle maison** creates an empty local house and opens it in Plan with the **Murs** tool on, closing the « Premiers pas » card.
- **Plan**: orthographic view, selection of rooms and exterior dimensions; drag to pan, pinch or use the wheel to zoom.
- In **Plan**, **Modifier le plan** opens the editing bar on a local project; on a bundled example or a received link it explains how to get an editable one. The bar holds one tool at a time — **Sélection** (V), **Murs** (M), **Porte** (P), **Fenêtre** (F) — then **Annuler** and **Rétablir** for every plan edit. A hint under the bar says what a click, a drag or a key does in the current tool and state, and briefly replaces it with the confirmation or the reason for a refusal. Plan edits keep the current framing. The mini-map is hidden while the bar is open.
- **Porte** offers **Porte**, **Porte double**, **Porte-fenêtre**, **Porte de garage** and **Passage**; **Fenêtre** offers **Fenêtre** and **Baie vitrée**. Each tool reopens on the type last chosen. The armed type previews under the pointer, with its distances to both wall ends, or names why it cannot go there; a click on a wall places it centred on the click (on the 5 cm grid while **Grille** is on) and shows it in the side panel; the tool stays armed to place several in a row. Escape or V returns to **Sélection**, the last opening still selected. Press and drag the selected opening to slide it along its wall, with its distance to both ends shown; an overlap or an opening past the wall turns red and nothing changes on release. Width, height, sill and distance are set in the side panel, in centimetres; **Ouvrir de l’autre côté du mur** and **Changer la charnière de côté** flip a door. The panel's **Type** turns an opening into another type in place, keeping its width and position; a **Porte-fenêtre** chooses one or two **Vantaux**. In Plan, a door shows its open leaf and swing arc, a garage door a dashed line, a passage only its gap.
- **Murs** draws walls on the plan itself. Click each corner; the wall to come shows at its thickness with its length, and the pointer is labelled « Fermer la pièce », « Terminer ici » or « Commencer une cloison ici » when a click would do that. Corners snap to existing corners, to points along a wall and to a 5 cm grid (**Grille**, one-metre lines shown); walls follow 45° steps, Shift frees the angle. Type a length in centimetres, then Enter (towards the pointer) or an arrow key. Lengths shown while drawing, dragging or selecting are in centimetres too; areas stay in m². Clicking the first corner closes the outline; reaching an existing wall ends a partition there, without splitting that wall. Rooms are derived from the closed outlines: a room keeps its name, paint and reference area on its larger part, a new one is named « Pièce N ». **Mur extérieur 20 cm** and **Cloison 10 cm** set whether the next walls are façade walls or partitions, and their usual finished thickness; **Épaisseur** takes any other value in centimetres without changing the type. A selected wall's panel turns it into a façade wall or a partition with **Mur extérieur (façade)**; its openings follow. A new house starts on **Mur extérieur 20 cm**; after the first chain the tool switches to **Cloison 10 cm**, shown as the selected choice and announced in the hint.
- **Escalier** (E) places a straight flight whose foot is at the click, climbing to the level above in 18 cm risers and 25 cm goings; the stairwell of the level above is cut and kept in step with it. Its panel sets **Forme** (**Droit**, **Quart tournant balancé** with three winders in the corner, or **Quart tournant avec palier** with a square landing), and for a quarter turn **Sens** (gauche, droite) and **Tournant** (en bas, au milieu, en haut); the treads, the stairwell above and the landing of the visit follow the shape. It also sets **Largeur** and **Marches**, shows the riser height and the length of the walking line, and turns it a quarter turn or the other way up; drag it to move it, with a green preview for an allowed position and red for a refused one; Delete removes it with its stairwell.
- **Niveau** shows the displayed level in the side panel: its name, **Hauteur sous plafond** and **Hauteur du sol**, in centimetres. **Ajouter un étage au-dessus de la maison** adds a level on top, 50 cm of slab above the highest ceiling, walled by a copy of that level's exterior walls, and shows it. **Supprimer ce niveau** asks first; a house keeps at least one level. Each is one plan edit, undone with **Annuler**; flights of stairs follow the heights of the level above. The same panel holds the finishes of the whole house: interior wall colour, parquet tint and finish, joinery and garage floor colours. A room’s panel also sets **Niveau du sol** (0 to −100 cm, for a lowered garage), and a wall’s panel **Hauteur** (empty: the level’s ceiling height), refused when an opening would stick out. Backspace removes the last corner, Escape cancels the chain, then returns to **Sélection**. The first closed outline of an empty level becomes its exterior walls and outline; a later chain cannot extend the outline yet.
- **Conduit** (C) places a vertical flue in Plan. Its footprint stays visible on that level and on the levels it crosses. Click it again with the same tool to edit or delete it. It starts as a 15 cm metal tube, runs through the floors above in a 40 cm square casing, and shows a 50 cm masonry stack above an existing roof. The panel sets those dimensions and the height above the ridge. Add a wood stove, pellet stove or fireplace from **Meubles → Chauffage** and position it below the tube.
- **Toit** (R) generates the roof over the top level's outline. Its panel sets the type (**2 pans**, **4 pans**, **1 pan**), the pitch in degrees, the **Faîtage** (automatic, or left–right / top–bottom of the plan) and the eave height in centimetres from the ground floor (default: the top level's floor plus its ceiling height); **Débord côté gouttière** and **Débord sur pignons** start at 40 cm and 20 cm for a new roof (0 cm removes that overhang). The covering extends beyond the façade in **Extérieur** and casts its shade in the solar preview. **Ajouter un toit** builds it, then each changed setting rebuilds it as one plan edit, and **Supprimer le toit** removes it. An L, T or U outline is split into rectangular wings, each roofed along the side it joins and meeting the main roof in valleys; a slanted wall refuses the roof, and **1 pan** needs a rectangle. A house without a plot gets one two metres around it, to carry the roof. With the roof drawn over the plan, a click on a slope places a 78 × 98 cm roof window; click it to select it, drag it to move it, set its width and its height along the rafter in the panel, Delete removes it. When the eave stands below the top level's ceiling, the roof replaces that level's sloping ceilings with its own; under an L, T or U roof each wing's slopes stop where that wing's roof stops and meet the others along the valleys. On a level with sloping ceilings, the plan labels show each room's habitable area (ceiling at least 1.80 m high), the room card shows it beside the floor area, **Plans et précision** compares it with the area stated on the plan, and Plan draws a dashed line where the ceiling crosses 1.80 m. **Un clic sur un pan place** switches between **Fenêtre de toit** and **Lucarne**: with **Lucarne**, a click on a slope over an exterior wall along the eave places a 120 cm dormer whose façade is that wall, cut out and raised to the ceiling height with a window, and the sloping ceiling stays flat under it (the eave must stand at least 30 cm below the top level's ceiling). Click a dormer to select it, drag it along the eave or onto the other slope, set its width, its depth, the pitch of its roof (empty: it meets the slope at the back) and its window in the panel; Delete removes it and joins its wall back. Rebuilding the roof keeps dormers and roof windows wherever the new roof can carry them. In Visite and in the headset, walking stops before the ceiling slope drops below eye height, sliding along it, and a teleport cannot land there. A visit point under less than 1.80 m of headroom moves to a usable position; if none is found, the roof change is refused.
- With **Sélection**, every corner shows as a handle and the cursor tells what can be dragged. Clicking a wall, a room or an opening selects it, draws a chain of dimensions along the selected wall or opening, and opens a side panel with its exact values, in centimetres (the model keeps metres, and a field left alone keeps its exact value): a wall’s length (its end corner moves and the walls meeting there follow; a wall attached only by its end grows from its free one) and thickness; a room’s name, type, finished area and plan area; an opening’s width, height, sill, door side and distance from either end of its wall. Each changed field is one plan edit; a refused value shows its reason and leaves the house unchanged. Delete removes the selected wall or opening, Escape clears the selection, Ctrl+Z / Ctrl+Y undo and redo the plan. When an exterior wall moves or changes, the level outline follows the exterior walls’ outer faces while they still close one loop.
- Press and drag a corner to move it: every wall ending there follows, with the snapping of **Murs** (no angle steps). Press and drag the selected wall to slide it across its axis, in 5 cm steps while **Grille** is on: the walls meeting its ends stretch, partitions ending on it follow, and its openings keep their place. The preview shows the new rooms and their areas; furniture of any arrangement that a moved wall crosses is outlined and listed, never moved, and the move is still allowed. A refused shape (a room too narrow to walk, a reversed wall, a wall crossing another, an opening past its wall) turns red with its reason and nothing changes on release. Each drag is one plan edit. **Couper le mur au trait marqué** in the panel cuts the selected wall where it was clicked, at the mark drawn there; its openings and paint go with each part.
- In **Plan**, **Modifier l’extérieur** opens the exterior bar on a local project, with the same hint, side panel, **Annuler** and **Rétablir** as **Modifier le plan** (the two bars take turns). **Terrain** (T) draws the plot: click each corner, then the first one again (or Enter) to close it; on a house without exterior it creates one, flat at the ground-floor level, and a new plot replaces the previous one. **Surfaces** (G) draws a **Gravier**, **Allée**, **Terrasse** (15 cm high to start) or **Pelouse** polygon the same way; **Limites** (L) draws a **Haie**, **Clôture grillage**, **Clôture à lames**, **Mur** or **Portail** line, ended with Enter or a second click on its last point; a gate ends on its second post. Points snap to the corners of the plot, the house and the other elements, else to a 5 cm grid; Shift frees them. With **Sélection** (V), a click selects a limit, a surface or the plot; its panel sets the type, height and thickness, the overall width and depth (stretched from the top-left corner) in centimetres; drag one of its handles to move a point. The plot's panel also sets the terrain height and the house's **Façade** and **Toit** colours. Delete removes a surface or limit. The plot must hold the ground floor, and every surface and limit stays inside the plot: a refused edit says why and changes nothing.
- **Visite**: ZQSD, WASD or arrows to walk, mouse to look, Shift to speed up, E to open or close a nearby door. Escape releases the mouse.
- If mouse capture is refused, click in the scene and drag with the left button to look.
- Click a room in the list or the mini-map, then **Visiter cette pièce**, to go there.
- **Mesurer**: first click on the floor, preview of the segment and its distance while moving, second click to confirm. Automatic alignment near the plan axes; Shift forces a straight line, Alt keeps a free angle. A third click starts a new measurement; confirmed measurements stay displayed and « Effacer les mesures » removes them. This is neither edge snapping nor construction dimensioning.
- **Furniture actions**: edit, rotate, duplicate, place against a wall and remove are available in the selection bar. Clicking elsewhere in the scene or pressing Escape deselects. Ctrl Z undoes the last change even with no selection or with a button focused; text fields and edit dialogs keep their native behaviour.
- Interior doors are open at start. In 3D view, clicking a door also operates it.
- Projects can be exported and imported as JSON. Imported projects are kept in the browser's local storage, on this computer. Export the files to back them up or transfer them.
- **Variantes**: in Meubles, duplicate and name several arrangements, then switch between them with the same camera; each variant shows a plan preview of the current level. The JSON export keeps every variant and every level.
- **Repeating furniture**: Ctrl C then Ctrl V copies the selected piece; each copy is independent and undoable. On a table, **Chaises** distributes the requested number around the top, with adjustable dimensions and optional linking.
- **Precise placement**: select several pieces to align them or distribute their spacing; separately enable snapping to an adjustable grid or to walls while dragging.
- **Soleil**: after locating, the panel in the scene offers a time slider, Été/Hiver and approximate sunrise/sunset, without moving the camera. « Animer la journée » plays the day's sunlight in 12 seconds; any manual action stops it.
- **Image**: download a PNG of Plan or 3D without panels, with optional names/areas and dimensions; transparent background and project title block as options.

## Important files

The full module map is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). The only paths to know
before reading the code:

```text
public/projects/private-*.json      Local personal plans (git-ignored, never committed)
public/projects/studio-demo.json    Public demonstration
public/projects/maison-atelier.json Synthetic test template, no personal data
docs/PROJECT-FORMAT.md              Project format, to add another house
```

## Scope of this version

Multiple levels, walk, doors, plan, measurements and multiple projects. The workshop now adds dimensioned parametric furniture, moves it, checks its clearances and saves/exports the arrangement. Sofas may have a corner or chaise longue, televisions a mounting height, and furniture is checked against walls. Adding goes by dimensions; the old photo and merchant-link options were removed. See [docs/FURNITURE.md](docs/FURNITURE.md). Terrain and the exterior envelope are included; fitting out the attic stays out of scope.

**An imported project is not an exact survey of the existing building.** Dimensions come from the reference document, but the joins between rooms and walls remain to be confirmed project by project. Areas stated on the plan and areas computed from the model's outlines are shown separately.

No personal plan or photo is included in the sources nor on the site. The Cloudflare Pages build only bundles the demonstration; a personal project is imported and kept locally in the browser.

A phone can view the 3D view and the plan at full width, with a collapsible rooms panel. Walking stays intended for a computer with keyboard and mouse. Texts, focus and dialogs were reworked during the accessibility review.

## Planned extensions

Furniture is an independent collection, tied to the project and the level, with identifiers, dimensions in metres and transforms. Rendering, placement checks, history and saves are isolated in `src/furniture/`. A future full delivery test would need a simulation of the path and rotations; the theoretical standing-passage module stays in the code, but is no longer exposed as a placement warning.

Identifiers are stable and the format carries `schemaVersion: 1`, to allow later migrations. No automatic PDF analysis tool is included in the application.
