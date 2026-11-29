import AxeBuilder from '@axe-core/playwright';
import { translate } from '@expense-planner/ui';
import { expect, onboard, openSettings, pickCategory, tab, test } from './fixtures.ts';

// EP-096: Hijri dates beside Gregorian ones, display only (D3 to D5). 29 Nov 2026 is
// 19 Jumada II 1448 (Umm al-Qura).

const HIJRI = { en: '19 Jumada II 1448 AH', ar: '19 جمادى الآخرة 1448 هـ' } as const;

for (const language of ['en', 'ar'] as const) {
  test(`EP-096 (${language}): S16 turns Hijri dates on; S04, S05 and S03 show them`, async ({
    page,
  }) => {
    const tr = (key: Parameters<typeof translate>[1]) => translate(language, key);
    await onboard(page, { language, opening: '200' });

    // Off by default: no Hijri date anywhere.
    await tab(page, 'add');
    await page.getByLabel(tr('tx.amount')).fill('20');
    await pickCategory(page, null);
    await page.getByLabel(tr('tx.dateTime')).fill('2026-11-29T10:00');
    await expect(page.getByTestId('tx-date-hijri')).toHaveCount(0);
    await page.getByRole('button', { name: tr('common.save'), exact: true }).click();
    const s05 = page.locator('[data-screen-id="S05"]');
    await expect(s05).toBeVisible();
    await expect(s05).not.toContainText(HIJRI[language]);

    await openSettings(page);
    const general = page.getByTestId('settings-general');
    const toggle = general.getByRole('checkbox', { name: tr('settings.hijri') });
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await expect(toggle).toBeChecked();
    const results = await new AxeBuilder({ page })
      .include('[data-testid="settings-general"]')
      .analyze();
    expect(results.violations).toEqual([]);

    // S03: the day heading carries the Hijri date; the row opens S05, which does too.
    await tab(page, 'transactions');
    const day = page.locator('.history-day[data-date="2026-11-29"]');
    await expect(day.locator('h2')).toContainText(HIJRI[language]);
    await expect(day.locator('h2')).toContainText(language === 'en' ? 'Nov' : 'نوفمبر');
    await day.getByRole('link').first().click();
    await expect(s05).toBeVisible();
    await expect(s05.locator('.fact').filter({ hasText: tr('tx.dateTime') })).toContainText(
      HIJRI[language],
    );

    // S04: the date field stays Gregorian, with the Hijri date under it.
    await tab(page, 'add');
    await page.getByLabel(tr('tx.dateTime')).fill('2026-11-29T10:00');
    await expect(page.getByTestId('tx-date-hijri')).toHaveText(HIJRI[language]);
    await expect(page.getByLabel(tr('tx.dateTime'))).toHaveValue('2026-11-29T10:00');

    // Off again: back to Gregorian only.
    await openSettings(page);
    await page
      .getByTestId('settings-general')
      .getByRole('checkbox', { name: tr('settings.hijri') })
      .uncheck();
    await tab(page, 'transactions');
    await expect(page.locator('.history-day[data-date="2026-11-29"] h2')).not.toContainText(
      HIJRI[language],
    );
  });
}

test('EP-096: long dates never scroll the page sideways at 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await onboard(page, { language: 'ar', opening: '200' });
  await tab(page, 'add');
  await page.getByLabel(translate('ar', 'tx.amount')).fill('20');
  await pickCategory(page, null);
  await page.getByLabel(translate('ar', 'tx.dateTime')).fill('2026-11-29T10:00');
  await page.getByRole('button', { name: translate('ar', 'common.save'), exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  await openSettings(page);
  await page
    .getByTestId('settings-general')
    .getByRole('checkbox', { name: translate('ar', 'settings.hijri') })
    .check();
  for (const target of ['transactions', 'add'] as const) {
    await tab(page, target);
    if (target === 'transactions') {
      await expect(page.locator('.history-day h2').first()).toContainText(HIJRI.ar);
    } else {
      await page.getByLabel(translate('ar', 'tx.dateTime')).fill('2026-11-29T10:00');
      await expect(page.getByTestId('tx-date-hijri')).toHaveText(HIJRI.ar);
    }
    const sideways = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(sideways, target).toBeLessThanOrEqual(0);
  }
});
