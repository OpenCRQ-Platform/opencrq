import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeConfig, normalizePath } from 'vite';
import { defineConfig } from 'vitest/config';
import viteConfig from './vite.config.js';

const publicDir = normalizePath(resolve(dirname(fileURLToPath(import.meta.url)), 'public'));

export default mergeConfig(viteConfig, defineConfig({
  resolve: {
    // A public asset imported at the site root (`import logo from '/logo.svg'`) has no module to
    // resolve to, and the `file:///logo.svg` vitest falls back to is not an absolute path on Windows.
    alias: [{ find: /^\/([\w-]+\.(?:svg|png|jpe?g|webp|ico))$/, replacement: `${publicDir}/$1` }],
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    // Transpiling this workspace is 28% of its test time and is redone on every run. The cache is
    // keyed on each module's own content and is dropped whole when the lockfile moves.
    fsModuleCache: true,
    // Vitest externalises bare dependencies to Node by default, which cannot resolve the .css
    // imports @filigran/ui and @uiw/react-md-editor (with its markdown preview) ship. Inlining
    // routes them through Vite, which can.
    server: { deps: { inline: [/@filigran\/ui/, /@uiw\//] } },
    // A fresh jsdom per file is most of this workspace's test time, so the files of a worker share
    // one; `vitest.setup.ts` resets what a file could leak into the next.
    isolate: false,
  },
}));
