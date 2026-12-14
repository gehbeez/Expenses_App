import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, onboard, paramOf, tab, test, tr } from './fixtures.ts';

// EP-009: S06 wallet list and S07 wallet detail. Done-when: balances reconcile to posted
// ledger entries. Moves use in-app links (WebKit here drops storage between page loads).

const NBSP = ' ';

async function toWallets(page: Page) {
  await tab(page, 'wallets');
  await expect(page.locator('[data-screen-id="S06"]')).toBeVisible();
}

async function addWallet(
  page: Page,
  {
    name,
    type = 'cash',
    currency = 'SAR',
    opening = '',
  }: { name: string; type?: string; currency?: string; opening?: string },
) {
  await toWallets(page);
  await page.getByRole('link', { name: 'Add wallet' }).click();
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Type').selectOption(type);
  await page.getByLabel('Currency').selectOption(currency);
  if (opening) await page.getByLabel('Opening balance').fill(opening);
  await page.getByRole('button', { name: 'Create wallet' }).click();
  // Exact: wallet "A" would otherwise match the form's own title and move on during the save.
  await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
}

const row = (page: Page, name: string) => page.locator(`.wallet-row[data-wallet="${name}"]`);

test('lists wallets with balances from the ledger and totals per currency', async ({ page }) => {
  await onboard(page);
  await toWallets(page);
  await expect(page.getByText('No wallets yet.', { exact: false })).toBeVisible();
  await addWallet(page, { name: 'Cash', opening: '1000' });
  await addWallet(page, { name: 'Bank', type: 'bank', opening: '-250.5' });
  await addWallet(page, { name: 'Travel', currency: 'USD', opening: '40' });
  await toWallets(page);
  await expect(row(page, 'Cash').getByTestId('amount')).toHaveText(`SAR${NBSP}1,000.00`);
  await expect(row(page, 'Bank').getByTestId('amount')).toHaveText(`-SAR${NBSP}250.50`);
  await expect(row(page, 'Bank')).toContainText('Negative balance');
  await expect(row(page, 'Bank')).toContainText('Bank account');
  await expect(
    page.getByTestId('totals').locator('.balance-card-amount').getByTestId('amount'),
  ).toHaveText([`SAR${NBSP}749.50`, `$40.00`]);
});

test('adjusts the balance and changes the opening balance, with explainable history', async ({
  page,
}) => {
  await onboard(page);
  await addWallet(page, { name: 'Cash', opening: '1000' });

  await page.getByRole('button', { name: 'Adjust balance' }).click();
  await page.getByLabel('Actual balance').fill('900');
  await expect(page.getByTestId('difference')).toContainText(`-SAR${NBSP}100.00`);
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByTestId('balance')).toHaveText(`SAR${NBSP}900.00`);

  await page.getByRole('button', { name: 'Change opening balance' }).click();
  await page.getByLabel('New opening balance').fill('1000');
  await expect(page.getByTestId('difference')).toHaveText(
    'This is the current amount; nothing will change.',
  );
  await page.getByLabel('New opening balance').fill('1200');
  await expect(page.getByTestId('difference')).toContainText(`SAR${NBSP}200.00`);
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByTestId('balance')).toHaveText(`SAR${NBSP}1,100.00`);
  await expect(page.getByTestId('opening')).toHaveText(`SAR${NBSP}1,200.00`);

  const items = page.getByTestId('history').locator('li');
  await expect(items).toHaveCount(3);
  await expect(items.locator('.tx-item-title')).toHaveText([
    'Balance adjustment',
    'Opening balance corrected',
    'Opening balance',
  ]);
  // Running balance: newest first, and the latest equals the balance shown (done-when).
  await expect(items.nth(0)).toContainText(`Balance after: SAR${NBSP}1,100.00`);
  await expect(items.nth(1)).toContainText(`Balance after: SAR${NBSP}1,200.00`);
  await expect(items.nth(2)).toContainText(`Balance after: SAR${NBSP}1,000.00`);

  await toWallets(page);
  await expect(row(page, 'Cash').getByTestId('amount')).toHaveText(`SAR${NBSP}1,100.00`);
});

