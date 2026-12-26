import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import type { HouseProject } from '../../src/model/types';
import type { ShareDocument } from '../../src/model/linkPacker';

// Vite resolves these imports in the browser; Node needs a stand-in.
registerHooks({
  resolve(specifier, context, next) {
    if (/\?worker/.test(specifier))
      return { url: 'data:text/javascript,export default class{}', shortCircuit: true };
    return next(specifier, context);
  },
  load(url, context, next) {
    if (/\.(css|png|svg)$/.test(url))
      return { format: 'module', source: 'export default "";', shortCircuit: true };
    return next(url, context);
  },
});

const GLOBALS = [
  'localStorage',
  'sessionStorage',
  'location',
  'history',
  'navigator',
  'HTMLElement',
  'HTMLInputElement',
  'HTMLSelectElement',
  'Element',
  'MutationObserver',
  'Node',
  'Event',
  'KeyboardEvent',
  'MouseEvent',
  'PointerEvent',
  'getComputedStyle',
  'SVGElement',
  'CSS',
  'FormData',
];

/**
 * The whole application on Happy DOM and NullEngine, wired as `main.ts` does. Its modules
 * hold their state and their document, so each file of `tests/app` runs in its own
 * process, ended by `--test-force-exit`: the page keeps its timers until then.
 */
export async function bootApp() {
  const { Window } = await import('happy-dom');
  const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
  const { Effect } = await import('@babylonjs/core/Materials/effect');
  const window = new Window({ url: 'http://localhost/', width: 1400, height: 900 });
  const define = (name: string, value: unknown) => {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  };
  const source = window as unknown as Record<string, unknown>;
  define('window', window);
  define('document', window.document);
  for (const name of GLOBALS)
    define(name, name === 'getComputedStyle' ? window.getComputedStyle.bind(window) : source[name]);
  define(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const matchMedia = (query: string) => ({
    matches: /min-width/.test(query),
    addEventListener() {},
    removeEventListener() {},
  });
  define('matchMedia', matchMedia);
  source.matchMedia = matchMedia;
  define('requestAnimationFrame', (callback: (now: number) => void) =>
    setTimeout(() => callback(performance.now()), 0),
  );
  define('cancelAnimationFrame', (id: number) => clearTimeout(id));

  Effect.PersistentMode = true;
  // Happy DOM announces `replaceState` as a hash change, which no browser does: tests send their own.
  window.addEventListener('hashchange', (event) => {
    if (event instanceof window.HashChangeEvent) event.stopImmediatePropagation();
  });
  const engine = new NullEngine();
  const createRawTexture = engine.createRawTexture.bind(engine);
  engine.createRawTexture = (...args: Parameters<typeof createRawTexture>) => {
    const texture = createRawTexture(...args);
    texture.isReady = true;
    return texture;
  };
  const context = new Proxy(
    {},
    { get: (_, key) => (key === 'measureText' ? () => ({ width: 10 }) : () => {}) },
  );
  engine.createCanvas = ((width: number, height: number) => ({
    width,
    height,
    getContext: () => context,
  })) as unknown as typeof engine.createCanvas;
  engine.runRenderLoop = () => {};

  window.document.body.innerHTML = '<div id="app"></div>';
  const { appTemplate } = await import('../../src/ui/appTemplate');
  const { attachControls, attachViewer } = await import('../../src/app/wiring');
  const { HouseViewer } = await import('../../src/scene/viewer');
  const { app } = await import('../../src/app/state');
  const { validateProject } = await import('../../src/model/validate');
  const library = await import('../../src/app/projectLibrary');
  const store = await import('../../src/app/projectStore');
  const view = await import('../../src/app/projectView');
  const subprojects = await import('../../src/app/subprojectActions');
  const furniture = await import('../../src/app/furnitureController');
  const planHistory = await import('../../src/app/planHistory');
  const share = await import('../../src/app/shareLinkSync');

  const demo = () =>
    JSON.parse(
      readFileSync(new URL('../../public/projects/studio-demo.json', import.meta.url), 'utf8'),
    ) as ShareDocument;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => {
    const found = document.querySelector<T>(selector);
    if (!found) throw new Error(`Missing ${selector}`);
    return found;
  };
  $('#app').innerHTML = appTemplate();
  store.restoreLibrary([validateProject(demo())]);
  library.renderProjectOptions();
  attachViewer(new HouseViewer($<HTMLCanvasElement>('#scene'), engine));
  view.loadProject('studio-demo');
  attachControls();

  return {
    app,
    $,
    demo,
    library,
    store,
    subprojects,
    view,
    furniture,
    planHistory,
    share,
    /** Installs a document as an imported, editable project and shows it. */
    install: (document: unknown) =>
      library.installHouse(library.readHouse(document), { confirmed: true }),
    stored: (id: string) =>
      (
        JSON.parse(localStorage.getItem('maison-atelier:projects:v1') ?? '[]') as HouseProject[]
      ).find((project) => project.id === id),
    press(key: string, options: KeyboardEventInit = {}, target: Element = $('#scene')) {
      const event = new KeyboardEvent('keydown', {
        key,
        code: key,
        bubbles: true,
        cancelable: true,
        ...options,
      });
      target.dispatchEvent(event);
      return event;
    },
  };
}
