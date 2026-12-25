import { defineConfig, devices } from "@playwright/test";

/**
 * The built site in real browsers: `npm run build && npm run e2e`.
 *
 * The site runs on its sample data. Tests that need a station hand the page answers recorded from the real
 * one, so nothing here needs a network, a station or Python.
 */
const PORT = 3251;

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./.e2e",
  workers: 2,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  expect: { timeout: 15_000 }, // a 3D test beside this one can take most of the processor
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    contextOptions: { reducedMotion: "reduce" }, // pages at rest: nothing half faded in when it is measured
    serviceWorkers: "block", // it would answer before the tests' own routes do
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 768 } } },
    { name: "phone", use: { ...devices["iPhone SE"] } }, // Safari's engine at 320 px, the narrowest the site supports
  ],
  webServer: {
    command: `node node_modules/next/dist/bin/next start -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    env: { OPS_API_URL: "", OPS_DEMO: "" },
    reuseExistingServer: false,
  },
});
