import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    exclude: ['test/sandbox/**', 'node_modules/**'],
    testTimeout: 20000,
    hookTimeout: 30000,
    fileParallelism: false,
  },
});
