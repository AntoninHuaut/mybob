# Extraction and decisions

## 1. Extraction

`scripts/extract_plan_evidence.py` turns a PDF into a deterministic registry: pages, classified
labels (dimensions, openings, sills, room areas, levels, slopes), area tables, and dimension
chains with their closure residual and the scale deduced from the label centres alone. A chain
is only kept as closed if its contiguous segments sum to the printed total; wall thicknesses
and isolated dimensions are reported separately instead of being merged into the sum.

## 2. Decision

One record per wall face and per opening, each carrying an evidence class (`printed`,
`printed-partial`, `derived`, `scaled`, `assumed`) and an `unresolved` flag.
`scripts/derive_plan_decisions.py` writes a conservative skeleton. A printed dimension measures
between **finished faces**, never between axes: the script enumerates the end conventions
(axis, own half-thickness, neighbour half-thickness) and keeps the one that reproduces the
printed span. A length alone proves nothing — two walls of the same length on two different
dimension lines give the same number — so a face is only claimed if something positional
anchors it to that span. Two anchors exist, and the script tries them in this order:

- **`openings`** — the wall's own openings. Their printed positions must imply a single wall
  origin, and the wall must fit in the span.
- **`envelope`** — a closed chain whose sum equals the level outline's extent on its axis.
  Such a chain covers exactly that extent, so its origin is a boundary of the outline and its
  segments become absolute coordinates. The reading direction is unknown: keep the one that
  finds the most model boundaries, and drop the chain on a tie. The chain's line is then placed
  in the model frame — the two axes give each other their origin — which says which side of the
  outline it measures. Only a wall carrying the face on that side can be proven by it; without
  this filter, a west wall gets "proven" by the east façade's chain, which happened on a real
  plan.

Zero offsets give `printed` (or `printed-partial` on an open chain); non-zero offsets give
`derived`, because the length then depends on the declared thicknesses. An envelope wall set
back by half a thickness at both ends of the outline is `derived` from the printed overall
extent.

**Two end conventions often give the same length.** A 3.92 m wall between two 0.34 m walls is
4.09 m whether you start from its north face or its south face. Deciding by an arbitrary rank
discarded the right one and left the face unresolved; every convention is therefore returned,
and the positional anchor chooses. On plan A, this fix alone takes resolved faces from 2 to 4
and removes two `wall origin not declared` warnings.

**What the gate cannot prove, and must be said.** On plan A, after deriving the outline and
this fix, **21 faces out of 25** remain unresolved, so the gate still fails without
`--allow-unresolved`. The count breaks down as follows, and it is not a script defect:

- **11 faces** are walls **without any opening** that do not carry the outline face. No anchor
  reaches them: `openings` has nothing to pair, and `envelope` only proves walls touching the
  measured side. Their length is indeed reproduced by a printed sequence, but nothing says
  _where_ it sits.
- **6 faces** only have **interior doors** (0.73/2.04), which are dimensioned nowhere — see
  below.
- **6 faces** have a printed opening, but the sequence reproducing the length does not contain
  that opening: the façade dimension and the opening dimension are not on the same line.

The 6 unresolved openings are exactly the **interior doors**. A script will never make them
exact: they are read in ink and placed by hand. As long as they stay `scaled`/`unresolved`, the
gate cannot be passed on a real plan, and that is the intended behaviour — construction does
not start on an assumption. Unblocking is a decision to document (class them `assumed` with
their justification), not a tolerance setting.

`scripts/check-plan-decisions.ts` is the gate between layers 2 and 3. It recomputes every claim
instead of believing its prose: the referenced span must sum to the declared length, the wall's
axis length must follow from that length and the declared offsets, an opening's printed width
and height must match its segment, and every chain must come from the level's own pages. An
`envelope` claim is replayed from the declared frame: the chain must still sum to the outline
extent, and the span's world interval must fall on the wall faces or the opening's reveals. It
also rejects a face resting on an unclosed chain, a `printed` claim without a chain reference, a
`printed-partial` claim on a closed chain, a missing decision for a wall or an opening, and an
opening offset that contradicts its chain once the wall origin is declared. It fails as long as
a decision stays unresolved: construction does not start on an assumption. In **merge** mode,
walls come from the model and the decision builds nothing: `--allow-unresolved` then lets an
unresolved face through, never a contradiction. Without that flag, the gate cannot be passed on
a real plan (21 unresolved faces out of 25 on plan A, after deriving the outline) and the
documented pipeline never runs end to end.

```sh
uvx --from pymupdf python scripts/extract_plan_evidence.py plan.pdf artifacts/plan-review/registry.json --pages 13,14
python scripts/derive_outline.py artifacts/plan-review/registry.json artifacts/plan-review/outline.json --pages 13 --pdf plan.pdf
uvx --from pymupdf python scripts/derive_plan_decisions.py project.json artifacts/plan-review/registry.json rdc artifacts/plan-review/decisions.json --pages 13 --outline artifacts/plan-review/outline.json
node --import tsx scripts/check-plan-decisions.ts artifacts/plan-review/decisions.json project.json artifacts/plan-review/registry.json
```

Pass `--pages` with the pages carrying the level. Without it, the script mixes every page of
the registry, and a ground-floor wall gets "proven" by an upper-floor dimension: this single
error produced four false proofs on a real plan.

The registry and the decision file carry real plan data: keep them in the ignored directories,
never in the repository. `tests/fixtures/plan-reference/` contains the synthetic reference plan
(registry, project, decisions) that `python scripts/derive_plan_decisions.py --self-test` and
`tests/plan-reference.test.ts` check in CI; it contains no real data and must stay that way.
`tests/fixtures/plan-outline/` carries the three registries of the outline layer — corner notch
(plan A pattern), façade notch with a depth deduced from a dimension in centimetres (plan B
pattern), and an extent carried by a single chain — that `python scripts/derive_outline.py
--self-test` replays, synthetic PDF included. These fixtures come from real plans: an invented
fixture reassures wrongly.

Classify dimensions as printed, derived, scaled or assumed. Keep for each value its page, its
endpoints, its equation and its uncertainty. Derived values refer to independently transcribed
dimensions, not to the output JSON. Resolve contradictory chains through revisions and
measurement conventions; never average them silently. Never deduce a linear dimension from a
stated area.
