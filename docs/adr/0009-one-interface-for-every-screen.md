# One interface for every screen

Status: accepted

The desktop had a header with every action, a left rail and floor arrows; phones and tablets had a second, compact header that moved some of those controls elsewhere. Each format then collected its own offsets, and controls ended up on top of one another on the formats nobody had looked at.

Every screen now shows the same controls in the same places: one bar at the top, the tools on the right, one zone at the bottom. The size of the window decides what folds (the views go to the bottom of an upright phone, the tools behind « Outils »), and a finger only makes the targets larger. We rejected keeping a separate touch interface: a tablet with a trackpad and a small desktop window are the same case, and two interfaces have to be fixed twice.

## Consequences

- Actions used now and then (sharing, projects, exports, help) are in « ⋯ » on a desktop too, one click further than before.
- Placement lives in `src/style/layout.css` alone: a format changes its variables, never the rule of one control.
- What stands at the bottom shares one grid, so a new bar goes in it instead of getting its own offset.
- The sun bar opens on demand; a project that has a location no longer shows it at once.
