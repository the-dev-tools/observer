import { defineConfig } from 'tsup';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const pkg = require('./package.json') as { version: string };

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs', 'iife'],
  globalName: 'DevToolsObserver',
  dts: true,
  platform: 'browser',
  target: 'es2020',
  define: {
    __SDK_VERSION__: JSON.stringify(pkg.version),
  },
  clean: true,
});
