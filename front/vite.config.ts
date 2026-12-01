import tailwindcss from '@tailwindcss/vite';
import { lingui } from '@lingui/vite-plugin';
import babel from '@rolldown/plugin-babel';
import { devtools } from '@tanstack/devtools-vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { defineConfig, normalizePath } from 'vite';
import { backendConfig } from './config.js';

const proxyTarget =
  process.env.PROXY_TARGET ||
  `http://localhost:${String(backendConfig.http_server.port)}`;

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    tailwindcss(),
    devtools(),
    lingui(),
    tanstackRouter({
      target: 'react',
      autoCodeSplitting: true,
    }),
    babel({
      plugins: [
        '@lingui/babel-plugin-lingui-macro', // Must be before react-compiler, see https://lingui.dev/installation#choosing-a-transpiler
        // The vendored library ran uncompiled from node_modules: compiling it would change its memoisation.
        ['babel-plugin-react-compiler', {
          panicThreshold: 'all_errors',
          sources: (filename: string) => !normalizePath(filename).includes('/components/legacy-ui/'),
        }],
      ],
    }),
    viteReact(),
  ],
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  build: {
    // lightningcss doesn't recognise Tailwind v4's @theme / @utility at-rules.
    // esbuild passes unknown at-rules through without warnings.
    cssMinify: 'esbuild',
  },
  server: {
    host: true,
    port: backendConfig.dev_server.port,
    strictPort: true,
    proxy: {
      '/api': proxyTarget,
      '/trpc': proxyTarget,
    },
  },
});
