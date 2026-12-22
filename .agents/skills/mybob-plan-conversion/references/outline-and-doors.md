# Outline and interior doors

## The three layers

Keep extraction, decision and construction separate so that an error cannot hide behind a
valid JSON.

### 0. Geometry

`scripts/extract_plan.py` reads the walls on the drawing itself. With this builder, walls are
drawn in two ways, and the difference matters:

- **partitions** are **filled rectangles** in a fill colour specific to the CAD tool. That
  colour is a semantic marker, not a geometric property: it gives the thickness and both ends
  exactly, with no ambiguity with dimension lines. Do not hardcode it — take the most frequent
  non-white, non-black fill of the page, so that another builder's colour works too. The title
  block often reuses the same fill: crop on the level envelope.
- **exterior walls** are **hatched bands** between two faces, unfilled. Their position comes
  from the closed dimension chains, which give it to the millimetre.

And two false wall shapes to discard before placing one:

- **a door drawn open**: its leaf at 90° and its arc form two solid segments that a hurried
  reading takes for a partition. The entrance door of a real plan is drawn like this — its leaf
  was taken for a façade wall. A "wall" with no hatching, no fill, and in line with an existing
  opening, is a leaf first;
- **a dimension chain drawn inside a room**: dimensions are also drawn inside the plan, and a
  thin full-width band is not always a wall. Decide on the page render, not on the line alone.

Six geometric attempts failed on exterior walls and are not worth redoing: pairing parallel
lines (dimension lines are also parallel pairs, 44 walls instead of 25), clustering the
hatching (does not respect wall limits), ink density between the faces (depends on the
thickness: 0.25 for a 34 cm wall, 0.10 for 7 cm, 0.01 for a dimension line), morphology
followed by a flood fill (leaks through doors — a garage came out at 622 m²), dilation (eats
45 cm per room), and zigzag detection (hatching is made of separate strokes).

The drawing is dimensionally faithful: a 34 cm wall measures 0.339 m drawn on a 1/50 plan and
0.340 m on a 1/75 one. The drawing is therefore reliable for positions and thicknesses; it is
_segmentation_ that is hard, not accuracy.

### 0 bis. The outline, derived from closed chains

The outline was the last element written by hand. `scripts/derive_outline.py` derives it in
five layers, and **refuses** instead of guessing:

1. **Extents** — per axis, the largest total of closed chains, cross-checked by a second
   agreeing chain or by the `extract_plan.py` envelope (`--plan`). A chain whose total does not
   equal the extent is **discarded and reported**: it describes the interior, not the envelope
   (the 7.82 of an interior depth does not replace the 8.50 of a footprint).
2. **Cuts** — inner cumulative positions of the anchored chains, in both reading directions.
3. **Ink** (`--pdf`) — each cut is looked for on the rendered page: does wall presence jump on
   either side? A cut where it jumps is a shoulder of the outline; a cut where it does not
   describes the interior and is not tried.
4. **Closure** — every edge must be reproduced by a printed contiguous sequence (0.015 m) or be
   a **filled depth** given by a thickness read in centimetres at the same place. A depth with
   neither dimension nor thickness is refused.
5. **Judgement** — edges must exist in ink, and a façade notch is confirmed by a perpendicular
   sweep.

If several outlines survive, the script **lists** them instead of deciding, and
`load_outline()` then refuses to pass them on: construction does not start on a guessed
outline.

```sh
python scripts/derive_outline.py artifacts/plan-review/registry.json contour.json \
    --pages 8 --pdf reference-documents/plans-emieville.pdf --plan artifacts/plan-review/plan.json
python scripts/derive_plan_decisions.py projet.json registry.json rdc decisions.json \
    --pages 8 --outline contour.json
python scripts/generate_project.py plan.json registry.json modele.json rdc out.json \
    --pages 8 --outline contour.json
```

**Measured state.** Plan A (page 8): the outline comes out exactly
`[[0,0],[12.55,0],[12.55,12.54],[5.55,12.54],[5.55,7],[0,7]]`, and substituting it in the
chain changes no area (9 rooms out of 10 exact, the hall at −0.09 as before). Plan B (page 13):
the script **refuses** — 0 outlines kept, 112 candidates refused. Plan B's outline therefore
stays a decision, and it is written here so that the next session does not take it for a
measurement.

**Why plan B does not close.** Two measured causes, and it is neither the dash-dot line nor
the hatching:

