# Retouching without redoing

A generated wall is not final. `--overrides` takes a small file applied after generation:

```json
{
  "walls": { "ext-4": { "thickness": 0.42, "offset": 0.02 } },
  "openings": { "ext-3-o1": { "offset": 1.5, "width": 0.9 } }
}
```

A correction targets one wall and survives a regeneration. Fixing three walls never means
redoing the twenty others. Keep this file next to the project, not in the repository.

**Interior doors** do not go through this: `--overrides` cannot add an opening, only move or
resize an existing one. They are therefore written directly into the project, after
generation, with their justification as a comment in the script that places them. It is the
only layer not reproducible from the PDF, and that is deliberate: the owner wants to be able to
retouch them by hand in the interface, later. Walls, on the other hand, are not retouched by
hand.

A missing wall is also fixed by hand, and it has to be looked for: neither the area gate nor
the audit flags an absent wall. On plan B, the west wall of the WC did not exist — the WC was
open onto the hall over 1.60 m — and nothing said so. What showed it was the overlay: the model's
walls in orange over the drawing, and a hatched band of the drawing with no orange under it. Do
the overlay on every pass, not only at the end. Short returns are the easiest to lose: the 60 cm
partition return west of bedroom 1's corner on plan B (`60 | 7`, standing free in the open
kitchen) was missing for several passes until the owner noticed it in 3D.

**The symmetric case — a wall the drawing does not carry — slipped through three times.** An
area stays right, `reachedRooms` stays complete and the audit says nothing: none of the three
gates sees a wall **too many**. Four invented walls survived three passes and the owner saw
them, on both plans, in a single review. Two faces to know:

- the wall placed to close an outline: a straight partition invented so that a room rectangle
  lands on the printed area, when the drawing opens the room in an L onto its neighbour (double
  wall, 20 cm dead void on the floor); and a straight partition in an alcove where the drawing
  only carries a dimension and a dotted line (two doors in series into the same room);
- the inherited wall that floats or closes: a partition entirely outside the level's floor,
  whose floor stops at the rafter, hanging under the house in 3D; and a partition that
  hermetically closes a stairwell — a flight goes down from the landing, nothing can wall it
  off.

The attic face of the second case: on plan B, a partition stuck to the east flank of the
flight in the attic — x 5.795, no fill in the extract — when the drawing opens the floor
opening up to the WC wall (x 6.15) and only shows a balustrade there. The trap comes from the
fill: the partition closes the opening so that `reachedRooms` does not go through the void, and
the invention survives because the opening is declared in `floorVoids` and no room borders the
face. The owner's answer, one 3D review later: "one wall too many upstairs".

The floor-opening variant no longer waits for the owner's review to show:
`audit-plan.ts` now flags any solid wall overlapping a declared `floorVoids` (`wall-over-void`,
0.01 m² threshold; a wall flush with the opening's face stays under the threshold). The other
faces remain: `compare_plan.py` (`no counterpart in the plan`) and the orange overlay. An invented outline
wall almost always comes from a polygon fitted to the printed area instead of to the faces: fix
the polygon, keep the printed area in `planArea`, document the residual — never the reverse. A
stairwell open onto its landing is not a hole: as long as `stairs` and `floorVoids` are not
declared, it renders bare, and that is a declared gap, not a defect to wall off.
