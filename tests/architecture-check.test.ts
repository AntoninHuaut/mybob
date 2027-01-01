import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractRuntimeImports, verifyArchitecture } from '../scripts/check-architecture.mjs';

async function withTempSrc(files: Record<string, string>, run: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'mybob-arch-'));
  try {
    for (const [relPath, content] of Object.entries(files)) {
      const full = join(dir, relPath);
      await mkdir(join(full, '..'), { recursive: true });
      await writeFile(full, content, 'utf8');
    }
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('extractRuntimeImports ignores type-only imports, exports and comments', () => {
  const source = `
    // import { nope } from './from-line-comment';
    /* import { nope2 } from './from-block-comment'; */
    import type { Foo } from './type-only';
    import { type Bar, type Baz } from './inline-type-only';
    export type { Qux } from './export-type-only';
    export { type Quux } from './export-inline-type-only';
    import { type KeepType, keepValue } from './mixed';
    import defaultExport from './default-import';
    import './side-effect';
    export { reexported } from './reexport';
    const lazy = () => import('./dynamic');
  `;
  assert.deepEqual(extractRuntimeImports(source), [
    './mixed',
    './default-import',
    './reexport',
    './side-effect',
    './dynamic',
  ]);
});

test('verifyArchitecture rejects new forbidden cross-layer runtime imports', async () => {
  await withTempSrc(
    {
      'model/a.ts': `import { b } from '../scene/b';\nexport const a = b;\n`,
      'scene/b.ts': `export const b = 1;\n`,
    },
    async (dir) => {
      await assert.rejects(
        () =>
          verifyArchitecture(dir, {
            knownLayerExceptions: [],
            knownCycleEdges: [],
          }),
        /New forbidden cross-layer runtime imports[\s\S]*model\/a\.ts -> scene\/b\.ts/,
      );
    },
  );
});

test('verifyArchitecture allows type-only cross-layer imports', async () => {
  await withTempSrc(
    {
      'ui/panel.ts': `import type { Viewer } from '../scene/viewer';\nexport type Panel = Viewer;\n`,
      'scene/viewer.ts': `export interface Viewer { ok: boolean }\n`,
    },
    async (dir) => {
      const result = await verifyArchitecture(dir, {
        knownLayerExceptions: [],
        knownCycleEdges: [],
      });
      assert.equal(result.layerViolations.length, 0);
      assert.equal(result.cycleEdges.length, 0);
    },
  );
});

test('verifyArchitecture rejects new runtime import cycles', async () => {
  await withTempSrc(
    {
      'app/a.ts': `import { b } from './b';\nexport const a = () => b();\n`,
      'app/b.ts': `import { a } from './a';\nexport const b = () => a();\n`,
    },
    async (dir) => {
      await assert.rejects(
        () =>
          verifyArchitecture(dir, {
            knownLayerExceptions: [],
            knownCycleEdges: [],
          }),
        /New runtime import cycle edges[\s\S]*app\/a\.ts -> app\/b\.ts/,
      );
    },
  );
});

test('verifyArchitecture fails on stale ratchet entries so the baseline tightens', async () => {
  await withTempSrc(
    {
      'ui/panel.ts': `export const ok = true;\n`,
    },
    async (dir) => {
      await assert.rejects(
        () =>
          verifyArchitecture(dir, {
            knownLayerExceptions: ['ui/panel.ts -> scene/viewer.ts'],
            knownCycleEdges: [],
          }),
        /Stale entries in KNOWN_LAYER_EXCEPTIONS/,
      );
      await assert.rejects(
        () =>
          verifyArchitecture(dir, {
            knownLayerExceptions: [],
            knownCycleEdges: ['app/a.ts -> app/b.ts'],
          }),
        /Stale entries in KNOWN_CYCLE_EDGES/,
      );
    },
  );
});

test('verifyArchitecture passes on the live src/ tree', async () => {
  const result = await verifyArchitecture('src');
  assert.ok(result.fileCount > 100);
});
