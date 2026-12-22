import { defineConfig } from "@playwright/test";
import { randomBytes } from "node:crypto";

const baseURL = "http://127.0.0.1:3200";
export default defineConfig({
  testDir: "./e2e",
  forbidOnly: true,
  retries: 0,
  workers: 1,
  use: {
    baseURL,
    serviceWorkers: "block",
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE },
  },
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 3200",
    url: baseURL + "/login",
    reuseExistingServer: false,
    env: {
      NEXTAUTH_SECRET: randomBytes(32).toString("hex"),
      NEXTAUTH_URL: baseURL,
      NEXT_PUBLIC_API_URL: "http://127.0.0.1:3201",
    },
  },
});
