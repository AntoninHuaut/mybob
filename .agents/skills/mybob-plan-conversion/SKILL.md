---
name: mybob-plan-conversion
description: Reconstruct or regenerate Mybob house JSON from architectural PDFs. Splits what a script may do (measure, compute, verify) from what the AI must decide (which wall, which thickness, which dimension), gates the result on the surfaces printed in the plan, and records the traps that already cost a session.
---

# From the PDF to the Mybob plan

Deliver a faithful, traceable reconstruction in the current schema. An importable JSON is only
the first technical gate: do not promote a guessed geometry to a finished conversion because it
passes validation.

Read `AGENTS.md`, `docs/PROJECT-FORMAT.md`, `src/model/schema.ts` and `src/model/validate.ts`.
Follow the maintenance skill for any change to the repository. Keep the original plans,
rendered pages, evidence registries, overlays and personal bundles in the ignored directories
(`reference-documents/`, `artifacts/plan-review/`). A personal project that must live under
`public/projects/` follows the `private-*.json` convention (ignored by git);
`scripts/check-public-build.mjs` stays the authority on what may be published. Never add
personal data to the public asset allowlist.

The reference cases of this document are called **plan A** (ground floor, page 8, 1/75) and
**plan B** (ground floor page 13, attic page 14, 1/50) — pages counted from 1, like the
`--pages` options of the repository scripts. No person, builder or file name is written here —
the repository is public; the town, however, is allowed by the owner (see house naming below).
The plans themselves live in `reference-documents/`, ignored by git.

Plans are French architect drawings: their printed vocabulary (RDC = ground floor, combles =
attic, cloison = partition, allège = sill, trémie = floor opening, SH = habitable area (ceiling at least 1.80 m), cartouche
= title block) is quoted as printed.

## The rule: a script measures, the AI decides

**A script measures or computes. It does not decide.**

Every decision — which wall exists, what thickness it has, which printed dimension goes on
which face, where a partition stops — is made by the AI, then verified by a script. A script
that guesses produces a plausible, wrong result, and nobody sees it: that is exactly what the
hatched bands cost.

Corollary, and it is the owner's condition: **a script that is not 100 % exact does not enter
the chain**. It stays a proposal to validate, or it disappears. Better a precise AI with few
tools than an approximate tool you trust.

## The inventory

The scripts listed here live in `scripts/` at the repository root, not in the skill folder:
they are shared with CI (`--self-test` mode), npm scripts and other skills, and tracked by
Prettier. Never move or duplicate them into `.agents/`.

| script                     | what it does                                               | exactness                                                            |
| -------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------- |
| `extract_plan_evidence.py` | reads dimensions, chains, area labels                      | **100 %** — reading, no interpretation                               |
| `check_plan_surfaces.py`   | compares printed areas and project polygons                | **100 %** — computation, it is the exit gate                         |
| `check_site.py`            | checks plot, siting, levels and roof against the site plan | **100 %** — computation, refuses gaps and flags the undimensioned    |
| `plan_faces.py`            | computes rooms from the level's walls                      | **100 %** — computation, no detection                                |
| `compare_plan.py`          | measures the ink under each model wall                     | **100 %** — measurement, corrects nothing                            |
| `audit-plan.ts`            | internal consistency of the project                        | **100 %** — computation                                              |
| `check-plan-decisions.ts`  | arithmetic of the decisions and replay of the envelope     | **100 %** — computation                                              |
| `extract_plan.py`          | partitions, from the drawing's colour fill                 | **100 % on partitions**, blind to hatched bands                      |
| `derive_outline.py`        | level outline, from closed chains and ink                  | **exact on plan A**, refuses plan B (undimensioned depth)            |
| `extract_doors.py`         | interior doors, from the drawing's swing arcs              | **exact on the arc**, silent on doors without an arc (see below)     |
| `generate_project.py`      | exterior walls, thicknesses and openings read on the plan  | **exact but incomplete**: never invents, omits what it does not read |

The last four are the only ones producing geometry. They are usable because they invent
nothing: `extract_plan.py` only returns filled rectangles, `derive_outline.py` only keeps an
outline if every edge is reproduced by a printed sequence or filled by a dimensioned thickness,
`extract_doors.py` only returns a door if a quarter circle and its leaf can be measured,
`generate_project.py` only places an opening on a closed chain. What they cannot read is
missing, and it is up to the AI to see it.

**Interior doors** are not dimensioned, so no chain carries them — but their **symbol** is
standardised, and that is what gets measured. See [Interior doors, read on the arc](references/outline-and-doors.md): the
script returns the hinge, the width and the swing direction, and it reports the doors it cannot
read instead of guessing them.

