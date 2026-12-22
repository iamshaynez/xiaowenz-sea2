import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0,
    // four entry pages: old TypeScript rewrite, raw kernel, remaster UI, and standalone visual showcase
    rollupOptions: {
      input: {
        main: 'index.html',
        kernel: 'kernel/index.html',
        remaster: 'remaster/index.html',
        showcase: 'showcase/index.html',
      },
    },
  },
});
