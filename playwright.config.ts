import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/ui",
  timeout: 180000,
  workers: 1,
  fullyParallel: false,
  use: {
    actionTimeout: 10000,
    baseURL: "http://127.0.0.1:3187",
    browserName: "chromium",
    channel: "chrome",
    headless: true,
  },
  reporter: "list",
});
