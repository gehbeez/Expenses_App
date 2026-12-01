import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect as baseExpect, onboard, openSettings, test, tr } from './fixtures.ts';

// EP-029 app lock on web (Batch 6 PR B, D11, D14): the lock hides the screen on start and on
// return, wrong PINs wait, a forgotten PIN leads to Reset data. Moves use in-app links.

// Each PIN is hashed with 600,000 PBKDF2 iterations, which took more than the default 5 s on
// the CI machine: these checks wait longer, and the tests get more time.
const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 120_000 });

async function turnOn(page: Page, pin: string, language: 'en' | 'ar' = 'en', lockAfter = '60') {
  await openSettings(page, 'lock');
  const card = page.getByTestId('security');
  await card.getByLabel(tr(language, 'security.lockAfter')).selectOption(lockAfter);
  await card.getByLabel(tr(language, 'security.newPin')).fill(pin);
  await card.getByLabel(tr(language, 'security.confirmPin')).fill(pin);
  await card.getByRole('button', { name: tr(language, 'security.turnOn') }).click();
  await expect(card.getByTestId('security-on')).toBeVisible();
}

/** The browser tab goes to the background and back, as when switching apps. */
async function away(page: Page, seconds: number) {
  await page.evaluate((ms) => {
    const set = (state: string) => {
      Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    set('hidden');
    const realNow = Date.now.bind(Date);
    Date.now = () => realNow() + ms;
    set('visible');
  }, seconds * 1000);
}

for (const language of ['en', 'ar'] as const) {
  test(`EP-029 (${language}): set a PIN, lock on return, unlock, axe`, async ({ page }) => {
    // EP-102: animation frames never run here, so focus on an error must not wait for one.
    // When it did, a late frame on a busy CI machine moved focus to New PIN while the test
    // typed in Enter the PIN again, and the PINs never matched.
    await page.addInitScript(() => {
      window.requestAnimationFrame = () => 0;
    });
    await onboard(page, { language, opening: '500' });
    await openSettings(page, 'lock');
    const card = page.getByTestId('security');
    await expect(card.getByText(tr(language, 'security.web'))).toBeVisible();
    await expect(card.getByText(tr(language, 'security.forgotWarning'))).toBeVisible();
    // D11: 4 to 8 digits, entered twice.
    await card.getByLabel(tr(language, 'security.newPin')).fill('123');
    await card.getByLabel(tr(language, 'security.confirmPin')).fill('123');
    await card.getByRole('button', { name: tr(language, 'security.turnOn') }).click();
    await expect(card.getByRole('alert')).toHaveText(tr(language, 'security.error.pinFormat'));
    await expect(card.getByLabel(tr(language, 'security.newPin'))).toBeFocused();
    await card.getByLabel(tr(language, 'security.newPin')).fill('2468');
    await card.getByLabel(tr(language, 'security.confirmPin')).fill('2469');
    await card.getByRole('button', { name: tr(language, 'security.turnOn') }).click();
    await expect(card.getByRole('alert')).toHaveText(tr(language, 'security.error.pinMismatch'));
    await expect(card.getByLabel(tr(language, 'security.newPin'))).toBeFocused();
    await card.getByLabel(tr(language, 'security.confirmPin')).fill('2468');
    await card.getByRole('button', { name: tr(language, 'security.turnOn') }).click();
    await expect(card.getByTestId('security-on')).toBeVisible();
    // The PIN is never stored as typed.
    const stored = await page.evaluate(() => localStorage.getItem('ep.appLock'));
    expect(stored).not.toContain('2468');

    // Away less than a minute: still open. A minute or more: locked, nothing of the app shows.
    await away(page, 30);
    await expect(page.getByTestId('lock-screen')).toHaveCount(0);
    await away(page, 61);
    await expect(page.getByTestId('lock-screen')).toBeVisible();
    await expect(page.locator('[data-screen-id="S16"]')).toBeHidden();
    await expect(page.getByRole('navigation')).toBeHidden();
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
    await page.getByLabel(tr(language, 'lock.pin')).fill('2468');
    await page.getByRole('button', { name: tr(language, 'lock.unlock') }).click();
    // Back where it was, S16.
    await expect(page.locator('[data-screen-id="S16"]')).toBeVisible();
    await expect(page.getByTestId('lock-screen')).toHaveCount(0);
  });
}

test('EP-029: locks on start, before any data shows', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit here drops storage on a full page load');
  await onboard(page, { opening: '777' });
  await turnOn(page, '13579');
  await page.reload();
  await expect(page.getByTestId('lock-screen')).toBeVisible();
  await expect(page.locator('[data-screen-id]')).toHaveCount(0);
  await expect(page.getByText('777')).toHaveCount(0);
  await page.getByLabel('PIN').fill('13579');
  await page.getByRole('button', { name: 'Unlock' }).click();
  // The reload was on S16, so it opens there.
  await expect(page.locator('[data-screen-id="S16"]')).toBeVisible();
});

