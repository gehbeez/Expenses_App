import type { Page } from '@playwright/test';
import { translate, type Language } from '@expense-planner/ui';
import { expect, goOffline, onboard, pickCategory, test } from './fixtures.ts';
import { more, tab } from './routes.ts';

// EP-033 (ADR-043): reminders while a tab is open, the S20 calendar and pause until a date. The
// browser's Notification is replaced by a recorder in every browser, as Playwright grants the
// notification permission in Chromium only; what the app shows, and when, is the same.
// The clock is fixed at Wednesday 4 Nov 2026, 10:00 in Riyadh.

type Key = Parameters<typeof translate>[1];

test.use({ timezoneId: 'Asia/Riyadh' });

test.beforeEach(async ({ page, context }) => {
  // The clock and the recorder belong to the context, so a second tab shares them.
  await page.clock.install({ time: new Date('2026-11-04T10:00:00+03:00') });
  await context.addInitScript(() => {
    interface Shown {
      title: string;
      body: string;
      tag: string;
    }
    const w = window as unknown as {
      __shown: Shown[];
      __last: { onclick: (() => void) | null } | null;
      Notification: unknown;
    };
    w.__shown = [];
    w.__last = null;
    class FakeNotification {
      static permission = 'default';
      static requestPermission() {
        FakeNotification.permission = 'granted';
        return Promise.resolve('granted');
      }
      onclick: (() => void) | null = null;
      constructor(title: string, options: { body?: string; tag?: string } = {}) {
        w.__shown.push({ title, body: options.body ?? '', tag: options.tag ?? '' });
        w.__last = this;
      }
      close() {}
    }
    w.Notification = FakeNotification;
  });
});

const shown = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __shown: { title: string; body: string }[] }).__shown,
  );

async function addRule(page: Page, language: Language, title: string) {
  const t = (key: Key) => translate(language, key);
  await more(page, 'recurring');
  await page.getByRole('link', { name: t('rec.add') }).click();
  await page.getByLabel(t('rec.title')).fill(title);
  await page.getByLabel(t('tx.amount')).fill('3000');
  await pickCategory(page, language === 'en' ? 'Groceries' : 'البقالة', 'rule-category');
  await page.getByLabel(t('rec.start')).fill('2026-11-06');
  await page.getByLabel(t('reminder.label')).selectOption({ label: t('reminder.days.1') });
  await page.getByRole('button', { name: t('common.save'), exact: true }).click();
  await expect(page.getByTestId('rule-detail')).toBeVisible();
}