- **The hole in the west façade is an opening, not a notch.** The chain says so itself:
  `0,69 / 2.40/2.15 / 5,41` — 2.40 wide, 2.15 high. The script tries it as a setback and looks
  for a back wall at 2.40 or 3.09 m; the probe finds **0 % ink** there
  (`x=2.40 -> [(0.21,0.35), (4.17,4.82), (7.92,8.30)]`). It refuses to invent that back wall,
  and that is the right behaviour. On plan A the notch is real: its back at x=5.55 holds 2.7 m
  of wall over 5.54 m, i.e. 49 % — above the 40 % threshold — with a 1.71 m opening in the
  middle.
- **Plan B does not dimension its depth.** The z axis has **only one anchored chain, in 3
  segments** (0.69 / 2.40 / 5.41): four boundaries, 12 sequences. The cuts come from the
  openings of the south and north façades (17 and 18 jumps), and none exists on the z axis. The
  closure layer requires every edge to be a printed contiguous sequence _on the perpendicular
  axis_: no rectangle can close. Plan A has 3 anchored chains and 178 sequences on the same
  axis, its façades dimensioned in 10 and 7 segments.

**A dash-dot line is not a wall face.** It is not what blocks plan B — its south façade is
continuous at z=0 — but it is a real trap of the ink layer: a 9 cm dashed line flush with the
façade reads as a continuous wall as soon as nearby strokes are merged. `Ink.solid()` measures
the length of the continuous stroke passing through the probe and rejects anything below
0.45 m. The pattern is in the `tests/fixtures/plan-outline/` fixture and in the self-test, not
only in this paragraph.

### 0 ter. Interior doors, read on the arc

An interior door is not dimensioned, but its **symbol is standardised**: a quarter circle of
radius equal to the leaf width, whose **centre is the hinge**, plus the **leaf drawn open**,
perpendicular to the wall. `scripts/extract_doors.py` measures these three things and nothing
else.

```sh
# The frame is deduced from the closed chains, as for the outline.
python scripts/extract_doors.py plan.pdf 8 doors.json \
    --registry artifacts/plan-review/registry.json --pages 8
# Then compare the doors read with the doors written, and read the gaps.
python scripts/extract_doors.py plan.pdf 8 doors.json \
    --registry artifacts/plan-review/registry.json --pages 8 \
    --compare public/projects/private-maison.json --level rdc
```

**What rules out hatching is not density.** Plan A carries 156 filled paths and 165 dense cells
of six segments or more: counting short segments gives nothing. Three conditions together, and
only them:

1. the path is **not filled** — an arc is a stroke, hatching is a fill;
2. the circle fit leaves a **residual ≤ 0.15 pt** — a cluster of hatching does not sit on a
   circle;
3. the **angular coverage** is 80–100° — a quarter circle, not a half turn.

The **leaf** then decides between the two ends of the arc: the one carrying a segment starting
from the hinge is the **open** position, hence the swing direction; the other is the **closed**
position, hence the opening in the wall. Without that segment, the two ends are
interchangeable and the script does not count the door.

**Compare both the pivot and the open leaf.** `--compare` checks the hinge end, position
and width, but it does not validate the local `swing` sign against the measured world vector.
An omitted `hinge` or `swing` takes a renderer default: import validation and a hinge-only
report can both pass while the leaf opens into sanitary equipment. Explicitly decide both
fields for each hinged opening, then build the level in NullEngine and compare the fully
open leaf's world direction with the source vector. For a double-leaf door, verify both
pivots and both leaves; the `hinge` field alone does not describe that pair. Sliding and
sectional openings have no hinged swing and are reviewed separately against their symbols.

A half arc on a double-leaf French window must not shrink the full opening to the width of
one measured leaf. Likewise, distinguish a nominal leaf width from a rough opening with
jamb allowances before changing dimensions. Keep those decisions in the private inventory.

**No arc is a question to inspect, not permission to invent a door.** A plain passage with
no drawn leaf is modelled as a gap between wall segments, rather than a default hinged door.
Keep other openings' world positions when splitting their host wall, and preserve their IDs.
A recessed door must be carried by the wall across the recess, not projected onto the edge
of the corridor. Check the room polygons against that actual threshold too: transfer the
entry recess between the adjoining rooms, then re-run printed areas and the audit. Do not
move an entire shared wall to correct one recessed opening.

Keep the source extraction, explicit decisions, before/after exports and runtime verification
in the ignored evidence directories. Report positional or width residuals separately from
hinge and swing errors; a successful orientation check does not prove the whole plan exact.

**The frame, and its refusal.** `--registry` deduces origin and scale from the closed chains,
with the `derive_outline.py` rule. Plan B's attic page has **no closed vertical chain**: the
script refuses and asks for `--origin`, rather than guessing an axis. On that page the z origin
comes from the drawn footprint (the two façades 8.50 m apart), and it is written as a
measurement, not as a deduction.
