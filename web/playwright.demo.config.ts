import { defineConfig, devices } from "@playwright/test";

// Browser tests for the demo build, the one published on GitHub Pages: sample
// data in the browser, no Taskify server. It is built as Pages builds it, from
// a sub-path, and served by `vite preview`.
const PORT = Number(process.env.E2E_DEMO_PORT ?? 4174);
const env = { VITE_DEMO: "true", VITE_BASE: "/taskify/" };

export default defineConfig({
  testDir: "./e2e-demo",
  fullyParallel: true,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: { baseURL: `http://127.0.0.1:${PORT}/taskify/`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run build -- --outDir dist-demo && npx vite preview --outDir dist-demo --host 127.0.0.1 --port ${PORT} --strictPort`,
    env,
    url: `http://127.0.0.1:${PORT}/taskify/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