test('EP-029: "Immediately" locks as soon as the tab is hidden', async ({ page }) => {
  await onboard(page);
  await turnOn(page, '1234', 'en', '0');
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.getByTestId('lock-screen')).toBeVisible();
});

test('EP-029: five wrong PINs start a wait; nothing is erased', async ({ page }) => {
  await onboard(page, { opening: '500' });
  await turnOn(page, '2468', 'en', '0');
  await away(page, 1);
  const pin = page.getByLabel('PIN');
  const unlock = page.getByRole('button', { name: 'Unlock' });
  for (const left of [4, 3, 2, 1]) {
    await pin.fill('1111');
    await unlock.click();
    await expect(page.locator('#lock-error')).toHaveText(
      tr('en', 'lock.wrong').replace('{count}', String(left)),
    );
  }
  await pin.fill('1111');
  await unlock.click();
  await expect(page.locator('#lock-error')).toContainText('Too many wrong tries');
  await pin.fill('2468');
  await expect(unlock).toBeDisabled();
  const stored = await page.evaluate(
    () => JSON.parse(localStorage.getItem('ep.appLock')!) as { failures: number },
  );
  expect(stored).toMatchObject({ failures: 5 });
  expect(await page.evaluate(() => localStorage.getItem('ep.activeProfileId'))).not.toBeNull();
});

test('EP-029: change the PIN and turn the lock off, both need the current PIN', async ({
  page,
}) => {
  await onboard(page);
  await turnOn(page, '2468');
  const card = page.getByTestId('security');
  await card.getByRole('button', { name: 'Change PIN' }).click();
  await card.getByLabel('Current PIN').fill('0000');
  await card.getByLabel('New PIN (4 to 8 digits)').fill('9999');
  await card.getByLabel('Enter the PIN again').fill('9999');
  await card.getByRole('button', { name: 'Save new PIN' }).click();
  await expect(card.getByRole('alert')).toHaveText('The current PIN is wrong.');
  await card.getByLabel('Current PIN').fill('2468');
  await card.getByRole('button', { name: 'Save new PIN' }).click();
  await expect(card.getByTestId('security-done')).toHaveText('PIN changed.');
  await card.getByRole('button', { name: 'Turn off app lock' }).click();
  await card.getByLabel('Current PIN').fill('9999');
  await card.getByRole('button', { name: 'Turn off app lock' }).click();
  await expect(card.getByTestId('security-done')).toHaveText('App lock is off.');
  expect(await page.evaluate(() => localStorage.getItem('ep.appLock'))).toBeNull();
});

test('EP-029 (D14): a forgotten PIN leads to Reset data, then S01', async ({ page }) => {
  await onboard(page, { opening: '500' });
  await turnOn(page, '2468', 'en', '0');
  await away(page, 1);
  await page.getByRole('button', { name: 'Forgot your PIN?' }).click();
  await expect(page.getByTestId('lock-forgot')).toBeVisible();
  const erase = page.getByRole('button', { name: 'Erase', exact: true });
  await expect(erase).toBeDisabled();
  await page.getByRole('button', { name: 'Back to unlock' }).click();
  await expect(page.getByTestId('lock-screen')).toBeVisible();
  await page.getByRole('button', { name: 'Forgot your PIN?' }).click();
  await page.getByLabel("I understand this can't be undone").check();
  await erase.click();
  await expect(page.locator('[data-screen-id="S01"]')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('ep.appLock'))).toBeNull();
});
