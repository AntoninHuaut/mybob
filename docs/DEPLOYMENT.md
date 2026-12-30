# Cloudflare Pages deployment and GitHub CI

## Public publication, local house data

`pnpm run build` produces a public site with `/` as the static landing page (`index.html`, `src/home.css`), `/app` as the 3D application (`app.html`) and **only the demonstration house** (`maison-demo.json`; `studio-demo.json` and `maison-atelier.json` remain test fixtures). Vite does not copy the `public/` folder: a plugin explicitly bundles `favicon.svg`, `og.jpg`, `robots.txt`, `sitemap.xml`, `404.html`, `_headers` and `maison-demo.json`. Any personal plan (`public/projects/private-*.json`; git ignores every file of that folder but the three fictitious projects), PDFs and building-site photos are not part of this artefact.

Furniture, solar settings and imported projects are processed and kept in the browser. Their export stays a personal file. This data is not sent to Cloudflare by the application. Changing the site origin does not transfer browser storage: **export the project and its arrangement from the old private site before the migration**, then import that file on the new site.

The GitHub repository is public and contains no personal plan: personal projects live in `public/projects/private-*.json`, git-ignored, and their history has been purged.

The Cloudflare build service compiles these public sources; the separation guarantees that the distributed site contains no personal data.

To use the real plan locally, explicitly:

```sh
pnpm run dev:private
pnpm run build:private
```

The output of `build:private` must never be published on a public site. `pnpm run check:public` rejects it.

### Backing up personal projects

`reference-documents/<id>.json` is the reference copy of a personal project; a
`public/projects/private-*.json` file is only a working copy, loaded by `dev:private`. Import into
the browser from `reference-documents/`. If the two disagree, the reference wins unless you know
the working copy carries newer decisions.

After each change to a working copy, run `pnpm run backup:private`. It copies every
`private-*.json` to `reference-documents/`, and refuses to overwrite a reference that differs and
is more recent (`--force` overrides). `reference-documents/` may be a junction to a synced folder:
Git ignores it and never crosses it.

## GitHub Actions CI

Every change goes through a `<type>/<slug>` branch and a PR to `main`; commit conventions are in [AGENTS.md](../AGENTS.md). No direct push nor merge with remote CI pending or failing. Local tests do not replace the checks of the PR's latest commit. The owner authorises GitHub auto-merge once required checks are green: enable it for completed, validated changes, without asking permission again for each PR. Cloudflare must only receive the production branch after this validation; its build pipelines stay technically independent of GitHub Actions.

GitHub protection of `main`: PR required, check « Tests, types, build et confidentialité » required (matched by name, whichever app reports it: the rule pins no source), branch not required to be up to date (so the run on `main` is the one that tests the merged result), rules applied to administrators, force-push and deletion forbidden. Auto-merge waits for these checks and is not a bypass. These server settings are not contained in the Git diff. The CI job names stay in French because the required check is matched by name: renaming it breaks branch protection.

The `.github/workflows/ci.yml` workflow runs on pushes to `main`, pull requests targeting `main` and on manual dispatch. It uses Node 26, the pnpm version in `packageManager` and `pnpm install --frozen-lockfile` with `pnpm-lock.yaml`.

Checks: formatting, tests, TypeScript check, public build, then artefact check. The public check rejects files outside the allowlist and original documents. The files copied from `public/` (favicon, 404, headers, demonstration) must be identical to their source, byte for byte. In the pages, scripts and styles, base64 included, it looks for two things: the identifiers, outlines and title of every `public/projects/private-*.json` present on the machine, and the shape of an inlined project (`schemaVersion`, `"levels"` and `"outline"` together). The first only exists locally (after `build:private`): in CI no private file is present, the script says so in its output, and only the file allowlist and the project shape protect the deployment. This safeguard complements the explicit inclusion of the demonstration files only; it does not replace reviewing any new asset meant to be public.

Actions only have `contents: read`, plus `actions: read` and `pull-requests: read` for the E2E shards, no Cloudflare secret, a 15-minute limit, and cancel runs made obsolete on the same branch.

The E2E shards start at once: each builds the public application, runs the public check on it,
then tests it in desktop Chromium. Chromium headless shell is cached per version. The required check
« Tests, types, build et confidentialité » aggregates the unit tests, the build and the
ten shards: any failure or skipped job blocks it and blocks auto-merge. Failures are
read in the text logs: no report or trace is kept. A full run takes about
2.5 minutes, and about one when no shard has anything new to test. Shard scheduling and test verification are described
in [E2E](E2E.md). Browser checks are not part of `npm run ci` on the Cloudflare
side: the two pipelines stay independent.

## Cloudflare Pages connection

In the owner's Cloudflare account: **Workers & Pages → create a Pages application → connect GitHub**, then authorise only the `AntoninHuaut/mybob` repository.

| Setting           | Value                        |
| ----------------- | ---------------------------- |
| Pages project     | `mybob` or an available name |
| Production branch | `main`                       |
| Root directory    | repository root              |
| Framework         | none / Vite                  |
| Build command     | `npm run ci`                 |
| Output directory  | `dist`                       |

The Node version comes from `.node-version`, as in CI; a `NODE_VERSION` variable would override it, so leave it
unset or equal.

Cloudflare installs the dependencies then runs the same checks before publishing. A test or public-check failure prevents that deployment and keeps the previous version. There is therefore no need to assume GitHub CI has already finished: the two pipelines are independent and enforce the same requirements.

`public/_headers` sets the security headers Cloudflare serves. Never add a `Permissions-Policy` that
blocks `xr-spatial-tracking`: the headset visit (Casque) needs it. WebXR also needs HTTPS, which
Pages provides; locally, see [ARCHITECTURE](ARCHITECTURE.md#the-visit-in-a-headset).

`public/404.html` is required: without it, Pages answers any missing file with `index.html` and
status 200. A visitor arriving while a deployment spreads would then keep that page for a year as a
script, under the `/assets/*` cache rule. A script missing at start-up reloads the page after a pause,
three times at most (`src/app/missingChunk.ts`).

`vite.config.ts` splits `@babylonjs/core` into its own `babylon.*.js` chunk (shaders stay lazy
chunks), so a change in `src/` renames only `index.*.js` and returning visitors keep the cached
engine. `index.html` carries a static loading skeleton inside `#app`, replaced by `src/main.ts`.

`wrangler.toml` declares the Pages output directory. No Cloudflare token is stored in the repository. Branch previews must also keep the public command; never substitute `build:private`.

## Connection status

The GitHub → Cloudflare Pages connection is active on `main`. The official site is `https://mybob.antoninhuaut.fr/` (Cloudflare Pages also serves `https://mybob-9rj.pages.dev/`). Branch previews hold the public application only and may answer without a login: do not count on Cloudflare Access to hide them, and do not change its restrictions to test. Check the GitHub CI and Cloudflare checks of the exact commit before announcing a publication.

The town search of the Soleil setting contacts Open-Meteo only after an explicit click and only sends the searched name. Chosen coordinates, plans and furniture stay in local storage and exports.

Optional self-hosted Umami audience measurement (v2.18+) is enabled only when `VITE_UMAMI_URL` and `VITE_UMAMI_SITE_ID` are set in Cloudflare Pages environment variables; `public/_headers` allows `https://umami.antoninhuaut.fr` in `script-src` and `connect-src`. Auto-tracking is disabled (`data-auto-track="false"`), hashes are excluded (`data-exclude-hash="true"`), and `data-before-send` aborts if `#p` ever appears in the URL.
