import { EFFECT_TIERS } from './adaptiveResolution';
import { GPU_CLASS_LABELS, gpuClass, type GpuClass } from './deviceProfile';
/**
 * A one-command performance report, meant to be read over the phone: the owner
 * asks for `mybob.diag()` and gets the engine, the GPU, the cadence and the
 * resolution actually rendered. Nothing here appears in the interface.
 */

/** The engine surface the report reads; a stub object is enough in tests. */
export interface DiagnosticEngine {
  getClassName(): string;
  getFps(): number;
  getDeltaTime(): number;
  getRenderWidth(): number;
  getRenderHeight(): number;
  getHardwareScalingLevel(): number;
  webGLVersion?: number;
  getGlInfo?(): { vendor?: string; renderer?: string; version?: string };
}

/** The scene surface the report reads. */
export interface DiagnosticScene {
  meshes: readonly unknown[];
  materials: readonly unknown[];
  lights: readonly unknown[];
  getActiveMeshes(): { readonly length: number };
}

export type OcclusionState = 'active' | 'unavailable' | 'idle';

export interface DiagnosticView {
  mode: string;
  exterior: boolean;
  environment: boolean;
  occlusion: OcclusionState;
  /** The loop skips images while nothing moves: the cadence then measures nothing. */
  idle?: boolean;
  /** Render scale used while the camera moves; under 1 on a machine too slow for 40 fps. */
  renderScale?: number;
  /** Effect tier (0 = full quality, 1 = no occlusion), lowered when the scale floor is not enough. */
  effectTier?: number;
}

export interface DiagnosticSnapshot {
  engine: string;
  gpu: string;
  gpuClass: GpuClass;
  /** Display refresh rate measured while the view was still; absent until then. */
  refreshHz?: number;
  frameRate: number;
  frameTimeMs: number;
  view: DiagnosticView;
  renderWidth: number;
  renderHeight: number;
  scaling: number;
  pixelRatio: number;
  meshes: number;
  activeMeshes: number;
  materials: number;
  lights: number;
  cores?: number;
  memoryGb?: number;
  screen: string;
  userAgent: string;
  heapMb?: number;
  /** The page's start-up, once the first view is ready (`main.ts`). */
  startup?: StartupTiming;
}

/** `readyAt` is milliseconds since navigation; the phases are durations, in start-up order. */
export interface StartupTiming {
  readyAt: number;
  phases: ReadonlyArray<{ label: string; ms: number }>;
}

const MODE_LABELS: Record<string, string> = {
  overview: 'vue 3D',
  plan: 'plan',
  walk: 'visite',
};

const OCCLUSION_LABELS: Record<OcclusionState, string> = {
  active: 'active',
  unavailable: 'indisponible (WebGL)',
  idle: 'hors visite',
};

/** The view's name as the interface says it. */
export function viewLabel(mode: string, exterior: boolean): string {
  return exterior ? 'extérieur' : (MODE_LABELS[mode] ?? mode);
}

/** One decimal, French comma: the report is read by a person, not parsed. */
function decimal(value: number): string {
  return value.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
}

