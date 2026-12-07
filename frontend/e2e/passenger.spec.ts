import { expect, test, type Page } from '@playwright/test';

/** Opens the fictional demo airport from the landing page and plans a manual route entrance → Gate A12. */
async function planDemoRoute(page: Page) {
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

test('landing page renders without fabricated claims', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/airport/i);
  // The fictional demo airport is always labelled as such.
  await expect(page.getByText(/fictional/i).first()).toBeVisible();
  // No fake live GPS wording.
  await expect(page.getByText(/live GPS/i)).toHaveCount(0);
});

test('demo route is computed through security with step-by-step directions', async ({ page }) => {
  await planDemoRoute(page);
  await page.getByRole('button', { name: /Show directions/i }).click();
  await page.getByRole('button', { name: /Start navigation/i }).click();
  await expect(page.getByText(/Step 1 of/)).toBeVisible();
  await expect(page.getByText(/Position set manually/i)).toBeVisible();
});

test('switching language keeps the active route', async ({ page }) => {
  await planDemoRoute(page);
  await page.getByRole('button', { name: /Show directions/i }).click();
  await page.getByRole('button', { name: /Start navigation/i }).click();
  await expect(page.getByText(/Step 1 of/)).toBeVisible();
  await page.getByRole('radio', { name: 'sq' }).first().click();
  await expect(page.getByText(/Hapi 1 nga/)).toBeVisible();
  await page.getByRole('radio', { name: 'de' }).first().click();
  await expect(page.getByText(/Schritt 1 von/)).toBeVisible();
});

test('real airports show basic information only', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open the app' }).first().click();
  const search = page.getByPlaceholder(/Search airport, city, country/i).first();
  await expect(search).toBeVisible();
  await search.fill('Tirana');
  await page.getByText(/Tirana International/).first().click();
  await expect(page.getByText('Basic information').first()).toBeVisible();
  await expect(page.getByText(/Only basic airport information is available/)).toBeVisible();
});
