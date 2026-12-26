# House project format

The contract is the Valibot schemas in `src/model/schema.ts` (the TypeScript types in `src/model/types.ts` are inferred from them); `validateProject()` runs on load and on import. A project is a UTF-8 JSON file, under 32 MB for import from the interface. Names and labels inside a project are shown in the interface, so they are written in French.

## Frame of reference and units

- One unit is **one metre**, on every level.
- Points `[x, z]` describe the horizontal plane. `x` increases towards the right of the plan and `z` downwards.
- The vertical axis is `y`. `elevation` is the height of the level's finished floor relative to the project origin.
- Rendering uses a right-handed frame to keep the same layout as the PDF and the mini-map. The `spawn.yaw` contract of v1 files is unchanged: 0 looks towards the bottom of the plan, π towards the top; the conversion to the camera is internal.
- A wall is defined by its axis, its two ends, its height and its finished thickness. The thickness is split on each side of the axis.
- Openings are measured along the wall axis, from `start`, towards `end`.

## Minimal project

```json
{
  "schemaVersion": 1,
  "id": "maison-exemple",
  "name": "Maison exemple",
  "description": "Un premier niveau",
  "units": "m",
  "source": {
    "title": "Mon plan coté",
    "status": "À vérifier",
    "notes": ["Origine et précision des dimensions."]
  },
  "levels": [
    {
      "id": "niveau-rdc",
      "name": "Rez-de-chaussée",
      "elevation": 0,
      "ceilingHeight": 2.5,
      "outline": [
        [0, 0],
        [6, 0],
        [6, 5],
        [0, 5]
      ],
      "spawn": { "position": [3, 3], "yaw": 3.14159 },
      "walls": [
        {
          "id": "mur-nord",
          "start": [0, 0.15],
          "end": [6, 0.15],
          "thickness": 0.3,
          "exterior": true
        },
        {
          "id": "mur-est",
          "start": [5.85, 0.15],
          "end": [5.85, 4.85],
          "thickness": 0.3,
          "exterior": true
        },
        {
          "id": "mur-sud",
          "start": [0, 4.85],
          "end": [6, 4.85],
          "thickness": 0.3,
          "exterior": true,
          "openings": [
            {
              "id": "porte-1",
              "kind": "door",
              "offset": 2.5,
              "width": 0.9,
              "height": 2.1,
              "exterior": true
            }
          ]
        },
        {
          "id": "mur-ouest",
          "start": [0.15, 0.15],
          "end": [0.15, 4.85],
          "thickness": 0.3,
          "exterior": true
        }
      ],
      "rooms": [
        {
          "id": "piece-1",
          "name": "Pièce principale",
          "kind": "living",
          "polygon": [
            [0.3, 0.3],
            [5.7, 0.3],
            [5.7, 4.7],
            [0.3, 4.7]
          ],
          "label": [3, 2.5],
          "viewpoint": [3, 3]
        }
      ],
      "lights": [{ "id": "plafonnier-1", "position": [3, 2.5], "provisional": true }]
    }
  ]
}
```

## A house with sub-projects

A house of one plan is a file as above. With several, up to 10, the file gathers complete plans (one alone in this form is accepted too):

```json
{
  "schemaVersion": 1,
  "id": "maison-exemple",
  "name": "Maison exemple",
  "activeId": "sans-escalier",
  "subprojects": [
    { "id": "sans-escalier", "name": "Sans escalier", "schemaVersion": 1, "units": "m", "…": "…" },
    { "id": "avec-escalier", "name": "Avec escalier", "schemaVersion": 1, "units": "m", "…": "…" }
  ]
}
```

Each entry is a whole project, validated on its own; its `id` is unique in the house and its `name` (1 to 60 characters) is the sub-project's. `activeId` is the one shown on opening.

## Walls and openings

