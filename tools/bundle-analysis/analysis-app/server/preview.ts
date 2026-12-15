import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const {
  RUNNER_TEMP: dir,
  PR,
  MERGE_SHA,
  BUNDLE_DATA_ORIGIN: origin,
} = process.env;
assert(dir && PR && MERGE_SHA && origin);
const path = `/pr/${PR}/${MERGE_SHA}`;
const browser = await chromium.launch({
  channel: process.env.CHROMIUM_PATH ? undefined : 'chrome',
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const page = await browser.newPage({
    viewport: { width: 800, height: 600 },
    deviceScaleFactor: 2,
    colorScheme: 'light',
    offline: true,
  });
  // Only the trusted viewer build and the verified JSON may enter the screenshot.
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === path)
      return route.fulfill({ path: join(dir, 'viewer/index.html') });
    if (url.pathname === `${path}.json`)
      return route.fulfill({ path: join(dir, 'report.json') });
    if (/^\/assets\/[\w-]+\.(js|css)$/.test(url.pathname))
      return route.fulfill({ path: join(dir, 'viewer', url.pathname) });
    return route.abort();
  });
  await page.goto(origin + path);
  await page
    .locator('.overview button.ledger')
    .first()
    .waitFor({ timeout: 10000 });
  await page.addStyleTag({
    content: `
    .comparison { --gutter: 24px; min-height: 0; }
    .overview ~ *, .overview .switch, .overview .revisions, .overview p { display: none; }
    .comparison .gt-nav { height: 44px; }
    .comparison .gt-row { padding-block: 12px; }
    .comparison h1 { font-size: 20px; letter-spacing: -.03em; }
    .comparison .columns { margin-top: 4px; }
    .comparison button.ledger { min-height: 40px; padding-block: 6px; }
  `,
  });
  await page.locator('.overview h1').evaluate((title) => {
    title.textContent = 'Browser bundles · Minified GT JavaScript';
  });
  await page
    .locator('main')
    .screenshot({ path: join(dir, 'preview.png'), animations: 'disabled' });
} finally {
  await browser.close();
}
