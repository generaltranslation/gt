import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { bytes } from './segment-payload.mjs';

async function visit(page, origin, from, to) {
  const errors = [];
  const responses = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (['warning', 'error'].includes(message.type()))
      errors.push(message.text());
  });
  page.on('response', (response) => responses.push(response));
  const destination = origin + to;
  const matches = (response) => new URL(response.url()).pathname === to;
  const initialResponse = await page.goto(origin + from, {
    waitUntil: 'networkidle',
  });
  assert.equal(initialResponse.status(), 200);
  const initial = await page.locator('body').innerText();
  assert(initial.includes('⟦fr⟧'));
  assert(!responses.some(matches), 'Destination was prefetched');
  // Use the same programmatic App Router transition as the release benchmark.
  await page.evaluate((url) => window.next.router.push(url), to);
  await page.waitForURL(destination);
  await page.locator('[data-bench-page="' + to.slice(3) + '"]').waitFor();
  await page.waitForLoadState('networkidle');
  const next = await page.locator('main').innerText();
  assert(next.includes('⟦fr⟧'));
  const nav = responses.filter(matches);
  assert.equal(nav.length, 1);
  assert.equal(nav[0].status(), 200);
  assert.equal(nav[0].request().headers().rsc, '1');
  assert.deepEqual(errors, []);
  return { initial, next, rsc: bytes(await nav[0].body()) };
}

export async function navigation(servers, from, to) {
  const browser = await chromium.launch();
  const result = { from, to };
  try {
    let reference;
    for (const arm of ['full', 'auto', 'manual']) {
      const page = await browser.newPage();
      const { initial, next, rsc } = await visit(
        page,
        servers[arm].origin,
        from,
        to
      );
      await page.close();
      reference ??= { initial, next };
      assert(
        initial === reference.initial && next === reference.next,
        'Hydrated text changed for ' + arm
      );
      result[arm] = rsc;
    }
    return result;
  } finally {
    await browser.close();
  }
}
