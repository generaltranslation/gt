import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const {
  RUNNER_TEMP: dir,
  PR,
  MERGE_SHA,
  BUNDLE_DATA_ORIGIN: dataOrigin,
} = process.env;
assert(dir && PR && MERGE_SHA && dataOrigin);
const { origin } = new URL(dataOrigin);
const path = `/pr/${PR}/${MERGE_SHA}`;
const browser = await chromium.launch({
  channel: process.env.CHROMIUM_PATH ? undefined : 'chrome',
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1000, height: 700 },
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
  await page.locator('.breakdown').waitFor({ timeout: 10000 });
  await page.addStyleTag({
    content: `
      .comparison { --gutter: 22px; min-height: 0; }
      .comparison .gt-nav { height: 44px; }
      .overview, .gt-hatch, .totals, .packages .reset, .packages p, .comparison .map-head,
      .comparison .inspector > :not(h3), .legend > :first-child { display: none; }
      .comparison .breakdown {
        display: grid;
        grid-template-columns: 32% minmax(0, 1fr);
        gap: 12px 20px;
        padding-block: 14px 20px;
      }
      .breakdown > .line:first-child { grid-column: 1 / -1; padding-bottom: 12px; border-bottom: 1px solid var(--hair); }
      .breakdown .inspect, .breakdown .inspector { display: contents; }
      .packages { grid-row: 2 / 5; padding: 0 18px 0 0; }
      .inspector h3::before { content: 'Bundle maps · '; color: var(--body); }
      .stream button { height: 44px; }
      .stream button > span { font-size: 13px; }
      .maps { grid-column: 2; margin-top: 0; gap: 12px; }
      .legend p { margin: 0; }
    `,
  });
  // Applying the preview layout changes the width observed by the maps.
  await page.waitForFunction(
    () => {
      const maps = document.querySelectorAll('.maps .treemap');
      return (
        maps.length > 0 &&
        Array.from(maps).every(
          (map) =>
            map.clientWidth === map.parentElement?.clientWidth &&
            map.querySelector('.tile')
        )
      );
    },
    undefined,
    { timeout: 10000 }
  );
  await page
    .locator('main')
    .screenshot({ path: join(dir, 'preview.png'), animations: 'disabled' });
} finally {
  await browser.close();
}
