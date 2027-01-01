import { readdir, readFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Runtime layer boundaries inside `src/`. Type-only imports are ignored because TypeScript
 * erases them at compile time and they never pull Babylon or DOM code into a bundle.
 */
export const FORBIDDEN_LAYER_EDGES = new Set([
  'model->app',
  'model->scene',
  'model->ui',
  'scene->app',
  'scene->ui',
  'furniture->app',
  'ui->app',
  'ui->scene',
]);

/**
 * Ratchet baseline for existing cross-layer runtime imports.
 * Any new forbidden import fails CI; removing one from `src/` requires removing it here too.
 */
export const KNOWN_LAYER_EXCEPTIONS = [
  'scene/xrHud.ts -> ui/frameRate.ts',
  'ui/appTemplate.ts -> scene/ambience.ts',
  'ui/fxLab.ts -> scene/adaptiveResolution.ts',
  'ui/fxLab.ts -> scene/frameProfiler.ts',
  'ui/imageExport.ts -> scene/planOpenings.ts',
  'ui/quality.ts -> scene/adaptiveResolution.ts',
  'ui/solarDay.ts -> scene/solar.ts',
  'ui/solarPanel.ts -> scene/solar.ts',
  'ui/solarTimeline.ts -> scene/solar.ts',
  'ui/viewportProjection.ts -> scene/planOpenings.ts',
  'ui/viewportProjection.ts -> scene/renderScheduler.ts',
];

/**
 * Ratchet baseline for directed runtime edges that belong to a strongly connected component
 * (circular import). Any new cycle edge fails CI; breaking a cycle requires shrinking this list.
 */
export const KNOWN_CYCLE_EDGES = [
  'app/editSession.ts -> app/projectLibrary.ts',
  'app/flueEditing.ts -> app/pointTool.ts',
  'app/furnitureController.ts -> app/furniturePlacing.ts',
  'app/furnitureController.ts -> app/planEditBar.ts',
  'app/furnitureController.ts -> app/planSelection.ts',
  'app/furnitureController.ts -> app/planSettings.ts',
  'app/furnitureController.ts -> app/plateLinking.ts',
  'app/furnitureController.ts -> app/projectLibrary.ts',
  'app/furnitureController.ts -> app/projectView.ts',
  'app/furnitureController.ts -> app/shareLinkSync.ts',
  'app/furnitureController.ts -> app/sidebarLoan.ts',
  'app/furnitureController.ts -> app/siteEditing.ts',
  'app/furnitureController.ts -> app/viewChrome.ts',
  'app/furniturePlacing.ts -> app/planSelection.ts',
  'app/furniturePlacing.ts -> app/pointTool.ts',
  'app/furniturePlacing.ts -> app/projectView.ts',
  'app/furniturePlacing.ts -> app/viewChrome.ts',
  'app/lightEditing.ts -> app/furniturePlacing.ts',
  'app/lightEditing.ts -> app/pointTool.ts',
  'app/planDrag.ts -> app/furnitureController.ts',
  'app/planDrag.ts -> app/wallDrawing.ts',
  'app/planEditBar.ts -> app/editSession.ts',
  'app/planEditBar.ts -> app/furnitureController.ts',
  'app/planEditBar.ts -> app/furniturePlacing.ts',
  'app/planEditBar.ts -> app/lightEditing.ts',
  'app/planEditBar.ts -> app/planSelection.ts',
  'app/planEditBar.ts -> app/planSettings.ts',
  'app/planEditBar.ts -> app/plateLinking.ts',
  'app/planEditBar.ts -> app/roofEditing.ts',
  'app/planEditBar.ts -> app/siteEditing.ts',
  'app/planEditBar.ts -> app/viewChrome.ts',
  'app/planEditBar.ts -> app/wallDrawing.ts',
  'app/planEditing.ts -> app/planGesture.ts',
  'app/planGesture.ts -> app/planEditing.ts',
  'app/planSelection.ts -> app/flueEditing.ts',
  'app/planSelection.ts -> app/furnitureController.ts',
  'app/planSelection.ts -> app/lightEditing.ts',
  'app/planSelection.ts -> app/planDrag.ts',
  'app/planSelection.ts -> app/planSettings.ts',
  'app/planSelection.ts -> app/roofEditing.ts',
  'app/planSelection.ts -> app/siteEditing.ts',
  'app/planSelection.ts -> app/wallDrawing.ts',
  'app/planSettings.ts -> app/furnitureController.ts',
  'app/planSettings.ts -> app/sidebarLoan.ts',
  'app/plateLinking.ts -> app/furniturePlacing.ts',
  'app/plateLinking.ts -> app/viewChrome.ts',
  'app/pointTool.ts -> app/planSettings.ts',
  'app/pointTool.ts -> app/wallDrawing.ts',
  'app/projectLibrary.ts -> app/furnitureController.ts',
  'app/projectLibrary.ts -> app/projectView.ts',
  'app/projectLibrary.ts -> app/shareLinkSync.ts',
  'app/projectView.ts -> app/furnitureController.ts',
  'app/projectView.ts -> app/projectLibrary.ts',
  'app/projectView.ts -> app/shareLinkSync.ts',
  'app/projectView.ts -> app/viewChrome.ts',
  'app/roofEditing.ts -> app/planSettings.ts',
  'app/roofEditing.ts -> app/pointTool.ts',
  'app/shareLinkSync.ts -> app/projectLibrary.ts',
  'app/shareLinkSync.ts -> app/projectView.ts',
  'app/sidebarLoan.ts -> app/viewChrome.ts',
  'app/siteEditing.ts -> app/editSession.ts',
  'app/siteEditing.ts -> app/furnitureController.ts',
  'app/siteEditing.ts -> app/planSettings.ts',
  'app/siteEditing.ts -> app/wallDrawing.ts',
  'app/viewChrome.ts -> app/furnitureController.ts',
  'app/viewChrome.ts -> app/furniturePlacing.ts',
  'app/viewChrome.ts -> app/planEditBar.ts',
  'app/viewChrome.ts -> app/planSettings.ts',
  'app/viewChrome.ts -> app/plateLinking.ts',
  'app/viewChrome.ts -> app/wallDrawing.ts',
  'app/wallDrawing.ts -> app/projectLibrary.ts',
  'app/wallDrawing.ts -> app/viewChrome.ts',
  'model/roomViewpoint.ts -> model/wallChain.ts',
  'model/validate.ts -> model/roomViewpoint.ts',
  'model/wallChain.ts -> model/validate.ts',
];

function stripComments(code) {
  let out = '';
  let i = 0;
  const n = code.length;
  while (i < n) {
    const c = code[i];
    const next = code[i + 1];
    if (c === '/' && next === '/') {
      while (i < n && code[i] !== '\n') i++;
    } else if (c === '/' && next === '*') {
      i += 2;
      while (i < n && !(code[i] === '*' && code[i + 1] === '/')) i++;
      i += 2;
      out += ' ';
    } else if (c === "'" || c === '"' || c === '`') {
      const quote = c;
      out += c;
      i++;
      while (i < n) {
        if (code[i] === '\\') {
          out += code[i] + (code[i + 1] ?? '');
          i += 2;
          continue;
        }
        out += code[i];
        if (code[i] === quote) {
          i++;
          break;
        }
        i++;
      }
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

function isTypeOnlyClause(clause) {
  const trimmed = clause.trim();
  if (/^type\s+/.test(trimmed)) return true;
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    const items = trimmed
      .slice(1, -1)
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    return items.length > 0 && items.every((item) => /^type\s+/.test(item));
  }
  return false;
}

const FROM_IMPORT_RE =
  /(?:^|[;\n])\s*(?:import|export)\s+((?:type\s+)?(?:\*(?:\s+as\s+[\w$]+)?|\{[^};]*\}|[\w$]+(?:\s*,\s*(?:\*\s+as\s+[\w$]+|\{[^};]*\}))?))\s+from\s+['"]([^'"]+)['"]/g;
const SIDE_EFFECT_IMPORT_RE = /(?:^|[;\n])\s*import\s+['"]([^'"]+)['"]/g;
const DYNAMIC_IMPORT_RE = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

/** Relative or external module specifiers imported at runtime by a TypeScript source string. */
export function extractRuntimeImports(source) {
  const code = stripComments(source);
  const specifiers = [];
  for (const match of code.matchAll(FROM_IMPORT_RE)) {
    if (!isTypeOnlyClause(match[1])) specifiers.push(match[2]);
  }
  for (const match of code.matchAll(SIDE_EFFECT_IMPORT_RE)) specifiers.push(match[1]);
  for (const match of code.matchAll(DYNAMIC_IMPORT_RE)) specifiers.push(match[1]);
  return specifiers;
}

function resolveRelativeTarget(fromRel, specifier, fileSet, root) {
  if (!specifier.startsWith('.')) return null;
  const base = relative(root, resolve(root, dirname(fromRel), specifier)).replaceAll('\\', '/');
  const withoutJs = base.replace(/\.js$/, '');
  for (const candidate of [`${withoutJs}.ts`, `${withoutJs}/index.ts`, base]) {
    if (fileSet.has(candidate)) return candidate;
  }
  return null;
}

/** Build the directed runtime import graph (`Map<relPath, string[]>`) for all `.ts` files in `directory`. */
export async function buildRuntimeImportGraph(directory) {
  const root = resolve(directory);
  const files = [];
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = resolve(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
        files.push(full);
      }
    }
  }
  await walk(root);
  const fileSet = new Set(files.map((file) => relative(root, file).replaceAll('\\', '/')));
  const graph = new Map();
  for (const file of files) {
    const rel = relative(root, file).replaceAll('\\', '/');
    const source = await readFile(file, 'utf8');
    const targets = new Set();
    for (const specifier of extractRuntimeImports(source)) {
      const target = resolveRelativeTarget(rel, specifier, fileSet, root);
      if (target) targets.add(target);
    }
    graph.set(rel, [...targets].sort());
  }
  return graph;
}