Walls may be oriented freely. Corners are not joined by a boolean operation: their ends must be extended or adjusted to close the junctions. The generator distributes the solid parts of the wall including the room-facing half of opening reveals and exposed wall ends, including the sill wall and the lintel. Collisions match these solids. A wall's height does not exceed its level's ceiling height, except for a dormer back wall, which crosses the roof covering: its declaration is described with [the roof](EXTERIOR.md).

`kind` is `door`, `window`, `sliding`, `garage` or `passage` (a bay with its casing and no leaf). The `sill` defaults to zero. `offset`, `width` and `height` are in metres and the opening must stay entirely within its wall. Openings must not overlap. A roof window is not a wall opening: it is declared on the roof slope carrying it, in `site.roofs[].windows`, and is read on the section rather than on the horizontal plan — see [the roof](EXTERIOR.md).

For a hinged door, `hinge` is `start` or `end` and `swing` is `1` or `-1`. Rotation happens around the local vertical axis. The direction must be checked in 3D after interpreting the plan symbol. The nominal height is that of the clear passage, before the small visual joinery profiles.

`hinge` names a side of the opening, `start` (the default) or `end` as measured along the wall, and reads by `kind`:

| `kind`    | `hinge` is                                                           |
| --------- | -------------------------------------------------------------------- |
| `door`    | the jamb the leaf hangs on                                           |
| `window`  | the jamb the casement hangs on                                       |
| `sliding` | the sliding side: where the moving panel rests, sliding to the other |

A window is a casement with one leaf, opening **inward**: towards the side where a room is, whatever `swing` says. Between two rooms both sides are inside, and `swing` chooses as for a door. It starts closed and opens like a door in the visit and the headset. Outward and tilt-and-turn windows are not modelled. Sliding bays have one moving panel and one fixed panel; a non-zero sill makes it a sliding window set on a sill wall. A hinged door may carry `glazed: true` for a glazed leaf (French window) that opens like a door, and `leaves: 2` for one leaf per jamb, meeting in the middle of the opening; `hinge` then no longer says which side the door opens from. An opening may carry its own `color` (`#rrggbb`) for its frame and leaf on both faces, instead of `finishes.joineryColor`; a retype keeps it. A solid door (`door` without `glazed`) may carry `leafDesign`: `grooves` (three vertical grooves on the handle side), `arc` (one groove rising from the floor and curving to the hinge side at the top) or `glazed-strip` (a frosted vertical strip through the leaf on the handle side, and four short horizontal grooves). The grooves are drawn a shade darker than the leaf. Any other opening refuses it, and a retype to one drops it. An opening with glass (a window, a glazed door, an exterior bay) may set `frosted: true` for sandblasted panes that let light through but hide shapes; any other opening refuses it, and a retype keeps it only onto glass. A window or a bay may set `noShutter: true` to go without the roller shutter that `site.shutterColor` gives every other one; any other opening refuses it, and a retype keeps it only between those two. A French window has no shutter unless it sets `shutter: true`, which any other opening refuses.

The garage door is a sectional shutter: panels follow a vertical track, a quarter turn at the lintel, then a horizontal plane under the ceiling, without modelling the tracks themselves.

## Rooms

A room is a finished interior outline independent of the walls. `polygon` is used for area computation, selection and location. Both must therefore be updated when the plan changes. Import refuses two rooms whose overlap exceeds 1 % of the smaller one. Format validation otherwise does not guarantee architectural conformity: a wall crossing a room is not checked (the plan audit reports it).

`planArea` is optional and keeps the **floor area** printed in the reference document: the whole floor, including any part under 1.80 m of ceiling. When a plan splits a room into a habitable and an annex figure, it is their sum, never the habitable one alone. On every level, Plans et précision and the room card compare it with the reconstructed floor area (and flag a gap over 0.1 m²). Never change the outline only to force an area: linear dimensions and geometry take precedence.

**Nothing is deducted** from a floor area — stairwell, stair footprint and flues stay in it. This is the builders' convention, which their plans follow, not a strict R156-1 habitable area. The habitable area the app computes is that floor minus the part under 1.80 m, measured from the room's own floor; garages and storage rooms (`kind`) are left out of habitable totals and counted in floor totals.

