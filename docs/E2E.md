# End-to-end tests

Playwright scenarios only use the public demonstration build, served on `127.0.0.1`, on a free port drawn on every run. They target neither the deployed site nor a personal project. Every test starts with a blank browser context and storage.

One-time prerequisite: `pnpm exec playwright install chromium` (on Linux,
`pnpm exec playwright install --with-deps chromium` on first install). Port choice and
server: `playwright.config.ts`.

Renderer: locally, Chromium keeps the machine's GPU and runs one worker, as several agents share the machine (`--workers=N` for more).
CI (`CI` set) forces software WebGL with two workers: Mesa's llvmpipe on Linux, twice as fast on
this scene as Chromium's SwiftShader (148 s against 77 s for nine scenarios on one runner), which
stays the fallback elsewhere. Either switches the app
to its software-renderer path (`hardwareRenderer` in `viewer.ts`: no shader warm-up, no orbit
occlusion). Reproduce a CI-only failure with `CI=1 pnpm exec playwright test ...`.

CI records no trace, screenshot or HTML report, as it uploads none. A local failure keeps a trace
(actions, DOM snapshots, console, network) without the filmstrip: its continuous page capture
slows a software-rendered scene up to 20 times (measured 2026-12-22: two tests took 81 s with
the filmstrip, 9 s with DOM snapshots only).

After every `goto` or `reload` of the app, a test calls `startupDone(page)` (`e2e/startup.ts`:
start-up finished, or stopped on a modal question such as a received link)
before acting. Start-up awaits work (the project files, the texture worker) before it loads
the project and wires the controls, while the page already shows the template: a click or a
file import made earlier reaches a control with no handler, or one whose project is not
loaded yet.

After a project change, the new title and Plan hints can appear while the opening dialog still
blocks input. Once the change has started, call `projectReady(page)` from `e2e/importProject.ts`
before sending mouse coordinates, keyboard input or programmatic focus. The `selectProject`
and `startDrawing` helpers already do this.

A slow CI runner can block the page for several seconds. Read a passing Plan notice with
`planNotice` (`e2e/planDrawing.ts`), and wait for a house to load with `projectShown` or
`HOUSE_LOAD` (`e2e/importProject.ts`).

## Execution policy and CI recipes

[AGENTS.md: Local browser verification policy](../AGENTS.md#local-browser-verification-policy)
is the single source of truth for local runs and permitted evidence. CI runs the browser
workflows in ten shards; the same commands work locally:

```sh
pnpm run build
pnpm run check:public
node scripts/e2e-shard.mjs n/10
```

To run a single test on an already-built `dist/`:

```sh
pnpm exec playwright test e2e/<failing-file>.spec.ts --grep "^exact failing test title$" --workers=1 --repeat-each=1
```

Scenarios: `e2e/workflows.spec.ts` (sofa against a wall, refused value, sub-projects, JSON
export/import, plan/PNG, measurements, welcome), `e2e/furniture-actions.spec.ts` (chairs and
table, TV link, dragging), `e2e/share-link.spec.ts` (link sharing: recipient read-only,
adoption, silence for the owner, old link, corrupted hash), `e2e/first-steps.spec.ts`
(« Premiers pas » card, help), `e2e/concurrent-tabs.spec.ts` (two tabs on the same storage),
`e2e/orbit-shaders.spec.ts` (shader reuse during orbit and cleanup on project switch),
`e2e/view-state.spec.ts` (accepted view chrome, project/level resets, no control over another nor off screen on seven formats, and the visit on a phone: joystick, look, exit),
`e2e/plan-design.spec.ts` (room drawn and divided on the Plan with « Murs », the wall tool marks existing corners with `data-point` for `e2e/planDrawing.ts`; door placed by click and dragged, partition selected and dragged on the Plan, undone and
redone, a too-narrow drag refused, inspector edits, a window dragged onto the door refused, then walked through in Visite; a deep room, a flight turned to climb straight ahead of the visit's start, and the visit walked up it until the header reads « Étage 1 » (the real browser's frame loop, which the headless unit tests do not reproduce); `#viewport[data-walk-room]` names the room the visitor
stands in; every Plan click selects, quick successive clicks and a long press included; a newcomer draws a room with the mouse, guided by `#plan-hint` and the pointer label, then undoes it).
`pnpm run test:e2e` builds and checks the public output before running all scenarios in CI.
`pnpm run test:e2e:built` runs scenarios on the already verified build. Browser HTML reports,
screenshots, test-results and traces are not uploaded by CI. Each shard builds
the public application and runs its public check instead of waiting for the build job. Inspect text logs for failures and follow
the linked local policy before reproducing a failure.

