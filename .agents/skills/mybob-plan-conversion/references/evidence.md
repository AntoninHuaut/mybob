# Evidence, scale and origin

## What the state of the art says

Two families of methods, and the choice depends on a single question: is the PDF vector?

- **Vector** — geometric and rule-based methods dominate and reach good accuracy. That is our
  case. Recent literature describes the chain in four modules: axis grid and dimension
  detection, text recognition and **scale recovery**, line topology reconstruction, geometric
  rectification. That is exactly ours.
- **Scan** — deep learning is needed (semantic segmentation, object detection, OCR). Geometric
  methods fail there on noise and broken lines.

Do not bring out deep learning for a vector plan: it adds nothing and costs reproducibility.

Two results established elsewhere that confirm the split:

- **Vision models read plans badly.** A recent model correctly extracts room names and areas,
  but hallucinates or misses wall details, and a misread wall produces an absurd conclusion. A
  sheet image sent to a model is moreover reduced to about 1568 px on the long side: the
  dimension text of a dense A3 disappears. Reading stays with the script.
- **The textbook method "thick lines = walls, thin lines = doors" does not apply to a PDF.** It
  assumes layers or a clean drawing. A PDF has no layers, and dimension lines are also pairs of
  parallel lines: that is precisely why line pairing returned 44 walls instead of 25. The
  textbook does not say how to tell a dimension from a wall; the drawing does — through the
  partitions' colour fill and through closed chains.

Useful sources: `solidtakeoff.com/guides/how-to-find-the-scale-of-a-pdf-drawing` (hierarchy of
scale sources), `mdpi.com/2075-5309/16/5/1043` (four-module chain, vector versus scan),
`axcelerate.ai/blogs/ai-powered-floor-plan-analysis` (measured limits of vision models on
plans).

## Establishing the evidence before generating

Inventory the real source files, their SHA-256 fingerprints, page counts, drawing titles,
project identifiers, dates and revisions. Separate different houses and outdated drawings.
Check the files exist locally: an old summary, an existing JSON or model notes do not replace
the source. If an essential source is missing, continue the independent audit work and ask for
that source; never declare a regenerated old JSON verified.

Name each house by its town, never by a person's name nor by a file acronym:
`plans-emieville.pdf`, `plan-sannerville.pdf`, and the projects `maison-emieville`,
`maison-sannerville`. The town is read in the PDF title block, not in the received file name.
`pnpm run backup:private` names the copies after `project.id`: renaming a project renames its
backup.

A house often has several PDFs, and the obvious name is not the right one. A
`plans-emieville-scan.pdf` turned out to be a 15-page scan of an earlier edition while the
vector original slept next to it as `plans-emieville.pdf`; a whole session concluded the house
had no vector plan. Before accepting a source, list every candidate file for that house and
compare them on `page.get_drawings()` and `page.get_text("words")`. Prefer vector, and say which
file and which page were used. When the owner mentions a document that cannot be found, ask
where it is rather than substituting the closest name.

Check whether the source is a vector drawing or a scan before promising a chain.
`page.get_text()` and `page.get_drawings()` answer in one call: a vector PDF returns dimensions
and lines, a scan returns neither. The extraction and decision layers need text; the
verification layer (`measure_plan.py`, `compare_plan.py`, the overlay) reads pixels and works on
both. On a scan, the evidence registry is built by hand from the rendered image, and the scale
is printed in the title block for want of a chain to deduce it — a scan at 1/75 is 105 px/m at
200 dpi, not the 157 px/m of a drawing at 1/50.

Render the level plans, sections, elevations and site plan. Inspect readable crops, symbols and
dimension ends included. Extraction and OCR are only an aid. Follow
[references/reconstruction.md](reconstruction.md) for the measurement ledger, the
construction of coordinates and the overlay on the source. Finish the envelope and partition
registry before the final geometry; come back to it when the checks reveal contradictions.

To browse a multi-page PDF (individual renders and annotated contact sheets) and for candidate
wall axes taken from vector lines, use `scripts/render_pages.py` and `scripts/extract_walls.py`
from the repository root (`uvx --from pymupdf python scripts/render_pages.py plan.pdf out-dir/`).
`references/pdf-extraction.md` records the verified traps of these tools: rotated page frames,
scale deduced from a printed overall dimension, and label/area cross-checking. Use the printed
area table as a cross-check (the sum of the rooms must reach the printed total); never deduce a
linear dimension from a stated area.