`label` and `viewpoint` are positions inside the room. The walk point must leave a margin of at least 17 cm around the visitor, must not lie in a door's swing, and must stand under at least 1.80 m of ceiling, measured from the room's own floor.

A room whose **whole** floor is under 1.80 m, such as a strip a partition cuts off under the eaves, is not walkable: it has **no `viewpoint`**, and validation refuses one. A room whose floor above 1.80 m is too narrow for a walk point with its 17 cm margin (a sliver under a dormer's flat ceiling) has none either. The room is listed, labelled and measured like any other, but neither Visite nor the headset ever takes the visitor there. A room with any floor at 1.80 m or more keeps the rule above. Plan edits add and remove viewpoints as the ceiling changes.

Categories are `living`, `bedroom`, `bathroom`, `circulation`, `garage`, `storage` and `unused`. The garage gets a grey floor; the other rooms use the wood-effect tiling. `unused` (« Espace perdu ») marks floor nobody uses, such as the strip behind an attic's knee wall: it keeps its place when the rooms are derived again, but the room list, the totals and the room card leave it out, and its plan label names the kind without an area. The project may provide an optional `finishes` object with the hexadecimal colours `wallColor`, `floorTint`, `garageColor` and `joineryColor`. Set `finishes.floorFinish` to `"blond-parquet"` for pale golden wood strips with fine joints across all wood-effect floors. The nominal boards are 80 × 10 cm and run along the project x axis. The floor tint still multiplies the wood colour.

A room may declare its own `floorFinish`, which replaces the house floor (and the garage's grey) in that room only: `pattern` is `planks` (boards, each row offset by a third of a board) or `tiles` (a grid of tiles with recessed joints), `color` is `#rrggbb`, and `length` and `width` give the size of one board or tile in metres, 5 cm to 3 m, the length along the project x axis. Neighbouring pieces vary by a few percent in tone around that colour. Tiles take two optional settings: `surface`, `satin` (the default, smooth with a soft sheen) or `mineral` (matte, with a mottled stone or concrete grain), and `groutColor`, `#rrggbb`, which otherwise is the tile colour moved a shade toward mid grey. On a room at the level floor, the finish runs under its doorways: up to the wall axis between two rooms, through the whole wall on the façade.

A room may declare `wallColor` (`#rrggbb`): the paint of its side of every wall it touches, including the room-facing half of opening reveals and exposed wall ends, from its own floor to the wall top (following a ceiling slope). A wall shared by two rooms on the same side is painted up to their boundary. Rooms without it keep the plaster of `finishes.wallColor`. The room card's « Peinture des murs » sets it: the choice is stored in this browser apart from the project (`paint:<project>`, like the sun settings, so bundled projects are never rewritten), and exports and share links carry the painted rooms. Importing a project drops the earlier local choices for it: the document's colours win.

A room's optional `wallFaces` array overrides its colour for individual wall faces. Each entry has a `wallId` from the same level, a `side` of +1 or −1 (the sign of the offset in the perpendicular direction `[-dz, dx]` from wall start to end), and a `color` in `#rrggbb`. Each wall and side pair occurs once per room. Clearing the face restores the room finish.

A room's optional `wallTiles` array (up to 50) lays faïence over part of its side of a wall: each zone has a `wallId` and `side` as above, `from` and `to` in metres along the wall from its start, `bottom` and `top` in metres above the room's own floor, the tile `color` and the size of one tile, `length` (along the wall) and `width`, 2 cm to 3 m, and the same optional `surface` and `groutColor` as a tiled floor. Tiles stand 8 mm in front of the plaster, around the openings and under a sloping wall top; a zone is clipped at the wall's end and the ceiling, and the reveals keep the room's paint. Splitting a wall cuts its zones in two, joining it puts them back. A wall's panel edits its zones ([usage](USAGE.md)).

A room may declare `floorOffset`, between −1 and 0 m, for a floor lower than the level. The reference surface is then actually cut out, then replaced by a floor at that height; collisions and the viewpoint follow that floor. The ceiling keeps its level height: a lowered room therefore gains headroom under an unchanged ceiling. Thresholds up to 20 cm get a local stepping aid if no door or wall blocks the way. Beyond that, a flight declared in `stairs` describes the crossing.

## Sloping ceilings

An attic level keeps a flat `ceilingHeight` and declares its sloping parts in `ceilingSlopes`. Each slope has a foot line `start` → `end`, the ceiling `height` above the level floor along that line, and a `rise` per metre (1 for 45°). The ceiling rises on the **left** of `start → end` as drawn on the plan (x to the right, z downwards) — east to west for a slope rising south from a north knee wall — and validation refuses a slope whose rising side does not hold the middle of the plan. The slope runs the whole length of the level unless `extent` limits it: the ceiling at a point is the lowest of the flat ceiling and of every slope that applies there. `gaps`, in metres along the foot line from `start`, interrupt the slope where a dormer opens the roof: there the ceiling stays flat. `extent`, a convex polygon in plan (3 to 20 points), limits the slope to that area, widened by a millimetre so that neighbouring extents rounded to the millimetre leave no flat sliver between them; its centre must stand on the rising side. A level has at most 60 slopes.

Optional project-level `flues` each store an `id`, starting `levelId`, plan `position`, and the `diameter`, square `casing`, square `stack` and `aboveRidge` dimensions in metres. The ceiling and floor openings are derived from the flue, so deletion closes only its own openings. Share links encode each flue's starting level by index and renumber flue identifiers positionally.

```json
"ceilingSlopes": [
  { "id": "rampant-nord", "start": [12.06, 1.27], "end": [0.34, 1.27], "height": 1.24, "rise": 1 },
  { "id": "rampant-sud", "start": [0.34, 7.23], "end": [12.06, 7.23], "height": 1.24, "rise": 1,
    "gaps": [[1.82, 2.72]] }
]
```

For a concave floor whose bounding-box centre lies outside the outline, a slope limited by
`gaps` may rise into one wing even though that centre lies on its falling side. Validation then
requires every active outline vertex to lie on the rising side or foot line, and at least one
strictly on the rising side. This exception does not allow reversed slopes on rectangular floors.

A roof generated in the app derives these slopes, with a gap under each dormer it places (see [the roof](EXTERIOR.md)): one per eave line under a one-wing roof, and under a roof with wings one per visible piece of each face, each with its `extent`. A room's habitable area is the part of its floor with at least 1.80 m of ceiling above it, measured from the room's own floor (`headroom`); on a level with slopes the plan labels show it, the room card shows it beside the floor area, and Plan draws a dashed line where the ceiling crosses 1.80 m. The ceiling and the top of every wall follow the slopes (`src/model/ceiling.ts`); a dormer back wall, the only wall allowed above the flat ceiling, is not trimmed. A fixture hangs from the ceiling above it. An opening must fit under the ceiling over its whole width, and a room's walk point needs 1.80 m of ceiling above it. A roof window (`site.roofs[].windows`) over a level with slopes opens a well in the ceiling, as attic plans draw it: under the window, then on towards the ridge until the ceiling reaches the height of the window's top edge, or its flat part when that edge stands higher. Its sides rise vertically from the ceiling to the roof face, or to that height beyond the window, where a flat top closes it, so the window shows from inside. Walking stops where the ceiling, measured from the ground ahead of the visitor's body (`VISITOR_RADIUS`), would drop below the eyes plus `HEAD_CLEARANCE` (`headroomStep` in `src/model/visitor.ts`): the desktop camera and the headset stick glide keep the part of a diagonal move that runs along the slope, moving towards more headroom always passes, and a headset teleport refuses such a landing. Room-scale walking in the headset is not stopped. Furniture is refused when its top passes the lowest ceiling over its corners.

## Stairs and floor openings

A level may declare `stairs`, a list of flights rising to the level above. Each flight carries `start` and `end` (the axis as if the flight were straight, from the first to the last nosing), `width` (clear width, centred on the axis), `steps` (number of steps) and `rise` (total height climbed, from this level's floor to the floor of the level above). The going is the axis length divided by `steps`.

An optional `quarterTurn` folds the flight a quarter turn, once or twice; without it the flight is straight. It carries `kind` (`winders`: three winders fanned around the inner corner; `landing`: one square landing tread), `side` (`left` or `right`, for someone climbing) and `at` (`bottom`, `middle` or `top`: one tread before the corner, half of the others, or one tread after it; `both`: a corner at each end of a middle part of one or two treads, whichever leaves as many before as after, for a U). The first flight climbs from `start` along the axis, the corner square is as wide as the flight, and the second flight leaves it on the turning side; every tread keeps the going (`src/model/stairGeometry.ts`). A quarter turn needs at least one tread on each side of its corner: 5 steps with winders, 3 with a landing, and 9 or 5 for `both`.

With `open`, the flight is wooden boards (4 cm) between two stringers, with a newel at the inner corner of each turn. A railing (handrail 90 cm over the nosings, balusters, newels) follows each side that is not along a wall, and a 1 m guard surrounds its stairwell on the floor above, except where the flight arrives, along walls and where the ceiling is under 1.10 m. What is under the flight stays free: furniture may stand there as long as it clears the stringers and the newels, and a visitor walks there as far as their height allows, round the newels. Without it, the flight is solid down to the floor.

Validation rejects a going under 15 cm, a step over 25 cm, and a flight whose foot or top lies outside the level outline.

`roomBoundaries` (optional) lists the level's room boundaries, each `{ id, start, end }` in plan metres: lines that divide rooms where no wall stands. Room derivation treats them as walls without thickness; nothing is built for them in 3D and they block nothing.

`floorVoids` declares the openings in this level's floor, as simple polygons inside the outline: a flight's stairwell, kept in step with it, or a hatch drawn on its own. A flight under a hatch goes through it and has no stairwell, even where its top misses the hatch. A void pierces the floor, the slab and the ceiling of the level below: the upper level carries it, since it belongs to its floor.

The schema describes straight flights and those turning a quarter once or twice. A spiral staircase is broken down into several flights: an approximation, to be declared as such. A solid flight has no balustrade, and soffits are not modelled.

## Adding and saving

Import the file with the **Importer un projet** entry of the « ⋯ » menu. An import with the same identifier asks for confirmation before replacing its previous imported version or hiding the bundled version of the same project. When that project is open, the confirmation offers to export its current version first. Removing that imported project restores the bundled version, when it exists. Level and room outlines must be simple, with no crossing nor repeated edge.

Saving is local to the browser: no synchronisation between devices. Exporting the project keeps the dimensions and assumptions, not the current camera. Multiple levels are selectable; flights declared in `stairs` are rendered and block the way, but the walk camera does not climb them.

The export may include `furnishing: {version: 3, levels: {...}, sections?: {...}}`, with only the project's levels. Each level may declare up to 30 ordered `sections` (`{id, name}`, 1 to 60 trimmed characters, unique case-insensitively per level), and each furniture item's optional `sectionId` must reference an existing section on that same level. Each furniture list is validated. Versions 1 and 2 held up to ten variants: only the active one is read ([ADR-0007](adr/0007-subprojects-replace-variants.md)).

Every category-specific setting lives in the item's `params`, typed by its `kind`: `sofa`, `dressing` and `kitchen` take their shape object (a sofa's may add `upholstery: {seats, seatHeight, backHeight, armHeight, armWidth, headrests}`), `shower` takes `{tray, panels, panelSpans?, column?, floorFinish?}`, `tv` takes `{diagonalInches}` and `desk` takes `{base: "legs" | "lift", drawers}` (absent: four legs and a drawer unit), `cube-shelf` takes `{columns, rows, filling: "empty" | "records"}`, and `bed` takes `{headboard, legShape, legHeight, legColor, baseHeight, mattressHeight, beddingColor?}`. `kitchen`, `shower`, `wall-plate` and `cube-shelf` require `params`; the others may omit it. Giving `params` to another kind, or keeping a flat v1 field (`sofa`, `dressing`, `kitchen`, `showerTray`, `showerPanels`, `showerPanelSpans`, `tvDiagonalInches`) on an item, is rejected. A version 1 export or browser book is upgraded on read ([ADR-0006](adr/0006-furnishing-v2-params-by-kind.md)).

A furniture item of kind `dressing` may carry `params: {runDepth, runs, bays?}`, its runs like a kitchen's. `bays` (1 to 24) lists its frames as `{run, offset, width, open?, shelfDepth?, shelves, rails, drawers}`: `shelves` holds the height of each shelf's top face and `rails` that of each rail's axis, `drawers` holds `{bottom, height}`, all in metres above the piece's base and under its `height`. `open: true` leaves out the sides, top and plinth, as for a corner add-on, and `shelfDepth` shortens the shelves. A frame stays inside its run, clear of the others; one that starts in the corner shared by two runs belongs to the run it faces.

A furniture item of kind `kitchen` carries `params: {runDepth, runs, worktopHeight, worktopColor, slots, wallUnits?}`. Runs use `{length, turn?: "left" | "right"}`, with a turn only between runs. The overall `width`/`depth` must match the chain bounds. Each slot is `{kind: "sink" | "hob" | "oven" | "fridge", run, offset, width}` with a zero-based run index and metre measurements. An `oven` slot may carry `microwave: true` to render a microwave above the oven; absent or `false` leaves a plain upper cabinet. The option is rejected on other slot kinds. Optional `wallUnits` is `{bottom, height, depth}` in metres; it and the worktop must fit below the item's overall `height`. `color` is the front finish and `worktopColor` is an independent hex colour. Optional `worktopSurface` gives the worktop its own material, with the values of `surface` below.

A kitchen may add, all optional and in metres:

- `worktopThickness` (1 to 15 cm, 4 cm when absent), and `lowerDoor` on a `fridge` slot, the height of its lower door.
- `splashback: {heights, hob?: {height, width}, thickness, color, surface?}`, with one height per run, under the item's overall `height`.
- `island: {overhang: {start, end}, panels: {start?, end?}, legs}`, on a kitchen of a single run without wall units, splashback or tall column. A panel's value is `"front"` or `"worktop"`, the finish it takes; `legs` stands only under an overhang of 20 cm or more. At least 30 cm of units remain, and slots stay above them.
- `fronts` (1 to 48): `{run, offset, width, kind: "door" | "drawers", drawers?, heights?, back?: true}`. `drawers` (1 to 6) goes with `kind: "drawers"`; `heights` gives one height per drawer from the bottom, which together fit between the 10 cm plinth and the worktop. `back` puts the module on the back of an island. Modules of one side never overlap each other or a tall column.

A furniture item of kind `shower` carries `params: {tray, panels, panelSpans?, column?, floorFinish?}`, in metres. A span is `{length, from?: "right", swing?}`: `swing` (10 to 120 cm) hangs a glass flap at the panel's free end. The optional `floorFinish` tiles the shower floor: `{color, length, width (2 cm to 3 m), surface?: "satin" | "mineral", groutColor?}`, as a room's tiled floor. The optional `column` describes the shower column: `{headShape: "round" | "square", headSize (5 to 60 cm), height (head centre, at most the item's height), handShower (boolean), side: "back" | "left" | "right"}`. Absent `column` keeps the classic fixed column of earlier projects. What each value renders is described in [FURNITURE](FURNITURE.md#types-and-configurations).

A furniture item of kind `bed` may carry `params: {headboard, legShape, legHeight, legColor, baseHeight, mattressHeight, beddingColor?}`, in metres and `#rrggbb` hex colours: `headboard` (boolean), `legShape` (`"square" | "round"`), `legHeight` (0 to 60 cm), `baseHeight` (2 to 60 cm) and `mattressHeight` (5 to 60 cm), whose sum must stay within `height`, plus optional `beddingColor` for duvet and pillows. Absent `params` keeps the default generic bed.

A furniture item of kind `wall-plate` carries `params: {posts, targets?}`. `posts` holds one to five of `"socket"`, `"rj45"`, `"tv"`, `"cable"`, `"switch"` and `"shutter"`, from left to right seen from the front. `targets` holds one list of identifiers per post, in the same order: for a `"switch"`, the `lights` and `wall-light` items of its level it works; for a `"shutter"`, the openings whose shutter it works; empty for a post that commands nothing. An identifier absent from the level is ignored, and a share link leaves it out.

Any furniture item may carry `surface`: `"wood"` (grain and slight relief), `"stone"` (even, nearly smooth slate tone), `"gloss"` (lacquer or glass reflections) or `"mirror"` (silvered glass), applied to its `color` finish. Absent means plain matte.

## Optional sun

`solar` may contain `latitude` (−90 to 90), `longitude` (−180 to 180), `northAngleDeg` (clockwise from the top of the plan), and optionally `timeZone` (IANA, for example `Europe/Paris`), `label` and `instant`. The latter keeps the chosen date and time as a canonical UTC ISO string (`2026-07-01T10:30:00.000Z`). Older files without `instant` use the current time. No location is provided by default. Import validates these fields; angles are normalised to [0,360). The computation uses an absolute instant, the local date and time being converted with the chosen time zone.

Settings applied in the interface stay in `maison-atelier:solar:<projectId>` and override those of the file during local use. The export includes the effective configuration. The local preference `null` means the user chose to return to standard lighting, even if the original file contains a solar field. This data is never sent to the hosting server.

## Sharing by link

**Copier le lien** copies a fresh snapshot independently of the debounced address-bar update.
A received read-only project keeps its original URL. When solar coordinates are included,
the confirmation offers a local PNG instead. Copying the address bar bypasses confirmation
and may capture a previous state. If clipboard access fails, the current link is selected
for manual copying. If encoding fails, an owned project can still be exported as JSON.

The URL fragment has the form
`#p4:<base64url(deflate-raw(semantic pack))>`. The `p4` prefix isolates the format version (earlier `#p1:`, `#p2:` and `#p3:` links are rejected as an unsupported older version); the pack holds its own version, raised with every change of its bytes ([versions](ARCHITECTURE.md#the-share-link)). Each category writes its own `params` through a codec declared in its `model.ts`. The fragment never leaves the browser:
it is neither sent to the hosting server nor recorded in the history
(`history.replaceState`).

The link carries a **complete export document**: every sub-project of the house, with
its furniture on every level — never the current camera nor the navigation preferences. Two deliberate
differences from the exported JSON:

- **Renumbered identifiers.** Real identifiers (furniture, sections, levels, walls, openings, rooms,
  stairs, lights, surfaces, roofs, flues) are incompressible entropy; in the pack they become
  positional — `niveau-0`, `mur-0-1`, `conduit-0`, `section-0`, `meuble-0`, `groupe-0` — and are regenerated on
  unpacking. Kept: the project identifier, names (levels, rooms, sections), notes, description, source
  and sub-project identifiers. Unpacking then repacking a link yields the same bytes.
- **Quantisation.** Distances are rounded to the millimetre, angles to a ten-thousandth of a
  radian, colours are interned as lowercase 24-bit values; absent fields are not written. The
  error is below input precision. A vertex lying exactly on an edge may therefore move back by
  0.71 mm at worst: the containment tolerance in `src/model/geometry.ts` is one millimetre so
  that the unpacked project stays valid.

When a link is opened: the project owner sees their state compared to the link (nothing if
identical, a choice of three outcomes otherwise); a recipient opens the project read-only, in
memory only, and may add it to their projects — it then gets a new identifier and becomes a
normal imported project, documented above. A truncated or corrupted link loads the local
project with a warning, never blocking start-up.
