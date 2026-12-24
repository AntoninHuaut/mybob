# Trying a furniture arrangement

Interface labels are quoted in French, as the user sees them.

## Precise placement

To compare arrangements, duplicate the [sub-project](USAGE.md#sub-projects): each keeps its own furniture, and an Annuler/Rétablir (undo/redo) history per level during the session.

Shift+click pieces in the list or in the house, or tap them after **Choisir plusieurs**: a piece joins with its whole linked set, and a second press takes it out. From two pieces on, the panel under the list aligns their edges or centres on the first one chosen, as seen in Plan, and **Espacer également** distributes at least three pieces/sets between the two extremes, which stay in place. A lock or a collision with the building refuses the whole operation, and one operation is a single Annuler action. The same panel moves the chosen pieces to a section, new or existing, locked ones included. A press without Shift, or Escape, lets them go.

A dragged piece is attracted by walls and by its neighbours' edges and centres; Alt suspends it. **Affichage et réglages** adds an optional grid, off at start, with its step in centimetres, and the marks shown around the selected piece. None of these cross walls or change measurements.

In the **Meubles** tab, add a piece from the catalogue, then set its dimensions in centimetres. Custom pieces (`Meuble personnalisé`) accept dimensions down to 0.5 cm (5 mm) so thin panels, fronts or mats can sit flush without penetrating neighbours; typed presets keep the 5 cm minimum, except the wall plate (0.5 cm). The old Photo and merchant-link tabs have been removed: they generated no geometry.

Select a piece in the scene or in the list of present objects. Move it by dragging, enter a rotation, or use the arrows (1 cm, Shift: 10 cm). R rotates by 15°, Delete removes, Ctrl Z undoes and Ctrl Shift Z redoes. A complete drag is a single history action. Locking protects the placement.

Ctrl C copies the selected piece into the workshop clipboard for the session; Ctrl V creates an independent copy with a new identifier, unlocked and not linked to the original group. Pasting looks for a free spot in the original room and stays undoable. The system clipboard, text input and edit dialogs are not intercepted. The Dupliquer button stays available in the quick bar and in Autres actions.

The Ctrl Z/Y/C/V shortcuts use the key's logical character: Ctrl Z also works with AZERTY (`z` on the physical `KeyW` key). Delete works after Dupliquer without clicking the scene again. Arrows also act from the quick bar or the piece's row; they respect the path and do not cross a thin partition, even with Shift. Fields and dialogs stay protected. A locked member or a constraint that blocks dragging is reported once per gesture, without creating a false Annuler action.

A selected table offers **Chaises**: a count from 1 to 16 (8 by default), adjustable width/depth and gap to the top. Chairs face the table, are distributed along its sides and follow its rotation. The gap may be zero; it is not an imposed clearance. The Lier les chaises à la table option can be unticked. Nothing is added before validation; a wall or a physical overlap refuses the whole addition without moving existing furniture. A single Annuler action removes the new chairs.

Linking is on the Ensemble page, with the members' names. No piece is preselected in the menu to avoid an accidental link to the first one in the list. Ajouter à l'ensemble links at once; Ctrl Z undoes it. The selection bar shows « n liés » and its title lists the members.

## Furniture sections

Each level may define up to 30 ordered, named sections (`{ id, name }`, 1 to 60 characters, unique case-insensitively on the level). The list goes by room (from each piece's position) until **Sections** is chosen above it; that choice only shows when the level has sections. Sections organize the furniture list visually and do not affect 3D geometry, collisions, or `Ensemble` links (linked members may belong to the same section, different sections, or remain ungrouped). Locked pieces can still be assigned or moved between sections.

Deleting a section ungroups its pieces (`sectionId` cleared) without deleting any furniture, and every section create, rename, reorder, delete, or assignment is undoable as one Annuler action. `Dupliquer`, `Ctrl+C`/`Ctrl+V`, `Chaises`, and `Ajouter une TV dessus` inherit the source piece's section when it exists on the target level. `Déplacer vers…` keeps the section on same-level moves; across levels it matches an existing section on the destination level by case-insensitive name, or leaves the piece ungrouped if none matches.

Additions and duplications look for a free spot in the chosen room. If there is not enough room, no piece is added and the input box stays open. Dragging stops on contact with walls, glazing and lintels, including after a pointer jump. Entered rotations, dimensions and positions are refused if they make the piece penetrate the building or exceed its outline/ceiling. On the ground floor of a house with a plot, the plot replaces the outline: a piece may stand outside (a heat pump's outdoor unit, a garden bench), reached through an opening or typed in, and stands at the ground floor's level, not on the terrain or a terrace. Conflicts between pieces and clearance envelopes stay diagnostics, so that you can for instance test a chair under a table. Overlap checks inspect the real 3D sub-volumes of kitchens (base units, wall units, tall columns), seating (seat vs backrest on chairs and stools) and tables/desks (top, legs and desk pedestal), so seating tucked under an overhang only flags a conflict when its seat or backrest actually hits the top or a leg. A piece that lands by itself (added, duplicated, moved to another room) also avoids the stairs, the floor openings and the other pieces, with every member of its linked set; the ceiling is read under its solid parts, so a kitchen fits a slope its columns and wall units clear.

When an increase in width/depth is blocked by the building, the change moves the centre towards the free space, within half the increase on each local axis. The side touching the wall stays touching, within geometric tolerance. A rotation or position explicitly edited is not corrected automatically. The shift keeps linked sets rigid and respects their locks and obstacles. If no local position allows the requested dimensions, the input stays refused; the building is never resized and the piece is never moved to another room. The whole change is a single history action.

The **Déplacer vers…** button of the selected piece's bar lists the rooms of every level (grouped by floor on multi-level houses, current room disabled) and moves the piece (and its linked set, rigidly) into the chosen room or level, with every dimension untouched (`furniture/roomMove.ts`). It takes the free spot of that room nearest to where it was; walls, glazing, lintels, stairs and floor openings still apply, clearances do not. A refusal says why: too big for the room by N cm even turned, room occupied by other pieces, no valid spot, or a linked piece that would not fit. A locked piece does not move.

When the selected piece's back stands against an interior partition (parallel to it, 10 cm off its face at most), the same dialog offers **Retourner contre l'autre face de la cloison**: the piece, and its linked set, turns half a turn around the point of the partition behind it, so it stands against the other face with the same gap and the same dimensions. Walls, glazing, lintels and the outline still decide on the other side; a refusal says so. One Annuler action.

A drag sweeps the piece along its path, so a fast pointer never jumps a wall. When the pointer goes over another room that the sweep cannot reach, the piece waits at the wall and a translucent ghost shows where it would land: the valid spot of that room nearest to the pointer (`dropFurnitureInRoom`), searched again every 5 cm of pointer travel. Releasing lands it there, one Annuler action; bringing the pointer back into a reachable room removes the ghost. The building, the stairs and the floor openings are mandatory there; overlapping another piece stays a diagnostic. An interrupted drag (window blur, cancelled pointer, mode change) never lands. Invalid positions imported from older files are not silently moved. They stay flagged and can be dragged out of the wall. The Position field moves a piece directly into another room; dragging respects the obstacles on its path.

Distances start from the centres of the four faces. Clearance and opening envelopes are adjustable; intersection and swing warnings are conservative geometric aids, with no regulatory certification. A door swing warning names the door by the rooms on each side of its wall, the furniture's side first, or as the exterior door of its room. The theoretical delivery module accounts for neither tilting, nor packaging, nor turns along the path; it is no longer exposed as a placement warning. Clearances are optional, with no value imposed when adding. Each leaf of a double door sweeps its own half. A piece standing in a flight of stairs (solid down to the floor, or, when open, below its stringers or against a newel), or over a stairwell or a hatch, gets a warning.

During placement, only the distances to obstacles are shown (« Écart »); the piece's dimensions stay available in its card. Besides the four axes towards the walls, the selected piece gets a real dimension (closest points of the footprints) to each neighbour outside its linked set within 1 m — at most three. Members of the same linked set (table + chairs) are never dimensioned against each other: the set moves as one block. Gaps ≤ 2 cm stay hidden.

Arrangements are saved locally per house and per level. The project export includes the furniture. A save error is reported if local storage is unavailable or full. Keep an export to transfer or back up the work.

In **Navigation**, next to the view tools, set a seated/standing eye height, hide obstructing façades, enable a cutaway, or pick a free floor point to start a walk there. This change of viewpoint does not simulate an automatic walk through the rooms. Full volumes and their collisions are restored during the walk.

House areas that are still uncertain stay flagged in the model's notes. Furniture does not improve the precision of the original plans.

## Types and configurations

The thirty-eight categories are grouped by family in the catalogue (`FURNITURE_CATEGORIES`): Salon, Repas et cuisine, Chambre et bureau, Salle de bain, Électricité et lumières, Chauffage et équipements, Véhicules and Autre. Two more families, Portes et fenêtres and Escaliers, hold parts of the plan ([USAGE](USAGE.md#drawing-the-plan)). A new piece takes its category's usual size; an electrical panel hangs 1 m up. **Électricité et lumières** offers the wall plate as ready-made variants (Prise simple, Prise double, Interrupteur, Commande de volet, Prise RJ45, Prise TV; controls 1.06 m up, sockets 26 cm), and the **Plafonnier**, which is not a piece of furniture but a light of the plan ([USAGE](USAGE.md)). Its wall pieces go flat on the free wall nearest to the pointer, facing the room; a door, a window or another wall piece moves them along. Furniture standing there does not: a socket may sit behind a sofa. Select a sofa then choose its shape: straight, corner with a return backrest, or open chaise longue. The side is described looking at the sofa from the front. Overall dimensions stay width, depth and height; the main body and the return width define the void of the L. Collisions use the two occupied parts and leave that void free for a table. A corner or chaise sofa may tick **Coussins, appuie-têtes et accoudoirs rembourrés** to describe a named model: the body's seat count, the seat, back and arm heights, the arm width and the headrests. It then gets one seat and one back cushion per place plus one for the return, an adjustable headrest above each when ticked (all in the same pose, so their row has no gap), arms as deep as the body whose pad overhangs the seat and dips towards the front, one cloth all over and recessed feet instead of wooden legs; a chaise's seat stands inside its arm, a corner keeps a backrest along its return. Unticked, the sofa keeps a simpler shape on wooden legs, its seats and back cushions about 80 cm wide.

**Véhicules** holds two cars at their real size, an electric Fiat 500 (warm grey) and a 2018 Ford Fiesta (black), to check a garage or a parking space. Only size, placement and body colour are set. They carry no maker's logo.

A desk stands on four legs or on the two telescopic columns of an electric desk (**Piètement**), with or without its drawer unit (**Caisson à tiroirs**); a desk of an earlier project keeps its four legs and its drawers. **Fauteuil de bureau** is a generic model with armrests on a five-star base with castors: only its dimensions and colour change, and its seat rolls under a desk. **Étagère à cases** is a grid of open compartments, up to 12 columns by 8 rows, empty or filled with records (**Contenu**); **Platine vinyle** and **Hotte**, its flue included, are separate pieces to place on or above another one, and to link to it.

A walk-in wardrobe is described as a sequence of runs: a common depth, then for each run its length and the angle that ends it (left, right or end). One run is enough for a straight wardrobe, two make a corner, three a U, and so on up to twelve. Overall width and depth are computed from the runs and are not entered. Runs share their corner and the inner void stays free, for instance for a seat. By default each run is drawn as one open frame with a shelf and a rail. **Aménagement intérieur** describes the real frames instead (`bays`, [project format](PROJECT-FORMAT.md)): the first **Ajouter un caisson** turns each run into a frame to adjust, the next ones fill the free width, or halve the widest frame when none is left; an added run comes with its own frame. Each frame has its run, position and width, the heights of its shelves and rails, the bottom and top of each drawer (`10-27 ; 28-45`), an optional shelf depth, and **Sans côtés ni dessus** for a corner add-on. A change that leaves a frame out of its run or the height is refused; removing a run takes its frames along, and removing the last frame gives the plain ones back.

Base fronts respect sinks and hobs and divide free spans into balanced panels around 60 cm wide with a 2.5 mm reveal. Short margins join adjacent fronts. These divisions are illustrative; **Façades et joues** fixes the ones that matter (below). The countertop stays continuous and upper units have no inferred doors. A kitchen uses the same run chain and corner convention as a dressing. Enter run lengths and depth in centimetres; the overall footprint follows automatically and its inner void stays free. Set the worktop height, the overall height (including tall columns), the front colour through Teinte du volume, and a separate worktop colour and **Matière du plan**. Optional wall units share a bottom height, height and depth. Add sink, hob, oven-column and fridge-column markers with a run number, offset from that run's start and width. An oven column offers **Micro-ondes au-dessus du four**, off by default; a fridge column may state the height of its lower door. The two appliances have separate fronts and the cabinet ends behind them to avoid competing surfaces. Slots must fit on their run and may not overlap on the same run. The Cuisine group also offers **Tabouret haut**, a counter stool on a black metal frame with a footrest, its bucket seat in Teinte du volume. A sink has a real bowl cut through the worktop, with a drainer when it is wide enough; hob zones, oven doors with their control strip and the two doors of a built-in fridge are drawn. Everything travels with JSON exports and share links. These are simplified volumes and equipment markers, not a reconstruction of appliances or photo textures. Removing a run removes what stands on it.

**Crédence** runs a strip up the wall behind the worktop, with one height per run (0: none), its own thickness, colour and material, and an optional taller panel centred behind each hob. It stops at the tall columns.

**Îlot** turns a kitchen of a single run into an island: fronts on both sides, and a worktop reaching past the units at either end, where a stool slides in. An island has no wall units, splashback or tall column, and its equipment stays above its units.

**Façades et joues** (« Avancé » when adding) holds the worktop thickness (4 cm by default); the finish of an island's end panels and the legs under its overhangs of 20 cm or more; and the front modules. A module is a door or a stack of one to six drawers or pull-outs, at a position and width along its run, on the back of the island when ticked. Drawers share the height unless each gets its own, from the bottom up; the top one then takes what is left. A module stands clear of an inside corner and of an island's overhangs. Between modules, fronts keep dividing the free width by themselves.

Kitchen base units and tall columns share a continuous straight plinth down to the floor,
10 cm high and recessed 4 cm from the run's edges, including the exposed back of an island.
Small runs clamp that recess to a quarter of their length or depth. The plinth uses the cabinet
finish; worktop and appliance heights, overall dimensions and placement stay unchanged.

A shower is described by two independent settings: the tray height in centimetres, where 0 gives a walk-in shower without a tray, and the sides carrying a glass panel (left, right, front, back). A ticked side takes an optional length in centimetres: a panel shorter than the side leaves the rest open, which is how a walk-in shower keeps its entrance (left and right panels start at the back where the shower head is; front and back panels start from the left or the right as chosen). A blank length keeps the whole side, so earlier projects and links do not change. Geometry in `furniture/categories/shower/panels.ts`. The « Très proche d’un vitrage » warning only counts a shower's tray, glass panels and shower column; the open air above the tray never triggers it, while overlap and ceiling checks keep the full volume. The shower head is at the back of the volume; rotating the shower changes the wall. A shortened panel may carry a **Volet battant**: a glass flap of 10 to 120 cm hinged at the panel's free end, like a fixed panel plus a pivoting flap (110 + 30 cm). In the visit and the headset it starts open at 90° into the shower, so the entrance is free; E, a click or the controller's trigger swings it shut and back, and the collision follows it. Plan and Vue 3D show it open; the « Très proche d’un vitrage » check counts it closed, in line with its panel. **Sol carrelé** lays tiles on the shower floor instead of the plain tray, with the room floors' tile engine (size, colour, **Satinée** or **Mat minéral** finish, and an optional joint colour, otherwise matched to the tile): a 0 to 1 cm tray then gives a flush walk-in floor that stays 4 mm above the room floor, under the square central drain. Sanitary volumes are simplified markers: replace the proposed measurements with those of the real model.

The shower form also describes its column, so a named product renders as itself. **Pommeau** chooses a round or square rain head, **Dimension du pommeau** its size (5–60 cm) and **Hauteur de colonne** the height of the head (the column tops out there); **Côté de la colonne** moves the column to the back, left or right of the tray, and **Pommeau à main sur barre** adds a thermostatic mixer, a hand shower on its slider and the hose. The arm holds the head 46 cm from the wall, or less on a shallow tray. A stated head size is clamped to the tray, so shrinking a shower never pushes the head through the glass; the column and the head count in the « Très proche d’un vitrage » check. A shower without column settings shows a plain bar with a square head of 22 % of its width at 92 % of its height.

A **Prise ou interrupteur** is a wall plate of one to five posts, drawn in its settings as seen from the front. Click a post to change its type or to take it off, **+** to add one on the right: power socket, RJ45, TV socket, cable outlet, light switch or roller shutter control. Its width follows the number of posts, 71 mm apart, and can still be typed. The mechanisms are drawn on its front; Plan shows one symbol per post in front of the plate, larger than the plate is deep.

Under the plate, the chosen **Interrupteur** shows the lights it works, and a **Commande de volet** its roller shutters, in the visit and in Vue 3D ([USAGE](USAGE.md)). **Relier en cliquant une lampe** (or **un volet**) rings each of them in the house: a click links it to the post or unlinks it, a dashed line joins the linked ones, Escape ends. **Choisir dans une liste** does the same by room, without the pointer. Several posts may share a light or a shutter. A post linked to nothing is « Non relié ». A plate only works its own level, and a link goes with the light or opening it named.

An **Applique** is a wall light, hung 1.80 m up by default, indoors or, like any piece, outside around the ground floor. It lights the room it faces, or the garden, more weakly than a ceiling light, and is switched like one: by the posts linked to it and by **Éclairages**.

A level holds up to 400 pieces.

Mounting height is relative to the finished floor. The Ajouter une TV dessus button of a TV unit places a television at its top height. Proposed dimensions are to be replaced with those of the real model.

The floating controls on the selected piece rotate by −90°, −15°, +15° or +90°, in plan and in 3D. The same constraints and history apply: a rotation that penetrates a wall is refused.

This bar also gives access to Dupliquer and Retirer, without opening the settings. While dragging, magnetism sticks the piece to walls and aligns centres/edges with other pieces; holding Alt suspends it for that gesture. Every action is undoable. The bar wraps onto several lines on a narrow screen. Clicking outside the piece in the scene, or Escape even with a button focused, clears the selection and its green outline. Ctrl Z / Ctrl Shift Z work with no piece selected and with focus on a button; fields and dialogs keep their own editing.

3D navigation uses left drag to rotate, right drag to pan and the wheel to zoom. Plan also pans with a simple drag and zooms with a pinch on a touch screen. Every control has an icon that distinguishes the button. Right-drag panning sensitivity was brought back to the normal Babylon value after the regression of the previous pass.

## Navigation and editing

ZQSD / WASD moves the 3D or Plan view in screen directions, at a speed adapted to the zoom. Shift speeds up. Clicking in the view gives it the keyboard; form fields and menus keep their keys. Arrows move a selected piece, or the view with no selection.

A single click selects and offers the quick rotations. A double click in the scene opens its settings in the side panel, in place of the list. The Modifier button gives the same access from the keyboard. Inputs and focus stay in place when a change is applied.

Straight seats and upholstered return seats and backs have rounded edge bands and a shallow crown within the existing occupied volume. Sofa depths are entered from the back: depth of the main body, then total depth on the extended side. No subtraction is asked. The local diagram shows these two lengths and the return width. L-shaped seats and bases use continuous volumes, with no hole at the junction.

The add and edit forms show a proportional footprint for sofas, tables and ottomans. The arrow marks the front. During incomplete numeric input the last valid outline stays visible. Material samples use the chosen tint and local wood or stone albedo under fixed light. The gloss stripe is illustrative. Neither preview changes the arrangement.

Teinte repaints the piece, live while the colour is picked, locked or not: colour is not geometry. **Matière** works the same way: Uni mat (default), Bois, Pierre ou ardoise, Brillant ou laqué, or Miroir. Wood adds a laminate grain along the piece (pale pore flecks, fine dark fibres, soft darker bands) and stone an even pale tone, nearly smooth, with faint slate cleavage in patches, both tiled once per metre with each piece on its own spot, so neighbours never match; the chosen colour stays their average tone; gloss lowers the roughness and adds a clear coat; a mirror reflects the surroundings approximately, barely tinted by the colour. In Visite, an upright Volume sur mesure block in Miroir reflects the actual room, one mirror at a time: the nearest in sight, except without a dedicated graphics card, at reduced quality and in a headset. Plan view stays flat. An untouched control keeps the stored hex spelling, since the browser reports lowercase. Changing a straight sofa into a corner or chaise longue uses the displayed total depth for the return; going back to a straight sofa keeps the body depth. Measurements left untouched keep their original precision. Unticking the lock immediately makes dimensions and position editable.

A TV is first entered by its diagonal in inches, in 16:9. The case and feet are estimated; Dimensions exactes corrects width, depth and height. A manual change of width/height removes the associated diagonal, so as not to keep an indication that has become wrong. Older televisions with custom dimensions stay compatible.

## Furniture sets

In a piece's settings, Ensemble picks its partner. Linking keeps the current positions. Moving or rotating a member transforms the whole group, with a common stop against walls and a single Annuler action. A locked member blocks transformations that would move it. Séparer les meubles makes the set independent again. Dimensions stay individual. Ajouter une TV dessus creates the television and links it to the TV unit automatically.

Plan view cuts walls at 1.20 m by default and draws windows and bays in cyan at their real positions. Furniture keeps its visible volume, including wardrobes and TVs; an explicit cutaway chosen in the settings keeps priority for walls.

The DOM controller tests use Happy DOM (no graphical browser) to check the stability of menus and inputs, form conversions, inches and opening the editor. The Babylon NullEngine tests cover geometry, groups and navigation; they do not validate GPU rendering on the user's machine.

## Settings and discreet controls

Modifier opens the piece's settings in the side panel, beside the house. The first page holds its size, shape and look; Placement, Ensemble, Avancé (name, section, lock, clearances and opening) and the long fields of a kitchen or a dressing have a page each. Every change applies at once, as one undoable step. A refused one leaves the house as it was, puts the field back and says why under it; frames of a dressing that no longer fit are refused the same way, never dropped. « Revenir au départ » appears once something changed and restores the layout found when these settings opened, as one step too. Selecting another piece shows its settings; removing the piece closes them. On a phone the panel opens under the house.

The selection bar is now compact and docked at the bottom of the view; it no longer follows the piece and does not hide its movement. Navigation is a separate panel, next to the view tools, for camera settings.

During the walk, aiming at a piece less than three metres away then pressing F opens its settings. Walls and doors stop the aim; E keeps control of doors. The walk is paused and the mouse released during editing. After closing, Reprendre la visite or a simple click in the view recaptures the mouse; a request refused during the cool-down window that follows Escape (Chromium) is retried automatically once, and only a second failure shows the message.

## Rendering resources

Furniture bodies merge into one triangle mesh per used finish, preserving their root,
identifier, picking and collision shape. Materials are created only when used, shared by
role and exact colour channels (without hex rounding), reference counted, and released with the final owning visual. Moving or
elevating an unchanged piece reuses its meshes; dimension/shape/colour edits rebuild it.
Ghosts use the same finish cache and remain non-pickable.

The 3D finishes use PBR: finish roughness 0.6, fabric 0.95 with a shared 512² plain weave
(tone and relief, 3 mm yarns, 40 cm tile, the chosen colour as its average), wood feet the wood finish, linen 0.9, metallic handles 0.35, chrome 0.16 and ceramic 0.12. Seats, sofas and ottomans wear the weave, sanitary ware the ceramic, unless a Matière is chosen. Plan uses a lazily shared StandardMaterial
counterpart with the previous diffuse/specular palette, alpha and face-culling policy. Counterparts are released on return
to 3D. Box parts have a 4 mm chamfer, reduced to one fifth of the thinnest dimension for
small parts; curved parts come from `categories/shapes.ts`; L-shaped upholstery keeps its closed continuous polygonal solids.
The cushions of a straight sofa and of a detailed corner or chaise sofa (`sofa/cushionMeshes.ts`, 450 and 408 triangles), the duvet and the pillows (`bed/beddingMeshes.ts`, 1,798 and 418) are cloth simulated in Blender. `categories/packedMesh.ts` fits them to the piece's exact size: seams and folds keep their width, only the flat middle stretches. Each vertex also carries the shade at the bottom of its fold, because the visit lights every direction evenly and would hide the folds. A bed without bedding settings is shown made, in its own colour. `node scripts/blender/build-meshes.mjs [sofa] [bed]` rebuilds them; it needs Baku's `ba` command (headless Blender), which neither the build nor CI uses.
Details a few millimetres wide on a flat front (the outdoor unit's guard and fins, the electrical panel's breakers)
are drawn with `c.drawing` rather than modelled: seen from the garden they are thinner than a pixel, and
geometry that thin shimmers when the view turns while a mipmapped texture averages out.

One non-pickable contact mesh per piece follows its occupied convex footprints, including
L-shaped voids. It shares a generated alpha tile, sits 2 mm above its room's finished floor,
and follows translation/rotation without following the piece's optional vertical elevation.
Plan disables it. Body meshes also enter the sun's caster list; furniture revisions invalidate
the cached shadow pass and walk aim after setItems and live placement.

Measured repository benchmarks, each with one default piece of every kind:

| Fixture         | House meshes before / after | Furnished meshes before / after | Materials before / after | Vertices before / after |
| --------------- | --------------------------- | ------------------------------- | ------------------------ | ----------------------- |
| Large benchmark | 266 / 124                   | 438 / 241                       | 113 / 25                 | 14,565 / 23,621         |
| studio-demo     | 70 / 38                     | 192 / 105                       | 107 / 19                 | 5,746 / 14,802          |

Furniture bodies alone fall from 122 meshes/98 materials to 47 meshes/9 materials; contact
footprints add 20 meshes and one material. Real chamfer strips and corner triangles add
8,784 vertices; contact quads add 80. This deliberate appearance cost has an explicitly
reviewed vertex budget with the same 10% headroom. Mesh/material ceilings are lowered to
the final counts plus 10%. NullEngine resource counts do not measure GPU frame time.

Curved shapes and the Équipements family then brought one piece of every kind to 81 meshes and
19 materials, and the furnished scenes to 40,511 (large benchmark) and 33,495 (studio-demo)
vertices. Drawing the thin details of two fronts added three materials, one per drawn face (22), and
brought the vertices down to 38,740 and 31,208, for the same 81 meshes. The wall plate adds two meshes and two
materials, and the wall light two more meshes and materials. The office chair, cube shelf, turntable and hood, with the redrawn tables, desk and storage, bring one piece of every kind to 100 meshes and 32 materials, and the furnished scenes to 48,467 and 40,935 vertices. The two cars add 15 meshes, 7 materials and about 18,100 vertices, for 66,593 and 59,061; a scene without a car pays nothing. Simulated bedding and the redrawn stoves and fireplace add one mesh and about 5,000 vertices, for 71,621 and 64,089, and no longer need one of the materials. The ceilings in `tests/scene-budget.test.ts` sit just above these counts.