**A page is located by its text, not by its number from an old note.** The repository scripts
count from 1 (`--pages 8` opens `doc[7]`); only pymupdf itself counts from 0, and a note from a
past session may count in either convention. Two neighbouring pages from the same builder look
alike enough for a hurried overlay to believe it is aligned. Locate a level's page by a text
that only exists on it — the area of a given room, a drawing title — and record that text in
the registry, not an inherited number. `grid_page.py`, `overlay_page.py` and `extract_walls.py`
print the first words of the page read: check that line before reading a render. An evening
pass rendered the attic page while looking for the ground floor: the number came from a note,
the page changed index depending on the convention.

To compare a model with the source without going through the model's geometry, measure the
rendered plan directly: `scripts/measure_plan.py` sweeps lines over the image and reports wall
bands in metres, merging the two faces of a hatched partition and discarding thin dimension
lines. Measure in several places before concluding on a thickness: a window interrupts the wall
and shows its frame where the face should be, which reads as a thinner wall. That is how a
0.34 m wall was taken for a 0.21 m wall.

Render large enough for the thinnest partition. A 7 cm wall needs about ten pixels between its
two faces, so the required resolution depends on the printed scale: 200 dpi is enough at 1/50,
but a drawing at 1/75 needs 300 dpi. Below that, the faces merge into one line and the wall
reads as absent — five walls of a 1/75 plan were declared missing at 120 dpi and all reappeared
at 300 dpi. `compare_plan.py` warns when the thinnest declared wall falls under eight pixels.

### Scale

Three sources, and they are not equal. The order of preference is that of professional
practice, not a personal preference:

1. **A printed dimension** — an isolated dimension or a closed chain. It stays right even if
   the PDF was resized on export. It is the only source used to measure.
2. **A graphic scale** — a graduated bar drawn on the sheet. It shrinks with the drawing, so it
   stays right after a resize. Good cross-check, never a measurement source.
3. **The title-block ratio** (`1/75`, `1:50`) — a claim about the original printed sheet, not
   about the received file. A PDF exported at 117 % keeps its `1/75` and no longer measures
   anything. Read it as a hint, never use it as the scale.

A vector plan exported at 1:1 gives exactly **37.795 pt/m at 1/75** and **56.693 pt/m at
1/50**. Measured on the builder's two houses: 37.79 on plan A, 56.66 to 56.71 on plan B. If the
value deduced from the chains departs from these numbers, it is the file that was resized, not
the method that is wrong: keep the deduced value and note it.

Take the **median** of the per-chain scales, never the mean: a mispaired chain gives an outlier
(53.11 pt/m found on a 1/50 page) and the mean would outweigh the six correct chains.

`check_plan_surfaces.py` prints the recognised scale and its deviation from the nearest
standard (`1/75 expected 37.795 (-0.0 %)`). Beyond 1 %, it warns: the file was resized on
export. It is a diagnosis, not a correction — the measurement stays that of the dimensions.

On a scan there is no chain: the scale is read in the title block, and the ratio becomes the
only source again, with the uncertainty that goes with it.

### Origin, when no chain covers the axis

Scale comes from the chains; so does the **origin**, and that is where it breaks. A partial
chain does not start at the edge of the level: taking its start as the origin shifts the whole
level. Page 14 of plan B only has a vertical chain of 2.78 + 1.27 = 4.05 m for an 8.50 m
footprint; the origin fell 3.5 m too low, every area label projected to negative z, and the
seven attic rooms came out `room without a label`. You then believe room
names do not match, when it is the frame of reference.

The rule: if an axis's longest chain does not cover the level footprint, the **overall
dimension** gives the origin. Beware of what is called "the footprint": it is that of the
**building**, not that of the level's floor. A recessed level — an attic between rafters, whose
floor starts 1.27 m from the façade — has a smaller footprint than the overall dimension.
Computing the origin with the level footprint shifts everything by half the gap: on plan B,
4.45 m, and the seven attic rooms come out `room without a label` again.

So: look for the dimension whose value equals the level footprint; failing that, the axis's
largest dimension, and take **its** value for the origin (`at - value * scale / 2`), never the
level's.

The symptom to recognise: area labels falling outside the level, a computed total far below
the printed total, or a frame whose origin changes between two levels of the same page. Check
the frame before suspecting the geometry.
