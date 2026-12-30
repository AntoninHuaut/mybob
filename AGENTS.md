# Mybob / Maison — agent instructions

## Start here

1. [docs/CONTEXT.md](docs/CONTEXT.md) — what not to read, and how UI words map to code names.
2. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — the code map. Read "In one minute", then only
   what your area needs: `grep -n '^#' docs/ARCHITECTURE.md` lists the sections, and
   `grep -i '<area or file>' docs/ARCHITECTURE.md` finds its module map line. Before you change
   behavior, also read "Invariants not to break" and "Known traps".
3. The one doc for the area you touch: [USAGE](docs/USAGE.md),
   [PROJECT-FORMAT](docs/PROJECT-FORMAT.md), [FURNITURE](docs/FURNITURE.md), [EXTERIOR](docs/EXTERIOR.md),
   [UI-REFINEMENT](docs/UI-REFINEMENT.md), [DEPLOYMENT](docs/DEPLOYMENT.md),
   [E2E](docs/E2E.md), [BRAND](docs/BRAND.md).
4. Then only the files that map names. Do not re-read all of `src/` to "get oriented": the map
   exists so you don't have to. If it is wrong or silent about what you needed, fix the map in
   the same change.

Skills: maintenance and releases follow
[.agents/skills/mybob-maintenance/SKILL.md](.agents/skills/mybob-maintenance/SKILL.md);
opening a workable issue follows
[.agents/skills/mybob-issues/SKILL.md](.agents/skills/mybob-issues/SKILL.md).
These files replace reliance on any previous chat context.

## Product and privacy

- Language: the web application's user-facing text (UI labels, messages, validation errors
  shown to the user, bundled project names) is French. Everything else is English: code,
  identifiers, comments, tests and test titles, scripts and their output, documentation,
  skills, commits, PRs and issues. Exceptions kept on purpose: the CI job names (the required
  check is matched by name) and `maison-atelier:` storage keys.
- Desktop keyboard/mouse is the primary target. Babylon.js + TypeScript + Vite,
  modular JSON projects and parametric furniture, metres internally.
- Keep the application adaptable to other houses. Never hardcode the owner's house dimensions
  or identifiers into scene/UI logic.
