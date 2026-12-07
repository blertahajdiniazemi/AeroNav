import { expect, type Page } from '@playwright/test';

/** Opens the fictional demo airport from the landing page and plans a manual route entrance → Gate A12. */
export async function planDemoRoute(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Explore the demo airport' }).click();
  await expect(page.locator('.maplibregl-canvas').first()).toBeVisible({ timeout: 20_000 });

  // Starting position is always chosen manually: there is no fake GPS.
  await page.getByRole('button', { name: /Select your current location/i }).click();
  await page.getByPlaceholder(/Search gates/i).fill('entrance');
  await page.getByRole('button', { name: /Main entrance|Entrance/i }).first().click();

  await page.getByRole('button', { name: /Select a destination/i }).click();
  await page.getByPlaceholder(/Search gates/i).fill('A12');
  await page.getByRole('button', { name: /Gate A12/i }).first().click();

  // The route summary appears once the routing engine has run.
  await expect(page.getByText(/Security control required/)).toBeVisible({ timeout: 20_000 });
}

/** Signs in to the demo-mode admin dashboard (in-memory provider, no backend). */
export async function loginDemoAdmin(page: Page) {
  if (!/#admin$/.test(page.url())) {
    await page.goto('/');
    await page.locator('a[href="#admin"]').first().click();
  }
  await page.getByRole('button', { name: 'Use demo credentials' }).click();
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText('Airports in registry')).toBeVisible({ timeout: 15_000 });
}
