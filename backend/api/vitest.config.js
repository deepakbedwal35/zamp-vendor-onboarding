import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Each test file builds its own in-process Postgres (PGlite, WebAssembly) as a
    // template database and clones it per test. Several of those running at once
    // costs more memory than it saves in wall-clock time, and the contention showed
    // up as hook timeouts, so the files run one at a time.
    fileParallelism: false,
    hookTimeout: 30_000,
    testTimeout: 30_000,
  },
});
