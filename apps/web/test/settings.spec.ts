import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import {
  expect,
  onboard,
  openSettings,
  tab,
  test,
  tr,
  pickCategory,
  pickWallet,
  moreDetails,
  chooseBudgetCategories,
} from './fixtures.ts';

// Batch 4: EP-024 S16 settings, EP-030 rates, transfers by rate (AT-07) and the S06 estimate.
// Moves use in-app links (WebKit here drops storage on a full page load).

const NBSP = ' ';

async function addWallet(page: Page, name: string, currency: string, opening: string) {
  await tab(page, 'wallets');
  await page.locator('a[href="/wallets/new/"]').click();
  await page.locator('#wallet-name').fill(name);
  await page.locator('#wallet-currency').selectOption(currency);
  await page.locator('#wallet-opening').fill(opening);
  await page.locator('button[type="submit"]').click();
  await expect(page.getByTestId('balance')).toBeVisible();
}

async function addRate(page: Page, currency: string, rate: string) {
  await openSettings(page);
  await page.getByRole('link', { name: 'Exchange rates' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Exchange rates' })).toBeVisible();
  await page.getByLabel('Currency', { exact: true }).selectOption(currency);
  await page.getByLabel(`Value of 1 ${currency} in SAR`).fill(rate);
  await page.getByRole('button', { name: 'Save rate' }).click();
  await expect(page.locator(`.rate-row[data-currency="${currency}"]`)).toBeVisible();
}

const balanceOf = async (page: Page, wallet: string) => {
  await tab(page, 'wallets');
  await page.locator(`.wallet-row[data-wallet="${wallet}"]`).getByRole('link').click();
  return page.getByTestId('balance');
};

for (const language of ['en', 'ar'] as const) {
  test(`S16 (${language}): every group shows, AT-09 switches language and keeps amounts, axe`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '1234.5' });
    await openSettings(page);
    for (const key of [
      'settings.group.general',
      'settings.group.financial',
      'settings.group.data',
    ] as const) {
      await expect(page.getByRole('heading', { name: tr(language, key) })).toBeVisible();
    }
    await expect(page.getByLabel(tr(language, 'settings.currency'))).toHaveValue('SAR');
    await expect(page.getByTestId('settings-lock')).toContainText(
      tr(language, 'settings.value.off'),
    );
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
    // AT-09: switch to the other language and back; layout mirrors, records unchanged.
    const other = language === 'en' ? 'ar' : 'en';
    await page.getByRole('radio', { name: tr(other, `language.${other}`) }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', other === 'ar' ? 'rtl' : 'ltr');
    await page.getByRole('radio', { name: tr(language, `language.${language}`) }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', language === 'ar' ? 'rtl' : 'ltr');
    await tab(page, 'wallets');
    await expect(page.getByTestId('totals')).toContainText('1,234.50');
  });
}

for (const language of ['en', 'ar'] as const) {
  test(`S16 (${language}): every setting is reachable from the grouped list (Batch 2), axe`, async ({
    page,
  }) => {
    await onboard(page, { language });
    // Each longer flow has its own page, titled by its row, with its content.
    const pages = [
      ['lock', 'security.title', 'security'],
      ['csv', 'export.title', 'data'],
      ['backup', 'settings.backupRestore', 'restore-card'],
      ['storage', 'settings.storage', 'storage-status'],
      ['privacy', 'settings.privacy', null],
      ['reset', 'settings.reset', 'reset'],
    ] as const;
    for (const [sub, title, content] of pages) {
      await openSettings(page, sub);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(tr(language, title));
      if (content !== null) await expect(page.getByTestId(content)).toBeVisible();
      else await expect(page.getByRole('link', { name: tr(language, 'screen.S17') })).toBeVisible();
      if (sub === 'backup') await expect(page.getByTestId('backup')).toBeVisible();
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations, sub).toEqual([]);
      // Back to the list from the link at the top.
      await page.locator('.back-link').click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(tr(language, 'screen.S16'));
    }
    // The one-tap choices stay on the list.
    for (const label of [
      'settings.weekStart',
      'settings.approaching',
      'settings.currency',
    ] as const) {
      await expect(page.getByLabel(tr(language, label))).toBeVisible();
    }
    await expect(
      page.getByRole('checkbox', { name: tr(language, 'settings.includeExcluded') }),
    ).toBeVisible();
    await expect(page.getByRole('radiogroup', { name: tr(language, 'theme.title') })).toBeVisible();
    await page.getByTestId('rates-link').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      tr(language, 'settings.rates'),
    );
  });
}

