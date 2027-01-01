import { defineConfig } from "@playwright/test";

// Screenshots for visual QA (.github/workflows/visual-qa.yml). They use the
// demo build, as GitHub Pages builds it: sample data in the browser, no
// server. Each main screen is taken in the dark and the light theme, on a
// desktop (1440x900) and on a phone (390x844). This is not a test suite: the
// normal runs (playwright.config.ts, playwright.demo.config.ts) do not include it.
const PORT = Number(process.env.E2E_VISUAL_PORT ?? 4175);
const env = { VITE_DEMO: "true", VITE_BASE: "/taskify/" };

const desktop = { viewport: { width: 1440, height: 900 } };
const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

export default defineConfig({
  testDir: "./e2e-visual",
  fullyParallel: true,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: { baseURL: `http://127.0.0.1:${PORT}/taskify/`, browserName: "chromium", deviceScaleFactor: 1, reducedMotion: "reduce" },
  projects: [
    { name: "dark-desktop", use: { ...desktop, colorScheme: "dark" } },
    { name: "light-desktop", use: { ...desktop, colorScheme: "light" } },
    { name: "dark-phone", use: { ...phone, colorScheme: "dark" } },
    { name: "light-phone", use: { ...phone, colorScheme: "light" } },
  ],
  webServer: {
    command: `npm run build -- --outDir dist-visual && npx vite preview --outDir dist-visual --host 127.0.0.1 --port ${PORT} --strictPort`,
    env,
    url: `http://127.0.0.1:${PORT}/taskify/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
