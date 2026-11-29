import { defineConfig, devices } from "@playwright/test"

export default defineConfig({
  testDir: "./e2e-live",
  testMatch: /\.e2e\.ts$/,
  timeout: 600_000,
  expect: { timeout: 180_000 },
  workers: 1,
  fullyParallel: false,
  use: {
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium-live",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
})
