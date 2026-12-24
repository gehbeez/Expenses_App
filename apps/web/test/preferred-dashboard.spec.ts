// F-15.16 (owner, 2026-12-24, D1 to D4): S16 General "Opens with" picks the screen the app shows
// when it starts on Home, per form factor (D2). It opens only at start (D1): Back and the Home
// tab return to Home, and a link to another screen still opens that screen (D4).
import AxeBuilder from '@axe-core/playwright';
import { translate } from '@expense-planner/ui';
import { expect, onboard, openSettings, test } from './fixtures.ts';

const t = (key: Parameters<typeof translate>[1]) => translate('en', key);
const home = '[data-screen-id="S02"]';
const stats = '[data-screen-id="S10"]';

test.beforeEach(({ browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit here drops storage on a full page load');
});

test('Opens with Statistics: a start on Home opens it; Back and the Home tab return to Home', async ({
  page,
}) => {
  await onboard(page, { opening: '100' });
  await openSettings(page);
  const select = page.getByLabel(t('settings.opensWith'));
  await expect(select).toHaveValue('');
  await expect(page.getByTestId('settings-opens-with')).toContainText(
    t('settings.opensWith.desktop'),
  );
  await select.selectOption('S10');
  await expect(select).toHaveValue('S10');
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);

  await page.goto('/');
  await expect(page.locator(stats)).toBeVisible();
  await page.goBack();
  await expect(page.locator(home)).toBeVisible();
  // Coming back to Home in the same run stays on Home.
  await page.locator('[data-tab="more"]').click();
  await page.locator('[data-tab="home"]').click();
  await expect(page.locator(home)).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.locator(home)).toBeVisible();

  // Back to Home as the choice: a start stays on Home.
  await openSettings(page);
  await page.getByLabel(t('settings.opensWith')).selectOption('');
  await expect(page.getByLabel(t('settings.opensWith'))).toHaveValue('');
  await page.goto('/');
  await expect(page.locator(home)).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.locator(home)).toBeVisible();
});

test('a link to another screen still opens it (D4)', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await openSettings(page);
  await page.getByLabel(t('settings.opensWith')).selectOption('S08');
  await expect(page.getByLabel(t('settings.opensWith'))).toHaveValue('S08');
  await page.goto('/add/');
  await expect(page.locator('[data-screen-id="S04"]')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.locator('[data-screen-id="S04"]')).toBeVisible();
  await page.goto('/');
  await expect(page.locator('[data-screen-id="S08"]')).toBeVisible();
});

test('phones and wide screens keep their own choice (D2)', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await openSettings(page);
  await page.getByLabel(t('settings.opensWith')).selectOption('S10');
  await expect(page.getByLabel(t('settings.opensWith'))).toHaveValue('S10');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator(home)).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.locator(home)).toBeVisible();
  await openSettings(page);
  await expect(page.getByLabel(t('settings.opensWith'))).toHaveValue('');
  await expect(page.getByTestId('settings-opens-with')).toContainText(
    t('settings.opensWith.phone'),
  );
});
