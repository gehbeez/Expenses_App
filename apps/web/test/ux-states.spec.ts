import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, onboard, test, tr } from './fixtures.ts';

// EP-071 (UX states, R1 part): Retry on screen errors, ConfirmDialog instead of
// window.confirm, focus on the first invalid field, translated error and not-found pages.

async function tab(page: Page, id: 'home' | 'add' | 'wallets' | 'more') {
  await page.locator(`[data-tab="${id}"]`).click();
}

/** Makes every IndexedDB read fail while `window.__failReads` is true. */
async function breakReads(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __failReads: boolean };
    w.__failReads = true;
    for (const proto of [IDBObjectStore.prototype, IDBIndex.prototype]) {
      for (const name of ['get', 'getAll', 'getAllKeys', 'count', 'openCursor', 'openKeyCursor']) {
        const original = (proto as unknown as Record<string, (...a: unknown[]) => unknown>)[name];
        if (!original) continue;
        (proto as unknown as Record<string, unknown>)[name] = function (
          this: unknown,
          ...args: unknown[]
        ) {
          if (w.__failReads) throw new DOMException('Forced read failure', 'UnknownError');
          return original.apply(this, args);
        };
      }
    }
  });
}

for (const language of ['en', 'ar'] as const) {
  const t = (key: Parameters<typeof tr>[1]) => tr(language, key);

  test(`a screen whose data fails to load offers Retry, which recovers (${language})`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '1000' });
    await tab(page, 'more');
    await breakReads(page);
    await page.getByRole('link', { name: t('screen.S10') }).click();
    const error = page.getByTestId('screen-error');
    await expect(error.getByRole('alert')).toHaveText(t('error.generic'));
    await page.evaluate(() => {
      (window as unknown as { __failReads: boolean }).__failReads = false;
    });
    await error.getByRole('button', { name: t('common.retry') }).click();
    await expect(page.getByTestId('stats-period')).toBeVisible();
    await expect(page.getByTestId('screen-error')).toHaveCount(0);
  });

  test(`ConfirmDialog: keyboard, focus return and confirm (${language})`, async ({ page }) => {
    await onboard(page, { language, opening: '1000' });
    await tab(page, 'more');
    await page.getByRole('link', { name: t('screen.S11') }).click();
    const s11 = page.locator('[data-screen-id="S11"]');
    await s11
      .getByRole('button', { name: t('cat.addMain') })
      .first()
      .click();
    await page.getByLabel(t('cat.name'), { exact: true }).fill('Zz test');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    const row = page.locator('.category-row[data-category="Zz test"]');
    await expect(row).toBeVisible();

    const openDialog = async () => {
      await row.locator('summary').click();
      await row.getByRole('button', { name: t('cat.delete') }).click();
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toHaveAccessibleName(
        tr(language, 'cat.deleteConfirm').replace('{name}', 'Zz test'),
      );
      return dialog;
    };

    // Escape cancels; focus starts on Cancel and returns to the menu button.
    let dialog = await openDialog();
    await expect(dialog.getByRole('button', { name: t('common.cancel') })).toBeFocused();
    expect((await new AxeBuilder({ page }).include('dialog').analyze()).violations).toEqual([]);
    // Tab never reaches the page behind: the browser makes it inert, and focus may only
    // leave for the browser's own controls (native <dialog> behaviour).
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: t('cat.delete') })).toBeFocused();
    for (let i = 0; i < 3; i += 1) {
      await page.keyboard.press('Tab');
      const outside = await page.evaluate(() => {
        const active = document.activeElement;
        return active !== null && active !== document.body && !active.closest('dialog');
      });
      expect(outside).toBe(false);
    }
    await dialog.getByRole('button', { name: t('common.cancel') }).focus();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(row.locator('summary')).toBeFocused();
    await expect(row).toBeVisible();

    // Cancel also keeps the category.
    dialog = await openDialog();
    await dialog.getByRole('button', { name: t('common.cancel') }).click();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(row).toBeVisible();

    // Confirm deletes it.
    dialog = await openDialog();
    await dialog.getByRole('button', { name: t('cat.delete') }).click();
    await expect(row).toHaveCount(0);
  });

  test(`a failed save moves focus to the first invalid field (${language})`, async ({ page }) => {
    await onboard(page, { language, opening: '1000' });
    await tab(page, 'add');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.locator('#tx-amount')).toBeFocused();
    await expect(page.locator('#tx-amount')).toHaveAttribute('aria-invalid', 'true');
  });

  test(`an unknown address shows the translated not-found page (${language})`, async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName === 'webkit',
      'Playwright WebKit here drops storage between page loads; Safari is checked manually (ADR-010).',
    );
    await onboard(page, { language });
    await page.goto('/no-such-page/');
    const notFound = page.getByTestId('not-found');
    await expect(notFound.getByRole('heading', { level: 1 })).toHaveText(t('notFound.title'));
    await expect(notFound).toContainText(t('notFound.body'));
    await expect(page.locator('html')).toHaveAttribute('dir', language === 'ar' ? 'rtl' : 'ltr');
    await notFound.getByRole('link', { name: t('error.page.home') }).click();
    await expect(page.locator('[data-screen-id="S02"]')).toBeVisible();
  });
}
