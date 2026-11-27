import { defineConfig, type Plugin } from 'vitest/config';
import raw from './src/data/events.json';
import { assertShippable } from './src/data/gate';

const buildDate = new Date().toISOString().slice(0, 10);

/**
 * Fail `vite build` before a single asset is written if the dataset has an
 * event with no real citation, a duplicated year, a broken trap, or a day in
 * the next few years with no readable board.
 */
function datasetGate(): Plugin {
  return {
    name: 'way-back-dataset-gate',
    apply: 'build',
    enforce: 'pre',
    buildStart() {
      assertShippable(raw, { buildDate });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [datasetGate()],
  define: {
    __BUILD_DATE__: JSON.stringify(buildDate),
  },
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
  },
  test: {
    environment: 'happy-dom',
    include: ['tests/**/*.test.ts'],
    restoreMocks: true,
    environmentOptions: {
      happyDOM: { settings: { disableCSSFileLoading: true } },
    },
  },
});
