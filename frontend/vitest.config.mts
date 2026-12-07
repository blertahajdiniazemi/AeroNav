import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      '@locales': path.resolve(import.meta.dirname, '../locales'),
      '@data': path.resolve(import.meta.dirname, '../data'),
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    environment: 'node',
    server: { deps: { inline: ['use-intl'] } },
  },
});
