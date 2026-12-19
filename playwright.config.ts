import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30000,
  expect: { timeout: 7000 },
  workers: 1,
  reporter: "list",
  use: { trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: {
    command: "bun run demo",
    url: "http://127.0.0.1:4173/news",
    reuseExistingServer: true,
  },
});