test('explains invalid input', async ({ page }) => {
  await onboard(page);
  await toWallets(page);
  await page.getByRole('link', { name: 'Add wallet' }).click();
  await page.getByRole('button', { name: 'Create wallet' }).click();
  await expect(page.locator('.field-error')).toHaveText('Enter a name of up to 80 characters.');
  await page.getByLabel('Name').fill('Cash');
  await page.getByLabel('Opening balance').fill('12.345');
  await page.getByRole('button', { name: 'Create wallet' }).click();
  await expect(page.locator('.field-error')).toHaveText(
    'Enter an amount like 1250.50, with up to 2 decimal places.',
  );
  await page.getByLabel('Currency').selectOption('KWD');
  await page.getByRole('button', { name: 'Create wallet' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Cash' })).toBeVisible();
  await expect(page.getByTestId('balance')).toHaveText(`KWD${NBSP}12.345`);
});

test('archives, deletes, restores and reorders wallets', async ({ page }) => {
  await onboard(page);
  await addWallet(page, { name: 'A', opening: '10' });
  await addWallet(page, { name: 'B', opening: '20' });
  await addWallet(page, { name: 'C', opening: '30' });

  await toWallets(page);
  await page.getByRole('button', { name: 'Move C up' }).click();
  await expect(page.locator('.wallet-list').first().locator('.wallet-tile-name')).toHaveText([
    'A',
    'C',
    'B',
  ]);
  await expect(page.getByRole('button', { name: 'Move A up' })).toBeDisabled();

  await row(page, 'B').getByRole('link').click();
  await page.getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByText('This wallet is archived.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Adjust balance' })).toHaveCount(0);
  await toWallets(page);
  await page.getByText('Archived (1)').click();
  // Archived wallets still count in totals (EP-007).
  await expect(
    page.getByTestId('totals').locator('.balance-card-amount').getByTestId('amount'),
  ).toHaveText(`SAR${NBSP}60.00`);

  await row(page, 'A').getByRole('link').click();
  await page.getByRole('button', { name: 'Delete wallet' }).click();
  await expect(page.getByText('Delete A? You can restore it')).toBeVisible();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete wallet' }).click();
  await expect(page.locator('[data-screen-id="S06"]')).toBeVisible();
  await expect(
    page.getByTestId('totals').locator('.balance-card-amount').getByTestId('amount'),
  ).toHaveText(`SAR${NBSP}50.00`);
  await page.getByText('Recently deleted (1)').click();
  await page.getByRole('button', { name: 'Restore A' }).click();
  await expect(
    page.getByTestId('totals').locator('.balance-card-amount').getByTestId('amount'),
  ).toHaveText(`SAR${NBSP}60.00`);
});

test('ignores Archive on cached details until a reorder has refreshed them', async ({ page }) => {
  await onboard(page);
  await addWallet(page, { name: 'A', opening: '10' });
  await addWallet(page, { name: 'B', opening: '20' });
  await addWallet(page, { name: 'C', opening: '30' });
  await toWallets(page);
  await page.getByRole('button', { name: 'Move C up' }).click();
  await expect(page.locator('.wallet-list').first().locator('.wallet-tile-name')).toHaveText([
    'A',
    'C',
    'B',
  ]);

  // The reorder raised B's version. Open B and press Archive the moment it appears, before any
  // refresh can finish, which a person tapping quickly can do and Playwright's click would not.
  await page.evaluate(() => {
    const press = () => {
      const archive = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'Archive',
      );
      archive?.click();
      return archive !== undefined;
    };
    new MutationObserver((_, observer) => {
      if (press()) observer.disconnect();
    }).observe(document.body, { childList: true, subtree: true });
    document.querySelector<HTMLElement>('.wallet-row[data-wallet="B"] a')?.click();
  });
  await expect(page.getByRole('heading', { level: 1, name: 'B', exact: true })).toBeVisible();

  const archive = page.getByRole('button', { name: 'Archive' });
  await expect(archive).toBeEnabled();
  await expect(page.getByText('This wallet changed')).toHaveCount(0);
  await expect(page.getByText('This wallet is archived.')).toHaveCount(0);
  await expect(page.getByTestId('balance')).toHaveText(`SAR${NBSP}20.00`);

  await archive.click();
  await expect(page.getByText('This wallet is archived.')).toBeVisible();
  await expect(page.getByTestId('balance')).toHaveText(`SAR${NBSP}20.00`);
});

test('keeps a newer name when an edit form was opened before it changed', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName === 'webkit', 'Playwright WebKit here gives each tab its own storage.');
  await onboard(page);
  await addWallet(page, { name: 'Pocket', opening: '5' });
  const url = page.url();
  await page.getByRole('button', { name: 'Edit details' }).click();
  await expect(page.getByLabel('Name')).toHaveValue('Pocket');

  const other = await context.newPage();
  await other.goto(url);
  await other.getByRole('button', { name: 'Edit details' }).click();
  await other.getByLabel('Name').fill('Purse');
  await other.getByRole('button', { name: 'Save' }).click();
  await expect(other.getByRole('heading', { level: 1, name: 'Purse' })).toBeVisible();

  await page.getByLabel('Name').fill('Old plan');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('This wallet changed')).toBeVisible();
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Purse' })).toBeVisible();
  await expect(page.getByLabel('Name')).toHaveCount(0);
});

