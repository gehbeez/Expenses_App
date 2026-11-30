import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, onboard, openSettings, tab, test, tr, pickCategory } from './fixtures.ts';

// EP-027: CSV export and import from S16, the S02 checklist step and the export reminder.
// Moves use in-app links (WebKit here drops storage on a full page load).

async function addExpense(page: Page, amount: string, note: string) {
  await tab(page, 'add');
  await page.getByLabel('Amount').fill(amount);
  await pickCategory(page, 'Groceries');
  await page.getByLabel('Note (optional)').fill(note);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
}

async function exportFile(page: Page): Promise<string> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^expense-planner-\d{4}-\d{2}-\d{2}\.csv$/);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

async function importText(page: Page, text: string) {
  await page.getByLabel('Import CSV').setInputFiles({
    name: 'records.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(text, 'utf8'),
  });
  await expect(page.getByTestId('import-preview')).toBeVisible();
}

test('exports a CSV, ticks the web checklist step and shows the last export', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await expect(page.getByTestId('checklist')).toContainText('Export a backup (optional)');
  await addExpense(page, '12.5', 'bread, "fresh"');
  await openSettings(page, 'csv');
  await expect(page.getByTestId('last-export')).toHaveText('Never');
  const text = await exportFile(page);
  expect(text.startsWith('﻿id,type,status,date_utc')).toBe(true);
  expect(text).toContain(',expense,posted,');
  expect(text).toContain('"bread, ""fresh"""');
  expect(text).toContain(',opening,posted,');
  await expect(page.getByTestId('export-done')).toHaveText('Rows exported: 2');
  await expect(page.getByTestId('last-export')).not.toHaveText('Never');
  // The required steps are done: Getting started gives way to the figures.
  await tab(page, 'home');
  await expect(page.getByTestId('checklist')).toHaveCount(0);
});

// EP-066: the same rows as an Excel workbook (stored zip entries, so its XML can be read here).
async function exportWorkbook(page: Page, name: string): Promise<string> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^expense-planner-\d{4}-\d{2}-\d{2}\.xlsx$/);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  const bytes = Buffer.concat(chunks);
  expect(bytes.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  return bytes.toString('utf8');
}

test('exports an Excel workbook with the CSV rows and records the export (EP-066)', async ({
  page,
}) => {
  await onboard(page, { opening: '100' });
  await addExpense(page, '12.5', 'bread, "fresh"');
  await openSettings(page, 'csv');
  await expect(page.getByTestId('last-export')).toHaveText('Never');
  const xml = await exportWorkbook(page, 'Export Excel');
  expect(xml).toContain('xl/sharedStrings.xml');
  expect(xml).toContain('<t>Amount</t>');
  expect(xml).toContain('<t>bread, &quot;fresh&quot;</t>');
  expect(xml).toContain('<v>12.50</v>');
  expect(xml).not.toContain('rightToLeft');
  await expect(page.getByTestId('export-done')).toHaveText('Rows exported: 2');
  await expect(page.getByTestId('last-export')).not.toHaveText('Never');
  const results = await new AxeBuilder({ page }).include('[data-testid="data"]').analyze();
  expect(results.violations).toEqual([]);
});

test('imports a CSV after a preview; the same file again shows duplicates only', async ({
  page,
}) => {
  await onboard(page);
  await openSettings(page, 'csv');
  const text = [
    'type,local_date,wallet,currency,amount,category,note',
    'opening,2026-11-01,Imported,SAR,500,,',
    'expense,2026-11-02,Imported,SAR,40,Groceries,from file',
    'expense,2026-11-02,Imported,ZZZ,1,Groceries,bad',
  ].join('\n');
  await importText(page, text);
  const preview = page.getByTestId('import-preview');
  await expect(preview).toContainText('New: 2');
  await expect(preview).toContainText('Rows with errors: 1');
  await expect(preview).toContainText('Wallets to create: Imported (SAR)');
  await expect(preview.locator('[data-line="4"]')).toContainText('Unknown currency');
  const results = await new AxeBuilder({ page }).include('[data-testid="data"]').analyze();
  expect(results.violations).toEqual([]);
  await preview.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByTestId('import-result')).toContainText('Records imported: 2');
  await tab(page, 'wallets');
  await expect(page.locator('.wallet-row[data-wallet="Imported"]')).toContainText('460.00');
  // Again: a duplicate is skipped unless ticked.
  await openSettings(page, 'csv');
  await importText(page, text);
  await expect(page.getByTestId('import-preview')).toContainText('Possible duplicates: 1');
  const importButton = page
    .getByTestId('import-preview')
    .getByRole('button', { name: 'Import', exact: true });
  await expect(importButton).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Import anyway' }).check();
  await expect(importButton).toBeEnabled();
});

test('S16 export and import in Arabic', async ({ page }) => {
  await onboard(page, { language: 'ar', opening: '10' });
  await openSettings(page, 'csv');
  await expect(page.getByRole('heading', { name: tr('ar', 'export.title') })).toBeVisible();
  await expect(page.getByRole('button', { name: tr('ar', 'export.csv') })).toBeVisible();
  const xml = await exportWorkbook(page, tr('ar', 'export.xlsx'));
  expect(xml).toContain('rightToLeft="1"');
  expect(xml).toContain(`name="${tr('ar', 'export.sheet')}"`);
  expect(xml).toContain(`<t>${tr('ar', 'export.column.amount')}</t>`);
  await expect(page.getByTestId('export-done')).toHaveText(
    tr('ar', 'export.done').replace('{count}', '1'),
  );
  await page.getByLabel(tr('ar', 'import.csv')).setInputFiles({
    name: 'empty.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(' ', 'utf8'),
  });
  await expect(page.getByText(tr('ar', 'import.file.empty'))).toBeVisible();
});

test('the web reminder shows after 30 days without an export, and Export now clears it', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-01-01T09:00:00Z') });
  await onboard(page, { opening: '10' });
  await expect(page.getByTestId('export-reminder')).toHaveCount(0);
  await page.clock.setSystemTime(new Date('2026-02-05T09:00:00Z'));
  await tab(page, 'wallets');
  await tab(page, 'home');
  const reminder = page.getByTestId('export-reminder');
  await expect(reminder).toContainText("you haven't exported it yet");
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    reminder.getByRole('button', { name: 'Export now' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
  await expect(reminder).toHaveCount(0);
});

test('Reset data offers Export first', async ({ page }) => {
  await onboard(page, { opening: '10' });
  await openSettings(page, 'reset');
  await page.getByRole('button', { name: 'Erase all data' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export first' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
});
