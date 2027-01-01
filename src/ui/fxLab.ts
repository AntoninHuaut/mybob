import { EFFECT_TIERS } from '../model/qualityLadder';
import type { HouseViewer } from '../scene/viewer';

/**
 * Development-only bench for the visit's open rendering questions.
 * `main.ts` imports it behind `import.meta.env.DEV`, so Vite drops the whole
 * module from a build.
 *
 * The bench exists to try a rendering idea on the real house before deciding
 * whether it ships. What is left:
 *
 * - the visit's effect tier, pinned by hand (0 = full, 1 = no occlusion) to judge each state without waiting for a slow machine;
 * - a benchmark: `mybob.profile()` run in each view in turn, Vue 3D still and turning,
 *   so a rendering change is judged on numbers from the same path every time.
 *
 * Nothing here is a product decision, and none of it touches the shipped scene.
 */

function panel(title: string): HTMLElement {
  const box = document.createElement('div');
  box.style.cssText = [
    'position:fixed',
    'left:8px',
    'bottom:8px',
    'z-index:99999',
    'background:rgba(20,24,20,.92)',
    'color:#e8efe6',
    'font:12px/1.5 ui-monospace,monospace',
    'padding:10px 12px',
    'border-radius:8px',
    'max-height:70vh',
    'overflow:auto',
    'box-shadow:0 6px 24px rgba(0,0,0,.4)',
  ].join(';');
  const heading = document.createElement('div');
  heading.textContent = title;
  heading.style.cssText = 'font-weight:700;margin-bottom:6px;color:#b9d8a8';
  box.append(heading);
  document.body.append(box);
  return box;
}

export function mountFxLab(
  viewer: HouseViewer,
  benchmarkViews: (viewer: HouseViewer, seconds?: number) => Promise<string[]>,
): void {
  const box = panel('Banc d’essai - visite');

  const tierRow = document.createElement('label');
  tierRow.style.cssText = 'display:flex;gap:6px;align-items:center;margin-top:4px';
  const tierSelect = document.createElement('select');
  for (const [value, text] of [
    ['auto', 'auto'],
    ...Array.from({ length: EFFECT_TIERS + 1 }, (_, tier) => [
      String(tier),
      `palier ${tier}/${EFFECT_TIERS}`,
    ]),
  ])
    tierSelect.append(new Option(text, value));
  const setTier = (tier?: number) => {
    viewer.forceEffectTier(tier);
    tierSelect.value = tier === undefined ? 'auto' : String(tier);
  };
  tierSelect.addEventListener('change', () =>
    setTier(tierSelect.value === 'auto' ? undefined : Number(tierSelect.value)),
  );
  tierRow.append('Effets de la visite', tierSelect);
  box.append(tierRow);

  const benchButton = document.createElement('button');
  benchButton.type = 'button';
  benchButton.textContent = 'Mesurer chaque vue (4 s)';
  benchButton.style.cssText = 'margin-top:6px;font:inherit';
  benchButton.addEventListener('click', () => {
    benchButton.disabled = true;
    void benchmark().finally(() => (benchButton.disabled = false));
  });
  box.append(benchButton);

  const note = document.createElement('div');
  note.textContent = 'Entrez en visite pour juger.';
  note.style.cssText = 'margin-top:8px;color:#9aa79a';
  box.append(note);

  /**
   * Same path every run: each view prepared, then profiled for four seconds. Vue 3D is
   * measured twice, still (temporal antialiasing and occlusion settle) and turning
   * (the antialiasing is bypassed, multisampling takes over). Lines go to the console.
   */
  const benchmark = async (seconds = 4) => {
    const lines = await benchmarkViews(viewer, seconds);
    console.info(lines.join('\n'));
    return lines;
  };

  // Dev-only handle so a script can drive the bench without clicking through it.
  (window as unknown as { __fxLab?: unknown }).__fxLab = {
    viewer,
    forceTier: setTier,
    benchmark,
  };
}