test('keeps wallets after a reload', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Playwright WebKit here drops storage between page loads.');
  await onboard(page);
  await addWallet(page, { name: 'Cash', opening: '5' });
  await page.reload();
  await expect(page.getByTestId('balance')).toHaveText(`SAR${NBSP}5.00`);
});

test('reports a conflict instead of overwriting a change made in another tab', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName === 'webkit', 'Playwright WebKit here gives each tab its own storage.');
  await onboard(page);
  await addWallet(page, { name: 'Cash', opening: '5' });
  const url = page.url();
  const other = await context.newPage();
  await other.goto(url);
  await other.getByRole('button', { name: 'Edit details' }).click();
  await other.getByLabel('Name', { exact: true }).fill('Pocket');
  await other.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(other.getByRole('heading', { level: 1, name: 'Pocket' })).toBeVisible();

  await page.getByRole('button', { name: 'Edit details' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Wallet');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.notice[role="alert"]')).toContainText(
    'This wallet changed on another screen',
  );
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Pocket' })).toBeVisible();
});

test('shows wallets right to left in Arabic with Western digits', async ({ page }) => {
  await onboard(page, { language: 'ar' });
  await tab(page, 'wallets');
  await page.getByRole('link', { name: 'إضافة محفظة' }).click();
  await page.getByLabel('الاسم').fill('نقد');
  await page.getByLabel('الرصيد الافتتاحي').fill('-87.25');
  await page.getByRole('button', { name: 'إنشاء المحفظة' }).click();
  await expect(page.getByTestId('balance')).toHaveText(`-87.25${NBSP}ر.س.`);
  await expect(page.getByText('هذا الرصيد أقل من الصفر.')).toBeVisible();
  await expect(page.getByTestId('history').locator('.tx-item-title')).toHaveText([
    'الرصيد الافتتاحي',
  ]);
  await expect(page.getByTestId('history')).not.toContainText(/[٠-٩]/);
});

for (const language of ['en', 'ar'] as const) {
  test(`has no axe violations on S06 and S07 (${language})`, async ({ page }) => {
    await onboard(page, { language });
    await tab(page, 'wallets');
    const check = async (where: string) => {
      // Analyse the settled page: Next restores the title just after a screen change.
      await expect(page).toHaveTitle(/\S/);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(
        results.violations,
        `${where}: ${JSON.stringify(results.violations, null, 1)}`,
      ).toEqual([]);
    };
    await check('S06 empty');
    await page.locator('a[href="/wallets/new/"]').click();
    await expect(page.locator('[data-screen-id="S07"]')).toBeVisible();
    await check('S07 create');
    await page.locator('#wallet-name').fill('Cash');
    await page.locator('#wallet-opening').fill('-5');
    await page.locator('button[type="submit"]').click();
    await expect(page.getByTestId('balance')).toBeVisible();
    await check('S07 detail');
    await tab(page, 'wallets');
    await expect(page.locator('.wallet-row')).toHaveCount(1);
    await check('S06 list');
  });
}

// ADR-018: stored data is changed directly, as a newer app or sync would write it.
test('counts an entry from a newer version and shows it without a link (FC-09)', async ({
  page,
}) => {
  await onboard(page);
  await addWallet(page, { name: 'Cash', opening: '1000' });
  await page.evaluate(async () => {
    const walletId = new URLSearchParams(
      window.location.hash.slice(1) || window.location.search.slice(1),
    ).get('id');
    const profile = window.localStorage.getItem('ep.activeProfileId');
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(`expense-planner-${String(profile)}`);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error('cannot open'));
    });
    const now = new Date().toISOString();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('ledgerEntries', 'readwrite');
      transaction.objectStore('ledgerEntries').add({
        id: '00000000-0000-4000-8000-00000000f001',
        ownerId: profile,
        createdAt: now,
        schemaVersion: 9,
        deviceId: profile,
        occurredAt: now,
        occurredTz: 'UTC',
        occurredLocalDate: now.slice(0, 10),
        walletId,
        deltaMinor: -5000,
        currency: 'SAR',
        entryType: 'ENTRY_FROM_THE_FUTURE',
        sourceType: 'sourceFromTheFuture',
        sourceId: '00000000-0000-4000-8000-00000000f002',
        reversesEntryId: null,
        affectsBalance: true,
        inReports: false,
      });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(new Error('cannot write'));
    });
    database.close();
  });

  // An adjustment refreshes the screen from storage; the difference includes the new entry.
  await page.getByRole('button', { name: 'Adjust balance' }).click();
  await page.getByLabel('Actual balance').fill('900');
  await page.getByRole('button', { name: 'Confirm' }).click();
  const newer = page.locator('.history-item[data-kind="other"]');
  await expect(newer).toContainText('Entry from a newer version');
  await expect(newer.getByRole('link')).toHaveCount(0);
  await expect(page.locator('.history-item[data-kind="reconcile"]')).toContainText(
    `-SAR${NBSP}50.00`,
  );
});