/** Strongly connected components with at least two files, sorted deterministically. */
export function findStronglyConnectedComponents(graph) {
  let nextIndex = 0;
  const indices = new Map();
  const lowlink = new Map();
  const stack = [];
  const onStack = new Set();
  const components = [];

  function strongConnect(node) {
    indices.set(node, nextIndex);
    lowlink.set(node, nextIndex);
    nextIndex++;
    stack.push(node);
    onStack.add(node);

    for (const neighbor of graph.get(node) ?? []) {
      if (!indices.has(neighbor)) {
        strongConnect(neighbor);
        lowlink.set(node, Math.min(lowlink.get(node), lowlink.get(neighbor)));
      } else if (onStack.has(neighbor)) {
        lowlink.set(node, Math.min(lowlink.get(node), indices.get(neighbor)));
      }
    }

    if (lowlink.get(node) === indices.get(node)) {
      const component = [];
      let member;
      do {
        member = stack.pop();
        onStack.delete(member);
        component.push(member);
      } while (member !== node);
      if (component.length > 1) components.push(component.sort());
    }
  }

  for (const node of [...graph.keys()].sort()) {
    if (!indices.has(node)) strongConnect(node);
  }
  return components.sort((a, b) => a[0].localeCompare(b[0]));
}

function layerOf(relPath) {
  return relPath.includes('/') ? relPath.split('/')[0] : 'root';
}

