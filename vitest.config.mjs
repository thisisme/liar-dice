import { defineConfig } from 'vitest/config'

// Server and deployment script tests. Browser tests run with Playwright (playwright.config.mjs).
export default defineConfig({
  test: {
    include: ['tests/server/**/*.test.js', 'tests/deploy/**/*.test.js']
  }
})
