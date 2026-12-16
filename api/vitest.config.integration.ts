import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.integration-spec.ts'],
    // All files share one disposable test database and truncate between
    // tests, so spec files must run sequentially — never in parallel.
    fileParallelism: false,
  },
});