## Two loops, and not confusing them

CI tests run on **synthetic** plans: no personal data in the repository. They check the
mechanics — a chain closes, an area pairs, a room is computed. They say **nothing** about
fidelity to the plan.

The real PDFs are the only source of truth, and they stay local (`reference-documents/`,
`artifacts/plan-review/`, ignored by git).

| loop       | material        | what it proves                     | where |
| ---------- | --------------- | ---------------------------------- | ----- |
| regression | synthetic plans | the code still does what it did    | CI    |
| design     | the real PDFs   | the approach works on a real house | local |

**A green CI does not validate a plan.** Twice in the same session, a script passed its
self-test and broke the real plan:

- `merge_openings` carried openings over by their offset: on the real plan, two walls six
  centimetres apart got confused and the garage opening landed in bedroom 1;
- `merge_partitions` took the thickness from the fill: on the real plan, the garage/WC
  partition went from 15 to 10.2 cm and the WC gained 0.09 m².

Both were caught by the area gate on plan A, not by CI. A synthetic self-test is a regression
net, not a validation.

### The design loop, as commands

```sh
# 1. Read the document.
uvx --from pymupdf python scripts/extract_plan_evidence.py plan.pdf registry.json --pages 8
uvx --from pymupdf python scripts/extract_plan.py plan.pdf plan.json \
    --scale 37.795 --envelope x0,y0,x1,y1

# 1 bis. Derive the level outline, instead of writing it by hand.
python scripts/derive_outline.py registry.json outline.json --pages 8 \
    --pdf plan.pdf --plan plan.json

# 1 ter. Read the interior doors on their arcs, and compare with the project.
python scripts/extract_doors.py plan.pdf 8 doors.json --registry registry.json \
    --pages 8 --compare out.json --level rdc

# 2. Build: exterior walls, partitions, openings, thicknesses read on the plan.
python scripts/generate_project.py plan.json registry.json modele.json rdc out.json \
    --pages 8 --outline outline.json

# 2 bis. Or only the openings, when the model's walls are already right.
python scripts/generate_project.py plan.json registry.json modele.json rdc out.json \
    --pages 8 --openings-only --outline outline.json

# 3. Judge the result, not the drawing.
python scripts/check_plan_surfaces.py registry.json out.json --level rdc --page 8
python scripts/plan_faces.py out.json --level rdc --compare
node --import tsx scripts/audit-plan.ts out.json

# 4. Recompute the closed rooms from the walls, and rewrite the project.
python scripts/plan_faces.py out.json --level rdc --apply --write out.json
```

The third step is the one that counts. As long as a room is out of tolerance, the plan is not
finished — unless the gap is documented as an inconsistency of the plan itself, which is a
result, not a failure.

**The audit has a gate the areas do not**: `room-unreachable`. A room can be exact to the
square centimetre and have no door. On plan B, nine rooms out of nine were exact and six were
unreachable by the walk, because the ground floor did not have a single opening. Areas do not
see it: they only compare the rooms they are given. All three gates are needed, and
`reachedRooms` is read on every pass.

**Two more audit kinds are blocking** (`audit-plan.ts` prints them and exits with code 1):
`wall-room-gap` (the inner face of a wall further than 3 cm from the edge of the room it
bounds, a partition being fine when it is flush with one of its two rooms),
`opening-under-roof-uncarried` (an opening in a knee wall or dormer back wall that lies under
the roof covering and that no `site.roofs[].windows` entry nor `dormers` entry carries). The
fix is to recalibrate the walls on the printed dimensions, never to resize the room, and to
declare the dormers and roof windows. A back wall that exceeds the covering without a dormer
is already refused by the import (`validateProject`).

The fourth removes the partition returns that stuck out into a room: on plan A, the audit goes
from eight warnings to one.

A level under a roof slope does not follow this loop as is: the floor stops at the rafter and
the page prints three area tables. See [A level under a roof slope](references/attic-roof-site.md).

When a real plan reveals a pattern the fixtures do not cover, add the pattern to the fixture
**and** the line to the reference that owns the step. A fixture that does not come from a real case is a fixture that
reassures wrongly.

## References, by step

Read this file in full, then only the reference of the current step.

