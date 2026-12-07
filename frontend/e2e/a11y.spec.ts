import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { loginDemoAdmin, planDemoRoute } from './helpers';

/**
 * Automated WCAG 2.1 A/AA checks with axe-core on the main passenger and administration screens.
 * The MapLibre canvas is excluded: it is decorative for assistive technology (the route is also
 * available as a textual step list) and axe cannot inspect WebGL content.
 */
async function expectNoSeriousViolations(page: Page, screen: string) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .exclude('.maplibregl-canvas')
    .exclude('.maplibregl-ctrl')
    .analyze();
  const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  const report = serious.map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.map((n) => `${n.target.join(' ')} :: ${n.html.slice(0, 160)}`).slice(0, 6).join('\n  ')}`).join('\n');
  expect(report, `${screen}: serious or critical accessibility violations`).toBe('');
}

test('landing page has no serious accessibility violations', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expectNoSeriousViolations(page, 'landing');
});

test('dark theme keeps the contrast on the landing page and the admin overview', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await expect(page.locator('html.dark')).toHaveCount(1);
  await expectNoSeriousViolations(page, 'landing (dark)');
  await loginDemoAdmin(page);
  await expectNoSeriousViolations(page, 'admin overview (dark)');
});

test('demo map with a planned route has no serious accessibility violations', async ({ page }) => {
  await planDemoRoute(page);
  await expectNoSeriousViolations(page, 'map + route');
});

test('passenger home and settings have no serious accessibility violations', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open the app' }).first().click();
  await expect(page.getByRole('navigation').first()).toBeVisible();
  await expectNoSeriousViolations(page, 'home');
  await page.locator('a[href="#settings"]:visible').first().click();
  await expect(page.getByRole('heading', { name: /Settings/i }).first()).toBeVisible();
  await expectNoSeriousViolations(page, 'settings');
});

test('admin login and overview have no serious accessibility violations', async ({ page }) => {
  await page.goto('/');
  await page.locator('a[href="#admin"]').first().click();
  await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();
  await expectNoSeriousViolations(page, 'admin login');
  await loginDemoAdmin(page);
  await expectNoSeriousViolations(page, 'admin overview');
});