for (const language of ['en', 'ar'] as const) {
  const t = (key: Key, params: Record<string, string> = {}) => translate(language, key, params);

  test(`(${language}) a rule reminder shows once its time comes, once, and opens the rule`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '5000' });
    await goOffline(page);
    await addRule(page, language, 'Rent');
    await expect(page.getByTestId('rule-reminder')).toHaveText(t('reminder.days.1'));
    expect(await shown(page)).toEqual([]);

    // 5 Nov 09:00 is the reminder of the 6 Nov date; the minute timer finds it.
    await page.clock.fastForward('23:01:00');
    await expect
      .poll(() => shown(page))
      .toEqual([expect.objectContaining({ title: 'Rent', body: t('reminder.body.due.1') })]);
    await page.clock.fastForward('02:00');
    expect(await shown(page)).toHaveLength(1);

    await tab(page, 'home');
    await page.evaluate(() =>
      (window as unknown as { __last: { onclick: () => void } }).__last.onclick(),
    );
    await expect(page.getByTestId('rule-detail')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Rent' })).toBeVisible();
  });

  test(`(${language}) the calendar shows the scheduled date and a debt's due date`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '5000' });
    await goOffline(page);
    await addRule(page, language, 'Rent');
    await more(page, 'debts');
    await page.getByRole('link', { name: t('debt.add') }).click();
    await page.getByLabel(t('debt.counterpartyName')).fill('Khalid');
    await page.getByLabel(t('debt.amount')).fill('500');
    // The reminder choice appears once there is a due date.
    await expect(page.getByLabel(t('reminder.label'))).toHaveCount(0);
    await page.getByLabel(t('debt.dueDate')).fill('2026-11-20');
    await page.getByLabel(t('reminder.label')).selectOption({ label: t('reminder.days.3') });
    await page.getByRole('button', { name: t('debt.save') }).click();
    await expect(page.getByTestId('debt-outstanding')).toContainText('500.00');

    await more(page, 'recurring');
    await page.getByRole('tab', { name: t('rec.tab.calendar') }).click();
    const calendar = page.getByTestId('calendar');
    await expect(calendar.locator('[data-date="2026-11-06"]')).toHaveAttribute('data-count', '1');
    await expect(calendar.locator('[data-date="2026-11-20"]')).toHaveAttribute('data-count', '1');
    await expect(calendar.locator('[data-date="2026-11-04"]')).toHaveAttribute(
      'aria-current',
      'date',
    );
    await calendar.locator('[data-date="2026-11-20"]').click();
    await expect(page.getByTestId('cal-row')).toHaveAttribute('data-kind', 'debt');
    await expect(page.getByTestId('cal-row')).toContainText(
      t('reminder.title.owed', { name: 'Khalid' }),
    );
    await calendar.locator('[data-date="2026-11-06"]').click();
    await expect(page.getByTestId('cal-row')).toContainText('Rent');
    await expect(page.getByTestId('cal-row')).toContainText(t('cal.kind.scheduled'));
    await page.getByTestId('cal-row').getByRole('link').click();
    await expect(page.getByTestId('rule-detail')).toBeVisible();
  });
}

const t = (key: Key, params: Record<string, string> = {}) => translate('en', key, params);

test('two tabs show a reminder once between them', async ({ page, context, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit here drops storage on a full page load');
  await onboard(page, { opening: '5000' });
  await addRule(page, 'en', 'Rent');
  const second = await context.newPage();
  await second.goto('/');
  await expect(second.locator('[data-screen-id="S02"]')).toBeVisible();
  await page.clock.fastForward('23:01:00');
  await expect.poll(async () => (await shown(page)).length + (await shown(second)).length).toBe(1);
  await page.clock.fastForward('02:00');
  expect((await shown(page)).length + (await shown(second)).length).toBe(1);
});

test('turning reminders off on this device shows none', async ({ page }) => {
  await onboard(page, { opening: '5000' });
  await addRule(page, 'en', 'Rent');
  await more(page, 'settings');
  await expect(page.getByTestId('settings-reminders')).toContainText(t('settings.reminders.on'));
  await page.getByTestId('settings-reminders').click();
  await expect(page.getByTestId('reminders-permission')).toContainText(
    t('settings.reminders.permission.granted'),
  );
  await page.getByTestId('reminders-switch').uncheck();
  await page.clock.fastForward('23:01:00');
  await page.clock.fastForward('02:00');
  expect(await shown(page)).toEqual([]);
  await more(page, 'settings');
  await expect(page.getByTestId('settings-reminders')).toContainText(t('settings.reminders.off'));
});

test('pause until a date shows the date, refuses today, and resumes on it', async ({ page }) => {
  await onboard(page, { opening: '5000' });
  await addRule(page, 'en', 'Rent');
  await page.getByRole('button', { name: t('rec.pause') }).click();
  await page.getByLabel(t('rec.pauseUntil')).fill('2026-11-04');
  await page.getByTestId('pause-confirm').click();
  await expect(page.locator('.field-error[role="alert"]')).toHaveText(t('rec.error.pauseUntil'));
  await page.getByLabel(t('rec.pauseUntil')).fill('2026-11-10');
  await page.getByTestId('pause-confirm').click();
  await expect(page.getByTestId('rule-status')).toContainText('Paused until');
  // The rule resumes on 10 Nov, at the catch-up when the tab comes back.
  await page.clock.fastForward(6 * 24 * 3600 * 1000);
  await page.reload();
  await expect(page.getByTestId('rule-status')).toHaveText(t('rec.status.active'));
});
