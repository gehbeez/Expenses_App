import { expect, onboard, pickCategory, tab, test } from './fixtures.ts';

// EP-099 (Batch 2): motion and feedback. Every effect is off when the device asks for reduced
// motion, and none delays a save or a navigation. The "Saved" message follows form saves only
// (B2-4).

async function addExpense(page: Parameters<typeof onboard>[0]) {
  await tab(page, 'add');
  await page.getByLabel('Amount').fill('12');
  await pickCategory(page, 'Groceries');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
}

for (const language of ['en', 'ar'] as const) {
  test(`a form save says Saved on the next screen, announced and without focus (${language})`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '100' });
    if (language === 'ar') {
      await tab(page, 'add');
      await page.getByLabel('المبلغ').fill('12');
      await pickCategory(page, 'البقالة');
      await page.getByRole('button', { name: 'حفظ', exact: true }).click();
      await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
    } else {
      await addExpense(page);
    }
    const toast = page.getByTestId('toast');
    await expect(toast).toHaveAttribute('role', 'status');
    await expect(toast).toHaveText(language === 'en' ? 'Saved' : 'تم الحفظ');
    // It takes no focus and no clicks, and leaves by itself.
    expect(
      await page.evaluate(() => document.activeElement?.closest('[data-testid="toast"]')),
    ).toBe(null);
    await expect(toast).toHaveCSS('pointer-events', 'none');
    await expect(toast).toHaveText('', { timeout: 6000 });
  });
}

test('a setting change and a delete show no Saved message (B2-4)', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await addExpense(page);
  await expect(page.getByTestId('toast')).toHaveText('', { timeout: 6000 });
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Deleted', { exact: true }).first()).toBeVisible();
  await expect(page.getByTestId('toast')).toHaveText('');
  await tab(page, 'more');
  await page.locator('[data-more="S16"]').click();
  await page.getByRole('radio', { name: 'Dark' }).click();
  await expect(page.getByTestId('toast')).toHaveText('');
});

test('sheets, bars and pressed states animate, and stop under reduced motion', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await tab(page, 'add');
  await page.locator('main #tx-category').click();
  const sheet = page.locator('dialog.sheet[open]');
  await expect(sheet).toBeVisible();
  expect(await sheet.evaluate((el) => getComputedStyle(el).animationName)).toMatch(
    /sheet-rise|dialog-in/,
  );
  await page.keyboard.press('Escape');
  const duration = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(await duration('.nav-link')).not.toBe('0s');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('main #tx-category').click();
  await expect(sheet).toBeVisible();
  expect(await sheet.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
  await page.keyboard.press('Escape');
  expect(await duration('.nav-link')).toBe('0s');
});
