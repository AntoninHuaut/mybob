# MyBob

A browser-based architectural home planner where residents draw floor plans, walk through their house in 3D, and arrange furniture at real dimensions.

## Language

### House & Space

**Project**:
A self-contained house description consisting of levels, exterior site features, and furniture layouts.
_Avoid_: Document, file, workspace, model

**Level**:
A horizontal story of a project with its own floor elevation, ceiling height, walls, rooms, and furniture layout.
_Avoid_: Floor, story, storey, layer

**Room**:
A bounded interior space within a level, carrying its own name, usage type, and optional wall finishes.
_Avoid_: Zone, space, polygon, cell

**Light Zone**:
The rooms a lamp fills together because no wall separates them; the outside is one too.
_Avoid_: Room, area

**Category**:
The functional usage group of a room or furniture piece, such as living, bedroom, sofa, or kitchen.
_Avoid_: Type, kind, tag, class

**Parameters**:
The category-specific shape settings of a furniture piece, such as a sofa layout, a kitchen run, a shower tray and panels, or a TV diagonal.
_Avoid_: Configuration, options, settings

### Furnishing & Sharing

**Variant**:
An independent furnishing arrangement across every level of a project, allowing side-by-side comparison of layout options.
_Avoid_: Preset, theme, version, branch

**Section**:
An ordered, named organizational container within a single level of a variant used to group furniture pieces in the list without altering their physical placement or links.
_Avoid_: Group, folder, tag, room, category

**Linked Set**:
Two or more furniture pieces joined on a level so they move and rotate together as a single rigid assembly.
_Avoid_: Group, section, cluster, bundle

**Share Link**:
A self-contained URL encoding a complete snapshot of a project and all its furnishing variants for read-only viewing or adoption by another person.
_Avoid_: Token, permalink, cloud save, hash
