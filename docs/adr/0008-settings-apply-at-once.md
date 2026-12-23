# Settings apply at once, beside the house

Status: accepted

Editing a piece opened a modal window over the house: nothing showed until Enregistrer, and Annuler dropped everything. The windows grew to three screens for a kitchen, while the plan's own panels already applied each change.

Settings of a selected object now open in the left panel and apply as soon as a control is committed, one undo step each. We rejected keeping Enregistrer beside a live preview: the house would show a state that is neither saved nor lost, and every action outside the panel would have to ask what to do with it.

## Consequences

- An impossible value is refused where it is typed and the house stays as it was. Two changes that are only valid together have to be made in a valid order.
- « Revenir au départ » replaces Annuler: it restores the layout found when the settings of the piece opened, itself undoable.
- Switching an option off (an island, wall units, upholstery) drops its details at once; Ctrl Z brings them back.
- The form follows the saved piece after each change, so what was not touched keeps its exact metres and undo shows in the open panel.
- The plan and exterior panels still sit on the right until they move into the same panel.