test('AT-09: switching language twice leaves every record, amount and balance unchanged', async ({
  page,
}) => {
  await onboard(page, { opening: '500' });
  await addWallet(page, 'Bank', 'USD', '100');
  await tab(page, 'add');
  await page.getByLabel('Amount').fill('45.25');
  await pickWallet(page, 'Cash (SAR)');
  await pickCategory(page, 'Groceries');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();

  // Every figure on S06 and S03, as numbers only, so the two languages can be compared
  // (Arabic screens use Western digits, ADR-011).
  const figures = async (language: 'en' | 'ar') => {
    await tab(page, 'wallets');
    await expect(page.locator('.wallet-row')).toHaveCount(2);
    const wallets = await page.locator('.wallet-row').allInnerTexts();
    const totals = await page.getByTestId('totals').innerText();
    await tab(page, 'more');
    await page.getByRole('link', { name: tr(language, 'screen.S03'), exact: true }).click();
    // S03 may first show its cached rows from the other language; wait for the refetch.
    await expect(page.getByTestId('history-row')).toHaveCount(1);
    await expect(page.getByTestId('history-row')).toContainText(
      language === 'en' ? 'Groceries' : 'البقالة',
    );
    const rows = await page.getByTestId('history-row').allInnerTexts();
    const numbers = (texts: string[]) => texts.map((text) => text.match(/\d[\d.,]*/g)?.join(' '));
    return {
      wallets: numbers(wallets),
      totals: numbers([totals]),
      rows: numbers(rows),
      text: [...wallets, totals, ...rows],
    };
  };
  const before = await figures('en');
  expect(before.wallets.join(' ')).toContain('454.75');
  expect(before.wallets.join(' ')).toContain('100.00');

  await openSettings(page);
  await page.getByRole('radio', { name: tr('ar', 'language.ar') }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  const arabic = await figures('ar');
  expect({ ...arabic, text: [] }).toEqual({ ...before, text: [] });

  await openSettings(page);
  await page.getByRole('radio', { name: tr('en', 'language.en') }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  const after = await figures('en');
  expect(after).toEqual(before);
});

test('the temporary language switch is gone from More', async ({ page }) => {
  await onboard(page);
  await tab(page, 'more');
  await expect(page.getByRole('radio', { name: 'العربية' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible();
});

test('a manual theme overrides the device and survives a reload', async ({ page, browserName }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await onboard(page);
  await openSettings(page);
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const light = await background();
  await page.getByRole('radio', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await background()).not.toBe(light);
  await page.getByRole('radio', { name: 'Device setting' }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/);
  expect(await background()).toBe(light);
  await page.getByRole('radio', { name: 'Dark' }).click();
  // WebKit here drops storage on a full page load (EP-010), so the reload is checked elsewhere.
  test.skip(browserName === 'webkit', 'WebKit storage does not survive a reload here');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('report settings change S02 and S08; balances never change (EP-024)', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  // One counted expense of 40 and one excluded of 60, under a 100 SAR groceries budget.
  for (const [value, exclude] of [
    ['40', false],
    ['60', true],
  ] as const) {
    await tab(page, 'add');
    await page.getByLabel('Amount').fill(value);
    await pickCategory(page, 'Groceries');
    if (exclude) {
      await moreDetails(page);
      await page.getByRole('checkbox', { name: 'Exclude from balance' }).check();
      await expect(page.getByTestId('exclude-hint').getByRole('link')).toHaveAttribute(
        'href',
        '/more/settings/',
      );
    }
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  }
  await tab(page, 'budget');
  await page.getByRole('link', { name: 'Create budget' }).first().click();
  await page.getByLabel('Name').fill('Food');
  await page.getByLabel('Monthly limit').fill('100');
  await chooseBudgetCategories(page, ['Groceries']);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S08"]')).toBeVisible();
  await expect(page.locator('[data-screen-id="S08"]')).toContainText('Limit reached');

  await openSettings(page);
  await page.getByRole('checkbox', { name: 'Include entries excluded from balance' }).uncheck();
  await page.getByLabel('Budget warning from').selectOption('50');
  await tab(page, 'budget');
  // 40 of 100 now: below the 50% warning.
  await expect(page.locator('[data-screen-id="S08"]')).toContainText('On track');
  await openSettings(page);
  await page.getByLabel('Budget warning from').selectOption('60');
  await page.getByRole('checkbox', { name: 'Include entries excluded from balance' }).check();
  await tab(page, 'budget');
  await expect(page.locator('[data-screen-id="S08"]')).toContainText('Limit reached');
  await openSettings(page);
  await page.getByRole('checkbox', { name: 'Include entries excluded from balance' }).uncheck();
  await tab(page, 'home');
  await expect(page.locator('[data-screen-id="S02"]')).toContainText(`40.00`);
  await expect(await balanceOf(page, 'Cash')).toHaveText(`SAR${NBSP}960.00`);
  await openSettings(page);
  await page.getByLabel('Week starts on').selectOption({ label: 'Monday' });
  await expect(page.getByLabel('Week starts on')).toHaveValue('1');
});

test('base currency is a display preference; rates give the S06 estimate (EP-030)', async ({
  page,
}) => {
  await onboard(page, { opening: '500' });
  await addWallet(page, 'Dollars', 'USD', '100');
  await tab(page, 'wallets');
  await expect(page.getByTestId('estimate-missing')).toContainText('USD');
  await addRate(page, 'USD', '3.75');
  await expect(page.locator('.rate-row[data-currency="USD"]')).toContainText('1 USD = 3.75 SAR');
  await tab(page, 'wallets');
  await expect(page.getByTestId('estimate')).toContainText('875.00');
  await expect(page.getByTestId('estimate')).toContainText('your rate of 3.75');
  // A rate is changed in place and deleted with a confirmation.
  await openSettings(page);
  await expect(page.getByTestId('rates-link')).toContainText('Rates set: 1');
  await page.getByRole('link', { name: 'Exchange rates' }).click();
  await page
    .locator('.rate-row[data-currency="USD"]')
    .getByRole('button', { name: 'Change' })
    .click();
  await page.getByLabel('Value of 1 USD in SAR').fill('3.8');
  await page.getByRole('button', { name: 'Save rate' }).click();
  await expect(page.locator('.rate-row[data-currency="USD"]')).toContainText('3.8 SAR');
  await page.getByLabel('Value of 1 … in SAR').fill('0');
  await page.getByRole('button', { name: 'Save rate' }).click();
  await expect(page.getByText('Choose a currency other than SAR.')).toBeVisible();
  await page
    .locator('.rate-row[data-currency="USD"]')
    .getByRole('button', { name: 'Delete' })
    .click();
  await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('.rate-row')).toHaveCount(0);
  // Base currency: the totals keep their amounts.
  await openSettings(page);
  await page.getByLabel('Base currency').selectOption('USD');
  await tab(page, 'wallets');
  await expect(page.getByTestId('totals')).toContainText('500.00');
  await expect(page.getByTestId('totals')).toContainText('100.00');
  await expect(page.getByTestId('estimate-missing')).toContainText('SAR');
});

test('AT-07: 100 USD into a SAR wallet at an explicit 3.75 gives 375 SAR, saved and immutable', async ({
  page,
}) => {
  await onboard(page, { opening: '0' });
  await addWallet(page, 'Dollars', 'USD', '100');
  await addRate(page, 'USD', '3.7');
  await tab(page, 'wallets');
  await page.locator('.wallet-row[data-wallet="Dollars"]').getByRole('link').click();
  await page.getByRole('link', { name: 'Transfer' }).click();
  await page.getByLabel('Amount').fill('100');
  await pickWallet(page, 'Cash (SAR)', 'tx-destination');
  await page.getByRole('radio', { name: 'Rate' }).click();
  // Filled in from the table, then typed over.
  await expect(page.getByLabel('Rate: SAR for 1 USD')).toHaveValue('3.7');
  await expect(page.getByTestId('rate-suggested')).toContainText('3.7');
  await page.getByLabel('Rate: SAR for 1 USD').fill('3.75');
  await expect(page.getByTestId('arriving')).toContainText('375.00');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  await expect(page.getByTestId('rate')).toHaveText('Rate: 1 USD = 3.75 SAR');
  await expect(await balanceOf(page, 'Cash')).toHaveText(`SAR${NBSP}375.00`);
  await expect(await balanceOf(page, 'Dollars')).toHaveText('$0.00');
  // Changing the table does not change the saved rate.
  await openSettings(page);
  await page.getByRole('link', { name: 'Exchange rates' }).click();
  await page
    .locator('.rate-row[data-currency="USD"]')
    .getByRole('button', { name: 'Change' })
    .click();
  await page.getByLabel('Value of 1 USD in SAR').fill('4');
  await page.getByRole('button', { name: 'Save rate' }).click();
  await expect(page.locator('.rate-row[data-currency="USD"]')).toContainText('4 SAR');
  await balanceOf(page, 'Cash');
  await page.getByTestId('history').getByRole('link').first().click();
  await expect(page.getByTestId('rate')).toHaveText('Rate: 1 USD = 3.75 SAR');
});

test('Reset data needs the checkbox, then erases everything and opens S01', async ({ page }) => {
  await onboard(page, { opening: '250' });
  await openSettings(page, 'reset');
  await page.getByRole('button', { name: 'Erase all data' }).click();
  const erase = page.getByRole('button', { name: 'Erase', exact: true });
  await expect(erase).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(erase).toHaveCount(0);
  await page.getByRole('button', { name: 'Erase all data' }).click();
  await page.getByRole('checkbox', { name: "I understand this can't be undone" }).check();
  await erase.click();
  await expect(page.locator('[data-screen-id="S01"]')).toBeVisible();
  // A new start: no wallet from before.
  await onboard(page);
  await tab(page, 'wallets');
  await expect(page.getByText(tr('en', 'wallets.empty'))).toBeVisible();
});