// EP-035: no screen creates a movement yet, so its entry is written directly, as a module will.
for (const [language, label] of [
  ['en', 'Asset purchase'],
  ['ar', 'شراء أصل'],
] as const) {
  test(`shows a movement with its label, balance and no link (${language})`, async ({ page }) => {
    await onboard(page, { language, opening: '1000' });
    await tab(page, 'wallets');
    const link = page.locator('.wallet-row').getByRole('link');
    const walletId = paramOf((await link.getAttribute('href')) ?? '', 'id');
    await page.evaluate(async (id) => {
      const profile = window.localStorage.getItem('ep.activeProfileId');
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(`expense-planner-${String(profile)}`);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(new Error('cannot open'));
      });
      const now = new Date().toISOString();
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction('ledgerEntries', 'readwrite');
        transaction.objectStore('ledgerEntries').add({
          id: '00000000-0000-4000-8000-00000000f101',
          ownerId: profile,
          createdAt: now,
          schemaVersion: 2,
          deviceId: profile,
          occurredAt: now,
          occurredTz: 'Asia/Riyadh',
          occurredLocalDate: now.slice(0, 10),
          walletId: id,
          deltaMinor: -30000,
          currency: 'SAR',
          entryType: 'ASSET_BUY',
          sourceType: 'movement',
          sourceId: '00000000-0000-4000-8000-00000000f102',
          reversesEntryId: null,
          affectsBalance: true,
          inReports: false,
        });
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(new Error('cannot write'));
      });
      database.close();
    }, walletId);

    await link.click();
    const row = page.locator('.history-item[data-kind="assetBuy"]');
    await expect(row).toContainText(label);
    await expect(row.getByRole('link')).toHaveCount(0);
    await expect(page.getByTestId('balance')).toContainText('700.00');
  });
}

for (const [language, message] of [
  ['en', 'Update the app to continue'],
  ['ar', 'حدّث التطبيق للمتابعة'],
] as const) {
  test(`asks to update when the database is newer than the app (${language})`, async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === 'webkit', 'WebKit here drops storage between page loads');
    await onboard(page, { language });
    await page.evaluate(async () => {
      const profile = window.localStorage.getItem('ep.activeProfileId');
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open(`expense-planner-${String(profile)}`, 990);
        request.onsuccess = () => {
          request.result.close();
          resolve();
        };
        request.onerror = () => reject(new Error('cannot upgrade'));
      });
    });
    await page.reload();
    await expect(page.locator('.startup[role="alert"]')).toContainText(message);
    await expect(page.locator('html')).toHaveAttribute('dir', language === 'ar' ? 'rtl' : 'ltr');
    await expect(page.locator('[data-screen-id="S02"]')).toHaveCount(0);
  });
}

