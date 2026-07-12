import { defineConfig } from 'vitest/config'

// Engine tests are pure logic (no DOM needed), so the fast node environment is fine.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/engine/**/*.ts'],
      exclude: ['src/**/*.test.ts'],
    },
  },
})
