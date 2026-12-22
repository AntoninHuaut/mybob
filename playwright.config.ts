import { createServer } from 'node:net';
import { defineConfig, devices } from '@playwright/test';

/**
 * Free port drawn on every run: several agents run the suite on the same machine.
 * A fixed port with --strictPort makes the suite fail as soon as another server holds it.
 * Playwright reloads the configuration in every worker: the environment variable
 * passes on the port already chosen so that all of them target the same server.
 */
async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve, reject) => {
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', resolve);
  });
  const address = probe.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

const port = Number(process.env.PLAYWRIGHT_PORT) || (await freePort());
process.env.PLAYWRIGHT_PORT = String(port);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  // One browser at a time locally: several agents share the machine. `--workers` overrides it.
  workers: process.env.CI ? 2 : 1,
  // Software WebGL on the shared Linux runner takes longer than a local GPU.
  timeout: process.env.CI ? 90_000 : 45_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? 'list' : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    // CI uploads neither. The trace's screenshots film the page all through the test, which
    // starves a software-rendered scene: up to 20 times slower.
    trace: process.env.CI ? 'off' : { mode: 'retain-on-failure', screenshots: false },
    screenshot: process.env.CI ? 'off' : 'only-on-failure',
    // The Linux runner has no GPU; locally Chromium keeps its hardware WebGL.
    ...(process.env.CI && {
      launchOptions: {
        // Mesa's llvmpipe draws this scene twice as fast as the bundled SwiftShader.
        args:
          process.platform === 'linux'
            ? ['--use-angle=gl-egl', '--ignore-gpu-blocklist']
            : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
      },
    }),
  },
  projects: [
    {
      name: 'desktop-chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } },
    },
  ],
  webServer: {
    command: `node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
  },
});
