import { defineConfig } from "@playwright/test";
const API = process.env.E2E_API_URL ?? "http://127.0.0.1:3001/v1";
const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || "/usr/bin/google-chrome";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  outputDir: "./test-results",
  use: {
    baseURL: BASE,
    locale: "fa-IR",
    colorScheme: "dark",
    viewport: { width: 1440, height: 900 },
    launchOptions: {
      executablePath,
      args: ["--no-sandbox"],
    },
    screenshot: "only-on-failure",
    trace: "off",
  },
  projects: [
    {
      name: "auth",
      testIgnore: /login\.spec\.ts/,
    },
    {
      name: "public",
      testMatch: /login\.spec\.ts/,
    },
  ],
});

export { API };
