# Fold the Extérieur view into Vue 3D as a « Maison fermée » state

The Extérieur view was a third 3D view duplicating Vue 3D's camera, lighting and framing with a different cutaway state. We folded it into Vue 3D: the button `#house-closed` toggles a maison fermée state (full volumes, roof, exterior framing) while Vue 3D stays the active view, so there is one 3D view with one camera path and one set of tools instead of two.

## Considered options

- **A separate Extérieur view button** (previous design): two 3D views to keep visually consistent, and the button was hidden for projects without a site, so the closed house was invisible where a roof preview matters most.
- **A « maison fermée » checkbox inside Vue 3D's tools**: rejected — the state belongs in the view switch, next to the view it modifies, not in a tool panel.
- **The chosen toggle button** in the view switch: available for every project, with or without a site; without a site it frames the building instead of the plot.

## Consequences

- The maison fermée state is transient by design: it resets to the cutaway when switching to Plan or Visite or loading another project, and is stored nowhere (not in localStorage, not in share links).
- The tools stay the same in both states: occlusion and dimensions remain active while the house is closed. Furniture editing, room labels and paint stay disabled there (the walls face the camera).
- The adaptive-resolution and shader-warmup systems keep a distinct `overview+exterior` key: the closed state renders different geometry (roof, full volumes) and deserves its own warm-up and quality floor. Its user-facing label is « Maison fermée ».
