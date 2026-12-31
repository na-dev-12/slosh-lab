import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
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
