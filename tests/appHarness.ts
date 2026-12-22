import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import type { HouseProject } from '../src/model/types';
import type { ShareDocument } from '../src/model/linkPacker';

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
 * The whole application on Happy DOM and NullEngine, wired in the order of `main.ts`. Its modules
 * hold their state: boot it once per file, in the `before` of a `describe` (root hooks would cover
 * every file of the process), and call `close()` in its `after`.
 */
export async function bootApp() {
  const { Window } = await import('happy-dom');
  const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
  const { Effect } = await import('@babylonjs/core/Materials/effect');
  const window = new Window({ url: 'http://localhost/', width: 1400, height: 900 });
  const previous = new Map<string, PropertyDescriptor | undefined>();
  const define = (name: string, value: unknown) => {
    previous.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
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

  const persistentEffects = Effect.PersistentMode;
  Effect.PersistentMode = true;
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
  const { appTemplate } = await import('../src/ui/appTemplate');
  const controls = await import('../src/app/controls');
  const { HouseViewer } = await import('../src/scene/viewer');
  const { SolarPanel } = await import('../src/ui/solarPanel');
  const { app } = await import('../src/app/state');
  const { validateProject } = await import('../src/model/validate');
  const library = await import('../src/app/projectLibrary');
  const view = await import('../src/app/projectView');
  const furniture = await import('../src/app/furnitureController');
  const planHistory = await import('../src/app/planHistory');
  const chrome = await import('../src/app/viewChrome');
  const share = await import('../src/app/shareLinkSync');
  const dom = await import('../src/app/dom');

  const demo = () =>
    JSON.parse(
      readFileSync(new URL('../public/projects/studio-demo.json', import.meta.url), 'utf8'),
    ) as ShareDocument;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => {
    const found = document.querySelector<T>(selector);
    if (!found) throw new Error(`Missing ${selector}`);
    return found;
  };
  $('#app').innerHTML = appTemplate();
  library.restoreLibrary([validateProject(demo())]);
  library.renderProjectOptions();
  app.viewer = new HouseViewer($<HTMLCanvasElement>('#scene'), engine);
  app.solarPanel = new SolarPanel({ onApply() {}, onDialogState: dom.pauseForDialog });
  app.solarPanel.mountTimeline($('#viewport'));
  app.viewer.onViewChange = chrome.syncViewChrome;
  app.viewer.onSelectRoom = (id: string) => view.selectRoom(id, false);
  view.loadProject('studio-demo');
  furniture.wireFurnitureToolbar();
  library.wireProjectStorageWatch();
  controls.wireNavigationControls();
  furniture.wireFurnitureShortcuts();
  controls.wireProjectControls();
  controls.wireViewportControls();
  share.wireLinkHashFlush();

  return {
    app,
    $,
    demo,
    library,
    view,
    furniture,
    planHistory,
    /** Installs a document as an imported, editable project and shows it. */
    install: (document: unknown) =>
      library.installProjectDocument(library.readProjectDocument(document), { confirmed: true }),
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
    async close() {
      // Lets the debounced link write and its compression finish before the page goes away.
      await new Promise((resolve) => setTimeout(resolve, 800));
      app.viewer.dispose();
      Effect.PersistentMode = persistentEffects;
      await window.happyDOM.close();
      for (const [name, descriptor] of previous)
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
    },
  };
}
