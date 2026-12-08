import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import {
  expect,
  goOffline,
  onboard,
  openSettings,
  pickCategory,
  tab,
  test,
  tr,
} from './fixtures.ts';

// EP-094: bill photos on S04 and S05, the viewer, the S03 mark, limits, offline use and
// backups (ADR-042). Moves use in-app links (WebKit here drops storage on a full page load).

const PASS = 'correct horse 10';

/** A PNG drawn in the page, so each test file is a real image the browser can decode. */
async function image(page: Page, color: string, width = 640, height = 480) {
  const base64 = await page.evaluate(
    ({ color, width, height }) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#000';
      ctx.fillRect(10, 10, width / 4, height / 4);
      return canvas.toDataURL('image/png').split(',')[1]!;
    },
    { color, width, height },
  );
  return {
    name: `${color.slice(1)}.png`,
    mimeType: 'image/png',
    buffer: Buffer.from(base64, 'base64'),
  };
}

async function expenseWithPhotos(page: Page, colors: string[]) {
  await tab(page, 'add');
  await page.getByLabel('Amount').fill('25');
  await pickCategory(page, 'Groceries');
  const files = [];
  for (const color of colors) files.push(await image(page, color));
  await page.getByTestId('photo-add-input').setInputFiles(files);
  await expect(page.getByTestId('photo-pending')).toHaveCount(colors.length);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
}

// EP-111: attaching, viewing, the S03 mark and removing were one test with two full-page axe
// scans, which ran close to its 30 s limit under load; they are two tests now, checking the same.
test('attach on S04, then view, zoom and step on S05', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await expenseWithPhotos(page, ['#ff0000', '#00aa00']);
  const section = page.getByTestId('photos-section');
  await expect(section.getByTestId('photo-item')).toHaveCount(2);
  // The thumbnails are the stored JPEGs, shown from this device.
  await expect(section.locator('img').first()).toHaveAttribute('src', /^blob:/);

  // Viewer: opens on the photo, zooms, steps, closes with Escape and gives focus back.
  const first = section.getByRole('button', { name: 'Photo 1 of 2', exact: true });
  await first.click();
  const viewer = page.getByTestId('photo-viewer');
  await expect(viewer).toBeVisible();
  await expect(viewer).toContainText('Photo 1 of 2');
  await viewer.getByTestId('photo-zoom-in').click();
  await expect(viewer.locator('.photo-viewer-stage')).toHaveAttribute('data-zoom', '1.5');
  await viewer.getByTestId('photo-next').click();
  await expect(viewer).toContainText('Photo 2 of 2');
  await expect(viewer.locator('.photo-viewer-stage')).toHaveAttribute('data-zoom', '1');
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(first).toBeFocused();
});

test('the S03 mark, and remove on S05', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await expenseWithPhotos(page, ['#ff0000', '#00aa00']);
  const section = page.getByTestId('photos-section');
  await expect(section.getByTestId('photo-item')).toHaveCount(2);

  // S03 shows the mark with a spoken count.
  await tab(page, 'transactions');
  await expect(page.getByTestId('photo-mark')).toHaveAttribute('aria-label', 'Has photos: 2');
  await page.getByTestId('history-row').first().getByRole('link').click();

  // Remove asks first; Cancel keeps it.
  await section.getByTestId('photo-remove').first().click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(section.getByTestId('photo-item')).toHaveCount(2);
  await section.getByTestId('photo-remove').first().click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove photo' }).click();
  await expect(section.getByTestId('photo-item')).toHaveCount(1);
  const after = await new AxeBuilder({ page }).analyze();
  expect(after.violations).toEqual([]);
});

test('Save waits for a photo still being prepared, and keeps it (EP-111)', async ({ page }) => {
  // A photo takes a moment to decode and resize; here every decode takes a second, so Save is
  // always tapped while the photo is being prepared. Before EP-111 the record saved without the
  // photo, and nothing said so.
  await page.addInitScript(() => {
    const decode = window.createImageBitmap.bind(window);
    window.createImageBitmap = ((...args: Parameters<typeof createImageBitmap>) =>
      new Promise((resolve) => setTimeout(resolve, 1000)).then(() =>
        decode(...args),
      )) as typeof createImageBitmap;
  });
  await onboard(page, { opening: '100' });
  await tab(page, 'add');
  await page.getByLabel('Amount').fill('25');
  await pickCategory(page, 'Groceries');
  await page.getByTestId('photo-add-input').setInputFiles([await image(page, '#3366cc')]);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  await expect(page.getByTestId('photos-section').getByTestId('photo-item')).toHaveCount(1);
});

