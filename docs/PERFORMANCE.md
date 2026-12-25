# Performance

Goal: smooth rendering on modest family machines with no visual quality loss. Measure with
`mybob.profile()` and the "Mesurer chaque vue" bench before and after any change.

## Where the time goes

Measured 2026-11-12 on an RX 9060 XT, private house, 2.8 MP:

- Visite GPU ≈ 3.0 ms: ambient occlusion ~2.0 (blur ~0.67, 16-sample pass ~0.56, rest fixed),
  sun shadow sampling ~1.1, fittings 0.26, bloom 0.2. Vue 3D occlusion ~0.8 ms.
- Vue 3D antialiasing (measured 2026-12-06 on the RX 9060 XT, `studio-demo`, 976 × 664 px,
  `?diagnostic=passes`): Vue 3D GPU median ≈ 1.0 ms with `orbitTaa` (`0.0 ms` · 3 %), `orbitOcclusion`
  (`0.2 ms` · 22 %, with `PrePassRenderTarget` at 1× MSAA) and full-res
  `orbitFxaa` (`halo, tons et FXAA`: `0.0 ms` · 2 %); software renderers gate all three off and
  rely on canvas MSAA with zero post-process cost.
- Vue 3D multisampling (measured 2026-12-23 on the RX 9060 XT, `studio-demo`, median time of a
  moving image, GPU included): 4× MSAA on the prepass costs 1.7 → 2.1 ms at 1364 × 783,
  2.6 → 3.9 ms at 2304 × 1296 and 3.1 → 5.7 ms at 3200 × 1800. Kept on a discrete GPU only
  (owner's choice): without it, details thinner than a pixel shimmer while the view turns, and
  2× leaves part of that for about half the cost. No other discrete GPU has been measured; integrated
  ones stay at 1×.
- CPU is not the bottleneck: at CPU ×4 throttling, Vue 3D and Visite still reach ~130 frames/s.
- Startup: 36 shader programs, ~10 PBR variants, ready in 2.2 s.

Measured 2026-12-22 on the same GPU, private house, 1600 × 1000, dev server, against the commit
before: GPU time falls by a quarter to 40 % in Visite, Vue 3D and closed house (occlusion
blur at half resolution); start-up 3.1 → 2.1 s
(floor maps in workers during the shader links, one batch of programs).

Measured 2026-12-23 on the same GPU (Chrome, D3D11, 1600 × 900, median time per image, GPU
included), ceiling lamps evaluated per room in the materials instead of as Babylon lights:

| House                | Vue 3D, before → after | Visite, before → after | Programs (Vue 3D / Visite) |
| -------------------- | ---------------------- | ---------------------- | -------------------------- |
| 8 rooms              | 1.8–1.9 → 1.7 ms       | 2.1–2.7 → 2.0 ms       | 24 / 38, unchanged         |
| larger private house | 3.6–3.7 → 3.3 ms       | 5.0–5.2 → 3.5 ms       | 39 / 66, unchanged         |

A pixel now pays only for the lamps of its room, and switching one compiles nothing.

Measured 2026-12-23 on the same GPU and at the same size, private house with every door open,
lamps lighting through openings against the commit before, two runs each: Visite 3.2 and
3.2 ms → 3.5 and 2.9 ms, Vue 3D 2.8 and 2.4 → 3.0 and 2.4 ms, programs unchanged (37 / 61).
The cost is within the noise because the lamp table is sorted by zone: looping over every lamp
and opening for each pixel took 5.5–7.7 ms. Not measured in a headset.

## Still short of the goal

Owner reports since then: an RTX 3060 laptop runs at ~50 frames/s, and the Quest 2 alone
(headset browser) lags, worse while casting to a PC. Neither has been profiled yet: start
with `mybob.profile()` on that laptop and in the headset before choosing a lever (#312).

Measured 2026-11-25 on an Intel Meteor Lake integrated GPU (`?diagnostic`, 2256 × 1249 px,
120 Hz screen): every 3D view is GPU-bound. Visite GPU ≈ 30 ms against 9 ms of CPU (25 fps),
Vue 3D ≈ 14 ms GPU (47 fps), 8 ms in maison fermée, Plan 2.6 ms. The adaptive system then stayed at
100 % with every effect. « Qualité » (#320) now lowers the resolution to 67 % before any
effect and starts an integrated GPU at « Moyenne »: the expected Visite cost at 67 % is about
half the pixels, still to be measured. Earlier, on an integrated GPU at 75 Hz, no single walk
effect cost more than the run-to-run noise; only half the resolution held 75 fps.

Measured 2026-12-22 on a Pixel 11 Pro (`?diagnostic`, Chrome, studio demo, 61 Hz screen, ratio
2.6): 60 fps in every view at 275 × 517 px (67 %), CPU median 5 to 7 ms, no GPU timer in this
browser. One pixel per CSS pixel was then the ceiling; phones now climb to 200 %
(`upscaleCap`) while they hold the refresh rate. A first trial stayed at 67 %: the 60 Hz screen
read 64 Hz, so 60 fps passed for late (`screenRateHz`). After a short use the same phone stood at 100 % (411 × 773 px) in Vue 3D and Visite, still at 60 fps; why it stopped short of 200 % is not known. It is a high-end phone: slower ones are unmeasured.

Measured 2026-12-22 on an iPad (`?diagnostic`, Chrome, « Haute », 60 Hz screen, ratio 2): 58 to 60 fps
in every view at 1194 × 702 px (100 %, then the ceiling), CPU median 3 to 7 ms, targets 48 to
95 MiB, no GPU timer. Touch tablets now climb to 200 % too; the scale this iPad holds there is
not measured yet. On 2026-12-23 the owner reported a steady
60 fps and a soft image on an iPad in « Haute ». Likely cause, from the code and not confirmed on
the device: a trackpad keyboard makes the main pointer fine, which kept the ceiling at 100 %;
`upscaleCap` now reads the touch points instead.

Measured 2026-12-24 on an iPad (`?diagnostic`, Chrome, 60 Hz screen, private house), scales that only
« Automatique » allows: Visite 59 fps at 90 % (CPU median 4 ms), Vue 3D 60 fps at 100 %, Plan and
maison fermée 60 fps at 67 %. The owner saw 48 fps in Visite and a soft image; the 48 fps were not
reproduced. Automatic now keeps a tablet at 100 % or more (`TABLET_FLOOR`); not yet measured there.

## Plan editing responsiveness

Wall and corner drags on the Plan (#359, measured alongside #322): `#plan-selection` carries
the last pointer event's timestamp-to-preview-DOM-update time, in ms, in
`data-preview-latency-ms`; `e2e/plan-design.spec.ts` logs it for the partition drag. It covers
dispatch, room derivation and the SVG write, not paint. Record browser, machine and project with
each sample; no target is set yet.

## Furniture dialogs

Measured 2026-11-25 at CPU ×4 (Event Timing, input to paint, studio demo): « Modifier … »
opened in 64 ms and « Enregistrer », then a dialog, painted in 48 ms, down from 112 and 128 ms (#370). The
selection overlays are rebuilt only when their lines or labels change, and label textures are
reused across redraws. What remains when the settings open is building and laying out its form.

## Plan ↔ Vue 3D switch

Measured 2026-11-25 at CPU ×4, larger private house: a repeat Vue 3D switch paints in
64–88 ms (was 96–120 ms) and Plan in 56–80 ms (was 80–88 ms); the first Plan warm-up dropped
from 586 to 341 ms (#371). Two causes of every material rebuilding its defines were removed: cut
walls keep their cutaway clone under a section plane, and ceiling lamps are not Babylon lights,
so Plan has the same light count. Plan captures are bit-identical; Vue 3D differs only by temporal noise.
Measured again on 2026-11-27 (CPU ×4, headed Chromium, dedicated GPU): a repeat Vue 3D switch
paints in 32–40 ms on the studio demo and 56–72 ms on the larger private house, within the
targets of 50 and 100 ms.

## Change of level

Measured 2026-12-24 on the RX 9060 XT (headless Chromium, 1194 × 800, dev server), from the choice in
the header's menu to the uncovered view, single runs, before and after the scene is kept instead of
rebuilt:

| House                   | Vue 3D       | Visite        |
| ----------------------- | ------------ | ------------- |
| private house, 2 levels | 661 → 165 ms | 3091 → 446 ms |
| another private house   | 624 → 157 ms | 2012 → 129 ms |

A stair walked in the visit holds one image for 75 to 120 ms there: walls 26 to 45 ms, furniture
14 to 17 ms. Not measured on a tablet.

## Draw submission on a real house

Measured 2026-12-24 on the RX 9060 XT (headless Chromium, 2300 × 1300, dev server, larger private
house, every effect), batches of 25 to 50 images ended by a `readPixels`, because the GPU timer returned
a single sample there. The demo hides this: it has a quarter of the draw calls.

| View                  | Whole image | Main thread | Without occlusion | Half the pixels |
| --------------------- | ----------- | ----------- | ----------------- | --------------- |
| Visite, heaviest room | 5.1–6.0 ms  | 2.0–2.9 ms  | −0.95 ms          | −1.4 ms         |
| Vue 3D                | 5.2 ms      | 1.8 ms      | −1.4 ms           | −1.6 ms         |
| maison fermée         | 4.3 ms      | 1.6 ms      | −1.2 ms           | −1.3 ms         |

- Gravity at rest: 0.3 ms per image of the visit went into testing a visitor who does not move
  (`WalkRest` now skips it).
- Render targets of the visit, 1600 × 900: about 141 → 108 MiB. The prepass writes its colour in
  8 bits and its velocity in two components (`leanPrePass.ts`), and Vue 3D's accumulated images are
  freed outside it. Images compared on six views: no difference beyond that between two runs of the
  same version. No time gained in the visit on this GPU, 0.1 to 0.2 ms in Vue 3D and maison fermée;
  a tile-based GPU, short of bandwidth, is the target and is not measured.
- Textures: 253 → 214 MiB. Roughness maps hold one channel (`createRoughnessTexture`), and a drive and a
  path share their gravel. Same image comparison, same result; no time gained on this GPU.
- Rooms out of sight in the visit (`roomSight.ts`), 1600 × 900, six rooms, doors as the visit opens
  them: 0.2 to 0.65 ms less per image in four rooms (3.60 → 2.97, 3.83 → 3.19, 2.63 → 2.30,
  2.74 → 2.56 ms), 0.1 ms more in the two that hide little (2.59 → 2.75, 3.97 → 4.09 ms), all of it
  on the main thread. Images with and without it, from 160 random viewpoints on two levels, doors
  open, ajar and shut: identical to the byte.
- Coming back to a furnished level, longest image: 300–348 → 122–140 ms down a staircase, 132–141 →
  97–110 ms up it, 288–340 → 97–129 ms by the level menu. Most of it built the furniture again, which
  now stays built (`FurnitureLayer.rest`). The first arrival on a level still builds its furniture
  once, and the walls of both levels are still rebuilt each time (about 60 ms).
- Plan in Technique, 1600 × 900: draw calls 732 → 262 and 706 → 236, whole image 2.40 → 0.98 and
  1.96 → 0.97 ms, nearly all on the main thread. Every piece of furniture was drawn under the symbol that
  hides it, and each symbol took two draws of its own. Page captures of eight states (three zooms, a drag, the
  piece moved, Couleurs and back, the other level): not one pixel differs. The report that showed it came
  from an integrated Intel UHD 620, where Plan took 19 ms of main thread; not measured there again.
- Furniture of Vue 3D and maison fermée drawn by material (`furnitureBatches.ts`), 1600 × 900: draw calls
  521 → 307 and 631 → 417, main thread 2.04 → 1.59 and 2.85 → 2.25 ms. Same page with and without it, jitter
  frozen, 14 viewpoints: at most 70 of 4 million channels differ by more than one level (24 at most), all at
  edges, sun shadows included. Copying the pieces takes 26 ms, at the first image and after an edit.

## Start-up

Measured 2026-12-25 (AMD Radeon integrated in a Ryzen 7 9800X3D, Chromium, D3D11, 1600 × 900, private
house already saved, medians), once the scene no longer waits for its textures: page reloaded
2.03 → 1.55 s, browser just launched 2.24 → 2.01 s, same with an empty shader cache 4.25 → 3.95 s.
What is left of the empty-cache case is D3D11 compiling each material's shader again at its first
draw, one after the other (Chrome trace: 24 × ~0.14 s), which the page cannot spread out.

## Lamps on an integrated GPU

Measured 2026-12-25 (AMD Radeon integrated in a Ryzen 7 9800X3D, private house, 1600 × 900,
« Haute », median whole image ended by a `readPixels`). Without any lamp, 13 ms in Vue 3D and 22 ms in Visite:
the lamps were half the image, because the outside held 25 entries for every pixel of lawn, roof
and meadow, and the living room 22.

| View          | Before  | Tests first | With the grid | With a reach |
| ------------- | ------- | ----------- | ------------- | ------------ |
| Vue 3D        | 30 ms   | 27 ms       | 22 ms         | 16.4 ms      |
| maison fermée | 28 ms   | 24.7 ms     | 21 ms         | 14 ms        |
| Visite        | 32.5 ms | 29.8 ms     | 27.3 ms       | 25.2 ms      |

Nine captures (three views, three ambiences) differ from the version before by no more than two captures of the
same version do. Writing the table and the grid takes 1.2 ms, when a lamp, a door or a shutter moves.

## Tried and rejected

Each was measured and gave a visual regression or no gain; retry only with new evidence:

- 8-sample SSAO with rotating noise (#246, reverted in #248): visible grain.
- FSR1 upscaling, WebGPU, clustered lights, Frame Graph.
- Front-to-back sorting, disabling canvas MSAA, texture decoding in a Worker: no gain. (Texture
  _generation_ does run in a worker since #321: it costs far more than decoding.)
- Picking in the visit: already under 0.2 ms.
- Merging meshes inside a room (2026-12-24, RX 9060 XT, private house, three rooms): without any
  contact shadow at all, the most that merging them could give, 0 to 0.2 ms. Pieces of furniture
  rarely share a material (154 meshes, 57 materials), and a merged group can no longer be hidden piece by piece.
- For a slow GPU (2026-12-24, AMD Radeon integrated in a Ryzen 7 9800X3D, private house, 1029 × 489; whole
  image about 13 ms in Visite, 6 to 8 ms in Vue 3D). Chromium draws on a second chip with
  `--use-adapter-luid=<high>,<low>`, the `AdapterLuid` under `HKLM\SOFTWARE\Microsoft\DirectX`.
  - Skipping Babylon's two full-size copies (`TAAPass`, `SSAOOriginalSceneColor`): 0.1 ms in Visite, within
    the noise, and 0.2 to 0.3 ms in Vue 3D, for a chain rewired through private fields.
  - Opaque meshes nearest first, smallest first or furniture first: from 2 ms faster to 2.5 ms slower
    depending on the view, slower in most.
  - A depth pass before the opaque meshes (`needDepthPrePass`): up to 2.7 ms faster in Visite, but 1.6 ms slower
    in one view of four and 5 ms slower in Vue 3D; main thread 3 to 6 ms longer everywhere.
