import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type PluginOption } from 'vite';

// Personal project data is opt-in, never part of a normal deployment.
export default defineConfig(({ mode }) => {
  const publicBuild = mode !== 'private';
  const privateProjects = publicBuild
    ? []
    : readdirSync(new URL('./public/projects', import.meta.url))
        .filter((name) => /^private-.*\.json$/.test(name))
        .sort()
        .map((name) => `/projects/${name}`);
  const publicPlugins: PluginOption[] = publicBuild
    ? [
        {
          name: 'keep-xr-lazy',
          generateBundle(_, bundle) {
            const visited = new Set<string>();
            const visit = (file: string) => {
              if (visited.has(file)) return;
              visited.add(file);
              const chunk = bundle[file];
              if (chunk?.type !== 'chunk') return;
              if (Object.keys(chunk.modules).some((id) => id.includes('/@babylonjs/core/XR/'))) {
                this.error(`WebXR code reached the initial download: ${file}`);
              }
              chunk.imports.forEach(visit);
            };
            for (const chunk of Object.values(bundle)) {
              if (chunk.type === 'chunk' && chunk.isEntry) visit(chunk.fileName);
            }
          },
        },
        {
          name: 'public-demo-only',
          generateBundle() {
            for (const name of [
              'favicon.svg',
              'og.jpg',
              'robots.txt',
              'sitemap.xml',
              '404.html',
              '_headers',
              'projects/studio-demo.json',
            ]) {
              this.emitFile({
                type: 'asset',
                fileName: name,
                source: readFileSync(new URL(`./public/${name}`, import.meta.url)),
              });
            }
          },
          configureServer(server) {
            server.middlewares.use((request, response, next) => {
              const pathname = (request.url ?? '').split('?')[0];
              if (pathname === '/app' || pathname === '/app/') {
                request.url = `/app.html${(request.url ?? '').slice(pathname.length)}`;
                return next();
              }
              const files: Record<string, string> = {
                '/favicon.svg': 'favicon.svg',
                '/og.jpg': 'og.jpg',
                '/robots.txt': 'robots.txt',
                '/sitemap.xml': 'sitemap.xml',
                '/projects/studio-demo.json': 'projects/studio-demo.json',
              };
              const file = files[pathname];
              if (!file) return next();
              const mime = file.endsWith('.json')
                ? 'application/json'
                : file.endsWith('.jpg')
                  ? 'image/jpeg'
                  : file.endsWith('.txt')
                    ? 'text/plain; charset=utf-8'
                    : file.endsWith('.xml')
                      ? 'application/xml; charset=utf-8'
                      : 'image/svg+xml';
              response.setHeader('Content-Type', mime);
              response.end(readFileSync(new URL(`./public/${file}`, import.meta.url)));
            });
          },
          configurePreviewServer(server) {
            server.middlewares.use((request, _response, next) => {
              const pathname = (request.url ?? '').split('?')[0];
              if (pathname === '/app' || pathname === '/app/') {
                request.url = `/app.html${(request.url ?? '').slice(pathname.length)}`;
              }
              next();
            });
          },
        },
      ]
    : [];
  return {
    // Two HTML entries (`/` landing page and `/app` 3D app): MPA mode avoids SPA fallback to `/`.
    appType: 'mpa',
    // Deep Babylon imports must share one shader registry in the development server.
    optimizeDeps: { exclude: ['@babylonjs/core'] },
    publicDir: publicBuild ? false : 'public',
    build: {
      rollupOptions: {
        input: {
          index: fileURLToPath(new URL('./index.html', import.meta.url)),
          app: fileURLToPath(new URL('./app.html', import.meta.url)),
        },
        output: {
          // A dot, not Vite's dash: browsers hold year-long copies of an HTML page under some of
          // the dashed names, served in place of scripts a deployment had not delivered yet.
          entryFileNames: 'assets/[name].[hash].js',
          chunkFileNames: 'assets/[name].[hash].js',
          // Babylon changes only when its version does: a label edit in src/ must not
          // invalidate the 2 MB of engine every visitor already cached.
          manualChunks(id) {
            if (!id.includes('/node_modules/@babylonjs/core/')) return undefined;
            // Headset support is reached only through the lazy xrWalk entry.
            if (id.includes('/XR/')) return 'babylon-xr';
            // Profiling instrumentation is reached only through `mybob.profile()`.
            if (
              /\/Instrumentation\/|\/engine\.query(\.pure)?\.js$|\/abstractEngine\.timeQuery(\.pure)?\.js$/.test(
                id,
              )
            )
              return undefined;
            // Shaders stay lazy chunks: merging them would make every visit pay for all of them.
            return /\/Shaders(?:WGSL)?\//.test(id) ? undefined : 'babylon';
          },
        },
      },
    },
    define: {
      __PUBLIC_BUILD__: JSON.stringify(publicBuild),
      __PRIVATE_PROJECTS__: JSON.stringify(privateProjects),
    },
    plugins: [tailwindcss(), ...publicPlugins],
  };
});
