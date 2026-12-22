# Verify

## The area gate

The plan prints the area of each room — `SH : 13.03 m²`, `SA : 16.53 m²`. It is the only
measurement in the document that judges the result: a room whose computed area departs from
the printed area is a room whose walls are misplaced, however clean the drawing.

```sh
python scripts/check_plan_surfaces.py registry.json projet.json --level rdc --page 8
```

The script pairs each label with the room containing it, computes the polygon's area and
reports the gap. Tolerance: **0.05 m²**. As long as a room is out of tolerance, the plan is not
finished.

**Which area to compare.** A room polygon is a **floor**: compare it with the printed **floor
area**. The `SH` is that floor minus what is below 1.80 m of headroom. On a level with a flat
ceiling the two coincide; under a slope or a staircase, they do not. When the plan prints `SU`
beside `SH`, the script takes the `SU` — on plan B the hall prints `SH 5,19` and `SU 6,97`,
and comparing with the SH would have shown a false 1.78 m² error. When the floor is only
printed in two parts (`SH` plus an annex area), the script takes one of them, so compare their
sum by hand. Corollary: the floor area is what goes in `planArea`, on every level, attics included; anything else shows « contour à vérifier » (outline to check) on a correct room. What the figure includes: [rooms](../../../../docs/PROJECT-FORMAT.md#rooms).

Measured state on plan A's ground floor (page 8, 1/75), tolerance 0.05 m²:

| version                          | out of tolerance | computed total |
| -------------------------------- | ---------------- | -------------- |
| original model                   | 4                | 106.14 m²      |
| corrected model, computed rooms  | 1 (the hall)     | 106.29 m²      |
| generation only, no wall by hand | 2 (hall, wc)     | 106.47 m²      |

Printed: 106.33 m². The four initial gaps were `chambre-1` +0.64, `degagement` −1.26, `sejour`
+0.58, `hall` −0.17. Two printed dimensions resolved them: `chambre-1` because its offset part
is **4.05 m** wide and not 4.77 (3.65 × 2.57 + 4.05 × 0.90 = 13.03), and the corridor because it
extends to z = 5.46 along the bathroom's return (dimension 60). The living room followed.

The hall remains, at −0.09, unresolved and documented: the plan prints 0.60 + 1.73 = 2.33 m²
for a 1.27 × 1.79 = 2.27 m² block. And the WC of the generation-only run, at +0.09, because the
garage/WC partition is 10.2 cm in the fill and 15 cm finished.

**An area is not inherited, it is recomputed** — fixing a wall must move the room, and this
gate is what proves it.

An area gap does not say _which_ wall to fix. It says there is one. The
`compare_plan.py --table` table gives the candidate: `shifted` first, `thickness mismatch`
next.

## Rooms are computed from the walls

A room polygon entered by hand is an opinion. `plan_faces.py` closes the level, cuts the plan
at the wall faces, fills the free cells and returns the exact area of each region. No cell can
cross a wall, so the area is a computation, not a detection.

```sh
python scripts/plan_faces.py projet.json --level rdc --compare
```

`--apply` replaces the polygon of **closed** rooms with the computed outline, and leaves open
spaces as they are, saying so. That is what removes the partition returns sticking out into a
room: on plan A, seven rooms get back the exact outline and the audit drops from eight warnings
to one.

It answers a question the area gate cannot ask: **do the walls really close the rooms?** On
plan A, before correction, the living room, the corridor and the hall formed a single 45.46 m²
region: no wall separated them. That is normal — they are zones of the same open space — but it
must be known before reading an area gap.

Two consequences:

- an **open zone** has no area of its own. Its limit is a convention, and the plan may
  contradict itself. On plan A, `placard` + `hall` print 0.60 + 1.73 = 2.33 m² for a
  1.27 × 1.79 = 2.27 m² block: the plan's dimensions do not close by 0.06 m². Document the gap,
  do not move a wall to make the number land;
- a room whose polygon differs from the region under its centre is a **wrong polygon**, not a
  wrong wall. `--compare` says so room by room.

## The internal audit

Run `validateProject`, then the deterministic audit. It reports room/room overlaps, room/solid
wall intersections, duplicate collinear walls, wall ends stopping just short of another wall,
partitions floating outside the outline or above a declared floor opening (`wall-over-void`),
rooms no level passage reaches, a spawn point outside every room, the visitor's clearance and
the declared area residuals. Resolve accidental overlaps, doubled partitions, nearly-joined
ends and blocked passages. Investigate area residuals; keep `planArea` separate and explain
differences with evidence. Area agreement is not enough.

```sh
node --import tsx scripts/audit-plan.ts artifacts/plan-review/house.json > artifacts/plan-review/house-audit.json
```

The audit reports polygon intersections, room areas, the openings' world endpoints, wall
clearance, duplicate walls, end gaps and a grid flood fill from the spawn point through the
level-crossable openings (`reachedRooms`). It subtracts level-crossable openings from the wall
footprint; windows stay solid. It establishes neither fidelity to the source, nor leaf swing,
nor thresholds, nor furniture, nor the complete correctness of the junctions. Never adjust the
geometry automatically to turn its report green.

A `reachedRooms` count only makes sense once the walls are closed. A gap left between two rooms
lets the fill through and reports full connectivity when no door serves the zone; close the
wall first, then read the count. A residual that cannot be deduced from the printed dimensions
is a finding, not a rounding: state the range the ambiguity produces and mark it unresolved,
instead of moving a wall until the number lands.

**The symmetric case exists and is nastier**: a room may be reached through a gap that should
not exist. On plan B, the shower room has no door and yet read as reached, because the WC
polygon stopped 24 cm before the south wall and the fill went under the low wall. A complete
`reachedRooms` is therefore not proof of a correct plan: you must read **where** you pass. The
deciding test is to close the missing wall and see whether the room becomes unreachable — if
so, it was indeed a gap.

Read the audit's own flags before reporting. It returns `sourceVerified: false` and
`browserInspected: false` because it checks internal consistency, not fidelity to the plan. A
clean report means "no overlap, no unjoined wall, no unreachable room" — nothing more.
Announcing a corrected level on that basis is the error that hides all the others.

## Comparing with the source

Compare a generated plan with the source using an independently calibrated overlay. Inspect
perimeter steps, partition junctions, reveals and asymmetric anchors that detect a mirror.
Record residuals and uncertainty in source pixels. Never calibrate on the output geometry. Then
make the comparison numeric with
`scripts/compare_plan.py projet.json calibration.json rapport.json`: for each wall it looks for a
dark line at `-thickness/2` and another at `+thickness/2`, and reports the axis offset, the
measured thickness and a verdict. A wall with no counterpart is invented; a wall whose
thickness diverges is declared wrong. This catches in one pass what a visual overlay only
suggests.

```sh
python scripts/overlay-plan.py projet.json calibration.json overlay.png
```

The calibration JSON provides `image`, `level`, three non-collinear `anchors` and independent
`checks`, each with `world: [x,z]` and `pixel: [u,v]`. The tool needs Pillow and writes a
calibration residual report next to the overlay. Rendering the source and interpreting the
anchors stay explicit inputs.

`compare_plan.py --table` prints one line per wall: verdict, measured offset, thickness read,
declared thickness. It is the work list.

- `aligned` — nothing to do.
- `thickness mismatch` — the drawn wall is thicker or thinner than declared. Fix it with an
  override, not by regenerating.
- `partial counterpart` — the wall is interrupted in the drawing (a window frame reads as a
  thinner wall). Check before concluding.
- `shifted` — the wall is in the wrong place. That is the one that counts.
- `no counterpart in the plan` — the wall is invented.

Four tools complement this overlay, in `scripts/`: `grid_page.py` renders a PDF plan page with
a grid in metres, to read a thickness or a dimension against the model; `overlay_page.py` draws
the project's walls and rooms over the sheet; `model_plan.py` renders a level from the JSON
alone, to check what the model says without the drawing; `wall_joins.py` lists the wall ends no
other wall covers. The first three take the page number **from 1** like the rest of the
repository, a frame `(ox, oy, scale)` in displayed points of the rotated page, and print the
page read. `wall_joins.py` revealed a partition floating outside the floor — the audit now
flags it (`interior-wall-outside-outline`) — and stays the work list of free ends, the other way
to find an invented wall or a missing junction.

## The browser

Import into a real browser. Inspect every level in Plan and in overview, the exterior if
provided, and go through the available doors. Check corners, doubled or protruding walls,
floating or blocked openings, floor levels, spawn clearance and ceiling/roof relations. Record
the screenshots and the views actually inspected. NullEngine and DOM tests do not replace the
visual review. Confirm that new geometry reads in the **Plan** projection, not only in 3D: an
orthographic top view lights every horizontal face identically, so a staircase flight sharing
the floor material becomes invisible, like any object whose top face has the colour of the
surface below. Give that geometry a distinct material and check on a screenshot rather than by
reasoning about the scene.

**How to get the screenshot.** The project is git-ignored, so opening the URL is not enough: it
must be injected into local storage before rendering.

```sh
npx vite --host 127.0.0.1 --port <free> --mode private
```

Then a Playwright script that, in this order: injects the project under
`maison-atelier:projects:v1`, sets `maison-atelier:last-project` to its `id`, sets
`maison-atelier:onboarding` to `{version: 1, cardSeen: true}`, reloads, waits three seconds,
closes the « Premiers pas » panel (it hides the bottom of the view), then clicks `Vue 3D`,
`Extérieur`, `Plan`, `Visite`. Cut external requests with `page.route` so that the screenshot
does not depend on the network.

Two traps: a fixed port collides with other agents and with the e2e suite, which takes its own
— draw one at random; and the view state is remembered, so a "Plan" screenshot after a "Visite"
screenshot does not show the same thing as on first launch.

Then fix the registry and the model, and redo the relevant checks. Run the applicable CI and
privacy checks; publish only through the repository's pull request flow.