test('adds photos on S05, refuses a sixth and a file that is not an image', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await expenseWithPhotos(page, ['#111111', '#222222', '#333333']);
  const section = page.getByTestId('photos-section');
  await section
    .getByTestId('photo-add-input')
    .setInputFiles([
      await image(page, '#444444'),
      await image(page, '#555555'),
      await image(page, '#666666'),
    ]);
  await expect(section.getByRole('alert')).toHaveText(
    tr('en', 'photo.error.tooMany').replace('{max}', '5'),
  );
  await expect(section.getByTestId('photo-item')).toHaveCount(3);
  await section.getByTestId('photo-add-input').setInputFiles({
    name: 'bill.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from('not an image'),
  });
  await expect(section.getByRole('alert')).toHaveText(tr('en', 'photo.error.unreadable'));
  await section
    .getByTestId('photo-add-input')
    .setInputFiles([await image(page, '#777777'), await image(page, '#888888')]);
  await expect(section.getByTestId('photo-item')).toHaveCount(5);
  await expect(section.getByTestId('photo-add')).toBeDisabled();
});

test('works offline', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await expenseWithPhotos(page, ['#123456']);
  await goOffline(page);
  const section = page.getByTestId('photos-section');
  await section.getByTestId('photo-add-input').setInputFiles([await image(page, '#654321')]);
  await expect(section.getByTestId('photo-item')).toHaveCount(2);
  await section.getByRole('button', { name: 'Photo 2 of 2', exact: true }).click();
  await expect(page.getByTestId('photo-viewer').locator('img')).toBeVisible();
});

async function backupFile(page: Page, includePhotos: boolean): Promise<Buffer> {
  await openSettings(page, 'backup');
  const card = page.getByTestId('backup');
  await expect(card.getByTestId('backup-photos')).toContainText('Photos: 1, about');
  if (!includePhotos) await card.getByTestId('backup-include-photos').uncheck();
  await card.getByLabel('Passphrase', { exact: true }).fill(PASS);
  await card.getByLabel('Repeat passphrase').fill(PASS);
  await card.getByTestId('backup-understand').check();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    card.getByRole('button', { name: 'Create backup' }).click(),
  ]);
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

async function openBackupFile(page: Page, file: Buffer) {
  const form = page.getByTestId('restore');
  await form.getByLabel('Backup file').setInputFiles({
    name: 'backup.epbackup',
    mimeType: 'application/octet-stream',
    buffer: file,
  });
  await form.getByLabel('Passphrase', { exact: true }).fill(PASS);
  await form.getByRole('button', { name: 'Open backup' }).click();
}

test('backups carry photos unless left out (format 3, D7)', async ({ page }) => {
  // Two backups and two restores, each with 600,000 PBKDF2 iterations.
  test.setTimeout(180_000);
  await onboard(page, { opening: '100' });
  await expenseWithPhotos(page, ['#abcdef']);
  const withPhotos = await backupFile(page, true);
  const without = await backupFile(page, false);
  await openSettings(page, 'storage');
  await expect(page.getByTestId('storage-photos')).toContainText('Photos on this device: 1');
  await openSettings(page, 'privacy');
  await expect(page.getByTestId('privacy-photos')).toHaveText(tr('en', 'photo.privacy.web'));

  // Restoring the backup without photos replaces this device's data: the photo goes too.
  await openSettings(page, 'backup');
  await openBackupFile(page, without);
  await expect(page.getByTestId('restore-photos')).toHaveCount(0);
  await page.getByTestId('restore-understand').check();
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await tab(page, 'transactions');
  await expect(page.getByTestId('photo-mark')).toHaveCount(0);

  // The backup with photos brings it back.
  await openSettings(page, 'backup');
  await openBackupFile(page, withPhotos);
  await expect(page.getByTestId('restore-photos')).toHaveText('Photos: 1');
  await page.getByTestId('restore-understand').check();
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await tab(page, 'transactions');
  await expect(page.getByTestId('photo-mark')).toHaveAttribute('aria-label', 'Has photos: 1');
  await page.getByTestId('history-row').first().getByRole('link').click();
  await expect(page.getByTestId('photos-section').locator('img')).toHaveAttribute('src', /^blob:/);
});

test('Arabic: the photo section and viewer read right to left', async ({ page }) => {
  await onboard(page, { language: 'ar', opening: '100' });
  await tab(page, 'add');
  await page.getByLabel(tr('ar', 'tx.amount')).fill('25');
  await pickCategory(page, 'البقالة');
  await page.getByTestId('photo-add-input').setInputFiles([await image(page, '#00ffaa')]);
  await page.getByRole('button', { name: tr('ar', 'common.save'), exact: true }).click();
  const section = page.getByTestId('photos-section');
  await expect(section.getByRole('heading')).toHaveText(tr('ar', 'photo.section'));
  await section.getByRole('button', { name: 'الصورة 1 من 1', exact: true }).click();
  await expect(page.getByTestId('photo-viewer')).toContainText('الصورة 1 من 1');
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
});
