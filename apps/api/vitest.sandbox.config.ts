import { defineConfig } from 'vitest/config';

/** Live Buddha Air sandbox tests (opt-in, need real credentials). */
export default defineConfig({
  test: { environment: 'node', include: ['test/sandbox/**/*.test.ts'], testTimeout: 60000, hookTimeout: 60000, fileParallelism: false },
});
