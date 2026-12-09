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
  await expect(page.getByText('2 gates · 1 facility · 1 entrance · 1 connector')).toBeVisible();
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

test('IMDF archives need the backend; the converted GeoJSON brings named floors and security zones', async ({ page }) => {
  await login(page);
  await nav(page, 'Data imports');
  const file = page.getByLabel('Choose a GeoJSON file or an IMDF archive (.zip)');
  // the fictional sample archive (backend/app/gis/imdf_sample.py): conversion runs on the server only
  await file.setInputFiles('e2e/fixtures/aeronav-imdf-sample-fictional.zip');
  await expect(page.getByTestId('imdf-upload')).toBeVisible();
  await expect(page.getByText('IMDF archives are converted on the AeroNav backend.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Preview conversion' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Run import' })).toBeDisabled();
  // the same archive converted by backend/scripts/imdf_import.py imports in the browser
  await file.setInputFiles('e2e/fixtures/aeronav-imdf-sample-fictional.geojson');
  await expect(page.getByRole('button', { name: 'Preview conversion' })).toHaveCount(0);
  await expect(page.getByLabel('Floor property')).toHaveValue('floorId');
  await page.getByRole('button', { name: 'Run import' }).click();
  const result = page.locator('div').filter({ has: page.getByText('Import completed.', { exact: true }) }).last();
  await expect(result.locator('dl')).toContainText('Security zones');
  await expect(result.locator('dl')).toContainText('L-1');
  await result.getByRole('link', { name: 'Open map editor' }).click();
  await expect(page.locator('.maplibregl-canvas').first()).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Level -1 – Rail station' })).toBeVisible();
});

test('map editor shows a reference image only after its source and permission are recorded', async ({ page }) => {
  await login(page);
  await nav(page, 'Map editor');
  await page.getByLabel('Airport', { exact: true }).selectOption({ index: 1 });
  await expect(page.locator('.maplibregl-canvas').first()).toBeVisible();
  await page.waitForTimeout(1500);
  await page.getByLabel('Plan or schematic (PNG, JPEG, WebP, SVG)').setInputFiles('e2e/fixtures/demo.reference-plan.png');
  await expect(page.getByText('demo.reference-plan.png')).toBeVisible();
  // Nothing is shown until the source is filled in and the permission confirmed.
  await expect(page.getByText('The image is shown once the source is filled in', { exact: false })).toBeVisible();
  await expect(page.getByLabel('Width (m)')).toHaveCount(0);
  await page.getByLabel('Source and permission').fill('Fictional demo plan (test fixture)');
  await page.getByLabel('I may trace from this image', { exact: false }).check();
  await expect(page.getByLabel('Width (m)')).toHaveValue('200');
  await page.getByLabel('Width (m)').fill('120');
  await page.getByRole('button', { name: 'Move north 1 m' }).click();
  await expect(page.getByText('Shown on floor', { exact: false })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open sources' })).toBeVisible();
  // The image is a drawing aid only: it leaves the draft untouched.
  await expect(page.getByText('Unsaved changes')).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByLabel('Width (m)')).toHaveCount(0);
});

test('research dashboard lists the maps found online for real airports, read-only', async ({ page }) => {
  await login(page);
  await nav(page, 'Mapping research');
  await expect(page.getByRole('columnheader', { name: 'Published maps' })).toBeVisible();
  const fco = page.getByRole('row').filter({ hasText: 'FCO' }).first();
  await expect(fco.getByText('checked 2026-12-07')).toBeVisible();
  await expect(fco.getByRole('link').first()).toHaveAttribute('href', /^https:\/\/www\.adr\.it\//);
  await fco.getByRole('button', { name: 'Edit research' }).click();
  await expect(page.getByRole('heading', { name: 'Maps found online' })).toBeVisible();
  await expect(page.getByText('Reuse not permitted')).toBeVisible();
  await expect(page.getByText('Open data', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Partnership and press contact page' })).toBeVisible();
});
