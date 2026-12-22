# Architecture — code map

This document exists so that nobody has to re-read all of `src/` for every task. Read
"In one minute", then the sections and files of the area concerned. Product rules and delivery constraints are in
[AGENTS.md](../AGENTS.md); the data format in [PROJECT-FORMAT.md](PROJECT-FORMAT.md).

## In one minute

Static Vite + TypeScript + Babylon.js 9 application. No backend, no account: all persistent
state lives in the browser's `localStorage`.

- `src/main.ts` — start-up only: template, bundled projects, viewer callbacks.
- `src/app/` — UI composition and **screen state**: selection, preferences, projects,
  furniture editing, share link. It owns the DOM.
- `src/scene/viewer.ts` — the Babylon scene: cameras, modes, cutaway, measurements,
  collisions. It owns rendering and decides when lighting changes (`scene/sceneLighting.ts`).
- `src/model/` — pure data: types, validation, geometry. Neither DOM nor Babylon.
- `src/furniture/` — furniture: model, placement, groups, history, render layer.
- `src/ui/` — pure HTML fragments and self-contained panels.

The two worlds talk in one direction at a time: `src/app/` calls viewer methods, and the viewer
reports back through callbacks (`onViewChange`, `onFrame`, `onRendered`, `onSelectRoom`, `onDestination`,
`onMeasure`, `onEditFurniture`, `onLevelChange`).

## Module map

