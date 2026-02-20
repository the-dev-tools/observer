import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: {
    __SDK_VERSION__: '"test"',
  },
  test: {
    environment: 'jsdom',
  },
});
