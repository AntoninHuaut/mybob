# Attic, roof and site

## A level under a roof slope

An attic level is not read like a ground floor, and four things mislead there.

**Read the floor and the slope on the section first.** The attic floor height, the knee wall
height, the pitch and the flat ceiling are printed or drawn on the section (coupe), not on the
attic plan. On plan B the section gives the attic floor at **+3.02** (the model said 2.75,
guessed, for two sessions), knee walls 1.24 m high at their inner face, 45° slopes and a flat
ceiling at 2.40 m. They become `elevation`, the knee walls' `height`, `ceilingSlopes` (foot line
on the knee walls' inner faces, `height` 1.24, `rise` 1) and `ceilingHeight`. The check is
arithmetic: 1.27 + (1.80 − 1.24) = 1.83 m, the printed `Limite H=1.80m` line. A wrong floor
height moves every dormer sill, every roof window and the stair rise with it.

**The floor does not reach the façade.** The drawing carries a line 1.27 m from each long
façade: that is where the slope meets the floor. That line is the **floor limit**, not a height
limit. Taking it for a 5 cm partition is correct; ignoring it makes the rooms overflow under
the roof. The proof is arithmetic: on plan B, the bathroom is 3.72 × 2.52 = 9.37 m² between that
line and its south partition, against 9.38 printed.

**The H = 1.80 m limit is another line.** It is a dash-dot line, at 1.83 m and 6.67 m on plan B,
and it is not a wall: it separates the SH from the annex. Do not confuse it with the rafter, and
do not place it as a partition.

To find it, beware of the hatching: a dash-dot line is recognised by its short segments, but a
wall's hatching produces them too. Grouping short segments therefore makes false dash-dot lines
appear **within the wall thickness** — a WC of plan B got an invented limit at z = 6.32 that was
only its hatching, and a room was cut in two for nothing. Filter by cumulative length per line,
and confirm on the render before concluding.

**The page prints three tables, not one.** `SURFACES HABITABLES`, `SURFACES ANNEXES`,
`SURFACES GARAGE`. A room's floor area is **SH + annex**, and that sum is its `planArea`. On plan B:
dressing 5.51 + 1.61 = 7.12, bathroom 7.67 + 1.71 = 9.38. Taking the SH alone shows a false
error on every room.

**The floor extends into the dormers.** A slope pierced by a dormer is not a continuous slope:
the room's floor runs under the dormer up to its back wall. On plan B, two 0.90 m wide dormers
pierce the south slope (alcoves x 2.165..3.065 and 10.185..11.085). The table counts about
**0.77 m²** each (4.55 × 3.37 = 15.33 plus 0.77 = 16.10 printed), which takes the alcove to
z ≈ 8.09; the drawing closes it at the inner face of the dormer piers (7.94), 0.64 m². Keep the
drawing and document the 0.13 m² per bedroom.
The rafter must therefore be **cut** at each opening and the level outline carry the two
projections. A continuous rafter leaves both rooms short by 0.77 m² and suggests a
contradiction in the plan that does not exist.

**And printed areas do not always close.** On plan B, after reconstruction from fills and
lines, tolerance 0.05 m²:

| room           | printed | drawing | gap   | cause                                                   |
| -------------- | ------- | ------- | ----- | ------------------------------------------------------- |
| bathroom       | 9.38    | 9.37    | −0.01 | —                                                       |
| bedroom 2      | 14.44   | 14.44   | 0.00  | —                                                       |
| bedroom 3 west | 16.10   | 15.97   | −0.13 | 4.55 × 3.37 + 0.64 of dormer alcove                     |
| bedroom 3 east | 13.90   | 13.74   | −0.16 | 4.96 × 2.78 − 0.65 of corridor end + 0.64 of dormer     |
| dressing       | 7.12    | 7.05    | −0.07 | technical cupboard: 0.25 in the drawing, 0.19 in table  |
| WC             | 1.24    | 2.01    | +0.77 | the table counts 0.85 × 1.46, the dimension 0.85 × 2.39 |
| corridor       | 4.14    | 3.48    | −0.66 | the table moves 0.77 m² from the WC to the corridor     |

