import { defineConfig, devices } from '@playwright/test';

// Start the stack first:
//   API:  API_PORT=3001 pnpm --filter @vto/api start
//   Web:  VTO_API_TARGET=http://127.0.0.1:3001 pnpm --filter @vto/web dev --port 3000
// Then run: pnpm test:e2e
export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