function diffRatchet(actual, baseline) {
  const actualSet = new Set(actual);
  const baselineSet = new Set(baseline);
  return {
    added: actual.filter((edge) => !baselineSet.has(edge)),
    stale: baseline.filter((edge) => !actualSet.has(edge)),
  };
}

/**
 * Inspect `directory` for forbidden cross-layer runtime imports and circular runtime imports,
 * comparing against the ratchet baselines. Throws an Error listing any new or stale entries.
 */
export async function verifyArchitecture(
  directory = 'src',
  {
    forbiddenLayerEdges = FORBIDDEN_LAYER_EDGES,
    knownLayerExceptions = KNOWN_LAYER_EXCEPTIONS,
    knownCycleEdges = KNOWN_CYCLE_EDGES,
  } = {},
) {
  const graph = await buildRuntimeImportGraph(directory);
  const layerViolations = [];
  for (const [from, targets] of graph) {
    for (const to of targets) {
      if (forbiddenLayerEdges.has(`${layerOf(from)}->${layerOf(to)}`)) {
        layerViolations.push(`${from} -> ${to}`);
      }
    }
  }
  layerViolations.sort();

  const components = findStronglyConnectedComponents(graph);
  const cycleEdges = [];
  for (const component of components) {
    const members = new Set(component);
    for (const from of component) {
      for (const to of graph.get(from) ?? []) {
        if (members.has(to)) cycleEdges.push(`${from} -> ${to}`);
      }
    }
  }
  cycleEdges.sort();

  const layerDiff = diffRatchet(layerViolations, knownLayerExceptions);
  const cycleDiff = diffRatchet(cycleEdges, knownCycleEdges);
  const problems = [];

  if (layerDiff.added.length) {
    problems.push(
      `New forbidden cross-layer runtime imports (${layerDiff.added.length}):\n  ${layerDiff.added.join('\n  ')}`,
    );
  }
  if (layerDiff.stale.length) {
    problems.push(
      `Stale entries in KNOWN_LAYER_EXCEPTIONS — remove them to tighten the ratchet (${layerDiff.stale.length}):\n  ${layerDiff.stale.join('\n  ')}`,
    );
  }
  if (cycleDiff.added.length) {
    problems.push(
      `New runtime import cycle edges (${cycleDiff.added.length}):\n  ${cycleDiff.added.join('\n  ')}`,
    );
  }
  if (cycleDiff.stale.length) {
    problems.push(
      `Stale entries in KNOWN_CYCLE_EDGES — remove them to tighten the ratchet (${cycleDiff.stale.length}):\n  ${cycleDiff.stale.join('\n  ')}`,
    );
  }

  if (problems.length) throw new Error(problems.join('\n\n'));

  return {
    fileCount: graph.size,
    layerViolations,
    cycleEdges,
    components,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const summary = await verifyArchitecture(process.argv[2] ?? 'src');
    console.log(
      `Architecture verified: ${summary.fileCount} files, ` +
        `${summary.layerViolations.length} ratcheted layer exceptions, ` +
        `${summary.cycleEdges.length} ratcheted cycle edges across ${summary.components.length} SCCs.`,
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