Four rooms land right. The other three are explained by the plan itself, and two are proven by
a **sum**. The WC and the corridor form **a single open region**: no wall between them, only a
0.85 m door. The table splits that region elsewhere than the drawing, but the total lands:
1.24 + 4.14 = 5.38 printed, 2.01 + 3.48 = 5.49 in the drawing, and 0.85 × 2.39 + 3.74 × 0.90 =
5.40 from the plan's dimensions. It is the split that is arbitrary, not the area — and that is
why an area gap never says which wall to fix. The dressing, for its part, stumbles on the
technical cupboard: the table gives it 0.19 m², the drawing 0.25.

**A room is not resized to make the number land**: keep the drawing's geometry, store the
printed area, and write down the cause. A level under a slope therefore needs its own decision
pass, like the ground floor — the chain does not guess it.

Roof windows and dormers belong to the roof (`site.roofs[].windows` and `dormers`, see
[EXTERIOR](../../../../docs/EXTERIOR.md)). A roof window drawn on the attic plan is usually drawn
at the knee wall: count **every** symbol on the plan and on the elevations — plan B has a third,
0.55/0.78, on the south slope over the upstairs WC, missed by two conversions. A dormer's back
wall is a wall of the attic level at its **full drawn height**: it pierces the covering, and
validation allows it. Its height and its window sill are not on the plan: read them on the
elevation that faces the dormer, calibrated on the ridge (the drawn gutter sits 15–20 cm above
the dimensioned eave). On plan B, at 1/100: window 0.90 × 1.05 with its frame measuring exactly
1.05 (the calibration check), sill 1.10 m above the +3.02 attic floor (the `All : 1.10 m` of the
attic plan agrees), front top +5.41, so a 2.39 m back wall, rounded to the 2.40 flat ceiling.
The dormer front is **not** on the façade plane: the plan draws it between two 20 cm piers, at
z 7.94–8.14 on plan B, 0.36 m inside the façade, and the façade chain `1.965 | 20 | 90/1.05 |
20` gives the piers. The back wall spans piers and window (1.30 m), the alcove stays 0.90 wide,
and `ceilingSlopes[].gaps` keep the ceiling flat over the alcove; two thin cheek walls beside the
gap close its sides under the slope. Roof windows are placed the same way: their top and bottom
edges on the elevation give heights, which the roof face turns into a plan centre (plan B:
tops at +5.23). The previous rule — cut the back wall to 1.10 m under the covering and drop the sill —
dates from before dormers existed in the roof format, and it buried both windows under the
eave. A dormer roof is flat or single-slope in the format: a two-pitch dormer roof is approximated
flat at its front top, its footprint reaching back to where that height meets the slope.

## The roof and the terrain are read too

A project without `site` has no exterior view at all: the button stays hidden. The roof is not
a decision, it is printed — but on other pages than the level plan.

| what you look for      | where it is printed                                              |
| ---------------------- | ---------------------------------------------------------------- |
| roof pitch             | sections: `PENTE = 45.00 °`                                      |
| eaves and ridge height | sections and site plan: `Egout: +3.43`, `Faitage: +8.11`         |
| finished floor level   | site plan: `RDC: +0.28` on the `±0.00` reference                 |
| plot and setbacks      | site plan: `32.60`, `16.00`, `3.61`, `17.35`, `Surface : 522 m²` |
| colours                | insertion: cream façade, slate roof                              |

**Bring everything back to the level's frame**, not to the title block's reference. The site
plan gives `RDC: +0.28`: the eaves at `+3.43` are therefore **3.15** above the ground floor's
finished floor, and the ridge **7.83**. Forgetting this subtraction puts the roof 28 cm too
high, and the walls go through.

**The roof drop is deduced, not read.** The descent from ridge to eaves is
`7.83 − 3.15 = 4.68`. At 45°, the half-span is `8.50 / 2 = 4.25`. The gap, **0.43 m**, is the
roof overhang. That is what makes the ridge fall in the middle of the building.

