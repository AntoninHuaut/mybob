# Construction

## 3. Construction and verification

`scripts/generate_project.py` assembles the project: exterior walls from the outline (each edge
gives a wall whose outer face is the edge, the axis set back by half a thickness), openings
from the closed chains measuring each side, partitions from the geometry layer, and rooms
re-snapped onto the new wall faces. Then `validateProject`, `scripts/audit-plan.ts`, the
overlay, the browser.

Nothing is invented: the **thickness** of each exterior wall is read on the dimension in
centimetres set against it (22, 34, 15), the **sill** on the `All : 1.10 m` dimension, the
opening **height** on its `90/2.15` label. The script says how many walls it read and which
keep a fallback value. On plan A: 7 walls out of 8, sill 1.10 m.

**A façade does not have one thickness.** On plan A the north is 22 cm on the garage side and
34 cm on the bedroom side; taking a single dimension for the whole edge grew chambre-3 by
0.65 m². The script therefore splits each edge where a partition meets it, gives each run the
dimension running along it, and keeps the **outer face** fixed — it is the one on the outline,
not the axis. Openings follow, carried over by their world interval.

Measured effect: the **fully generated** plan, without a single hand-written wall, goes from 6
to **8 rooms out of 10** within ±0.05 m². The two remaining are the hall (inconsistency of the
plan) and the WC (+0.09, raw garage partition at 10.2 cm against 15 cm finished).

Beware of ambiguity: two neighbouring dimensions may describe the same wall (21 and 22 for the
same façade, raw and finished). The script takes the closest; it is a proposal, and an
override decides.

Three things the script does and **reports**, because they are displacements and not
measurements:

- **re-snapping rooms** onto wall faces (`snap_rooms`, 30 cm). A vertex moved by more than a
  few centimetres signals a polygon that was not on the faces;
- **thickness gaps** between the model and the printed dimension;
- **partition thickness gaps** between the model and the drawing's fill.

The last one is the costliest trap. **The drawing's fill is the raw wall; the model carries the
finished wall, lining included.** On plan A, the garage/WC partition is 10.2 cm in the fill and
15 cm finished, and the printed WC area (1.62 m²) decides for 15 cm. Replacing one with the
other shrinks the room by 0.09 m². The merge therefore only takes the thickness if it agrees
within 3 cm, and flags the gap otherwise.

The **type** of an opening is a convention, not a reading: under 1.60 m high it is a window
with a sill, above it is an opening with a threshold. The plan gives the height, not the type.
It is written here so that nobody takes it for a measurement. Three rules follow, and they are
in the script:

- height < 1.60 m → `window`; height ≥ 1.60 m and width ≥ 1.60 m → `sliding` (a door-height
  opening 2.40 m wide is not a leaf); otherwise `door`;
- a full-height opening over 2.00 m giving onto a room of type `garage` is a garage door — the
  room is in the model, so the rule is exact;
- the **sill** is not voted: the plan carries several `All : … m` on the same page (1.10 north,
  1.20 south on plan B). Taking the most frequent put 1.20 under the north windows. Each label
  is paired with the nearest opening, and an opening without a label is reported as
  unresolved.

The script's convention is a default, not a verdict: the owner corrected three types after a 3D
review, and their answers take precedence over the rule.

- a full-height opening printed `1.40/2.15` in a living room may be a **bay** (`sliding`), not a
  hinged door: the script says `door`, the house says bay;
- a kitchen's "double window" **slides sideways**: `sliding` with its sill (1.60/1.05 sill 1.10
  on plan A, 1.80/1.05 on plan B);
- a full-height bedroom opening (1.20/2.15 without a sill) is an **opening French window**:
  `door` with `glazed: true`, not a fixed window with decorative handles;
- every exterior-wall opening carries `exterior: true`: without it, the sliding door renders as
  a solid panel and the garage door starts open — that is what made the owner read "solid
  sliding doors" on plan B. `generate_project.py` sets this flag on every generation pass; an
  older generation does not have it, so check the key before review.

