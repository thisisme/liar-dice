import { defineConfig } from 'vitest/config'

// Server tests only. Browser tests run with Playwright (playwright.config.mjs).
export default defineConfig({
  test: {
    include: ['tests/server/**/*.test.js']
  }
})
