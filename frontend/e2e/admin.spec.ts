import { expect, test, type Page } from '@playwright/test';

async function login(page: Page) {
  await page.goto('/');
  await page.locator('a[href="#admin"]').first().click();
  await page.getByRole('button', { name: 'Use demo credentials' }).click();
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText('Airports in registry')).toBeVisible();
}

const nav = (page: Page, label: string) => page.locator('nav a:visible', { hasText: label }).first().click();

test('admin login and overview (demo mode)', async ({ page }) => {
  await login(page);
  await expect(page.getByText(/Demo mode/)).toBeVisible();
  await expect(page.getByText('Published indoor maps')).toBeVisible();
});

test('unresolved licences are flagged and publication requires a passing validation', async ({ page }) => {
  await login(page);
  await nav(page, 'Sources & licences');
  // The pending OpenStreetMap source is flagged as blocking publication.
  await expect(page.getByText('Unresolved licence — blocks publication').first()).toBeVisible();
  await nav(page, 'Map versions');
  // The demo draft only references the approved CC0 demo source and passes validation, so it is publishable.
  await expect(page.getByRole('button', { name: 'Publish', exact: true })).toBeEnabled({ timeout: 15_000 });
  await expect(page.getByText(/Publication blocked/)).toHaveCount(0);
});

test('validation report shows readiness score for the demo airport', async ({ page }) => {
  await login(page);
  await nav(page, 'Validation');
  await page.getByRole('button', { name: 'Run validation' }).click();
  await expect(page.getByText('Mapping readiness score')).toBeVisible();
  await expect(page.getByText(/\/ 100/)).toBeVisible();
});

test('map editor loads the draft and adds routing nodes', async ({ page }) => {
  await login(page);
  await nav(page, 'Map editor');
  await page.getByLabel('Airport', { exact: true }).selectOption({ index: 1 });
  const canvas = page.locator('.maplibregl-canvas').first();
  await expect(canvas).toBeVisible();
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: 'Add routing node' }).click();
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.55);
  await page.mouse.click(box.x + box.width * 0.45 + 70, box.y + box.height * 0.55 + 25);
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  await expect(page.getByText('Node properties')).toBeVisible();
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('Draft saved.')).toBeVisible();
});