// EP-064 (ADR-026): a credit wallet names what its balance means, and display is all that changes.
test('a credit wallet shows the amount owed with no warning; others still warn', async ({
  page,
}) => {
  await onboard(page);
  await addWallet(page, { name: 'Visa', type: 'credit', opening: '-300' });
  await expect(page.getByTestId('balance-label')).toHaveText('Amount owed');
  await expect(page.getByTestId('balance')).toHaveText(`SAR${NBSP}300.00`);
  await expect(page.locator('.badge-warning')).toHaveCount(0);
  await addWallet(page, { name: 'Mada', type: 'credit', opening: '50' });
  await expect(page.getByTestId('balance-label')).toHaveText('Credit balance');
  await addWallet(page, { name: 'Zero', type: 'credit', opening: '0' });
  await expect(page.getByTestId('balance-label')).toHaveText('Balance');
  await addWallet(page, { name: 'Bank', type: 'bank', opening: '-20' });
  await expect(page.getByTestId('balance')).toHaveText(`-SAR${NBSP}20.00`);
  await expect(page.locator('.badge-warning')).toBeVisible();

  await toWallets(page);
  await expect(row(page, 'Visa').getByTestId('balance-label')).toHaveText('Amount owed');
  await expect(row(page, 'Visa').getByTestId('amount')).toHaveText(`SAR${NBSP}300.00`);
  await expect(row(page, 'Visa').locator('.badge-warning')).toHaveCount(0);
  await expect(row(page, 'Mada').getByTestId('balance-label')).toHaveText('Credit balance');
  await expect(row(page, 'Bank')).toContainText('Negative balance');
  await expect(
    page.getByRole('heading', { name: 'Totals by currency, including amounts owed' }),
  ).toBeVisible();
  // The total keeps its value: -300 + 50 + 0 - 20. Only below-zero credit wallets count as owed.
  await expect(page.getByTestId('totals').getByTestId('amount').first()).toHaveText(
    `-SAR${NBSP}270.00`,
  );
  await expect(page.getByTestId('total-owed')).toContainText(`SAR${NBSP}300.00`);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('credit wallets (Arabic): labels, and a hint for entering an amount owed', async ({
  page,
}) => {
  await onboard(page, { language: 'ar' });
  await tab(page, 'wallets');
  await page.locator('a[href^="/wallets/new"]').first().click();
  await page.locator('#wallet-name').fill('فيزا');
  await page.getByLabel('النوع').selectOption('credit');
  await expect(page.locator('[data-screen-id="S07"]')).toContainText('للمبلغ المستحق');
  await page.locator('#wallet-opening').fill('-300');
  await page.locator('[data-screen-id="S07"] button[type="submit"]').click();
  await expect(page.getByTestId('balance-label')).toHaveText('المبلغ المستحق');
  await expect(page.locator('.badge-warning')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('changing a wallet to credit changes its display, not its balance or history', async ({
  page,
}) => {
  await onboard(page);
  await addWallet(page, { name: 'Bank', type: 'bank', opening: '-20' });
  await expect(page.locator('.badge-warning')).toBeVisible();
  const rows = await page.getByTestId('history').locator('li').count();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Type').selectOption('credit');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('balance-label')).toHaveText('Amount owed');
  await expect(page.getByTestId('balance')).toHaveText(`SAR${NBSP}20.00`);
  await expect(page.locator('.badge-warning')).toHaveCount(0);
  await expect(page.getByTestId('history').locator('li')).toHaveCount(rows);
  await expect(page.getByTestId('history').getByTestId('amount').first()).toHaveText(
    `-SAR${NBSP}20.00`,
  );
  await page.getByRole('button', { name: 'Adjust balance' }).click();
  await expect(page.locator('form')).toContainText('enter a negative number');
  await page.getByLabel('Actual balance').fill('-100');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByTestId('balance')).toHaveText(`SAR${NBSP}100.00`);
  await expect(page.getByTestId('balance-label')).toHaveText('Amount owed');
});

// EP-114 (ADR-051): a record held for a newer app version is read-only, and says why.
for (const language of ['en', 'ar'] as const) {
  test(`a wallet held for a newer app says why and refuses a rename (${language})`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '10' });
    await toWallets(page);
    const link = page.locator('.wallet-row a').first();
    const href = (await link.getAttribute('href')) ?? '';
    const name = (await page.locator('.wallet-row').first().getAttribute('data-wallet')) ?? '';
    const walletId = new URLSearchParams(href.split(/[#?]/)[1] ?? '').get('id');
    expect(walletId).toBeTruthy();
    // What a pull does when it holds a newer app's copy (ADR-051), before the wallet is opened.
    await page.evaluate(async (id) => {
      const profile = window.localStorage.getItem('ep.activeProfileId');
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(`expense-planner-${String(profile)}`);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(new Error('cannot open'));
      });
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction('meta', 'readwrite');
        transaction.objectStore('meta').put({ key: 'sync.heldIds', value: JSON.stringify([id]) });
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(new Error('cannot write'));
      });
      database.close();
    }, walletId);
    const openWallet = async () => {
      await toWallets(page);
      await page.locator('.wallet-row a').first().click();
      await expect(page.locator('[data-screen-id="S07"]')).toBeVisible();
    };
    await openWallet();
    await expect(page.getByTestId('newer-version')).toHaveText(tr(language, 'sync.newerVersion'));
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations, JSON.stringify(results.violations, null, 1)).toEqual([]);
    await page.getByRole('button', { name: tr(language, 'wallet.edit') }).click();
    await page
      .getByRole('textbox', { name: tr(language, 'wallet.name'), exact: true })
      .fill('Renamed');
    await page.getByRole('button', { name: tr(language, 'common.save'), exact: true }).click();
    await expect(page.getByText(tr(language, 'error.upgradeRequired'))).toBeVisible();
    await openWallet();
    await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
  });
}
