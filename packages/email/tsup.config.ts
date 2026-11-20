import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  dts: true,
  clean: true,
  sourcemap: true,
  target: 'es2023',
  // React and the React Email components stay external (installed with the package).
  external: [/^react/, /^@react-email\//],
});