Scenarios run in desktop Chromium, on a software renderer, to stay runnable on a
machine without a GPU. They go through the interface and downloaded files, without accessing
the engine's internal instance nor modifying `localStorage` directly. Assertions on visible
text match the French interface.

`e2e/screen-lines.spec.ts` uses only the bundled studio. It probes exported Plan dimension
coverage at DPR 1 and 2 and repeated settled overview exports after Plan round trips. The
overview scenario waits for the 32-image settle window, so its idle poll budgets for software
frame times far slower than a GPU. Downloaded PNG data is decoded in memory, and only numeric
summaries reach text logs; there are no image or trace attachments. These CI-only probes do
not replace visual acceptance of thin window geometry or a measured motion-performance
comparison.

Configuration: `playwright.config.ts`.

CI collects the current test list before assigning every test to exactly one shard,
longest estimates first. `scripts/e2e-durations.json` records each test's median worker
milliseconds over several CI runs; a test without a record counts as 30 seconds. Single-run
timings vary up to 2× per test on the shared runners, hence the median. Refresh them with
`node scripts/e2e-shard.mjs --refresh`, which reads the last six successful pull request runs
through `gh` (runs on `main` skip the tests their PR already played); give run ids
instead (`--refresh <run-id>...`) for tests that only a branch has played.
The unit test job fails once more than ten tests have no record (`--check`).
`node scripts/e2e-shard.mjs n/10 --list` checks membership without running browsers.

A shard skips its tests when they already passed with the same inputs, on `main`, earlier in
the same PR or, for a push to `main`, on the PR it merges. A merge result no run has tested has
another fingerprint, so it is tested in full. The shards' sparse checkout (`ci.yml`) leaves the documentation, unit tests
and skills off the runner, and `scripts/e2e-fingerprint.mjs` hashes every file present: what
is not hashed cannot be read. The built `dist/` is not compared: Tailwind's optimiser drops one
unused rule in about one build out of twelve, from the same sources.

Tried on runners with llvmpipe on 2026-12-22 and dropped, for lack of any gain: three or four
workers per shard, and a render scale of 30 % instead of 67 %.

The static estimates balance expected work, not runner load; confirm the slowest shard
stays within 25% of the fastest over three consecutive successful `main` runs.

`e2e/antialias.spec.ts` exports the reset overview camera as a transparent PNG without
labels or a header. The first opaque silhouette edge in each column must contain
partially covered pixels. This tests raster coverage rather than material colours,
and needs no platform-specific screenshot baseline. The overview's coverage comes from the
orbit TAA's 4x first target (the overview has no bloom since 2026-11-13); setting its
`msaaSamples` to 1 should make the scenario fail. It covers the overview silhouette, not Plan lines or walk TAA.

`tests/scene-budget.test.ts` builds the ground level, real material factories, exterior
and one default piece of every furniture kind on each public fixture using NullEngine.
Its mesh, material and vertex limits are the measured counts plus 10%, rounded up.
The canvas drawing API is stubbed; this measures resource counts, not texture appearance.
Lower these limits when optimisations reduce the baseline; investigate increases before
changing a limit.

The first-steps rotation scenarios observe `data-orbit-tour` and `data-orbit-tour-angle`
on the canvas. Completion is published only after the final camera angle is applied;
reduced motion completes synchronously in the click handler. They assert the 60-degree
preview angle (π/3 radians), without fixed sleeps.
