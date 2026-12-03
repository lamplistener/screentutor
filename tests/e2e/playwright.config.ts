// Playwright config for ScreenTutor extension E2E (brief section 15).
// Loads the BUILD from dist/ as an unpacked extension (MV3), serves the
// fixture pages over http://127.0.0.1:8899 (content scripts do not run on
// file:// without the user's file-access toggle).
// Run:  npx playwright test -c tests/e2e/playwright.config.ts
// Files: tests/e2e/*.pwspec.ts  (.pwspec so vitest's default glob never
//        mistakes them for unit tests; `npm test` = unit only)
import { defineConfig } from '@playwright/test';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  testDir: HERE,
  testMatch: '**/*.pwspec.ts',
  timeout: 60_000,
  workers: 1,               // one extension context at a time
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:8899',
    viewport: { width: 1280, height: 800 },
    // MV3 service workers need a headed context for reliable hotkey routing;
    // on CI use xvfb-run.
    launchOptions: { headless: false }
  },
  webServer: {
    command: 'node serve.js',
    port: 8899,
    reuseExistingServer: true,
    cwd: HERE,
    timeout: 10_000
  }
});
