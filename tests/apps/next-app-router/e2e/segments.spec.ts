import { expect, test } from '@playwright/test';

test('only the matching route streams its translations and hydrates them', async ({
  page,
  context,
  baseURL,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' || /hydrat/i.test(message.text())) {
      errors.push(message.text());
    }
  });
  await context.addCookies([
    {
      name: 'generaltranslation.locale',
      value: 'fr',
      url: new URL('/', baseURL).href,
    },
  ]);

  const shared = 'dcec2ca4a53c4f6c';
  const deferred = 'e5cbf55fe9985f7a';
  const history = ['b960bc8c3cab98b4', '42f08c4b63450b6f'];
  for (const path of ['/', '/history']) {
    const response = await page.request.get(path, { headers: { RSC: '1' } });
    await expect(response).toBeOK();
    expect(response.headers()['content-type']).toContain('text/x-component');
    const payload = await response.text();
    expect(payload).toContain(`"${shared}":`);
    expect(payload).toContain(`"${deferred}":`);
    for (const hash of history) {
      expect(payload.includes(`"${hash}":`), `${path} ${hash}`).toBe(
        path === '/history'
      );
    }
  }

  const response = await page.goto('/history');
  const html = await response?.text();
  expect(html).toContain('<p>Détails de la commande</p>');
  expect(html).toContain('<button type="button">Commandes expédiées</button>');
  expect(html).toContain('<p>Une chaîne traduite côté client avec useGT.</p>');

  const button = page.getByRole('button');
  await button.click();
  await expect(button).toHaveText('Commandes livrées');
  const picker = page.getByRole('combobox');
  await picker.selectOption('en');
  await expect(button).toHaveText('Orders delivered');
  await expect(page.getByText('Order details', { exact: true })).toBeVisible();
  await picker.selectOption('fr');
  await expect(button).toHaveText('Commandes livrées');
  await expect(
    page.getByText('Détails de la commande', { exact: true })
  ).toBeVisible();
  expect(errors).toEqual([]);
});
