<p align="center">
  <img src="src/assets/brand/bob-portrait.png" alt="Bob, the MyBob mascot" width="96">
</p>

<h1 align="center">MyBob</h1>

<p align="center"><em>« Faites de la place à vos idées. »</em></p>

MyBob lets you draw your house, walk through it in 3D and try furniture layouts at real
size, in the browser. There is no account and no server for your plans: the house stays on your
computer.

The interface is in French. Code and documentation are in English.

![The demonstration house in Vue 3D](docs/images/overview.jpg)

## Contents

- [What you can do](#what-you-can-do)
- [Try it locally](#try-it-locally)
- [Your house stays yours](#your-house-stays-yours)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [Licence](#licence)

## What you can do

**Draw the plan.** Start from « Nouvelle maison » and click the corners of your walls. Add
doors, windows, stairs, a flue, floors and a roof, or trace over the picture of an existing plan. Every length is in centimetres, and every
change can be undone.

![Plan editing with the roof panel open](docs/images/plan-editing.jpg)

**Look at it from every side.** Switch between Vue 3D, Plan and Visite. The 3D
view cuts away the walls facing you so you can see inside, and **Maison fermée** closes
the house with its roof and garden.

| Plan                                       | Maison fermée                                       |
| ------------------------------------------ | --------------------------------------------------- |
| ![The house in Plan](docs/images/plan.jpg) | ![The house from outside](docs/images/exterior.jpg) |

**Walk through it.** In Visite, move with ZQSD (or WASD, or the arrows) and look around with
the mouse. Doors open with E. On a phone or a tablet, a joystick walks, a drag looks around and
a tap opens doors. A VR headset works too, with no artificial camera motion.

![Walking through the house](docs/images/walk.jpg)

**Furnish it.** Choose sofas, beds, tables, kitchens and wardrobes by their picture and click
where they go. Dimensions and finishes are set beside the house, which shows each change at
once. Pieces cannot go through walls. Organize them into collapsible sections and duplicate the
plan as a sub-project of the same house to compare versions.

**Check the light.** Soleil shows the approximate sunlight for a place, a date and a time. Ambiance
switches between day, golden hour and night.

**Share it.** [Project links](docs/PROJECT-FORMAT.md#sharing-by-link) include all sub-projects,
levels and any solar location. Choose an image to share only the current view.

**Keep it.** Export the project as JSON to back it up or move it to another computer.
See [opening a project](docs/USAGE.md#getting-started-in-the-app) for import and loading feedback.
If a local save fails, [À sauvegarder](docs/USAGE.md) offers a backup for each affected project.
Download a PNG of the plan or the 3D view. In desktop Visite, preview a photo with straight verticals before saving it.

The full list of what each button does is in [docs/USAGE.md](docs/USAGE.md).

## Try it locally

You need Node.js 26 and pnpm 12, plus a browser with WebGL 2 and graphics acceleration.
Chrome and Edge render it best.

```sh
pnpm install --frozen-lockfile
pnpm run dev
```

Open the address Vite prints: `/` shows the static landing page, and `/app` opens the 3D
application on a two-story furnished demonstration house with an exterior. Click « Nouvelle
maison » (or « Dessiner ma maison » from `/`) to draw your own, or « Importer un projet », in
the « ⋯ » menu, to open a JSON project.

Append `?diagnostic` to the URL to compare frame times, active triangles and estimated texture memory across five views.

Checks before a pull request:

```sh
pnpm run ci   # format, architecture, unit tests, build, public-build check
```

`pnpm install` also enables a Git pre-push hook (`.githooks/pre-push`) that runs the type check and the
unit tests.

Browser tests are described in [docs/E2E.md](docs/E2E.md).

## Your house stays yours

- Projects live in the browser's local storage, on this computer only. Export them to keep a
  copy.
- The public site and this repository contain only fictitious houses. A personal plan is
  imported locally and never committed (`public/projects/private-*.json` is git-ignored;
  `pnpm run dev:private` loads it).
- An imported plan is a reconstruction, not a survey. Areas stated on the source plan and
  areas computed from the model are shown side by side in « Plans et précision ».

## Documentation

| Topic                                     | Document                                 |
| ----------------------------------------- | ---------------------------------------- |
| Every feature, button by button           | [USAGE](docs/USAGE.md)                   |
| Project file format, adding another house | [PROJECT-FORMAT](docs/PROJECT-FORMAT.md) |
| Furniture types and configurations        | [FURNITURE](docs/FURNITURE.md)           |
| Terrain, roof and sun                     | [EXTERIOR](docs/EXTERIOR.md)             |
| Code map, data flow and invariants        | [ARCHITECTURE](docs/ARCHITECTURE.md)     |
| Interface choices                         | [UI-REFINEMENT](docs/UI-REFINEMENT.md)   |
| Measured rendering costs                  | [PERFORMANCE](docs/PERFORMANCE.md)       |
| Deployment on Cloudflare Pages            | [DEPLOYMENT](docs/DEPLOYMENT.md)         |
| Browser tests                             | [E2E](docs/E2E.md)                       |
| Voice, palette and the Bob character      | [BRAND](docs/BRAND.md)                   |

## Contributing

Rules for people and coding agents are in [AGENTS.md](AGENTS.md); start with
[docs/CONTEXT.md](docs/CONTEXT.md). Every change goes through a pull request to `main`, with
[Conventional Commits](https://www.conventionalcommits.org/) messages.

## Licence

MyBob is available under the [PolyForm Noncommercial License 1.0.0](LICENCE.md).
