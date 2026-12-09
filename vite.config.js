import { defineConfig } from 'vite';

// Relative paths: the build runs from any folder (OpenGame, itch.io, a plain static host).
export default defineConfig({
  base: './',
  build: { outDir: 'dist', chunkSizeWarningLimit: 2000 },
});
