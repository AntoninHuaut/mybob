# Exterior (V2)

The terrain is an optional `site` field of the imported project. The engine contains neither plot coordinates nor hardcoded personal geometry. The public build still excludes the personal file; importing the house remains an operation local to the browser.

## Sources and precision

The terrain comes entirely from the project data: `boundary` describes the plot outline, `declaredArea` keeps the area stated in the reference document, and `elevation` sets the terrain height relative to the level's floor. The area computed from `boundary` is shown separately from `declaredArea`; a gap between the two signals an approximate entry and is never corrected by resizing the plot. These coordinates are not a land survey.

The terrain is flat by default. A project may declare lower points near a boundary or a lowered room: these slopes, banks and ramps stay simplified. Surfaces express the intent of the garden; their joins are indicative. `gravel` covers a gravel or "tout-venant" drive, `path` a footpath, `lawn` makes the default ground explicit, and `terrace` is a slab, or decking boards with `finish: 'wood'`: flush with the ground, or raised by `height` (0 to 1.5 m), with vertical sides down to the terrain. Overlapping surfaces stack lawn under gravel and path, under the terrace, a few millimetres apart, so an overlap shows the higher kind instead of flickering. The visit stands on a raised terrace: the ground under a point outside the house is the terrain plus the highest terrace slab covering it (`groundElevationAt`), and the 20 cm threshold assistance climbs onto it.

Hedges have a round crown and round ends, over which clumps of foliage swell, darker in their creases and at their feet (`hedgeSegment`). Shape and texture offset are the same on every load, and never leave the box given by the declared height and thickness.