- The owner explicitly wants their house **absent from the repository and the deployed site**.
  The repository is public: personal plans live in `reference-documents/<id>.json` (the
  reference) and in their working copies in `public/projects/private-*.json`. Both are
  git-ignored and never committed, so never force-add a file (`dev:private` loads every `private-*.json` present), and
  their Git history has been purged before publication. Which copy wins:
  [Backing up personal projects](docs/DEPLOYMENT.md#backing-up-personal-projects). Public builds include only the fictitious
  demonstrations; personal plans are imported locally. Preserve the allowlist in
  `vite.config.ts` and `scripts/check-public-build.mjs`. Never commit original PDF/photos,
  secrets or generated private bundles.
- No account/backend/cloud storage for house data. Browser localStorage is per origin and
  browser profile. Exports are the migration/backup mechanism.
- The owner is highly motion-sick in VR. In the headset, the camera moves only when the
  visitor moves physically; every other change of viewpoint is a cut behind a blink or fade.
  The owner tests headset features on a Quest 2.
- Cloudflare **Pages**, connected to GitHub `main`, is the deployment path. Do not replace it
  with Workers, Netlify or Sites. Access restrictions are managed in the owner's Cloudflare
  account.

## Implementation

- Preserve geometry, collision constraints, stable IDs, import validation and undo/redo. Never
  resize a room to hide a discrepancy with the source plan.
- Settings of an existing object apply at once, one undoable step per change, in the left panel
  beside the house ([ADR-0008](docs/adr/0008-settings-apply-at-once.md)). An impossible value is
  refused under its field and changes nothing. Preserve exact unedited values despite rounded UI
  measurements.
- Every setting the project JSON can carry has its control in the UI, in a folded « Avancé »
  section when it is rarely needed, and travels in exports and share links.
- Reactivity must not replace active native form controls on every keystroke or selection.
  Keep units attached to fields and inputs aligned when labels wrap.
- Overview uses camera-facing façade cutaways by default; plan uses neutral lighting. Full
  volumes remain in walk and in Vue 3D’s maison fermée state. Solar preview is approximate and requires explicit
  location/orientation.
- Keep controls compact and task-specific. Navigation is global; furniture is edited in the side panel.
  No favorite feature, misleading photo/link-to-3D flow, shopping list or compulsory furniture
  clearances.

## Documentation

- One source of truth per topic. A rule, a map or a behaviour belongs in exactly one document;
  everywhere else, link to it. Do not restate the module map outside `docs/ARCHITECTURE.md`.
- Documentation describes what the code does now. Delete a section when the behaviour it
  describes is gone, rather than leaving a stale paragraph behind.
- When behaviour changes, update the doc that owns it. Never place credentials, Cloudflare
  Access OTPs, private email lists or API tokens in documentation.

## Work and verification

Use Node 26 and `pnpm install --frozen-lockfile`. While working, run
only the touched unit test files; they mirror the module they test (`tests/furniture.test.ts`,
`tests/plan-openings.test.ts`): `node --import tsx --test --test-isolation=none tests/<zone>.test.ts`.
The `.githooks/pre-push` hook, enabled by `pnpm install`, runs the type check and all unit tests
(under 20 s) before every push: most red CI runs were type errors or unit failures. Fix what it
reports; never push with `--no-verify`. Leave the full e2e suite to CI.
`pnpm run ci` (format, unit tests, build, public-build check) is the local release gate;
it does not run e2e. Happy DOM and Babylon NullEngine prove behavior, not visual correctness.

### Local browser verification policy

Local Playwright/e2e runs and browser checks are allowed whenever they help verify a change.
Stop only your own browser runs. Recipes live in [E2E](docs/E2E.md).

Agent-created visual evidence must stay local and ignored: never commit images or
image-reference reports, or upload browser captures, HTML reports or traces to PRs, Actions
or external services. One exception, on the owner's request: public-facing visuals captured from
the official public demonstration only (`studio-demo`, or `maison-demo` once it replaces it) may
be committed for the README screenshots in `docs/images/`, the share preview `public/og.jpg`,
and the landing-page images (`assets/home-*.jpg`). Never publish captures of other house
fixtures. Text evidence must omit private identifying
information and encoded image attachments. CI keeps its browser tests but uploads no browser
image/report/trace artifacts; every shard builds and checks the public application itself.

Several agents share this machine. The e2e suite takes a free port on every run
(`playwright.config.ts`): never hardcode a port, never add `--strictPort` on a known one, and
never stop another agent's Vite server. `pnpm run dev` already increments its own port; an
orphaned `vite preview` is simply ignored because the suite picks a different port.

All changes must go through a pull request (MR) to `main`. Do not commit or push changes
directly to `main`. Branch names are `<type>/<kebab-case-slug>`, using the Conventional Commit
types below (`feat/walk-lighting`, `fix/garage-door`). Commit messages follow
[Conventional Commits](https://www.conventionalcommits.org/): `type(scope): description`,
description in English, imperative mood, no trailing period.
Types: `feat`, `fix`, `docs`, `refactor`, `test`, `perf`, `chore`, `build`, `ci`. Add `!` after
the type or scope for a breaking change. A local test pass is not a substitute for the remote
CI. Never merge while any required check is pending, failed, cancelled or missing; verify the
checks for the exact latest PR commit. The owner authorizes auto-merge through GitHub once
required CI checks pass; enable it for completed, validated changes without asking again, and
list in the final report the choices you made alone, since the owner may read it after the merge. Never
bypass branch protections or required checks.

Never block on CI with long sleeps. Push, enable auto-merge, then continue other work; check
`gh pr checks` afterwards. A `sleep` longer than about 30 s is a smell: do something useful
instead.

Use existing app architecture instead of rewriting the renderer or migrating frameworks. When
the user asks for independent agent reviews, delegation is appropriate; otherwise follow the
current session's delegation rules. Complete authorized fixes, but never claim a deployment
until GitHub CI and the Cloudflare Pages check succeed for the pushed commit.