| when you are                                                          | read                                                 |
| --------------------------------------------------------------------- | ---------------------------------------------------- |
| choosing the source, scale and origin                                 | [evidence](references/evidence.md)                   |
| rendering PDF pages or converting their coordinates                   | [pdf-extraction](references/pdf-extraction.md)       |
| keeping the measurement ledger or placing faces and axes              | [reconstruction](references/reconstruction.md)       |
| deriving a level outline or reading interior doors                    | [outline-and-doors](references/outline-and-doors.md) |
| writing and checking wall, thickness and dimension decisions          | [decisions](references/decisions.md)                 |
| assembling the project: walls, openings, common reference             | [construction](references/construction.md)           |
| transcribing WC, showers, baths, basins and kitchens                  | [fixed-equipment](references/fixed-equipment.md)     |
| writing project JSON, or facing a `validateProject` refusal           | [schema-traps](references/schema-traps.md)           |
| working on an attic, roof, dormer, plot or terrain                    | [attic-roof-site](references/attic-roof-site.md)     |
| checking areas, rooms, the audit, the overlay or the browser          | [verify](references/verify.md)                       |
| correcting a generated wall, or looking for a missing or invented one | [retouching](references/retouching.md)               |

## Delivering an honest completion state

Provide the local importable JSON, the evidence registry, the before/after changes, the audit
report and the results of the source comparison and browser review. State the maximum measured
residuals and the unresolved elements instead of an invented accuracy percentage. Mark the
result provisional as long as material dimensions, the source comparison or the visual checks
remain unresolved. Name the missing evidence precisely. Never claim perfection, survey accuracy
or a deployment without the corresponding evidence.

Give the breakdown, not a percentage: which walls come from the drawing, which walls come from
the model, which openings are missing, which rooms are out of tolerance and by how much. A plan
whose garage is 1 m² off is a plan to fix, not to present.

## Closing the loop

This skill is a working document, not a finished procedure. After a conversion pass, before
declaring it finished:

1. **Ask the owner what must change.** Name the concrete choices made and ask which are wrong
   or missing: the source file kept, the level's page, the wall thicknesses kept, the openings
   left unresolved, the automation done by hand, the area gap they notice first. The owner
   knows the house and the builder; the AI knows what the scripts did. Neither half is enough
   alone.
2. **Record the answer in the reference that owns the step**, or here when it concerns every step, not in a conversation log.
   A correction that stays in an exchange is lost at the next session.
3. **Turn repeated manual work into a script step.** If the same thing was done twice by hand —
   locating the level's page, reading a scale, pairing faces, placing a dimension line — it
   belongs in `scripts/`, with a fixture and a CI step. Only automate what can be verified: a
   step that silently guesses is worse than a manual step written down in black and white.
4. **Keep the failure in the skill.** A wrong conclusion that cost a session (a scan taken for
   the only source, a wall proven by the opposite façade) is worth more than a success,
   provided the trap is written where the next session will read it.

Ask the questions once, at the end of the pass, as a short, precise list. Do not ask for
confirmation at every step: the owner asked for the work, not for a running commentary.

## Backing up personal projects

The reference copy of a personal project is `reference-documents/<id>.json`. A
`public/projects/private-*.json` file is only a working copy, loaded by `dev:private`. It can
go stale: in a real session, an old `private-*.json` was imported into the browser instead of the
reference, and the upper floor's windows and a whole kitchen looked lost. Import into the browser
from `reference-documents/`. When a working copy is needed, copy the reference over it first. If
the two disagree, the reference wins unless you know the working copy carries newer decisions.

```sh
pnpm run backup:private
```

Copies every `public/projects/private-*.json` to `reference-documents/<id>.json`. It refuses
to overwrite a reference that differs and is more recent than the working copy (`--force`
overrides). **Run it after every decision pass**, not only at the end: a copy three passes old is worse than no copy,
because it looks like a backup. In a real session, the two copies had drifted by three keys and
by ten keys — including the whole `site` of the second plan, added after the copy. It happened
again: the plan B fixes of a later session (WC walls, dormers, roof windows) lived only in a
`private-*.json` that was then lost, and the next session found the older copy, redid the
measurements from the PDF and found the same defects. Keep the correction script next to the
copy (`reference-documents/historique/`): it replays the decisions on any older copy.

`reference-documents/` may be a **junction** to a synced folder (kDrive, OneDrive): scripts see
no difference, and PDFs as well as copies leave the repository. The folder is git-ignored, so
git never crosses the junction. After creating it, check that
`reference-documents/plans-emieville.pdf` opens: a broken junction shows on opening, not on
creation.

Keep intermediate states in `reference-documents/historique/` rather than overwriting them: a
wrong provisional model is the evidence of what failed, and it is what made it possible to
understand why the second plan did not hold.
