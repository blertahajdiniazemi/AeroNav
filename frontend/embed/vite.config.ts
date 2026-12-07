import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vite';

const root = path.resolve(import.meta.dirname);
const frontend = path.resolve(root, '..');

/**
 * Standalone preview build: a single-page bundle with relative asset paths, bundled locales and the
 * demo map package, so it runs from any static host (including a sandboxed preview frame).
 */
export default defineConfig({
  root,
  base: './',
  publicDir: path.resolve(frontend, 'public'),
  plugins: [react(), tailwindcss()],
  // Glyph ranges are imported with `?inline` (see embed/glyphs.ts).
  assetsInclude: ['**/*.pbf'],
  resolve: {
    alias: {
      '@': path.resolve(frontend, 'src'),
      '@locales': path.resolve(frontend, '../locales'),
      '@data': path.resolve(frontend, '../data'),
    },
  },
  server: { fs: { allow: [path.resolve(frontend, '..')] }, port: 5174 },
  build: {
    outDir: path.resolve(root, 'dist'),
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
    chunkSizeWarningLimit: 2500,
  },
});
