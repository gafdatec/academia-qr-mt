import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // B39: globalSetup prepares the runtime role alq_app; the apps connect as it (RLS applies).
  test: {
    include: ['test/**/*.e2e-spec.ts'],
    environment: 'node',
    globalSetup: ['test/support/global-setup.ts'],
  },
  plugins: [swc.vite({ module: { type: 'es6' } })],
});
