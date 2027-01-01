import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  // One test walks through every view and reruns the 48-width sweep several times.
  timeout: 120_000,
  use: {
    baseURL: "http://127.0.0.1:4175",
    headless: true,
  },
  webServer: {
    command: "npm run preview",
    url: "http://127.0.0.1:4175/",
    reuseExistingServer: true,
    timeout: 30_000,
  },
});
