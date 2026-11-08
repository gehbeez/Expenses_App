import type { Page } from '@playwright/test';
import { expect, onboard, test, tr } from './fixtures.ts';

// EP-028: encrypted backup from S16, restore over existing data on S16 and on a fresh S01.
// Moves use in-app links (WebKit here drops storage on a full page load).

const PASS = 'correct horse 10';

async function tab(page: Page, id: 'home' | 'add' | 'wallets' | 'more') {
  await page.locator(`[data-tab="${id}"]`).click();
}

async function openSettings(page: Page) {
  await tab(page, 'more');
  await page.getByRole('link', { name: tr('en', 'screen.S16') }).click();
  await expect(page.locator('[data-screen-id="S16"]')).toBeVisible();
}

async function addExpense(page: Page, amount: string, note: string) {
  await tab(page, 'add');
  await page.getByLabel('Amount').fill(amount);
  await page.getByLabel('Category', { exact: true }).selectOption({ label: 'Groceries' });
  await page.getByLabel('Note (optional)').fill(note);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
}

async function createBackupFile(page: Page): Promise<Buffer> {
  const card = page.getByTestId('backup');
  await card.getByLabel('Passphrase', { exact: true }).fill('too short');
  await card.getByLabel('Repeat passphrase').fill('too short');
  await card.getByRole('button', { name: 'Create backup' }).click();
  await expect(card.getByRole('alert')).toHaveText(tr('en', 'backup.problem.passphraseTooShort'));
  await card.getByLabel('Passphrase', { exact: true }).fill(PASS);
  await card.getByLabel('Repeat passphrase').fill(PASS);
  await card.getByRole('button', { name: 'Create backup' }).click();
  await expect(card.getByRole('alert')).toHaveText(tr('en', 'backup.problem.notAcknowledged'));
  await card.getByTestId('backup-understand').check();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    card.getByRole('button', { name: 'Create backup' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(
    /^expense-planner-backup-\d{4}-\d{2}-\d{2}\.epbackup$/,
  );
  await expect(card.getByTestId('backup-done')).toBeVisible();
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

async function openFile(page: Page, file: Buffer, passphrase: string) {
  const form = page.getByTestId('restore');
  await form.getByLabel('Backup file').setInputFiles({
    name: 'backup.epbackup',
    mimeType: 'application/octet-stream',
    buffer: file,
  });
  await form.getByLabel('Passphrase', { exact: true }).fill(passphrase);
  await form.getByRole('button', { name: 'Open backup' }).click();
}

async function walletsShow(page: Page, amount: string) {
  await tab(page, 'wallets');
  await expect(page.locator('[data-screen-id="S06"]')).toContainText(amount);
}

test('backs up, restores over later changes on S16, and restores on a fresh start', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await onboard(page, { opening: '100' });
  await addExpense(page, '12.5', 'bread');
  await openSettings(page);
  const file = await createBackupFile(page);
  expect(file.toString('utf8')).not.toContain('bread');

  // A change after the backup, then a restore on S16 removes it (D6: replace, never merge).
  await addExpense(page, '40', 'later');
  await walletsShow(page, '47.50');
  await openSettings(page);
  await openFile(page, file, 'wrong passphrase!');
  await expect(page.getByTestId('restore').getByRole('alert')).toHaveText(
    tr('en', 'backup.problem.wrongPassphraseOrDamaged'),
  );
  await openFile(page, file, PASS);
  await expect(page.getByTestId('restore-summary')).toContainText('1 wallets, 2 ledger entries');
  const restore = page.getByRole('button', { name: 'Restore', exact: true });
  await expect(restore).toBeDisabled();
  await page.getByTestId('restore-understand').check();
  await restore.click();
  await walletsShow(page, '87.50');

  // Erase everything, then start from the backup on S01.
  await openSettings(page);
  await page.getByRole('button', { name: 'Erase all data' }).click();
  await page.getByRole('checkbox', { name: "I understand this can't be undone" }).check();
  await page.getByRole('button', { name: 'Erase', exact: true }).click();
  await expect(page.locator('[data-screen-id="S01"]')).toBeVisible();
  await page.getByRole('button', { name: 'Restore from a backup' }).click();
  await openFile(page, file, PASS);
  await expect(page.getByTestId('restore-understand')).toHaveCount(0);
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await walletsShow(page, '87.50');
});

test('a file that is not a backup changes nothing', async ({ page }) => {
  await onboard(page);
  await openSettings(page);
  await openFile(page, Buffer.from('type,amount\n', 'utf8'), PASS);
  await expect(page.getByTestId('restore').getByRole('alert')).toHaveText(
    tr('en', 'backup.problem.notABackup'),
  );
  await expect(page.locator('[data-screen-id="S16"]')).toBeVisible();
});
