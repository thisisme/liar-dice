import { defineConfig, devices } from '@playwright/test'

const port = 4173

// Browser tests run against the production build, served by `vite preview`
// together with the game server.
export default defineConfig({
  testDir: 'tests/browser',
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'retain-on-failure'
  },
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'] } }
  ],
  webServer: {
    command: `npm run build && npx vite preview --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI
  }
})
