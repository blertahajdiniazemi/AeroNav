import { expect, test, type Page } from '@playwright/test';
import { loginDemoAdmin as login } from './helpers';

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

test('administrators can replace their password and sign in with the new one', async ({ page }) => {
  await login(page);
  await page.getByRole('button', { name: 'Change password' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Current password').fill('wrong-password');
  await dialog.getByLabel('New password', { exact: true }).fill('demo-password-2026');
  await dialog.getByLabel('Repeat new password').fill('demo-password-2026');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText('The current password is incorrect.')).toBeVisible();
  await dialog.getByLabel('Current password').fill('aeronav-demo');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Password changed.')).toBeVisible();
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();
  // The demo credentials button still fills the original password, which no longer works in this session.
  await page.getByRole('button', { name: 'Use demo credentials' }).click();
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText('Invalid e-mail or password.')).toBeVisible();
  await page.getByLabel('Password', { exact: true }).fill('demo-password-2026');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText('Airports in registry')).toBeVisible();
});

test('map editor places converter candidates as unconnected nodes and explains that generation needs the backend', async ({ page }) => {
  await login(page);
  await nav(page, 'Map editor');
  await page.getByLabel('Airport', { exact: true }).selectOption({ index: 1 });
  await expect(page.locator('.maplibregl-canvas').first()).toBeVisible();
  await page.waitForTimeout(1500);
  const summary = page.locator('dl').filter({ hasText: 'Nodes' }).last();
  const nodesBefore = Number((await summary.locator('dd').first().textContent()) ?? '0');
  await page.getByLabel('Candidates file').setInputFiles('e2e/fixtures/demo.candidates.geojson');
  await expect(page.getByText('5 candidates')).toBeVisible();
  await expect(page.getByText('2 gates · 1 facilities · 1 entrances · 1 connectors')).toBeVisible();
  const generate = page.getByRole('button', { name: 'Generate routing graph' });
  await expect(generate).toBeDisabled();
  await expect(page.getByText('Available when the dashboard is connected to the AeroNav backend.')).toBeVisible();
  await page.getByRole('button', { name: 'Place as nodes' }).click();
  await expect(page.getByText('Placed 1 gates, 1 facilities, 1 entrances and 1 connectors.', { exact: false })).toBeVisible();
  await expect(page.getByText('1 candidates skipped', { exact: false })).toBeVisible();
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  // gate Z9 + pharmacy + entrance + two stairs nodes (one per level)
  await expect(summary.locator('dd').first()).toHaveText(String(nodesBefore + 5));
  await expect(page.getByText('Node properties')).toBeVisible();
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('Draft saved.')).toBeVisible();
});