| Area                    | File                                                                                                                          | Role                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Start-up                | `src/main.ts`                                                                                                                 | Template, bundled projects, viewer creation and callbacks, `?diagnostic`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Screen state            | `src/app/state.ts`, `dom.ts`                                                                                                  | Shared `app` state (one writer per field), `el`, `toast`, dialogs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Displayed project       | `src/app/projectView.ts`                                                                                                      | `loadProject`, level change, room list, card, labels and mini-map                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Project list            | `src/app/projectLibrary.ts`                                                                                                   | Bundled and imported projects, export, import, link installation, removal, other tabs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Furniture editing       | `src/app/furnitureController.ts`                                                                                              | Selection, preview and snap settings, panels, floating bar, furniture shortcuts; wires a `FurnitureSession` and toasts its refusals                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Furniture session       | `src/furniture/session.ts`, `app/layoutStore.ts`                                                                              | `FurnitureSession` (pure): items, Sections, Linked Sets and history of one Project, Variant and Level; each command (`commit`, `add`, `link`, `unlink`, `remove`, `duplicate`, `applyDraft`, `undo`, `redo`) saves through a `LayoutStore` port (`ok`, `stale` or `readOnly`) and either changes and notifies or refuses with a French message. `FurnitureSessions` keeps one per level; `variantLayoutStore` is the localStorage adapter                                                                                                                                                                                                                                                        |
| Share link sync         | `src/app/shareLinkSync.ts`                                                                                                    | Debounced hash writes, flush on leave, copy, opening a received link                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| View chrome             | `src/app/viewChrome.ts`, `app/popover.ts`, `ui/sidebarState.ts`, `ui/planStyleState.ts`                                       | `setMode`, `syncViewChrome`, `syncDisplayControls`, companion mode pills (`Ouverte`/`Fermée`, `Technique`/`Couleurs` persisted in `maison-atelier:plan-colors:v1`), floating frosted glass navbar, sidebar card and collapsed pill/rail (`maison-atelier:sidebar:v1`), streamlined right rail, unified display and navigation panel (including **Afficher les FPS** for the bottom-right viewport counter); `app/popover.ts` is the one open/close, keyboard and outside-dismiss system behind the navigation panel and both header menus                                                                                                                                                        |
| Wall paint              | `src/app/roomPaint.ts`, `model/paint.ts`, `scene/wallPaint.ts`                                                                | Room and face colours stored per project; paint per wall side and room, rebuilt by `viewer.repaintWalls`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Controls and prefs      | `src/app/controls.ts`, `preferences.ts`                                                                                       | Static control wiring; render scale, walk preferences, welcome card                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Compact header          | `src/app/compactHeader.ts`                                                                                                    | Phone and small-tablet header: « ⋯ » entries that click the hidden project buttons, « Qualité » moved into the settings panel; same media query as `chrome.css`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Full screen             | `src/app/immersive.ts`                                                                                                        | « Plein écran » of a small or touch screen: `immersive` on `<html>` hides the application's chrome (`chrome.css`), with the browser's full screen where a page may ask for it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Touch visit             | `src/app/touchWalk.ts`, `ui/walkStick.ts`                                                                                     | On-screen stick, prompts as buttons and touch wording of the visit; when a device gets them                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Engine                  | `src/scene/engine.ts`                                                                                                         | WebGL engine, message when graphics acceleration is missing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Scene                   | `src/scene/viewer.ts`, `modeTransitionCoordinator.ts`, `planViewController.ts`, `qualityController.ts`, `cameraTransition.ts` | `HouseViewer`: modes, cameras, calm desktop transitions across Vue 3D / Plan / Visite (`viewSettled` / `onViewSettled`, `prefers-reduced-motion` / XR instant), silent cold-view frame hold with deferred loader, Plan framing/zoom, adaptive quality/render scheduling, cutaway, shadows, measurements, doors                                                                                                                                                                                                                                                                                                                                                                                   |
| Scene lighting          | `src/scene/sceneLighting.ts`, `scene/architecturalMode.ts`                                                                    | Sky fill, sun and its shadow map per scene; plan/visit/solar settings, shadow suppression, fixture lights, pure standard vs architectural render profile (`activeRenderProfile`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Frame motion            | `src/scene/frameMotion.ts`                                                                                                    | Held movement keys, door and gate swings, walk step and parcel guard, cached walk aim                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| House geometry          | `src/scene/buildHouse.ts`                                                                                                     | Walls, floors, ceilings, joinery, doors, blueprint Plan floor paper toggle (`setPlanStyle`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Wall edges              | `src/scene/beveledBox.ts`                                                                                                     | Box with chamfered edges, for walls                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Exterior                | `src/scene/buildExterior.ts`                                                                                                  | Façades, roof, terrain, garden surfaces and boundaries                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Roof edges and trims    | `src/scene/roofEdges.ts`, `src/scene/exteriorDetails.ts`                                                                      | Eaves, verges, ridges, valleys; gutters, soffits, sills, surrounds, shutters, chimney caps; merges the still exterior                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Materials               | `src/scene/materials.ts`                                                                                                      | Shared materials, procedural tiling                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Relief and roughness    | `src/scene/surfaceTextures.ts`                                                                                                | Procedural normal, roughness, exterior and furniture maps, tiled per metre                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Tiles and faïence       | `src/scene/tileMaps.ts`                                                                                                       | Pure albedo, relief and roughness maps of a 4 × 4 tile grid at real size: recessed joints, default grout from the tile colour, satin or mineral glaze with a real-scale grain detail map                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Sky                     | `src/scene/sky.ts`                                                                                                            | Sky background layer and distant Visite horizon disc, off in Plan and transparent exports                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Frame of reference      | `src/scene/coordinates.ts`                                                                                                    | Conversion to the plan frame, plan framing, keyboard movement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Framing                 | `src/scene/framing.ts`                                                                                                        | `fitOverview`; `planFraming` / `fitPlan`: Plan centred in the area a `PlanReserve` leaves free; UI margins                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Navigation              | `src/scene/navigation.ts`                                                                                                     | Walk destination, section plane, wall facing the camera                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Stairs                  | `src/model/stairs.ts`                                                                                                         | Where a stair leads from a level, where the visit lands; the flights going down from a floor void                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Stair geometry          | `src/model/stairGeometry.ts`                                                                                                  | `stairLayout`: a straight or quarter-turn flight's treads, footprint and walking line, read by the treads (`buildHouse`), the stairwell, the visit's landing, the plan selection and validation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Walk camera             | `src/scene/walkCamera.ts`                                                                                                     | Eye height, visitor radius, speed, step; headroom stop under slopes and stair guard (`model/visitor.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Headset session         | `src/scene/headsetSession.ts`                                                                                                 | Support check, lazy import, one session at a time, readiness before the veil lifts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Headset visit           | `src/scene/xrWalk.ts`                                                                                                         | WebXR session of the walk: sticks, smooth turn, comfort vignette, teleport, doors; on demand                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Orbit controls          | `src/scene/orbitNavigation.ts`, `orbitPointerInput.ts`                                                                        | Keyboard pan in screen directions; one-finger pan and pinch zoom in Plan; `viewer.beginGesture()` freezes the orbit camera for a drag and returns an idempotent release (app modules never touch `viewer.orbit`); eye height, wall display and section height live in the viewer (`displaySettings`) and survive `load()` and stairs: the app sets them only on a user change                                                                                                                                                                                                                                                                                                                    |
| Wall cutaway            | `src/scene/wallCutaway.ts`                                                                                                    | `auto` / `full` / `low`, clipping planes per material clone sharing the original's textures                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Shadow map              | `src/scene/shadowRefresh.ts`, `sunShadowSkip.ts`                                                                              | Sun map redrawn only when a shadow changes; lookup skipped where a PBR surface faces away from the sun                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Held picture            | `src/scene/heldFrame.ts`                                                                                                      | `viewer.holdImage`: a copy of the canvas, under the overlays, across a scene rebuild until two complete images of the new scene or released with an optional CSS crossfade (`release(fadeMs, onFaded)`); no preparation overlay meanwhile                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Idle rendering          | `src/scene/renderScheduler.ts`                                                                                                | Frame drawn only when the scene changes, settling faster without temporal smoothing; mouse moves wake it only over the canvas (`wakesScene`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Shader warm-up          | `src/scene/shaderWarmup.ts`, `shaderLog.ts`                                                                                   | Links a view's shaders behind an overlay on first use; `mybob.shaders()` log of every link                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Dynamic resolution      | `src/scene/adaptiveResolution.ts`                                                                                             | « Qualité » per view: resolution steps to 67 % first, then occlusion, shadow filtering, bloom; sharper up to the screen cap at refresh rate                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| House drafting          | `src/app/wallDrawing.ts`, `model/wallDraft.ts`, `model/wallChain.ts`                                                          | « Murs »: draft, snapping and keys in the app layer, drawn as an SVG overlay projected with `viewer.project`; `addWallChain` commits the chain and derives rooms. The viewer only routes Plan pointer events (`planPointer`, `groundPoint`)                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Room partitions         | `model/roomPartition.ts`                                                                                                      | Partitions join host walls without splitting them; a junction may not cover an opening                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Room derivation         | `model/roomDerivation.ts`                                                                                                     | Rooms of a level derived from its wall axes (ends joined to the wall face they meet); surviving rooms keep identity and finishes; the outline follows the exterior walls' outer faces                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Opening editing         | `src/app/planSelection.ts`, `planHistory.ts`, `model/openingEdit.ts`                                                          | « Porte » / « Fenêtre » arm a catalogue type (`model/openingCatalogue.ts`: Porte, Porte double, Porte-fenêtre, Porte de garage, Passage; Fenêtre, Baie vitrée), preview it under the pointer and place it by click through `placeOpening`; the panel retypes it in place (`retypeOpening`); openings measured from either jamb; each plan edit undone and redone as one step                                                                                                                                                                                                                                                                                                                     |
| Stair editing           | `model/stairEdit.ts`, `app/planSelection.ts`, `app/planDrag.ts`                                                               | « Escalier »: `placeStair` from the clicked foot, `updateStair` (width, steps, turns, moves, quarter-turn shape; `fits` refuses an interior wall crossing a tread, and a refused rotation slides the flight to the nearest valid place within 1 m), `deleteStair`; `applyPlanEdit` keeps the stairwell of the level above in step (`withStairVoids`)                                                                                                                                                                                                                                                                                                                                             |
| Roof generation         | `model/roofGenerate.ts`, `app/roofEditing.ts`, `ui/roofInspector.ts`                                                          | « Toit »: `generateRoofs` splits the top outline into rectangles, one roof per wing, wings reaching into the bigger roof up to its ridge; `buildRoof` rebuilds, re-homes roof windows and dormers, derives the attic slopes, one per wing face piece; `inferRoofSettings` reads settings back; roof windows placed, dragged, edited (`placeRoofWindow`, `updateRoofWindow`)                                                                                                                                                                                                                                                                                                                      |
| Flues                   | `model/flue.ts`, `app/flueEditing.ts`, `scene/buildHouse.ts`, `scene/buildExterior.ts`                                        | « Conduit » places and edits a project flue. The model derives its floor and ceiling openings and its stack height.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Dormers                 | `model/roofDormer.ts`                                                                                                         | « Lucarne »: `placeDormer` cuts the back wall out of the eave wall (`splitWall`), raises it with a window and opens the ceiling slope; `updateDormer` places it again; `removeDormer` closes the gap and joins the wall back (`joinWall`)                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Level editing           | `model/levelEdit.ts`, `app/planSelection.ts`, `ui/planInspector.ts`                                                           | « Niveau » panel: name and heights (`updateLevel`), house finishes (`updateFinishes`), « Ajouter un étage » (`addLevelOnTop`), delete (`deleteLevel`); flights follow the level above; `applyPlanEdit` keeps room and wall ids unique across levels (`withUnique*Ids`)                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Plan edit bar           | `app/planEditBar.ts`, `ui/planToolOptions.ts`, `ui/planHint.ts`, `ui/editBarFit.ts`                                           | « Modifier le plan »: one tool at a time (`setPlanTool`; V/M/P/F/E/C/R), plan undo/redo, the hint and its notices (`planNotice`), the Plan cursor, `planPointer`; the tool's choices in the row under the bar (`showToolOptions`); `syncPlanReserve` frames the plan clear of the edit stack when a bar opens; `fitEditBars` turns both bars to icons when labels do not fit                                                                                                                                                                                                                                                                                                                     |
| Plan tools registry     | `src/app/planTools.ts`, `planToolSet.ts`                                                                                      | `PlanToolDriver` (name, pointer, sync, render, isActive, drawing) per tool, declared once in `registerPlanTools`; `planTools` is the single dispatch for `viewer.planPointer`, `onRendered` and `syncPlanEditBar`. A new tool is one driver entry                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Exterior editing        | `app/siteEditing.ts`, `app/editSession.ts`, `model/siteEdit.ts`, `ui/siteInspector.ts`                                        | « Modifier l’extérieur »: Terrain (`setPlot` creates `site`), Surfaces (`addSurface`), Limites (`addBoundary`) on an SVG overlay, Plan hiding the terrain; Sélection picks (`pickSite`), drags a point (`moveSitePoint`), edits in the panel (`updatePlot` with the house colours, `updateSurface`, `updateBoundary`); plan hint and history                                                                                                                                                                                                                                                                                                                                                     |
| Plan drag               | `src/app/planDrag.ts`, `model/planEdit.ts`                                                                                    | Corner and wall drags on the Plan: SVG preview at pointer rate, furniture crossed in every arrangement, one `applyPlanEdit` on release; `holdDragPreview` keeps the preview until the rebuilt plan is on screen                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Plan selection          | `src/app/planSelection.ts`, `ui/planInspector.ts`, `model/planEdit.ts`                                                        | Click a wall, room or opening with Sélection; corner handles, dimension chain of the selected wall or opening; non-modal inspector, one undoable edit per changed field; tool keys, Delete, Esc, plan Ctrl+Z / Ctrl+Y ahead of furniture keys                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Plan commit and history | `src/model/planCommit.ts`, `planHistory.ts`, `app/planHistory.ts`                                                             | `commitPlanEdit` (pure): unique ids, stair voids, room viewpoints, and `anchorDormers` for every wall that moved or changed thickness. `PlanHistory` is an immutable value, kept per Project id by `applyPlanEdit` (persistence and reload only)                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Openings in plan        | `src/scene/planOpenings.ts`                                                                                                   | Blueprint Plan style (`openingSymbol`, dark poche wall caps, white window breaks, dashed door swing arcs, glazing lines, bay sliding arrow, dashed garage door, `facingInside` in `model/geometry.ts`); dashed 1.80 m line under sloping ceilings (`dashPolyline`); each flight's walking line and up arrow (`stairMarker`), its « Monte » projected by `ui/viewportProjection`                                                                                                                                                                                                                                                                                                                  |
| Walk & orbit ambience   | `src/scene/interiorAmbience.ts`                                                                                               | Local IBL, TAA (pre-draw jitter hook for orbit PrePass), occlusion, orbit FXAA; walk FXAA; no bloom                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| View effect lifecycle   | `src/scene/viewEffects.ts`                                                                                                    | Scene-owned environment and pipelines, camera replacement, effect tiers and disposal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Diagnostics             | `src/scene/diagnostics.ts`                                                                                                    | `mybob.diag()`: engine, GPU and class, refresh, frame rate, resolution, scene                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Device profile          | `src/scene/deviceProfile.ts`                                                                                                  | GPU class from the renderer string; display refresh rate from idle render-loop ticks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Headset report          | `src/scene/headsetReport.ts`                                                                                                  | Headset frame-time median/p95, missed refreshes, rates, scale, foveation; shown on exit in a `?diagnostic` session                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Frame profiler          | `src/scene/frameProfiler.ts`                                                                                                  | `mybob.profile(s)`: GPU/CPU time and draw calls per image of the current view, loaded on demand                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Performance report      | `src/ui/performanceReport.ts`                                                                                                 | `?diagnostic` link: measures every view and shows a report to copy, no console needed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Pass breakdown          | `src/scene/passBreakdown.ts`                                                                                                  | `?diagnostic=passes`: GPU cost of each Visite and Vue 3D pass, measured by switching it off                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Per-frame DOM writes    | `src/ui/domWrites.ts`                                                                                                         | Write-if-changed helpers for overlays and toolbars updated after every drawn image                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Screen-width lines      | `src/scene/screenLines.ts`, `dimensions.ts`                                                                                   | CSS-width dimension/measurement polylines, 45° exterior dimension ticks, resize and material ownership                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Measurement             | `src/scene/measurement.ts`, `measureTool.ts`                                                                                  | Snapping to the plan axes; `MeasureTool`: live, pinned and cleared measurements                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Sun                     | `src/scene/solar.ts`                                                                                                          | NOAA equations, IANA time zones                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Solar settings          | `src/model/solarSettings.ts`                                                                                                  | Validation of explicit settings: no geolocation, no default place                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Data                    | `src/model/schema.ts`                                                                                                         | Valibot schemas of the project format (`schemaVersion: 1`); `types.ts` infers the types from them                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Validation              | `src/model/validate.ts`                                                                                                       | Import checks, readable errors                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Room viewpoints         | `src/model/roomViewpoint.ts`                                                                                                  | None for a room entirely under 1.80 m, else an upright one; applied by room derivation and `applyPlanEdit` (`withRoomViewpoints`); roof building picks among the same candidates, also clear of walls and door swings                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Pure geometry           | `src/model/geometry.ts`                                                                                                       | Areas, containment, wall segments, floor elevation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Sloping ceilings        | `src/model/ceiling.ts`                                                                                                        | Ceiling height under roof slopes (limited by `gaps` and `extent`), wall top profiles, ceiling triangles; `headroom`: a room's habitable area (ceiling ≥ 1.80 m) and its 1.80 m line; `isWalkableRoom`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Share link — pack       | `src/model/linkPacker.ts`                                                                                                     | Semantic binary pack of the `#p3:` hash (furniture params through each category's `model.ts` codec) (varints, quantisation)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Share link — URL        | `src/model/shareLink.ts`                                                                                                      | Hash encoding/decoding, canonical state comparison                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Project storage         | `src/projectStorage.ts`                                                                                                       | Reading imported projects, quarantine, 50-project limit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Furniture — model       | `src/furniture/model.ts`                                                                                                      | Types (items, sections), identifiers, storage key, unified `{ items, sections }` history                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Furniture materials     | `src/furniture/surfaceField.ts`, `formPreview.ts`                                                                             | « Matière » select of the popup and add form; values in `model.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Furniture — rendering   | `src/furniture/layer.ts`, `planSymbols.ts`                                                                                    | Meshes, selection, dragging, layers, plan clipping, 2D architectural Plan silhouettes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Furniture — categories  | `src/furniture/categories/`                                                                                                   | One folder per family (`tables`, `seating`, `sofa`, `storage`, `runs` for dressing chains, `kitchen`, `shower`, `tv`, `bathroom`, `stoves`, `equipment`, `custom`), each split into pure `model.ts` (presets, validation, creation defaults, footprint, solid volumes, actions), DOM `form.ts` (dialog fields, reading, exact values) and Babylon `geometry.ts`; the shower adds `column.ts`, the column layout its model and geometry share. `models.ts`, `forms.ts` and `geometry.ts` are the `Record<FurnitureKind, …>` registries; see [ADR 0004](adr/0004-furniture-categories-as-layered-folders.md)                                                                                       |
| Furniture — shapes      | `src/furniture/categories/shapes.ts`                                                                                          | Pure vertex data of the curved solids every category draws with: lofts, tubes, turned parts, cushions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Furniture contact       | `src/furniture/contactShadow.ts`                                                                                              | Procedural rounded-rect alpha tile, deeper without ambient occlusion, skipped above 5 cm elevation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Furniture — view policy | `src/furniture/viewState.ts`                                                                                                  | Real camera mode and independent permission for scene interaction                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Furniture — placement   | `src/furniture/placement.ts`                                                                                                  | Building constraints, free-spot search                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Furniture — groups      | `src/furniture/groups.ts`                                                                                                     | Linking, transforms, constrained dragging                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Furniture — editing     | `src/furniture/editorDraft.ts`                                                                                                | Transactional draft of the popup (items and sections)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Furniture — panel       | `src/furniture/panel.ts`                                                                                                      | List (flat or collapsible sections), add, edit popup                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Furniture — variants    | `src/furniture/variants.ts`                                                                                                   | Variant book per project; `VariantSession` loads and writes items and sections per project and level                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Furniture — v1 upgrade  | `src/furniture/upgradeV1.ts`                                                                                                  | Flat v1 category fields to `params` on read; delete with its calls in `validateVariantBook` and `validateFurnitureList` when no v1 data is left                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Furniture — arrangement | `src/furniture/arrangement.ts`                                                                                                | Align, distribute, magnet (wall contact, neighbour alignment)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Furniture — circulation | `src/furniture/circulation.ts`                                                                                                | Remaining passage strips around bed, sofa and table                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Furniture — room move   | `src/furniture/roomMove.ts`                                                                                                   | Move a piece or linked set into another room (menu or drop), flip it against a partition's other face, with reasons                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Furniture — helpers     | `src/furniture/clipboard.ts`, `resize.ts`, `television.ts`, `categories/tables/chairs.ts`                                     | Session clipboard, local resize, 16:9 screen, chairs around a table                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Interface               | `src/ui/appTemplate.ts`                                                                                                       | Static application template                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Mode texts              | `src/ui/modeChrome.ts`                                                                                                        | Titles, keyboard and touch help per mode                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Viewport projection     | `src/ui/viewportProjection.ts`, `scaleBar.ts`                                                                                 | Frame-to-DOM projection: room labels, obstacle layout, dimensions, dynamic metric scale bar in Plan, measurement position and walk HUD                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Stair shortcuts         | `src/ui/stairNavigation.ts`                                                                                                   | Camera-projected stair buttons in Vue 3D; under the view tabs, the floor control (chevron up, level name, chevron down; a missing direction disabled; none on a single-level house) in every view; both through the level loader                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Frame-rate counter      | `src/ui/frameRate.ts`                                                                                                         | fps display, written at most four times per second                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Panels                  | `src/ui/roomPanels.ts`, `minimap.ts`                                                                                          | Room list, room card, mini-map; areas: a room's shown figure (`roomArea`), its card lines (`surfaceRows`, shared with the Plan panel) and the level and house totals (`areaTotals`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Variants panel          | `src/ui/variantsPanel.ts`, `variantThumbnail.ts`                                                                              | Variant list, plan preview per variant                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Focus keeper            | `src/ui/focusKeeper.ts`                                                                                                       | Keeps keyboard focus on the same control when a panel rebuilds its HTML                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Arrangement panel       | `src/ui/arrangementPanel.ts`                                                                                                  | Align/distribute actions, bulk section assignment, grid snapping                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Sun panel               | `src/ui/solarPanel.ts`, `solarTimeline.ts`, `solarDay.ts`                                                                     | Location (Open-Meteo only on an explicit search), timeline, day bounds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Measure bar             | `src/ui/measureBar.ts`                                                                                                        | Measure instructions and floating label; no geometry                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Plan labels             | `src/ui/labelLayout.ts`                                                                                                       | Non-overlapping label placement, confined to the room                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Plans and precision     | `src/ui/sourcePanel.ts`                                                                                                       | « Plans et précision » dialog: gap to the stated areas                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Link divergence         | `src/ui/confirmLinkDivergence.ts`                                                                                             | Three outcomes when a link and the local state differ                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Import and limit        | `src/ui/confirmImport.ts`, `chooseProjectToReplace.ts`, `ui/modalDialog.ts`                                                   | Confirm a replacing import; pick a project to replace at the limit; both built on the one-shot `modalDialog` scaffold                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Help and welcome        | `src/ui/firstSteps.ts`, `onboarding.ts`, `browserAdvice.ts`                                                                   | "Premiers pas" card, short and full help; Firefox told once, before loading, to prefer Chrome or Edge                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Image export            | `src/ui/imageExport.ts`                                                                                                       | PNG of the camera, title block, options                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| UI helpers              | `src/ui/format.ts`, `icons.ts`, `rangeSync.ts`                                                                                | HTML escaping, number/area formatting, inline icons, range slider progress sync                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Test bench (dev)        | `src/ui/fxLab.ts`                                                                                                             | Unsettled rendering questions — never in a build                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Build constants         | `src/build-env.d.ts`                                                                                                          | Vite-injected public/private build flags                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Styles                  | `src/style.css` + `src/style/*.css`                                                                                           | Tailwind CSS v4 + Basecoat UI components. Styling lives in the templates as Tailwind utilities and Basecoat classes (`btn`, `field`, `select`… + `data-variant`/`data-size`); `vega-subset.css` themes only the imported Basecoat components, `basecoat-theme.css` holds tokens and shared overrides. `@layer app` keeps only what utilities cannot express: global element rules, JS-toggled state classes (`walking`, `plan-editing`, `compact`), JS-generated children (`floor-level-button`…), geometry-dependent overlays (scene labels, plan handles, minimap) and the panel CSS next to `furniture/panel.ts` and `ui/solarPanel.ts`. Test hooks are `data-testid`, never utility classes. |

## The path of a piece of data

```text
public/projects/*.json
  → validateProject()            src/model/validate.ts
  → HouseViewer.load()           src/scene/viewer.ts
      → buildHouse()             walls, floors, doors
      → buildExterior()          façades, roof, terrain
      → buildWallCutaway()       clipping planes
      → buildPlanOpenings()      openings in plan
  → FurnitureLayer               src/furniture/layer.ts
  → localStorage                 keys below
```

Storage keys, all prefixed `maison-atelier:` — `projects:v1` (imported projects),
`variants:v2:<project>` (reads `v1` once as a fallback), `navigation:v1`, `onboarding`, `browser-advice:v1`, `solar:<project>`,
`paint:<project>`, `last-project`. Changing a key breaks local data: only do it with a migration.

`src/projectStorage.ts` owns the reading of `projects:v1`:

- An entry this build cannot read back (stricter validator, truncated JSON) is moved to
  `projects:v1:quarantine`, which no write touches; a banner offers to export it.
- At most 50 imported projects (`MAX_IMPORTED`). At the limit, an import or a kept
  link opens `ui/chooseProjectToReplace.ts`; the chosen project is deleted only after the new
  one is installed.
- Two tabs on the same storage: when another tab writes (`storage` event), this tab shows a
  banner and stops saving until it is reloaded, popup drafts included.

## The three modes and their state — the most fragile point

`HouseViewer` owns the accepted `overview`, `plan` or `walk` mode and exterior status.
`viewer.mode` and `viewer.exteriorView` are read-only; the UI reads them directly.

- Every transition uses `viewer.setMode`, including load, room entry and destinations.
  `setExteriorView` requests an overview transition through the same path. Exterior remains
  an overview state; a headset session remains a walk state.
- Before changing state or cameras, `setMode` resolves a valid walk destination.
  Refusal returns `false`, preserving the accepted mode, exterior, camera and active tools.
- The displayed level is the only one with lights, furniture, picking and collisions. The
  other levels (`otherLevels`) have no fixtures or lights (`buildHouse(..., false)`, which
  leaves the displayed level's `FixtureLights` in place) and are never picked nor collided:
  Vue 3D shows the levels under the displayed one, the maison fermée state shows them all (seen through
  the windows), Plan hides them and Visite draws the floors directly above and below the visitor, so a climb never meets an empty storey and a stair taken to a floor already drawn skips the preparation overlay (`shows`, `updateOtherLevels`). Each is built the first
  time a view shows it, at the start of that view's next image (`buildPendingLevels`, behind
  the preparation overlay when the view is cold), so a house opened in Plan or Visite builds
  only its displayed level.
- Changing level keeps the view (`loadLevel` in `app/projectView.ts`): maison fermée, Plan, or a
  visit restarted from the new level's start; changing project starts in Vue 3D.
- Taking a stair in the visit changes level **inside the same scene** (`viewer.takeStair`), so
  that a headset session, which belongs to the scene, survives it: `releaseLevels` disposes
  every level house and the level overlays (plan openings, cutaway, dimensions), keeping the
  shared materials, sun, exterior, sky and cameras; `buildLevels` rebuilds them around the
  arrival level, then `onLevelChange` lets `handleStairLevelChange` re-mount the furniture and the level
  chrome before the landing (`stairPassage`, checked by `findVisitDestination`) is chosen. A
  flight walked on screen (`takeStair(…, walked)`) keeps the visitor's place, heading and held
  keys instead of landing. Otherwise, on screen the walk is prepared again behind the overlay, the mouse staying captured (`setMode`
  releases it only on leaving the visit); in a headset the loading veil comes back
  (`ImmersiveWalk.arrive`).
- Treads carry `{ kind: 'stair', id, direction }`. A flight belongs to its lower level; the
  level it lands on also builds it, hanging in its floor void (`HouseScene.stairsDown`, shown
  in the visit only, collided there), so the visitor sees it and walks down it. E or a click on a
  tread within 2.4 m takes it on screen; a click only if the mouse was already captured when
  pressed (`pressCaptured`), so the click that captures it never changes floor. Walking does
  too, through `stairTrigger` (`model/stairs.ts`): on screen the treads collide and are climbed
  smoothly, and the feet reaching the top tread (`viewer.walkedOntoStair`) takes the flight up, once the image is drawn (the rebuild never runs inside a frame);
  upstairs, `stairStep` stops the visitor at the stairwell's edge except onto a flight going
  down, walked down until half way (`stairTrigger`), where the level below takes over in place;
  `outsideVisit` counts its treads as ground. `stairStep` also keeps a visitor raised more than
  25 cm on a flight, or lowered more than 25 cm on one going down, inside its footprint. In a headset the body stays on the floor, so the trigger is the first tread
  stepped on, or the same strip upstairs (`ImmersiveWalk.stepOntoStair`, edge-triggered so an
  arrival never retakes the stair), both behind the loading veil; the teleport aimed at a tread
  takes it too, its marker labelled « Étage supérieur » or « Étage inférieur » (`XrFloorLabel`).
- After applying the camera, roof, section, cutaway and ambience, the viewer calls
  `onViewChange`. `app/viewChrome.syncViewChrome` derives buttons, titles, help and furniture policy
  from the accepted state. It never requests another transition. Ambience failures still
  allow the rest of the transition and notification to complete.
- `app/viewChrome.setMode` adds UI-request conveniences after acceptance: focus the selected room
  and return keyboard focus to the canvas. Viewer-originated transitions do not refocus it.
- Headset exit restores the camera of the currently accepted mode, even when an asynchronous
  session end follows a transition out of the walk.

Do not switch the active camera outside the viewer's transition/headset lifecycle.

Furniture interaction permission is derived from accepted view, active tools and read-only
status. `FurnitureLayer.setView` keeps the actual camera mode for clipping and label scaling;
disabling selection, dragging and overlays never substitutes a different camera mode.

`HouseViewer.load` releases the previous scene through `releaseScene`, then builds its
replacement and attaches scene-scoped input observers. Viewer disposal uses the same teardown;
Babylon clears those observers with their scene. `ViewEffects` owns effect creation and
disposal together, releases walk pipelines when their camera changes, and also cleans up on
scene disposal. Bootstrap composes the viewer and `ViewportProjection`; per-frame UI inputs
are explicit, while project loading and share-link adoption keep their existing boundaries.
`onFrame` fires before Babylon updates the camera (HUD state); `ViewportProjection` runs from
`onRendered`, after the image is drawn, because `viewer.project` only reads the camera's
current matrices: projected before the render, a label trails its room by one frame while the
camera moves. Neither fires during a headset session: nothing in the page is seen from it.

## Walk and rendering

- Orbit temporal refinement is initialized only after a rendered scene frame establishes
  texture-fetch support. Its 16-sample TAA retains 4x MSAA on its first target for motion
  (used in Extérieur when PrePass is off; Vue 3D's PrePass keeps `textureSamples = 1` to
  avoid 4x MRT bandwidth) and uses Babylon's default bypass while the camera moves. Because
  `PrePassRenderer` defers `postProcessManager._prepareFrame()` until after mesh draw,
  `createOrbitTaa` applies projection jitter before the draw phase (deduplicated per render id)
  and restores the clean projection matrix after the camera finishes and on move/exit/disposal;
  `ViewEffects.updateOrbit` also calls `camera.resetViewHistory()` when switching between
  Vue 3D and the maison fermée state so stale TAA history never ghosts across the jump. Full-resolution
  `FxaaPostProcess` (`createOrbitFxaa`) runs at the tail of the orbit chain (`orbitTaa` ->
  `orbitOcclusion` -> `orbitFxaa`) so PrePass 1x silhouette edges and half-resolution SSAO2
  seams are smoothed both at rest and in motion. Software renderers (`hardwareRenderer ===
false`) gate off `orbitTaa`, `orbitOcclusion` and `orbitFxaa`, relying on canvas AA with
  zero post-process cost. Vue 3D and Extérieur carry no bloom since 2026-11-13 (owner's trial:
  almost nothing crossed its threshold, and its 4x target cost a full-screen
  pass); the `orbitBloom` factory returns nothing, and the chain code still orders one last if
  it comes back. Plan round trips detach and reattach the orbit passes without rebuilding them,
  and reset the projection matrix to discard jitter. Orbit TAA stays outside walk effect tiers
  and does not request frames after initial setup: the existing 32-frame settle budget owns
  idle work. Screen overlays — room labels, dimension tags, the measure tag, export captions —
  project through the camera's unjittered matrix, restored from a forced recompute so the
  geometry pass keeps its sample; read through the jittered scene transform they tremble on
  every settle frame.
- Image export takes a fresh 16-sample average with frozen camera input when orbit TAA is
  active, so changed dimension/measurement visibility does not inherit old history.
  It restores blend/motion policy even on failure, resets camera history and requests
  settling after restoring overlays. Without orbit TAA, export retains its single render.
  This synchronous export cost and visual fidelity remain unverified on a real renderer.
- Overall dimensions share one GreasedLine mesh; each live/pinned measurement keeps its
  existing toggle/disposal group. Their unlit StandardMaterial retains scene clip planes.
  Width follows rendered pixels per CSS pixel on resize, including adaptive scaling;
  the requested raster width is 1.5 CSS pixels. Babylon 9.35's camera-facing shader needs
  twice that value in its material width because of its half-width NDC offset.
  Plan openings, furniture overlays and the plot boundary still use LinesMesh: migration
  stops at this first stage pending clipping and real raster review. DPR coverage and
  repeated-export stability have CI-only numeric probes, without visual attachments.
- The stable Babylon vendor chunk excludes WebXR modules: those live in `babylon-xr`,
  reached through the lazy `xrWalk` entry. A public-build guard rejects WebXR in the
  static import graph of an entry. Walk effects still load with the main engine. Mesh
  builders are imported one by one (`Meshes/Builders/<name>Builder`): `MeshBuilder`
  re-exports all of them and cost about 80 kB of minified engine chunk
  (`tests/bundle-imports.test.ts`).

- Walking speed is 2.8 m/s by default, adjustable from 1 to 5 m/s; Shift multiplies it by 1.7.
  Look sensitivity ranges from 50 to 200 %. Both settings are local
  (`maison-atelier:navigation:v1`) and apply to every project.
- Touch visit: `app/touchWalk.ts` sets it from the start on a touch-only device, else from the
  last pointer pressed in the visit, and tells the viewer (`setTouchWalk`). The stick
  (`ui/walkStick.ts`) feeds `HeldKeys.stick`, so it shares the keyboard's collisions, thresholds
  and stairs; it needs no canvas focus and `clear()` leaves it to its thumb. Babylon's own touch
  input, which walks with one finger, is removed: its mouse input takes the finger for the look,
  three times faster than a mouse. A tap picks under the finger (`useTouched`) within `WALK_REACH`;
  a finger never asks for the pointer lock. `walkFov` widens the 68° vertical field up to 90° on
  a portrait touch screen, to keep about 50° across.
- The visit reads as a daylit room: a pale floor bounces most of the light back, so a white
  ceiling stays white (`FLOOR_BOUNCE`, `INTERIOR_GROUND_COLOR`), and its own sun
  (`walkSunIntensity`) draws frank patches through the bays. The plaster's relief is held at 35 %:
  painted plasterboard, not roughcast.
- ACES tone mapping, reduced sky and sun intensities. The Light button only controls the
  interior light fittings, never the sun.
- The walk has its own ambience: a locally generated cube environment (no remote file) for an
  ambient reflection, visible mostly on glass and steel; relief comes from ambient occlusion
  and the level's light fittings, boosted because the ceiling hides the sun. This environment
  is in **half floats**, hence linear and beyond white: the bay window and the light fitting
  are worth several times a wall in it, which gives reflections a hot spot instead of a grey
  smudge. It is generated at 128 px — a reflection resolves no more than that, and the six
  faces cost about thirty milliseconds when entering the walk. The geometry buffer is
  attached during the walk and released on exit. Mode environment selection is described
  below in Fixture ranges and exterior environment.
- Walls are boxes with chamfered edges (`beveledBox.ts`, 4 mm): a sharp edge is the number-one
  marker of a computer-generated image, a chamfer catches the light. The wall/ceiling and
  wall/floor junctions carry one.
- **Vertical** corners between two walls carry none, and that is measured, not assumed. Such
  a corner is concave: its two inner faces intersect, there is no edge to chamfer. Mitring it
  would change nothing in the image — the mitre only moves the overlap hidden inside the wall,
  the visible face stays the same. A 45° chamfer overlay was tried and dropped: at 4 mm it is
  invisible and at 12 mm it erases the hollow drawn by the occlusion, where the two walls
  differ by 6 levels out of 255.
- The test bench (`src/ui/fxLab.ts`) only exists in development: `main.ts` imports it behind
  `import.meta.env.DEV` and dynamically, so Vite removes it entirely from a build. It carries
  the unsettled rendering questions, to judge them on the real house rather than blindly. Dust
  particles were tried there then removed: a real speck is a few tens of microns, below a
  pixel at any distance, and a sprite big enough to be seen reads as snow. No setting fits in
  between.
- Surfaces are no longer flat colours: plaster, parquet, concrete and steel carry a normal map
  and a roughness map, generated from fractal noise and tiled per metre. Box UVs are rewritten
  in metres by `worldScaleUvs`, otherwise a 4 m wall and a 50 cm skirting board would stretch
  the same grain differently. Rooms without their own `floorFinish` get `houseFloor`, planks like
  any other finish, tinted by `finishes.floorTint`. Pixel data is computed once per session and cached:
  switching project rebuilds the scene, not the noise. The generators (`surfaceMaps.ts`
  and, for the ground, roof and render, `exteriorMaps.ts`, free of Babylon) run in three workers started at page load (`surfaceMapsInWorker.ts`), inlined as
  `blob:` workers so no request can stall them; the start-up awaits them once the library is
  read (`attente des textures` in the `démarrage` line, given up after 2 s) and adopts their
  buffers as that cache. Without an answer, the maps are generated on first use. The floor and
  tile finishes of each loaded project (`projectFinishes`, `app.prepareFinishes`, ~0.8 s for a
  plank floor) go to up to
  three more workers while the scene is built and its shaders link: their textures are allocated
  empty, held as pending scene data so the view stays behind its overlay, and filled in place.
  Planks keep their relief at half the albedo's resolution (`PLANKS_RELIEF_SIZE`), a quarter of
  the memory. The cache keeps the finishes of the current and previous scene, so a plan edit does not
  generate its floors again. The sidebar
  takes its real state before that wait (`setSidebar` at the top of `start`). On furniture, each map is uploaded once
  per `FurnitureLayer` and shared by every material that uses it, whatever its colour; the
  textures are freed with the layer, not with the materials. Since the maps repeat every metre,
  each piece projects its UVs from its own origin (`surfaceMapOrigin`, a hash of its id, plus
  each part's position), so identical neighbours never show the same grain. The wood albedo is
  2048 px (0.5 mm) for its fine pores; its faint relief stays at 1024 px.
- The walk post-processing chain is ordered and the order matters: Babylon appends each
  pipeline at the end of the camera's chain, so `ViewEffects.updateWalk` builds the TAA first,
  the occlusion next, the FXAA last. It reads `TAA, TAAPass, SSAO…, ssaoCombine, fxaa`. The
  visit has no bloom (owner, 2026-12-22). Babylon multiplies the displayed luminance by the
  exposure before comparing it with the threshold, so at 0.9 a surface displayed at 0.78 already
  passed and white doors burned (#641); above white, only a burnt-out sky could glow. The
  pipelines never touch their image-processing switches: those write the scene's shared
  configuration, so turning them off would remove tone mapping from
  every material. With `hdr = false` the pipeline does not chain its own
  image-processing pass, so tone mapping still runs once, in the material shaders.
- Vue 3D has its own occlusion (#205), the walk's pipeline at the overview's scale
  (`ORBIT_OCCLUSION`: 0.5 m radius, 100 m depth range), built by `ViewEffects.updateOrbit` on
  the orbit camera between the orbit TAA and the tail passes (`orbitFxaa` and `orbitBloom`):
  it waits for the TAA's one attempt, detaches any tail passes, and reattaches them last.
  Plan has none, and the maison fermée state keeps it: the closed house stays one 3D view
  with one set of tools. It is released on leaving Vue 3D. The prepass it reads is
  shared with the walk, so whichever is released last switches the prepass off
  (`prePassInUse`). Software renderers never build it (`hardwareRenderer` in `viewer.ts`),
  which keeps CI's software renderer e2e as before; the last effect tier fades it out like the
  walk's, for good.
- Walk occlusion is **unconditional**: the probe that removed it below 24 frames per second has
  been deleted — judged on the test bench, losing the corner hollows cost more than a few
  frames per second on a weak machine. The only remaining refusal: a backend without multiple
  render targets, which `createInteriorOcclusion` detects and remembers so as not to reject on
  every walk entry. A slow GPU therefore keeps the occlusion and renders fewer frames.
- The frame rate appears on hover or focus of « Qualité » and turns amber below 24 fps.
  In the scene footer, « Sans accélération graphique »
  appears when the renderer is a CPU rasteriser (`isSoftwareRenderer`: SwiftShader, WARP,
  llvmpipe — graphics acceleration off in the browser); a click explains how to switch it
  on. It is the one cause of a slow scene a visitor fixes alone, without losing quality. To diagnose a slow machine remotely,
  `mybob.diag()` prints engine, GPU, frame rate, actually rendered resolution, walk ambience
  state, scene size and machine characteristics; the command is recalled at start-up.
  Its `démarrage` line splits the start-up, from navigation to the first interactive view:
  projects fetched and validated, local library, engine, then `viewer.load` (materials and
  their generated textures, levels, exterior, and the rest of the scene), the furniture pieces
  (`furnitureBuildMs`) and the interface set up around it, the first view's preparation, and
  what no phase covers (`viewer.loadTimings`, `main.ts`).
  `mybob.diag()` returns nothing — the console would echo the return value and the report
  would appear twice — and `mybob.report()` gives the same text without printing it, for
  `copy(mybob.report())`. `mybob.profile(seconds)` measures instead of describing: it draws every image of the
  current view for that long (a still view included, without feeding the dynamic resolution)
  and prints the median and 95th percentile of the GPU time — only where the browser exposes
  the timer query, Chrome on most desktops — the CPU time of the render, the mesh selection
  and the draw calls. After timing, `scene/resourceInventory.ts` snapshots the last frame once.
  Main-view indexed triangle estimates use active meshes, submesh frustum tests and instance counts.
  Thin instances share a bounding box. Other primitives and unindexed parts are excluded.
  The engine texture cache is counted by internal texture identity, including cube faces and
  mip levels. Render targets are separate. Compressed, array, volume and unsupported formats
  are counted as unknown. These estimates omit driver overhead, multisample buffers and
  allocations outside the cache. Only numbers leave the snapshot.
  The development bench's « Mesurer chaque vue » runs it on Plan, Vue 3D
  still and turning, the maison fermée state of Vue 3D and Visite in turn: a rendering change is judged on those
  numbers, from the same path, before and after. For a relative who never opens a console,
  the site's link with `?diagnostic` runs that same path (`benchmarkViews`) behind a dialog,
  then shows the `diag` and `profile` text with a copy button; the parameter is removed from
  the address so a reload does not measure again. The text holds the machine and the timings,
  never the house. `diag` names the GPU class (`gpuClass`: software, integrated, discrete,
  standalone headset) and the screen refresh rate, read from render-loop intervals that follow
  an undrawn tick (a slow GPU would otherwise read as a slow screen; unknown until the view
  has been still); `profile` opens with the same facts and the canvas size and DPR. In a
  `?diagnostic` session, leaving the headset also shows a copyable headset report
  (`headsetReport.ts`): frame-time median and p95 from the frames drawn after the loading
  veil, the share that missed a refresh, the rate asked for and kept, scale, PC or
  standalone, and foveation. The Quest Browser has no console, hence the dialog.
  `?diagnostic=passes` (`passBreakdown.ts`) splits Visite and Vue 3D instead: each view is
  measured whole, then without one pass at a time (occlusion, its blur alone, sun shadows,
  TAA, tone/FXAA), the quality frozen (`freezeQuality`) so only the pass changes. WebGL
  has no per-pass timer, so a pass's cost is the GPU time saved without it, against the whole
  view measured just before and after it (a first run after the view switch is discarded:
  the GPU time drifts there, #319); a pass is detached
  into its empty camera slot and attached back there, so the chain keeps its order.
- The exterior frames the building and its roof — distance and azimuth are chosen with them,
  and the plot stays whole in the background without dictating the framing; 3D view shows the
  house open; Plan hides terrain and roof. Selecting a room or adding furniture from the
  exterior returns to the interior view.
- The walk leaves the house: the limit is the plot (`site.boundary`), not the level footprint.
  Without `site`, the footprint stays the limit. The `beforeFrame` guard only sends the visitor
  back to the start when outside the plot, below the floor or above the ceiling (a flight may
  rise past that ceiling, `onFlight`); every visit destination, the start included, is clear
  of floor voids and flights (`isVisitDestination`). The floor
  under the visitor is the room's inside and the flat terrain's outside (`groundElevationAt`).
  The step between the two is climbed by `prepareWalkStep`, which measures the rise from that
  floor: terrain declared below the floor no longer blocks the way back. Returning from the
  plan to the walk from the lawn keeps the current point (`isParcelDestination`) instead of
  refusing the destination. The roof is visible during the walk: inside, the ceiling hides it;
  outside, it renders the whole house. Exterior walls keep their collisions, so you only leave
  through an open door.

## Fixture ranges and exterior environment

`scene/fixtureLights.ts` assigns fittings to world AABBs by sphere intersection. It runs
at house/exterior construction, range changes (5.5 m overview, 7 m walk), furniture
`setItems`, and a completed group drag position update. Materials retain their light
limits. Door descendants use conservative swept bounds around both jambs, including
handles and sectional travel; animated poses do not rebuild assignments. An empty
intersection explicitly excludes receivers because Babylon treats an empty inclusion
list as unrestricted. The eight-room test fixture has a clean floor-plane audit.

Every refresh also tops each mesh up to the same number of point lights with
**zero-intensity padding lights** (`fixture-pad-*`, within each material's
`maxSimultaneousLights` minus the sky and the sun), switched on and off with the fixtures
(`syncFixturePads`). Babylon links one program per light count, so a wall lit by one fixture
and a wall lit by two did not share one: on a converted house this cut the PBR programs over
all views from 44 to 19 (Vue 3D at start-up: 18 to 6), each a blocking link on ANGLE/D3D11 and
a headset. A zero-intensity light adds exactly nothing to the image; its cost is one more
point-light evaluation per pixel on meshes that had fewer fixtures.

`scene/exteriorAmbience.ts` generates a local half-float sky, sun lobe and ground bounce.
`ViewEffects.updateEnvironment` explicitly selects sky in overview/exterior, no environment
in Plan, and the existing interior bounce in walk. The exterior's own materials carry the
sky as their reflection texture, so the garden stays sky-lit (sun lobe included) in the
walk too. Sky intensity is 0.25 and overview
hemispheric intensity is 0.45. Solar direction changes debounce regeneration by 150 ms;
the previous texture is disposed after replacement. Scene disposal cancels pending work. Each request snapshots its direction; completed sky
rebuilds explicitly request a render, and diagnostics report either active owned environment.
No location is inferred. The walk environment remains unchanged.

Four comparisons were closed on the development bench, on the reference PC, and it no longer
offers them: Vue 3D occlusion was adopted (#205, described above), and three were dropped:

- Tone mapping stays ACES. Khronos PBR Neutral was compared in every view and showed no
  visible difference: the finishes people choose here are light, low-saturation colours
  (default wall `#eeede8`), where both curves agree; they diverge on saturated colours in
  strong light, which this tool's projects rarely use (#202). The bloom thresholds and walk
  intensities, calibrated on ACES, are unchanged.
- Occlusion keeps Babylon's fixed noise. A candidate took 8 samples and
  swapped the noise among 8 patterns every image for the TAA to average (the GTAO/XeGTAO
  approach). Measured with « Mesurer chaque vue » on an RX 9060 XT, it saved 0.1–0.2 ms of a
  1.8 ms Visite image, and left streaky grain on plain walls even at rest: the walk's TAA
  clamps its history, so it never averages the moving noise away. Not worth a visible loss.
  The occlusion takes 16 samples; both passes of its bilateral blur run at half resolution,
  8 bilinear taps spanning 32 screen pixels (`OCCLUSION_BLUR_SAMPLES`), and the combine writes
  at full resolution. That is the footprint of 16 taps at full resolution for 0.4 ms less on a
  1.56 ms visit (2026-12-22), within the antialiasing noise in every room. Trials on 2026-11-13
  rejected both cheaper halves: 8 taps at full resolution (#254), half that footprint, left grey
  blotches high on the walls, and 8 samples (#265) left blotchy walls and dark bands along the
  floor boards in the visit, even on a fast desktop GPU. The rotating-noise candidate above stays rejected.
- The sun shadow map is 2048 px. A 1024 px trial (#265) was dropped with the 8-sample
  occlusion: the visit's floors and walls showed blotchy, banded shadows.
- Sun shadows stay on medium PCF: contact-hardening shadows (PCSS, light size ratio 0.03)
  were compared in the maison fermée state with a solar preview and showed no visible difference (#204). The orbit experiment releases on mode exit and resets its controls on scene replacement.
  It remains outside production adaptive-quality policy.

## The visit in a headset

The **Casque** button (`#enter-immersive`) only shows when
`navigator.xr.isSessionSupported('immersive-vr')` says yes (Quest browser, desktop VR such as Chrome with Quest Link), asked again on `navigator.xr`'s `devicechange` so a headset connected after the page opened shows it. It is a
state of the walk, **not a fourth view mode**: `viewer.mode` stays `walk`, and
`viewer.enterImmersive()` opens a `HeadsetSession` (`scene/headsetSession.ts`, at most one at
a time) that swaps the camera for the session's. Leaving the walk (`setMode`) ends the session; the end, whoever caused it, goes through `leaveImmersive`, which puts the screen
walk where the headset left the visitor and restores the camera of the current mode.

- `scene/xrWalk.ts` is a separate chunk, imported on demand (`preloadImmersive` fetches it as
  soon as the browser says yes, so the click keeps its user gesture).
- The visitor is carried by a **rig node**, parent of the session camera: walking, turning,
  teleporting and following the floor move the rig, never the camera. Moving the camera would
  make Babylon offset the XR reference space, which the Immersive Web Emulator 2.0 ignores — the
  visitor then stood at the plan origin, outside the house, in an empty view.
- Controls, xr-standard mapping: left stick walks where the head looks (1.3 m/s, walls collide
  through an ellipsoid hung under the head, resolved on the rig, a 20 cm step does not); right
  stick sideways turns smoothly (75°/s at full deflection, on the spot around the head; a push
  more forward than sideways never turns), pushed forward aims a teleport along an arc
  (`teleportArc`, about 8 m of reach, dots drawn as thin instances) to the first surface it
  meets, validated like a walk destination (`isSceneVisitDestination` or
  `isParcelDestination`), or aimed at a stair tread takes the stair (`takeStair`); trigger on a
  door or on a mesh whose metadata carries `toggle` (a shower flap) toggles it and trigger on a stair takes it; A switches seated mode (the counter shows « mode assis »); X shows or hides
  the counter.
- **Teleport-only mode** (B or Y; the counter shows « téléportation »): no stick glides the
  visitor, for people sick even with the vignette. Either stick pushed forward aims a teleport,
  sideways turns by 30° steps (`snapTurn`, re-armed near the centre), and both the jump and the
  turn happen behind a short blink to black (`XrBlink`, 0.08 s out, 0.12 s in): a cut between
  two still images shows no motion. A stair still goes behind the loading veil. This choice and
  the counter's visibility are kept in `maison-atelier:headset:v1` (`XR_PREFERENCES`); a mode
  change shows a hidden counter for 2.5 s so the new mode is read.
- **Comfort vignette** (`XrVignette`, `scene/xrHud.ts`): while a stick walks or turns, a plane
  carried by the head darkens the view past about 28° off axis (fully dark at 50°, 0.9 opacity
  at full deflection), fading in and out over 0.2 s. Seen motion the inner ear does not feel is
  what makes smooth locomotion sickening, and most of it is seen in the periphery. Teleports
  and room-scale steps do not trigger it; the loading veil hides it.
- `local-floor` reference space: the real head height replaces the eye-height setting, except in **seated mode**: A switches it on or off by hand (never guessed: a crouching or tall visitor would be misread), and while it is on the floor is lowered so the eyes stand at the eye-height setting from the head height measured at the press (`seatedLift`), raising or lowering within 1.2 m up and 1 m down, so a floor the runtime misplaced (a seated owner once read 2.20 m over Link) is corrected too; the counter names the buttons for the first 8 s of a session (`XR_HINT`); and the
  real floor is kept on `groundElevationAt` every frame. Room-scale moves (the headset itself
  moving, the emulator's ZQSD) go through the stick's collider every frame (`followPose`): the
  rig takes back what a wall refused, so the head stops at the wall. A jump over 0.5 m in one
  frame is a tracking reset and is not collided. The open edge of the modelled ground has no
  wall: there, the `isVisitArea` guard sends the visitor back.
- No controller model is downloaded: gamepads are read directly and the pointers are drawn
  locally.
- In a session the render loop draws every frame (a skipped frame judders in a headset) and the
  dynamic resolution is off. **No post-processing and no sun shadows in the headset**, and no
  switch to bring them back: on a Quest 2, TAA and SSAO held the visit at about 5 fps and the
  TAA jitter flickered between the eyes, an unbearable view the visitor could not easily leave.
  The shadow lookup is costly too, and a shadow map's soft, jagged edges show more in a
  headset (`updateShadowPolicy` suppresses shadows while `immersive` is set). The session also
  asks for the highest **display rate** up to 90 Hz the headset supports (`pickFrameRate`; the Quest 2 defaults to 72), and steps down to the next supported rate after 3 s of frame-rate windows under 90 % of it, ignoring the first 3 s of the session (`FrameRateGovernor`): a missed frame is shown twice by the headset, which flickers. A session holding its rate for 5 s tries the next higher one, up to 120 Hz (`XR_MAX_FRAME_RATE`; a Quest 2 offers it in its own browser), until a rate has had to be lowered; each change is followed by the 3 s warm-up. Over Link the browser cannot set the rate: it is chosen in the Meta Quest Link app's graphics preferences. It never goes below 72 Hz (`XR_MIN_FRAME_RATE`): at 60 Hz a Quest 2's screen flickers over the whole image, which the owner saw at a steady 60 fps after the loading hitches had walked a 1.5 s governor down from 90. It
  asks for medium **fixed foveation** (`XR_FIXED_FOVEATION`, 0.5; the strongest shimmered on textured walls, seen as flicker with a still head): the lens edges, blurred by
  the optics anyway, are drawn at a lower resolution; browsers without it ignore the request.
  A headset driven by a PC browser (Chrome + Quest Link; `isTetheredHeadset`, anything but a
  standalone headset's own browser) gets a sharper **render scale** (`src/scene/xrScale.ts`):
  the XR layer's `framebufferScaleFactor` opens at 120 %, or at what the last session earned.
  The layer is fixed for a session (a new one hitches), so `XrScaleTuner` watches the frame-rate
  windows: ten windows at 97 % of the display rate make the next session 10 % sharper, up to
  150 %; three in a row under 90 %, or a lowered display rate, make it 10 % softer, never under
  100 %. Saved per browser in `maison-atelier:xr-scale:v1`; the headset counter shows « rendu
  N % ». A standalone headset (Quest Browser) stays at 100 %: its GPU has no room for more.
- The session opens behind a **loading veil** (`XrVeil`, `scene/xrHud.ts`, with a bar: the share of visible meshes ready to draw), the headset's
  counterpart of the page overlay of `prepareView`, which a headset never shows: turning the
  shadows off changes every material's defines, and each relink would otherwise freeze the
  headset on its first images. The camera first draws the veil alone (`XR_VEIL_LAYER`, two
  images), so it is on screen before anything links; then the house is drawn behind it, and
  `sceneReadiness` (`scene/headsetSession.ts`) asks every enabled, visible mesh whether it can draw, which starts
  all their links at once. The veil lifts after three ready images in a row, or after 20 s
  (`LoadingGate`); the controls wait for it.
- A counter plane (`scene/xrHud.ts`) is carried by the head, lower right of the view: the frame
  rate over 500 ms windows, in red under 24 fps (the page's own counter is DOM, which a headset
  never shows). A second line, `limite du terrain ×N`, appears once the `isVisitArea` guard has
  sent the visitor back inside the modelled ground: it tells a rollback from that guard apart
  from any other. It is drawn over the house (own rendering group, depth test off); its text is
  not yet checked in a real headset.
- Without a headset: the Immersive Web Emulator extension (Chrome/Edge, enabled for the site)
  emulates a Quest in the page, with its sticks and buttons in an overlay. It checks controls
  and rendering, not the headset's frame rate.
- Local test on a Quest: `adb reverse tcp:<port> tcp:<port>`, then `http://localhost:<port>` in
  the Quest browser (WebXR needs HTTPS or `localhost`; a LAN address over HTTP is refused).
  `dev:private` this way keeps a personal plan on the computer.

## The share link

The header's **Lien** button copies a URL whose `#p3:<base64url>` fragment is a snapshot of
the current state (`history.replaceState`, never `location.hash`: navigation does not stack
up). The fragment is written after every change, with a 500 ms debounce guaranteed on the
last call, and read back at start-up.

- **Content**: `model/linkPacker.ts` packs a complete export document — project, arrangement
  of every level and all the variants — never the camera nor the navigation preferences.
- **Transport projection**: the pack only exists in the URL. Identifiers (furniture, sections, levels,
  walls, openings, rooms) are **renumbered positionally** in it (`meuble-0`, `section-0`, `mur-0-1`…): UUID
  entropy does not fit under 3 KB. Only fields carrying a stable meaning are kept:
  `project.id`, names, notes, description, source, variant identifiers. Repacking an unpacked
  document yields the same bytes.
- **Integrity**: the pack ends with a CRC-32 (`crc32` in `linkPacker.ts`). A link altered by one
  character is refused (« Ce lien est tronqué ou illisible ») instead of decoding into another valid
  project. Legacy `#p1:` links are rejected with a version warning.
- **Reading at start-up** (`app/shareLinkSync.ts`, `openSharedLink`): the hash wins over `localStorage`.
  - The project already exists here (owner): silent comparison on the **canonical packed
    bytes** (`samePackedState`, not on the compressed hash, deflate being non-deterministic
    across browsers). Identical → nothing. Different → `ui/confirmLinkDivergence.ts`: replace,
    keep both, or ignore — never a silent loss.
  - The project does not exist here (recipient): opened **in memory only** (no `localStorage`
    write), read-only with a banner and an **Ajouter à mes projets** button that copies the
    document under a new identifier then installs it normally.
- **Tab reload**: `sessionStorage` remembers the last 8 hashes published by this tab (only
  after `replaceState` succeeded) and the hash shown at `pagehide`; no hash is published once
  the page is being left. A reload starts with the URL of the moment it was requested, so a
  debounced write can publish a newer hash before the page goes away. On load
  (`isOwnStaleHash`), the last published hash is the tab's own; an older one is too, unless
  the page was showing it when left — a deliberate return to an older link still opens the
  dialog. An own hash loads the more recent local state without a dialog.
- An unreadable hash never prevents start-up: the local project is loaded, a warning is shown.

## Invariants not to break

- Metres internally, centimetres in fields; unedited values keep their exact value despite
  display rounding.
- Stable identifiers, `schemaVersion: 1`, validation on import.
- Identifiers only live in memory and in `localStorage`; the link pack is a transport
  projection that renumbers them — never reuse the pack as state.
- Furniture dialogs are transactional: everything stays a draft until Enregistrer (Save),
  Annuler (Cancel) discards it all.
- Reactivity does not replace a native control while typing.
- Walk and exterior keep full volumes; an explicit cutaway keeps priority.
- Shader effects persist for the current scene: automatic cutaways switch wall materials as
  the camera turns, and repeatedly linking their shaders can stall Firefox. The engine releases
  the cached effects when the scene is replaced, so project switches do not accumulate them.
- At rest the scene is no longer redrawn (`renderScheduler.ts`) after 32 smoothing frames.
  An interaction in the page (pointer, keyboard, input), the window regaining focus or the
  tab becoming visible, a camera movement, a swinging door or a compiling shader restarts
  drawing. A scene change that comes from none of these signals (timer, loading, animation
  driven by `requestAnimationFrame`) calls `viewer.requestRender()`. The camera is read on
  every display frame, drawn or not, into one reused number buffer (`cameraSignature`),
  compared to 1e-4: no string is built per frame.
  Where no temporal effect is on screen (Plan) one frame per second still catches a change
  nobody announced. Walk (TAA and occlusion) and the 3D view (orbit TAA) have no such
  refresh: each image jitters the camera and re-reads the depth, so the occlusion and the
  accumulated antialiasing shift at every one and a still view changed by itself (measured
  on the demo, mean 1.5-3/255 within 25 s; 0 with the refresh off). `ViewEffects.temporalActive`
  tells the scheduler.
- Quality (`adaptiveResolution.ts`), the same at rest and in motion, **one per view**
  (`ViewResolutions`, keyed by `viewKey`), chosen with the header's « Qualité »
  select (`src/ui/quality.ts`): « Automatique », « Haute », « Moyenne », « Basse ». In
  automatic, a median frame time over 25 ms (under 40 fps) first lowers the rendering one
  step per series, in every view (100, 90, 80, 67 %, `SCALE_FLOOR`), and only at 67 % drops
  effect tiers, one per series: the occlusion (`OCCLUSION_TIER`, faded out over 0.8 s), then
  the sun shadow's PCF filtering to low (`SHADOW_TIER`, `applyShadowTier`), then the visit's
  FXAA (`BLOOM_TIER`). The owner's rule (#312): effects are the very last thing to give up. Plan
  has no tier. « Haute » is today's full look: every effect, never under 100 %, still
  sharper when the machine keeps up. « Moyenne » is 67 % with every effect, « Basse » 67 %
  with every tier; neither adapts. Full resolution is one rendered pixel per CSS pixel,
  never the screen's ratio (`MAX_PIXEL_RATIO`: a display scaled to 150 % would cost 2.25
  times the pixels). A scale or tier the visit took leaves Plan sharp and Vue 3D's effects
  in place. The shadow filtering is shared by the views: switching between two views at
  different tiers relinks the shadow receivers once (the plan, which shows no sun shadow,
  leaves it as it is).
  A view that keeps up with the screen's refresh rate sharpens instead, one step per series
  (owner 2026-11-13): a median frame time within 5 % of 60, 75, 90, 100, 120, 144, 165 or
  240 Hz is the browser waiting for the screen (`refreshIntervalOf`). Once the screen's own rate
  is measured (`RefreshRateEstimator`), only that rate counts, or faster (snapped to a
  standard rate, `screenRateHz`: a phone's uneven clock read 64 Hz on a 60 Hz screen, and the pace
  of a series is the lower of its median and its mean for the same reason): 60 fps on a 120 Hz screen is half
  the rate, not keeping up, and does not sharpen. The cap follows the
  screen's device pixels (`upscaleCap`): 150 % on 4K (also a 4K screen scaled to 150 %),
  125 % on 2K, none below; steps are 10 % apart, the cap last. A phone (short side under
  600 CSS pixels, ratio 2 or more) goes to 200 % by steps of 25 %: one pixel per CSS pixel is
  visibly blurry there. It starts at 67 % like any integrated GPU, so only a phone that holds
  its refresh rate gets sharper. With several screens the cap
  is read again when the window changes screen (`screen` `change`, resize, focus, and a 2 s
  check): every view starts over under the new cap. A headset session skips all of this.
  Falling 15 % behind the refresh at an up-scale goes back one step without touching the
  effects. Once a view has stepped down it never climbs again in the session (a resize
  hitches), and a tier dropped in a session is never lifted. A view that started low (a
  saved start or the seed) and keeps up with the screen gets its effects back first, then
  sharpness. Choosing another quality rebuilds the effects. An image export always renders
  at full resolution.
  Automatic saves where each view stood, scale and tier, per browser and GPU
  (`maison-atelier:quality:v1`, with the renderer string): that is where the view starts
  next session, and a view never measured on this GPU starts from its class
  (`qualitySeed`: integrated at « Moyenne », software at « Basse », others at « Haute »). The first
  30 images, the 30 after each change and the 30 after entering a view are not measured. Pending shader compilation or asset loading discards
  the partial series and restarts that warm-up. A gap over 5 s between two images is a
  stall, never a measurement, and hiding the page, losing or regaining the focus restarts
  that warm-up and drops the half-measured series. No effect is degraded on the way (fewer
  samples, cheap blur): a look that changes by itself reads as a bug. Fewer TAA samples is
  no tier: each image costs the same. `mybob.diag()` shows the current view's scale and
  tier (`effets palier n/3`).
- Static house and exterior meshes freeze their world matrices after construction. Moving
  door leaves and every descendant of a moving pivot stay unfrozen. Furniture freezes too:
  `FurnitureLayer.pose` thaws a piece, moves it and refreezes it, parents first, on every
  placement and drag step. House shell and trim
  merge separately per wall, material, picking and collision policy; trim keeps a name outside
  the `wall:<id>:` shell prefix. Merged shadow casters replace their disposed source entries. On
  a door leaf, the grooves are one mesh and so are its two handles (`mergeLeafParts`), merged in
  the hinge's own space.
- Room/dimension projection skips still frames unless preferences, level, measurements or
  page interactions invalidate it. A separate furniture-obstacle revision also invalidates labels
  after live placement, selection/overlay rebuilding and final Plan label layout; it does not
  invalidate shadows or lighting. Walk prompts, the minimap marker, the orientation arrow and
  the furniture toolbar are checked each frame but written only when a value changes
  (`ui/domWrites.ts`): a still frame drawn again writes nothing to the page. The plan's north
  angle is measured again only when the camera or the level changed. The walk prompts' ray
  reuses its hit until the camera, a door or furniture changes. Babylon already picks lazily on
  pointer moves (nothing reads that pick), so `skipPointerMovePicking` stays off: it would make
  Babylon build a picking ray on every move. Plan furniture labels cache camera and
  overlay identity. Direct mode/cutaway changes still apply immediately.
- A view's shaders are linked behind an overlay, the first time the view is drawn
  (`shaderWarmup.ts`, `viewer.prepareView`). Babylon links a material the first time it is drawn
  with a given set of defines, and a view change alters them (sky, lights, prepass, temporal
  pass); on ANGLE/D3D11 each program blocks the frame ~90 ms, so an unprepared first switch froze
  the page for seconds. The render loop spots a view not yet in `ViewWarmth`, skips drawing,
  tells the host (`onPreparing`: `#loading` over the viewport; at start-up `.loading-startup` covers the whole page, header and sidebar included, which would otherwise look alive while the links stall the page; with a bar fed by `onPreparingProgress`: each cutaway state an equal share, inside it the share of its new programs linked, only growing and held under 95 % until ready) and draws until the engine reports every effect ready and the sun shadow map has settled, three frames in a row (receivers relink once their shadow is ready). Automatic Vue 3D cutaways prepare full walls, lowered walls and the restored camera-facing cut in turn, with the actual view's lighting and shadow policy; two frames without any mesh first build the view's effects and turn its prepass on, and the reflection lookup is awaited, otherwise a first set of programs is linked for nothing (58 programs against 36 on a private house); one frame of each later state is then drawn, so the driver links every state's programs side by side (on the RTX 3060 laptop the lowered walls' programs otherwise waited ~1 s for the first state, #383). Each state refreshes and settles the shadow map too; the camera stays in place. All states share the same 20 s budget. `tests/view-preparation.test.ts` drives the real viewer through preparation, rotation and zoom on a NullEngine and checks its shader-cache keys. Software renderers (SwiftShader, llvmpipe, WARP) skip it: they link slowly and
  front-loading would only multiply their work, so CI e2e keeps the on-demand behaviour.
  When a mode switch holds the previous frame, shader preparation marks the destination
  busy and names it after 250 ms. At 1200 ms the loading overlay replaces that cue.
  Completion, cancellation and scene disposal clear pending feedback.
  The start-up is the same path with the landing view, so nothing else needs to call it. A new
  scene (project or level change) releases the cached effects and makes every view cold again.
  `mybob.shaders()` lists every link with its duration and the preparation marks. Its first
  lines summarise what to check: whether the engine has `KHR_parallel_shader_compile`, each
  view's overlay time (from its `préparation` mark to its `prête` mark) with its program count,
  and the links that came after a preparation. With the extension, which Firefox and Chrome
  both expose, Babylon only polls for completion: a link's `ms` is the time until it finished,
  not time the page was frozen, and overlapping links must not be summed. Without it, each
  link blocks, and the report also gives the blocking sum per view. `mybob.shaders(true)` also copies the report, because
  the console truncates it; when the clipboard refuses, `copy(mybob.shaderReport())` does it.
- Babylon keys a program by its define string, in the order the defines were first set on
  that sub-mesh: a light index seen for the first time lands after `LIGHTCOUNT`, so a mesh
  first drawn in the plan asked for the overview's programs again, reordered, and linked
  duplicates after the view was ready. `installCanonicalDefineOrder`
  (`src/scene/canonicalDefines.ts`, called by the viewer) sorts the keys of every
  `MaterialDefines`; `tests/canonical-defines.test.ts` drives the viewer through every view
  on a NullEngine and requires no new program on the way back.
- Leaving the visit switches the temporal jitter material plugin off (`reprojectHistory = false`
  before the pipeline is disposed, `ViewEffects.releaseWalkPipelines`): Babylon leaves that plugin
  attached and enabled on every material, which changes their defines and made the plan, the
  overview and the exterior relink all their programs after a visit.
  Even disabled, the plugin leaves its `MATERIALPLUGIN_n` marker in the defines (Babylon
  9.37.2+), so `ViewEffects` gives every material the plugin, disabled, from the start: an idle
  `TAAMaterialManager`, created again whenever the material count changes outside the walk
  (Babylon only attaches it to the materials present) and after each visit. Without it, the
  RTX 3060 laptop linked 20 programs after leaving Visite (#383).
- The sun shadow map is only redrawn when its casters change (`shadowRefresh.ts`): mode,
  cutaway, roof, sun, animated door and furniture changes. A new moving shadow caster calls `invalidate()`.
- The sun shadow map is not read where a PBR surface faces away from the sun
  (`installSunShadowSkip`, `src/scene/sunShadowSkip.ts`, called by the viewer): ceilings and
  far-side walls. There, Babylon multiplies the sun's diffuse and specular terms by
  `NdotL` clamped to 1e-7, so the shadow factor cannot change an 8-bit pixel; skipping the
  lookup gives the same image for less GPU time. It patches Babylon's `lightFragment`
  include; an include of another shape is left unpatched with a console warning.
  `tests/sun-shadow-skip.test.ts` pins the patch to Babylon's text and checks the processed
  PBR program: a Babylon upgrade that fails it must re-check that argument, not loosen the
  test.
- The public build only contains the demonstration: `vite.config.ts` and
  `scripts/check-public-build.mjs` carry the allowlist.
- No personal data in the repository: private plans are git-ignored
  `public/projects/private-*.json`.

## Recipes

**Add a view mode** — `ViewMode` in `viewer.ts`, a branch in `viewer.setMode` (camera,
section, cutaways), a title and help in `ui/modeChrome.ts`, a `[data-view]` button in
`ui/appTemplate.ts`, then check `syncDisplayControls` and the `mode === 'walk'` guards
scattered through `src/app/`.

**Add a furniture type** — the kind in `FurnitureKind` (`furniture/model.ts`) and the menu
group in `FURNITURE_CATEGORIES`, then a family folder under `furniture/categories/`: its preset
and rules in `model.ts`, its geometry in `geometry.ts`, its dialog fields in `form.ts` when it has
any. Register it in `categories/models.ts`, `geometry.ts` and `forms.ts`; the compiler flags any
registry left out.

**Add a field to the project format** — `model/schema.ts` (the type follows), `model/validate.ts`
for what a schema cannot say (with an error message in French, it is shown to the user), the consumer in `scene/` or `ui/`, a test in
`tests/model.test.ts`, and the documentation in `PROJECT-FORMAT.md`.

**Change an interface text** — mode labels are in `ui/modeChrome.ts`, help in
`ui/firstSteps.ts`, rooms in `ui/roomPanels.ts`, the rest in `ui/appTemplate.ts` and
`src/app/`. Follow the voice described in [BRAND.md](BRAND.md).

## Verify

```sh
pnpm install --frozen-lockfile
pnpm test          # every unit test, in four processes (scripts/unit-tests.mjs): Happy DOM and NullEngine
node --import tsx --test --test-isolation=none tests/<area>.test.ts   # a single area file
pnpm run ci        # format, tests, build, public-build check (no e2e)
```

Browser verification follows the [local policy in AGENTS.md](../AGENTS.md#local-browser-verification-policy).
CI recipes are in [E2E.md](E2E.md). DOM and NullEngine tests prove behavior, not rendering;
leave visual acceptance unproven when the policy prevents further inspection.

A useful browser recipe when a bug depends on a multi-level project, without ever creating a
private file in the repository: run `pnpm run dev`, then inject a test project into
`localStorage` before the page loads (key `maison-atelier:projects:v1`, array of validated
projects) and select it in `#project-select`. A "Premier étage" level is made by duplicating
the studio's level with `elevation: 2.8`.

On a fixture you are about to use in a test, run `scripts/audit-plan.ts`: a green suite on
wrong geometry does not tell the correct from the incorrect.

Spatial upscaling (AMD FSR 1) was examined and not adopted. Babylon 9.35 ships it
(`FSR1RenderingPipeline`), but it only shrinks the image that enters its own first pass: the
prepass that feeds the TAA and the occlusion is sized from the engine's render size, so in
front of them it changes nothing, and behind them it would upscale an image already rendered
in full. A lower render scale therefore stays hardware scaling (`adaptiveResolution.ts`),
stretched by the browser. Doing better needs the whole chain in one reduced-size target, which
is what Babylon's Frame Graph provides, not the pipelines this app uses.

## Known traps

- Merged wall bounds span empty doorways. Collision/reachability checks must use occupied
  triangles or actual visitor movement, not treat an entire mesh AABB as solid.

- `public/projects/maison-atelier.json` is a **synthetic test template**, not the owner's
  house; `studio-demo.json` is the public demonstration. Both may be edited.
- `planArea` must match the polygon to within one square centimetre (`tests/model.test.ts`).
- An L-shaped or rotated piece of furniture is not tested with its bounding box: it rejects
  valid placements. Use the projected triangles.
- Plan sets a horizontal section plane; the walk must reset it to `null`, otherwise walls stay
  truncated.
- Every plan edit saves the project and reloads it (`savePlanProject`), which frames the Plan
  again; `viewer.planView` / `restorePlanView` put the visitor's framing back around it. The
  full rebuild is deliberate (a moved stair also moves its stairwell, ceilings and
  collisions). It also makes every view cold again, so on a GPU the « Préparation de la vue… »
  overlay covers the canvas: an overlay that must outlive the edit goes through
  `viewer.holdImage`. CI's software renderer skips that preparation, so only
  `tests/view-preparation.test.ts` covers it.
- `viewer.setPlanReserve` moves the default Plan framing (and « Recentrer ») into the area an
  open edit bar leaves free, once per opening or closing; a view the visitor zoomed or panned
  (`planAtDefault` false) keeps its target and scale. Panels opening on a selection never
  reframe: the reservation already holds their column.
- Plan selection and « Porte » / « Fenêtre » placement read a click from press and release
  (`selectionPointer`), not from Babylon's `POINTERTAP`, whose double-click and long-press
  rules are suspected of losing a click on CI (#374). The « Murs » tool still uses taps: a
  press within 300 ms of the previous one arrives as a double tap wherever it lands, and the
  one after it may send no tap at all. Ending a chain by double-click therefore reads the
  DOM's `dblclick`, and the last corner attracts the pointer so its second click adds
  nothing.
- Shadows are turned off when walls are lowered: a truncated façade must not cast the shadow
  of its full volume.
- The automatic cutaway is at 0.85 m, below the window sills (0.90 m): that is what makes them
  disappear entirely. Bay windows and doors start at the floor and are sliced; their cut face is
  solid (`plan-wall-cap-full`) and the joinery stops 18 mm lower. Raising the cut above 0.90 m
  re-slices every window.
- The e2e suite takes a free port: never `--strictPort` on a known port, and never stop another
  agent's server.
- The engine is **WebGL only**. Occlusion needs multiple render targets for its prepass; on
  WebGPU, Babylon provides them only through a side-effect module
  (`Engines/WebGPU/Extensions/engine.multiRender`) the app never imports, so a WebGPU engine
  refuses the occlusion and renders the walk flatter without reporting anything. Importing it
  would not settle the question either: it is a second implementation of every pass (WGSL
  shaders, a different prepass path) that CI's software renderer e2e never runs. One backend, one
  path to keep correct. Do not reintroduce a fallback.
