import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:3018';

export default defineConfig({
  testDir: './e2e',
  outputDir: '.turbo/playwright',
  use: { baseURL },
  webServer: {
    command: 'pnpm build --turbopack && pnpm start -H 127.0.0.1 -p 3018',
    env: { CHECK_SEGMENTS: '1', NEXT_TELEMETRY_DISABLED: '1' },
    timeout: 180_000,
    url: baseURL,
  },
});
