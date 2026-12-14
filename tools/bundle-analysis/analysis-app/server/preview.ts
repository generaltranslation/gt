import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const dir = process.argv[2];
if (!dir) throw new Error('Pass the report directory');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const page = await browser.newPage({
    viewport: { width: 840, height: 900 },
    deviceScaleFactor: 2,
    offline: true,
  });
  await page.goto(pathToFileURL(resolve(dir, 'index.html')).href);
  await page.locator('.breakdown').waitFor({ timeout: 10000 });
  await page.addStyleTag({
    content:
      '.breakdown ~ section { display: none } .tabs {display:none!important}',
  });
  await page
    .locator('main')
    .screenshot({ path: resolve(dir, 'preview.png'), animations: 'disabled' });
} finally {
  await browser.close();
}
