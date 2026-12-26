# MyBob

A browser-based architectural home planner where residents draw floor plans, walk through their house in 3D, and arrange furniture at real dimensions.

## Language

### House & Space

**Project**:
A self-contained house description made of one or more sub-projects. The code calls it a house (`houseId`), since each stored `HouseProject` is one sub-project.
_Avoid_: Document, file, workspace, model

**Sub-project**:
A complete, independent version of the house within a project, with its own levels, exterior site features, furniture layouts and finishes.
_Avoid_: Variant, version, option, branch

**Level**:
A horizontal story of a sub-project with its own floor elevation, ceiling height, walls, rooms, and furniture layout.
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

**Section**:
An ordered, named organizational container within a single level used to group furniture pieces in the list without altering their physical placement or links.
_Avoid_: Group, folder, tag, room, category

**Linked Set**:
Two or more furniture pieces joined on a level so they move and rotate together as a single rigid assembly.
_Avoid_: Group, section, cluster, bundle

**Share Link**:
A self-contained URL encoding a complete snapshot of a project and all its sub-projects for read-only viewing or adoption by another person.
_Avoid_: Token, permalink, cloud save, hash

### Tools

**Active Tool**:
What takes the next click on the house, such as measuring, placing a piece or drawing walls. There is at most one: starting another ends it, and without one a click selects.
_Avoid_: Mode, current tool, armed tool