`boundaries` declares linear garden elements: `wall` (rendered in the façade render, 20 cm thick by default), `fence` (a see-through wire panel, alpha-tested from a generated 5 × 20 cm grid, 5 cm chain-link diamonds or slats depending on `infill`, in `color`, between opaque posts at most 2.4 m apart; 4 cm by default, the posts' width), `hedge` (a block of generated foliage: soft colour patches over a 4.7 m tile and faint leaves in a 0.43 m detail map, so that the shape shows through, two scales that never line up so a long hedge shows no repeat, uploaded only for a plot with a hedge; 60 cm by default) and `gate` (exactly two points, its two posts: a leaf hinged on the first post that the visit opens and closes like a door, with E, a click or the headset trigger, swinging a quarter turn towards `(-dz, dx)`, where `(dx, dz)` runs from the first point to the second; closed, it bars the way). Each is an open polyline of at least two distinct points inside or on the plot, with a height above the terrain (0.1 to 4 m) and an optional `thickness`. Each segment fills a box centred on the line and lengthened by half the thickness at both ends, so corners close; each later segment of a run sits 2 mm lower, so the overlapping corner tops never share a plane and cannot flicker, and two separate solid boundaries of equal height that meet or cross get the same 2 mm tie-breaker; fences and gates meeting at the same point share one post so coplanar posts cannot flicker; put the points half a thickness inside the plot edge to keep the element on the plot. A fence or a gate may set `infill: 'slats'`: horizontal 12 cm slats with 2 cm gaps (PVC or wood claire-voie), in a lighter grey, instead of the wire mesh; they shade the garden as a solid panel, since their gaps are finer than a texel of the sun's shadow map. Boundaries collide in the visit (a hedge through an invisible plain box, `site-boundary-solid:<id>`), cast sun shadows, and show in Vue 3D — coupe and maison fermée — and Visite. The garden materials are created only when a plot uses them. Share links carry surfaces and boundaries from pack revision 8, a fence's infill from revision 9; earlier links stay readable.

The roof is described by `roofs`: vertices, planar faces and gables. The format accepts several slopes, hipped joins and any eaves and ridge heights; their projection must cover the roof envelope with no hole nor overlap. A recessed entrance is covered. The covering's edges are read from the faces and trimmed as described in [Roof edges and façade trims](#roof-edges-and-façade-trims); framing is not represented. The declared pitch is not reproduced exactly: it stays indicative and is not presented as a verified dimension.

« Toit », in « Modifier le plan », generates `roofs` over the top level's outline (`src/model/roofGenerate.ts`): the eave height is measured at the wall outline, every slope takes the chosen pitch, and the ridge of the main wing runs along its long side, along the side its biggest wing joins, or along the chosen axis. The outline must be rectilinear and aligned with the plan axes; it is split into disjoint rectangles, largest first, one `SiteRoof` per wing (`toit-1`, `toit-2`…). A wing joining the long side of a bigger wing, and no wider than it, runs its ridge across that side and reaches into it, with no end face there; each wing's faces keep only the part above the other's roof, so the coverings stop at the valleys and nothing of one shows inside the other (a face cut at a valley comes in convex pieces). A wing that cannot join that way keeps its own end at the junction. « 2 pans » gables each free end, « 4 pans » hips it (a wing too short for its hips keeps gables), and any free end may differ (`ends`, keyed `<wing>-<side>`: a hip on a gabled roof, a gable on a hipped one; read back from the gables and hips), « 1 pan » rises towards the top or left of the plan with three vertical gables and needs a rectangle. The two overhang fields extend the covering in its original planes while leaving vertical gables and the attic geometry at the walls. New roofs start with 40 cm at the eaves and 20 cm at the gables; hip ends use the eave overhang. The same covering casts solar shadows. The settings are not stored, except the roof's `thickness`: the panel reads them back from the geometry (`inferRoofSettings`), and reads generated overhangs against the top outline. A hand-written roof opens with approximate type, pitch, ridge and eave and zero overhang fields; changing a setting replaces it. Rebuilding keeps each roof window the new roof can still carry, on the wing whose slope is highest at its centre, and places each dormer again (below) with its size, then with a default depth and wall height if those no longer fit; the notice counts what went. The attic ceiling runs parallel to the covering, `thickness` below it square to the slope (thickness × √(1 + rise²) vertically): when that ceiling's eave stands below the top level's ceiling, that level's `ceilingSlopes` are replaced by slopes at the roof pitch; with the eave at or above the ceiling they are removed. A one-wing roof gives one slope per eave line. A roof with wings gives one slope per visible piece of each face: the face's footprint minus where another wing's roof stands higher, as convex `extent` polygons. Under each wing the slope stops where that wing's roof stops, and over a junction each point takes the slope of the roof above it, so the ceiling follows the valleys with no flat patch.

A slope may carry dormers in `dormers`: a footprint, `wallId` pointing to the back wall, and an optional `slope`. The back wall stays a wall of the level it crosses (`exterior: true`, parallel to the sides of the footprint): it alone carries its height and its window, like all other joinery, and it is the only wall allowed to exceed its level's ceiling height — it is the one that pierces the covering. Rendering cuts the slope over the footprint, from the inner face of the wall to its outer face, then builds the two rendered cheeks, the dormer's roof in covering material, and the dormer front: the back wall above the slope, in render, opened for the back wall's own windows. Without `slope`, that roof meets the main slope at the back of the footprint; with `slope` (rise per metre of setback), it meets it inside the footprint. Its front edge starts at the top of the back wall, lifted when needed so that it stays 2 cm above the wall's top across the wall's thickness: a flat dormer roof would otherwise share the wall top's plane and flicker. Validation refuses what the engine cannot render: a footprint outside a single non-vertical slope, a slope that tilts along the dormer, a back wall that does not exceed the covering, a pitch with no possible junction. The dormer roof pitch is often undimensioned on plans: omitting `slope` then follows the drawing.

« Toit » places a dormer over the top level's exterior wall that runs along the eave (`src/model/roofDormer.ts`): the slope must fall straight towards a side of the plan, and the eave must stand at least 30 cm below that level's ceiling, since a dormer lights an attic. The wall is cut at the dormer's sides, kept 5 cm plus half its thickness clear of its ends, and the middle part becomes the back wall, flush with the façade: it rises to the level's ceiling height and carries a window 80 × 100 cm (90 cm sill) unless the dormer is too narrow. The footprint runs from that wall's inner face towards the ridge, 120 cm wide; the rear cut must reach where the underside of the roof clears the flat ceiling. The default allows 10 cm above that clearance and the wall top where there is room before the ridge. The ceiling slope parallel to the wall and nearest to it gets a gap over the footprint's width, and so does every piece of the same face. Behind a recessed dormer, the eave wall still follows the original slope so it cannot block the window. Deleting a dormer closes the gap and joins its wall back into the eave wall (a back wall with no wall in line, hand-written, is deleted); moving or resizing it removes it and places it again. Rendering stops the slope's opening 5 mm short of an eave it touches, since earcut cannot cut a ring on the boundary; the strip hides behind the dormer front, and on a one-storey house that front opens for its own level's windows.

A slope may also carry roof windows in `windows`: a centre in plan, a horizontal width and a height measured along the rafter. A roof window belongs to no wall: rendering opens the slope and sets the frame in the slope's plane, at its height from the section. The printed width is read horizontally, the height along the rafter; the depth position is not read on the horizontal plan but on the section, and that is what tells a skylight apart from a vertical bay set against the eaves. Frame, glazing and mullion follow the roof in visibility and shadows; the glazing sits 6 mm back under the covering and no vertex leaves the slope, so the rafter hides the window wherever it hides the covering. Validation refuses what the engine cannot place: a window outside a single slope, a vertical or horizontal slope, a window that overflows or touches an edge of the slope (5 mm inset), a window smaller than the model's profiles (10 cm). A roof window stays a covering opening: neither a roof hatch nor flashing is represented.

A roof may carry `vents`: a `slate` vent (24 × 20 cm) or an `outlet`, the larger hood of a ventilation duct, placed by its centre in plan. Vents stand on one slope and follow the same placement rules as roof windows, without piercing the covering. « Toit » keeps those the rebuilt roof can still carry. The tool **Toit** places them, as **Chatière** or **Sortie de ventilation**.

Exterior colours come from the site's colour fields, with no certified colorimetric value. Interior faces stay white. A solid exterior leaf (front door, garage door) takes its own joinery material, which reflects the sky in every view instead of the room.

## Roof edges and façade trims

These parts are drawn, never written to the project: no dimension of the plan changes.

`src/scene/roofEdges.ts` reads the edges of all the `roofs` together. An edge shared by two slopes is a ridge, a hip or a valley; an outer edge is an eave when the slope falls towards it, a verge otherwise. An edge under or against another slope gets nothing. Overhangs come from the plan only: where the roof is drawn flush with the walls, the covering just passes the render by 3 cm. An eave stops higher when a window stands under it, and eaves on both sides of a hip drop by the same height so that their corners meet. The wall bands stop under the covering so extended.

`src/scene/exteriorDetails.ts` draws the parts: boxed eaves with a white fascia and a boarded soffit, moulded gutters hung on the fascia and mitred at corners, one downpipe per gutter (two past 9 m) at a corner of the ground-floor wall and at least 25 cm from an opening, joined to its gutter by a swan neck, overlapping slates hung on the gables along the verges, ridge caps in the roof's colour, a narrow zinc line in the valleys, and a crown with a rain cap on each stack. Aligned eaves of two roofs share one gutter. An eave flush with its wall has a zinc gutter standing on the last slates instead, whatever `gutterColor` says, and its water turns the corner: a zinc elbow and a hopper head on the gable, then the downpipe, when the gable leaves 24 cm before its first opening. `gutterColor` colours the hanging gutters, the downpipes and the hopper heads.

On façades, every window with a sill gets an exterior sill. `surroundColor` adds a 20 cm band around each opening, turned into the reveal, narrower near a corner or another opening; `shutterColor` adds roller shutters to windows and sliding windows: guide rails and the last slat when raised. They are lowered and raised from the wall above the opening ([USAGE](USAGE.md)), on every level whose openings show outside; an opening with `noShutter` has none, and a french window has one only with `shutter: true` (« Volet roulant » in « Modifier le plan »). Both are absent by default. Openings of the upper levels shown from outside get the same trims. Where an upper storey stands out over a recessed entrance, its underside takes the façade render.

All trims share one material and carry their colour in the vertices: one mesh per wall (`facade-trim:<wallId>`, cut with its wall) and one for the roof (`roof-trim`). After building, the viewer merges the still façade and roof meshes that share a material (`mergeStillExterior`), so an exterior with its trims costs fewer draws than the bare one did. The roof's trims cast no shadow: the covering's edge casts the eave's.

Reference documents are used to check openings and interior volumes. No fence or planting is invented: only declared surfaces and boundaries are rendered. Every ground texture is deterministic and generated locally, with no image download.

## Editing in the app

« Modifier l’extérieur », in Plan, draws and edits `boundary`, `surfaces` and `boundaries`, and sets the house's colours, surrounds and shutters, and the colour of a fence or a gate (`src/model/siteEdit.ts`). Drawing the plot on a house without `site` creates it with `elevation: 0` and `notes: []`. Each edit is checked like an import: the ground floor fits in the plot, surfaces stay inside it and limit points inside or on its edge. A new terrace starts 15 cm above the terrain; each limit type starts at its usual height (hedge 1.60 m, fence and gate 1.50 m, wall 1.80 m) and the kind's default thickness. `declaredArea` is set in the plot's panel; `notes` have no field and stay as imported.

## Optional format

```ts
site?: {
  boundary: [number, number][]; // x/z, in the ground-floor frame
  elevation: number;           // flat terrain, relative to the ground floor
  declaredArea?: number;       // plan information, distinct from the computation
  facadeColor?: string;        // #rrggbb
  roofColor?: string;
  gutterColor?: string;        // hanging gutters and downpipes
  surroundColor?: string;      // band around the openings; absent: none
  shutterColor?: string;       // roller shutters; absent: none
  surfaces?: {
    id: string;
    kind: 'gravel' | 'path' | 'terrace' | 'lawn';
    polygon: [number, number][];
    height?: number;            // terrace only: slab top above the terrain
    finish?: 'wood';            // terrace only: decking boards; absent: slabs
  }[];
  boundaries?: {
    id: string;
    kind: 'wall' | 'fence' | 'hedge' | 'gate';
    points: [number, number][]; // open polyline, at least two points
    height: number;             // above the terrain, in metres
    thickness?: number;         // across the line; default per kind
    infill?: 'mesh' | 'slats' | 'chain-link'; // fence or gate: rigid mesh (default), slats, soft mesh
    color?: string;             // fence or gate: posts and infill
  }[];
  roofs?: {
    id: string;
    vertices: [number, number, number][]; // x/y/z, y relative to the ground floor
    faces: number[][];                   // indices of planar polygons
    gables?: number[][];                 // faces rendered with render plaster
    dormers?: {
      id: string;
      start: [number, number]; // opposite corners of the footprint, in plan (x, z)
      end: [number, number];
      wallId: string;          // back wall of the crossed level
      slope?: number;          // dormer roof rise per metre of setback
    }[];
    windows?: {
      id: string;
      center: [number, number]; // window centre in plan (x, z)
      width: number;            // horizontal width, in metres
      height: number;           // height along the rafter, in metres
    }[];
    vents?: {
      id: string;
      kind: 'slate' | 'outlet';
      center: [number, number]; // in plan (x, z)
    }[];
    thickness?: number;         // covering top to attic ceiling, square to the slope, in metres
  }[];
  notes: string[];
}
```

This format accepts another plot and another roof envelope without rewriting the engine. Polygons must be simple, accesses stay within the plot and the ground-floor footprint must fit inside it. Roof faces must be planar, non-degenerate, non-crossing and only reference valid integer indices. Colours and numbers are checked on import. The project format stays at version 1: projects without `site` keep working.

`buildExterior(project, level, scene)` returns an independent group and its meshes: terrain and accesses, garden boundaries (`boundaryMeshes`), façades identified by `metadata.wallId`, roof/gables initially hidden, horizontal bounds and maximum height. Slopes pierced by a dormer or a roof window are triangulated with their opening; the dormer's cheeks, roof and front, like the roof window's frame, follow the roof in visibility and shadows. The view controls the visibility of exterior faces together with that of cut walls. The lawn is hollowed out under the house, including where the wall touches the plot boundary; it therefore does not show through a lowered room.

Surfaces are generated, never loaded (`src/scene/surfaceTextures.ts`). The generators live in `src/scene/exteriorMaps.ts`. The lawn's colour varies in patches over a 16 m tile, and a Babylon detail map lays grass blades every 0.73 m: the two scales never line up, so neither repeat shows. The UVs of every ground surface are plan metres. The roof carries 23 × 33 cm slates with a triple lap (11.5 cm of each course shows), staggered on a 2.76 m tile, each with its own tone; `roofColor` stays the average. `gravel` is beige crushed stone, `path` exposed-aggregate concrete made of the same stones a third the size, and `terrace` 60 × 60 cm mineral slabs, generated like a tiled floor (`TERRACE_SLABS`); in wood, 14 cm boards along the plan's x, generated like a floor of planks (`TERRACE_BOARDS`). The render has the sandy, pitted relief of a scraped finish. Roof, gable and dormer faces get metric UVs in their own plane, `u` along the eave and `v` up the slope (`planeUv`), so courses follow the eave; façade boxes get theirs from `worldScaleUvs`. The exterior uploads its own copies of these maps, because it disposes its materials with their textures.

The windows of Visite show a sky: a background layer drawn inside the canvas (`src/scene/sky.ts`). Vue 3D (either state) presents the house as a model on a table: the same layer shows a warm, nearly white backdrop by day (`BACKDROP_STOPS`), the plot's lawn runs on past its edge and fades into that backdrop over 0.8 times the plot's larger side (`src/scene/modelGround.ts`: one blended quad with the plot cut out, a little darker than the lawn, unlit and given the lawn's light as one colour, because lighting this large blended surface per pixel was slow on an integrated GPU; it has no sun shadows, whose map would end in a visible line under a low sun), and at night stars turn with the view (`src/scene/stars.ts`: one draw of points on a whole sphere, since the camera looks down). A transparent export has no meadow and shows a plinth under the plot instead, 5.5 % as thick as its larger side, between 0.3 and 2 m (`src/scene/modelPlinth.ts`, its sides only); a house without a plot has a soft shadow around it instead (`src/scene/modelShadow.ts`): one unlit quad, its blur computed once at load, the house's footprint cut out so a lowered room is never covered. Plan keeps its flat background, and a headset gets none, because a screen-space gradient would turn with the head. In Visite the layer is drawn 6 % brighter (`WALK_SKY_GAIN`): a pale daylight, short of white. It cannot be a CSS background behind the canvas: the scene clears to a light grey with a zero alpha, which the browser composites as premultiplied and adds to whatever is behind, washing it out. Every sky stop stays at or below 0.9, under the visit's bloom threshold; Vue 3D has no bloom, so its backdrop may go above. The PNG export captures the sky with the scene; a transparent export hides the layer, the meadow, the stars and the model's shadow for its capture and shows the plinth.

The exterior is built from the ground floor (`groundLevel`: the first level of the project; « Ajouter un sous-sol » lists a basement after it, under the lawn), but the levels above stay part of the building. An exterior opening of an upper level shows from outside wherever something would otherwise cover it: the wall band opens where the opening's outer face stands within the thickness of the ground-floor wall under it, a gable opens where the opening lies in its plane, and the dormer front opens for its back wall's windows. Each opening that gets a cut also gets a glazed frame, 3 cm inside its wall's outer face, doors included. An opening in a wall set back under the slopes (a knee wall) stays inside: from outside, the roof covers it. Upper walls get no façade skin of their own: the band, the gables and the roof already draw their outline, so no rectangular wall pokes through a slope. The band and the gables stand in the plane of the ground-floor façade skin's outer face (21 mm beyond the wall's outer face), not in the wall plane: an upper wall shown with them shares that plane, and the two flickered. An upper wall standing behind the ground-floor wall under it stays covered by the band: that is a plan to review, not a cut to force.

Façade openings use the same adjacent floor height as interior walls, whatever the category of the lowered room. During the walk, the visible ceiling takes part in sun shadows, and the roof stays displayed: the ceiling hides it from inside, it renders the whole house from the lawn. The preview stays simplified and simulates neither indirect light, weather nor neighbouring buildings.

## Framing the exterior view

The exterior view frames the **building**, not the plot: the union of the ground floor's outline
and the roof footprint (`src/scene/framing.ts`), plus a proportional setback of 10 % of the
building's largest dimension. The plot gives scale and setback; it stays entirely visible in
the background — panned then zoomed out behind the subject if needed — but no longer dictates
the framing. The azimuth is also a framing choice: among the current angle and the four
cardinal points, the view keeps the one where the house takes the most width on screen, which
keeps the view usable on a long, narrow plot with an off-centre building. Framing is always
computed from the ground floor: switching levels does not change it, and neither the floor nor
the lawn is ever cut by the image edge.

The walk leaves the house. Its limit is `boundary`: the visitor walks on the flat terrain, goes through an open exterior door, and is only sent back to the start when leaving the plot, going under the floor or above the ceiling. Without `site`, the level footprint stays the limit. The floor under the visitor follows the room inside and `elevation` outside; a lowered room keeps its own floor. The terrain adds no ramp, fence nor drawn step: when `elevation` places the terrain under the floor, the difference stays a step climbed by the threshold assistance, up to 20 cm. Beyond that, the visitor can no longer get back in: it signals that the terrain height needs review, not a collision defect.

Starting a walk checks the furniture's projected triangles with the visitor's margin: the free hollow of an L-shaped sofa and the spaces around a rotated piece stay reachable. The check runs when choosing the destination, not on every frame. Collisions while moving stay those of the Babylon meshes.
