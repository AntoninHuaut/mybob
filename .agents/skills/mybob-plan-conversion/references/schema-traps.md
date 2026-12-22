# Schema traps that cost iterations

`validateProject` rejects these cases before any geometric check; handle them at entry rather
than discovering them one by one:

- every room needs a `label` inside its polygon, and a `viewpoint` there (the visitor needs
  about 0.17 m of clearance) unless its whole floor is under 1.80 m of ceiling, in which case
  it must have none ([rooms](../../../../docs/PROJECT-FORMAT.md#rooms));
- every level needs a `lights` array and a positive `ceilingHeight`, even under a sloping roof
  (document the chosen value);
- identifiers are unique across the whole project: prefix by level (`wc`, `wc-etage`);
- polygons must be simple (no crossing, no repeated edge);
- openings must fit under the wall or ceiling height, doors, sliding doors and garage doors
  start at the floor, and every opening is at least 10 cm wide and high;
- room polygons, labels and viewpoints stay within the level outline;
- room polygons stop at the walls' **finished faces**, never on their axes. A polygon reaching
  the axis overlaps the wall by half a thickness: the audit flags `room-solid-wall` and the
  room's area silently grows. Compute each face as `axis ± thickness / 2` and use it on both
  sides of every partition. This single error explains most of the defects found in three
  distinct reconstructions; check it before reading any area residual;
- `planArea` is optional and positive; it is the **printed floor area**, never the habitable
  one, and never a target to reach by moving walls
  ([rooms](../../../../docs/PROJECT-FORMAT.md#rooms)). A room polygon is a floor. Plans often
  print two figures per room, and their difference is the part under a slope or a staircase
  below 1.80 m of headroom: the floor is the one labelled `SU`, or the sum of `SH` and the
  annex area when the plan splits them that way. Comparing a floor to an `SH` produces a
  residual that reads as a geometry error: a hall printed `SH 5.19 / SU 6.97` showed +2.08
  against the SH and +0.30 against the floor figure, with nothing wrong in the model.
- a polygon sized so that its area lands on the printed value is not evidence: on plan B the
  WC (0.74 × 1.62) and the hall were both exact on their table area and both wrong against the
  printed dimensions (the WC is 0.80 × 1.50, the "80" and the `1.30 | 18 | 2` chain). Read
  the dimensions, then compare the area;
- a thin line labelled `ht. muret` in a WC is the boxing of a wall-hung WC frame (2 cm panel,
  18 cm behind), counted in the room's area: it is a fixture, not a wall. Modelled as a
  full-height partition, it leaves a slit behind it that joins the neighbouring rooms;
- a recessed entrance has its back wall **inside** the outline: on plan B the outline's recess
  face is the wall's outer face (8.15), the inner face is 0.34 further in. A back wall placed
  outside the outline moves the hall, the WC and the shower room with it.