**A façade chain may cover several edges.** On the south of plan B, the living room, the
recessed entrance and the garage are three distinct edges, and a single chain measures them
all. Looking for the edge by side alone put every opening on the first and lost the others:
the entrance and the living room no longer had a single opening, and six rooms out of nine were
unreachable by the walk. Each opening is therefore placed on the edge whose interval contains
it, and at equal distance the one closest to the measured side — the entrance recess is 0.35 m
from the façade face, a tolerance would not tell it apart.

Two limits measured on real plans: **a façade whose openings are only isolated dimensions**
(not a closed chain) gives no opening, and **an interior door without a swing arc** cannot be
read by its symbol. Both are reported as missing, never invented.

**An ink-free range without an arc is not always a door.** Between two piers, a dimensioned gap
with no swing arc and no leaf is an **open bay**: on plan B the hall opens onto the living area
through `87 | 1.41 | 1.26`, and a conversion made it a 1.36 m hinged door, which the owner saw
as a door that does not exist. The schema has no "passage" opening: split the wall at the bay
(two walls, the gap between their ends) instead of declaring a `door`.

Interior doors carrying an arc are read by `extract_doors.py` (see [Interior doors, read on the
arc](outline-and-doors.md)). Those that do not are read **in ink**, wall by wall, and the AI places them: the owner
accepts that they are approximated, provided the walls are right. The method that works: sweep
the wall axis every centimetre and record the ink-free ranges of at least 30 cm. A sweep on a
single line is not enough — a 7 cm partition is two pixels, and the hatching of a thick wall
gives holes that are not holes. Three lines within the thickness (the two faces and the axis),
and keep the range where **none** has ink.

`--openings-only` keeps the model's walls and only adds the chains' openings. It is the mode for
a house whose walls are already right: it touches neither partitions nor rooms, so the areas do
not move. On plan B, it added the eleven exterior openings without moving a single room vertex.

`--replace` throws away the model's walls and only keeps what the drawing gives. Do not use it
on a real house: hatched walls and interior doors disappear, and the garage loses about one
square metre. The default is the merge.

The merge keeps the model's walls — they carry the hatched walls and the interior doors — but
it no longer throws away what the drawing computed: **openings** proven by a chain and absent
from the model are carried over, by their world interval and not by their offset (two
neighbouring walls may be six centimetres apart), and **thickness gaps** between the model and
the printed dimension are flagged. On plan A, the model already had the sixteen openings: the
merge adds nothing and says so.

# Building from a common reference

Rebuild finished faces and junctions from a single coordinate reference, then deduce wall axes
and room polygons from it. Metres internally; x to the right, z downwards, y upwards. Thickness
is centred on the axis. Opening offsets follow the wall oriented from its start: explicitly
convert the world coordinates of the dimension chain. Check sill, lintel, floor level and swing
separately.

Preserve identifiers, reference levels and the frame when correcting an existing project. Back
up and inventory identifiers and changes before replacing. Never import a regeneration over the
owner's browser arrangement, nor invent furniture from repository data.

Distinguish the footprint, usable height and declared living area. The schema has a flat
ceiling lowered by declared slopes (`ceilingSlopes`, see
[PROJECT-FORMAT](../../../../docs/PROJECT-FORMAT.md)), straight flights (`stairs`), floor openings
(`floorVoids`), and roof windows and dormers on the roof. Roof meshes represent exterior
envelopes; the interior slope is the level's own `ceilingSlopes`, read on the section.
Record the source location of every unsupported element and its effect on fidelity. Never
replace a floor opening with a wall, a roof window with a façade window, nor a sloping level
with a full-height box declared faithful. A winding flight, a landing or a curved flight is
approximated by straight flights: declare the approximation instead of presenting it as the
drawn geometry. A provisional upper level may be supplied separately with its explicit limits.
Extending the schema is a separate implementation decision, not an undocumented JSON field.