**Gables are indices**, not vertices: `gables: [[6, 2, 7], [8, 3, 9]]` points into `vertices`,
like `faces`. A list of vertices is rejected by `validate.ts` with « Géométrie de toiture
invalide ».

**The exterior view is the building's, not the displayed level's.** Façades come from the
lowest level and the roof covers the rest. Building the exterior from the attic only showed the
roof, and put the lawn at its altitude.

**The walls of a level under a slope must stay under the roof.** A wall's maximum height is
`roof(z) − floor`. A flat `ceilingHeight` of 2.5 let the partitions cross the covering by 42 cm,
visible from outside. Declare the slopes in `ceilingSlopes` instead: wall tops, the ceiling and
fixtures then follow them, and the flat `ceilingHeight` is the true flat ceiling of the section.

### Checking an exterior already in place

A `site` written in a previous session has never been compared with the document. The five
steps below are a script — the site-plan registry is regenerated with
`extract_plan_evidence.py --pages <n>`, then:

```sh
python scripts/check_site.py <site-plan-registry.json> <project.json> --page <n>
```

It returns a printed / computed / gap table per checkpoint, refuses what exceeds the tolerance
by naming the faulty side or level, and flags what is undimensioned. The method stays reading
its report, in this order because each step assumes the previous one:

1. **The plot's four sides and its area.** Compute the lengths and the shoelace area, compare
   with the dimensions and with `Surface :`. A wrong side moves everything else.
2. **The setbacks.** Distance from each side to the level outline. That is what says whether
   the plot is well _placed_, not only well dimensioned: lengths may land right with the house
   in the wrong place.
3. **The levels.** `Egout` and `Faitage` minus `RDC`, compared with the `y` of the roof
   vertices.
4. **The roof topology.** Count the gables and eaves on the four façades, and find them in
   `gables` and `faces`. One gable too many is visible from outside.
5. **The terrain surfaces.** See below: only one is dimensioned.

On plan A, step 2 is the one that paid off. The four sides landed right (32.03 / 19.32 /
28.33 / 14.01 for 496 m²), but it still had to be checked that the house is **9.40 m** from the
14.01 m boundary — the dimension is printed — and flush with the 32.03 m one, where the chain
`10,08 | 12,55 | 9,40` places the 12.55 m façade between two returns. The two other setbacks,
6.40 and 4.04 m, are then deduced and dimensioned nowhere.

**The drawing's eaves are not the dimensioned eaves.** On plan A's south façade, the height
measured between the low edge of the slates and the ridge is 3.13 m, for 3.32 m dimensioned.
It is not a 19 cm error: the drawing's line is the top of the gutter, the `Egout` dimension is
the water line. A 15 to 20 cm gap at that spot is normal — do not "correct" the roof to make it
land.

**Only one terrain surface is dimensioned.** The site plan dimensions the driveway entrance
(`5.00m x 5.00m` on plan A, `6.00x6.00m` on plan B) and nothing else: the rest of the gravel,
the garage access and the path to the entrance are drawn but not measured. Writing them is a
decision, not a reading. Declare them in `site.notes` — the « Terrain et extérieur » panel shows
them — rather than letting them pass for dimensions.

**Garden elements come from the site plan, the same way.** The plan de masse draws the terrace,
the drive, the boundary walls, fences and hedges, and its legend usually gives their heights
(`mur de clôture h=1.80`, `clôture grillagée h=1.20`). A script measures the polygons and
polylines on the drawing; the AI decides the kind: a hatched slab against a French window is a
`terrace`, a stippled access to the garage is `gravel` (tout-venant included), a thick line on
the plot edge is a `wall`, a thin one a `fence`, a row of circles a `hedge`. Write them in
`site.surfaces` and `site.boundaries` ([EXTERIOR](../../../../docs/EXTERIOR.md)), the points half a
thickness inside the plot edge. A height read in the legend is a reading; a height the plan
does not give is a decision: say which in `site.notes`, as for the undimensioned surfaces.