function seconds(ms: number): string {
  return (ms / 1000).toLocaleString('fr-FR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

function startupLine(t: StartupTiming): string {
  const timed = t.phases.reduce((sum, phase) => sum + phase.ms, 0);
  const phases = [...t.phases, { label: 'autres', ms: Math.max(0, t.readyAt - timed) }];
  return `  démarrage   prêt en ${seconds(t.readyAt)} s · ${phases.map((phase) => `${phase.label} ${seconds(phase.ms)}`).join(' · ')}`;
}

/**
 * Babylon exposes the GPU name through `getGlInfo()` on the WebGL engine. It
 * stays optional so a stub engine still produces a report.
 */
export function engineInfo(engine: DiagnosticEngine): {
  vendor: string;
  renderer: string;
  version: string;
} {
  const info = engine.getGlInfo?.();
  return {
    vendor: info?.vendor || 'inconnu',
    renderer: info?.renderer || 'inconnu',
    version: info?.version || 'inconnu',
  };
}

/** "vendor · renderer", or `inconnu` when the engine tells neither. */
export function gpuName(engine: DiagnosticEngine): string {
  const info = engineInfo(engine);
  return [info.vendor, info.renderer].filter((part) => part !== 'inconnu').join(' · ') || 'inconnu';
}

/** "WebGL 2": the first question when a machine renders slowly. */
export function engineLabel(engine: DiagnosticEngine): string {
  return engine.webGLVersion ? `WebGL ${engine.webGLVersion}` : engine.getClassName();
}

function deviceLine(snapshot: DiagnosticSnapshot): string {
  const parts: string[] = [];
  if (snapshot.cores) parts.push(`${snapshot.cores} cœurs`);
  if (snapshot.memoryGb) parts.push(`${decimal(snapshot.memoryGb)} Go de mémoire`);
  parts.push(`écran ${snapshot.screen} · ${refreshText(snapshot.refreshHz)}`);
  if (snapshot.heapMb) parts.push(`tas ${Math.round(snapshot.heapMb)} Mo`);
  return parts.join(' · ');
}

/** The report as console lines: one fact per line, aligned for a screenshot. */
export function diagnosticLines(snapshot: DiagnosticSnapshot): string[] {
  const view = snapshot.view;
  const mode = viewLabel(view.mode, view.exterior);
  return [
    '[diag] MyBob - rapport de performance',
    `  moteur      ${snapshot.engine} · ${snapshot.gpu} · carte ${GPU_CLASS_LABELS[snapshot.gpuClass]}`,
    view.idle
      ? '  cadence     au repos, image figée · bougez la vue pendant la mesure'
      : `  cadence     ${Math.round(snapshot.frameRate)} fps · ${decimal(snapshot.frameTimeMs)} ms par image`,
    `  vue         ${mode} · occlusion ${OCCLUSION_LABELS[view.occlusion]} · environnement ${view.environment ? 'actif' : 'inactif'}`,
    `  rendu       ${snapshot.renderWidth} × ${snapshot.renderHeight} px · facteur ${decimal(snapshot.scaling)} · dpr ${decimal(snapshot.pixelRatio)} · échelle ${Math.round((view.renderScale ?? 1) * 100)} % · effets palier ${view.effectTier ?? 0}/${EFFECT_TIERS}`,
    `  scène       ${snapshot.meshes} maillages, ${snapshot.activeMeshes} actifs, ${snapshot.materials} matériaux, ${snapshot.lights} lumières`,
    `  machine     ${deviceLine(snapshot)}`,
    `  navigateur  ${snapshot.userAgent}`,
    ...(snapshot.startup ? [startupLine(snapshot.startup)] : []),
  ];
}

function refreshText(hz: number | undefined): string {
  return hz ? `${hz} Hz` : 'fréquence non mesurée (vue jamais immobile)';
}

/** The first line of a profile: what a frame time means depends on these. */
export function profileContextLine(snapshot: DiagnosticSnapshot): string {
  return `[profil] carte ${GPU_CLASS_LABELS[snapshot.gpuClass]} · écran ${refreshText(snapshot.refreshHz)} · rendu ${snapshot.renderWidth} × ${snapshot.renderHeight} px · dpr ${decimal(snapshot.pixelRatio)}`;
}

/**
 * Reads the live engine and scene. Every browser-only value is optional: the
 * report must not throw on the machine it is meant to diagnose.
 */
export function collectDiagnostics(
  engine: DiagnosticEngine,
  scene: DiagnosticScene,
  view: DiagnosticView,
  refreshHz?: number,
): DiagnosticSnapshot {
  const info = engineInfo(engine);
  const nav =
    typeof navigator === 'undefined'
      ? undefined
      : (navigator as Navigator & { deviceMemory?: number });
  const screen = typeof window === 'undefined' ? undefined : window.screen;
  const heap = (performance as { memory?: { usedJSHeapSize: number } } | undefined)?.memory;
  return {
    engine: engineLabel(engine),
    gpu: gpuName(engine),
    gpuClass: gpuClass(info.renderer, nav?.userAgent ?? ''),
    refreshHz,
    frameRate: engine.getFps(),
    frameTimeMs: engine.getDeltaTime(),
    view,
    renderWidth: engine.getRenderWidth(),
    renderHeight: engine.getRenderHeight(),
    scaling: engine.getHardwareScalingLevel(),
    pixelRatio: typeof window === 'undefined' ? 1 : window.devicePixelRatio,
    meshes: scene.meshes.length,
    activeMeshes: scene.getActiveMeshes().length,
    materials: scene.materials.length,
    lights: scene.lights.length,
    cores: nav?.hardwareConcurrency,
    memoryGb: nav?.deviceMemory,
    screen: screen ? `${screen.width} × ${screen.height}` : 'inconnu',
    userAgent: nav?.userAgent ?? 'inconnu',
    heapMb: heap ? heap.usedJSHeapSize / 1024 / 1024 : undefined,
  };
}

/**
 * Publishes `mybob.diag()` and states it once at startup, so a relative who never
 * opens the developer tools still has the command in front of them.
 *
 * `diag()` prints and returns nothing on purpose: the console echoes the value of
 * every expression typed into it, so returning the report would show it twice.
 * `report()` is the copyable form, for `copy(mybob.report())`; `shaderReport()` is the
 * same for `shaders()`. `profile(seconds)` measures the cost of an image of the current
 * view (`scene/frameProfiler.ts`).
 */
export function installDiagnostics(
  report: () => DiagnosticSnapshot,
  shaders?: () => string,
  profile?: (seconds: number) => Promise<string>,
  sidebarMode?: (mode?: 'rail' | 'pill') => 'rail' | 'pill',
): void {
  const text = () => diagnosticLines(report()).join('\n');
  const shaderText = () => shaders?.() ?? '[shaders] indisponible';
  const api = {
    diag: () => {
      console.info(text());
    },
    report: text,
    /** `shaders(true)` also copies the report: the console truncates its long output. */
    shaders: (copy = false) => {
      const text = shaderText();
      console.info(text);
      if (!copy) return;
      const fallback = () =>
        console.info('[shaders] copie refusée : tapez copy(mybob.shaderReport())');
      try {
        navigator.clipboard
          .writeText(text)
          .then(() => console.info('[shaders] rapport copié dans le presse-papiers'), fallback);
      } catch {
        fallback();
      }
    },
    shaderReport: () => shaderText(),
    /**
     * Draws every image of the current view for `seconds` and prints what one costs:
     * GPU and CPU time, draw calls. Prints nothing back to the console's echo.
     */
    profile: (seconds = 5) => {
      if (!profile) {
        console.info('[profil] indisponible');
        return;
      }
      const duration = Math.min(60, Math.max(1, Number(seconds) || 5));
      console.info(`[profil] mesure pendant ${duration} s…`);
      profile(duration).then(
        (text) => console.info(text),
        (error) => console.info(`[profil] échec : ${String(error)}`),
      );
    },
    /** DevTools switch between the floating launcher pill ('pill', default) and full-height floating rail ('rail'). */
    sidebarMode: (mode?: 'rail' | 'pill') => {
      if (!sidebarMode) return 'pill' as const;
      const next = sidebarMode(mode);
      console.info(`[ui] barre réduite : ${next} (options : 'pill' | 'rail')`);
      return next;
    },
  };
  (window as unknown as { mybob?: typeof api }).mybob = api;
  const first = report();
  console.info(
    `[diag] ${first.engine} · ${first.gpu} · tapez mybob.diag() pour un rapport complet.`,
  );
}
