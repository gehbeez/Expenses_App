import type { Page } from '@playwright/test';
import { translate } from '@expense-planner/ui';
import { expect, goOffline, onboard, paramOf, pickCategory, pickWallet, test } from './fixtures.ts';
import { more, tab } from './routes.ts';

// EP-107 PR B2 (ADR-046): people, goals, events, templates, budgets and recurring rules (rows
// 11 to 19) open offline for any local record, in real offline mode with no service worker
// (conditions T2 and T3 of docs/architecture/ep-107-plan.md, section 6), and older `?id=`
// addresses keep working.

type Key = Parameters<typeof translate>[1];
const t = (key: Key) => translate('en', key);
const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const notFound = (page: Page) => page.getByTestId('record-not-found');
const save = (page: Page) => page.getByRole('button', { name: t('common.save'), exact: true });
const here = (page: Page) => {
  const url = new URL(page.url());
  return `${url.pathname}${url.search}${url.hash}`;
};

/**
 * Saves a new record's form. Setup only: a new-record form can remount and lose what was typed
 * when a background change refreshes its data (on `main` too; found in PR B2), so it tries once
 * more.
 */
async function create(page: Page, fill: () => Promise<void>, name: string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    await fill();
    await save(page).click();
    try {
      await expect(h1(page, name)).toBeVisible({ timeout: 5_000 });
      return;
    } catch (error) {
      if (attempt === 1) throw error;
    }
  }
}

async function goal(page: Page, name: string) {
  await more(page, 'goals');
  // The list has loaded (its rows or its empty state) before Add is tapped.
  await expect(
    page.getByTestId('goal-row').or(page.getByTestId('goals-empty')).first(),
  ).toBeVisible();
  await page.locator('main a[href="/goal/edit/"]').first().click();
  await create(
    page,
    async () => {
      await page.getByLabel(t('goal.name')).fill(name);
      await page.getByLabel(t('goal.target')).fill('1000');
      await page.getByRole('radio', { name: t('goal.source.manual') }).click();
    },
    name,
  );
  return here(page);
}

async function rule(page: Page, title: string) {
  await tab(page, 'more');
  await page.getByRole('link', { name: 'Recurring transactions' }).click();
  await page.getByRole('link', { name: 'Add recurring rule' }).click();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Amount').fill('100');
  await pickCategory(page, 'Groceries', 'rule-category');
  await save(page).click();
  await expect(h1(page, title)).toBeVisible();
  return here(page);
}

async function person(page: Page, name: string) {
  await more(page, 'people');
  await page
    .getByRole('link', { name: t('people.add') })
    .first()
    .click();
  await create(page, () => page.getByLabel(t('people.name'), { exact: true }).fill(name), name);
  return here(page);
}

async function event(page: Page, name: string) {
  await more(page, 'events');
  await page.locator('main a[href="/event/edit/"]').first().click();
  await create(
    page,
    async () => {
      await page.getByLabel(t('event.name')).fill(name);
      await page.getByLabel(t('event.startDate')).fill('2000-01-01');
    },
    name,
  );
  return here(page);
}

test('links to these records use the fragment', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  for (const href of [
    await goal(page, 'Trip'),
    await rule(page, 'Rent'),
    await person(page, 'Ali'),
    await event(page, 'Wedding'),
  ]) {
    expect(new URL(href, 'http://localhost').hash).toMatch(/^#id=/);
    expect(new URL(href, 'http://localhost').search).toBe('');
  }
  await more(page, 'templates');
  await page.getByRole('link', { name: 'Add template' }).first().click();
  await page.getByLabel('Title').fill('Coffee');
  await pickWallet(page, 'Cash', 'template-wallet');
  await save(page).click();
  await expect(
    page.locator('[data-template="Coffee"]').getByRole('link', { name: 'Edit', exact: true }),
  ).toHaveAttribute('href', /^\/template\/#id=/);
});

// Each record kind is its own test: as one test of about 20 moves, it ran out of Playwright's
// 30 s test time in Firefox under load, with no check failing on its own (PR C).

test('T3: goals made offline open and take actions offline', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await goOffline(page);
  const trip = await goal(page, 'Trip');
  const car = await goal(page, 'Car');
  // A set-aside amount on Car, then Trip's form, both never opened offline before.
  await more(page, 'goals');
  await page.getByRole('link', { name: 'Car' }).click();
  await expect.poll(() => here(page)).toBe(car);
  const form = page.getByTestId('goal-entry-form');
  await form.getByLabel(t('goal.entry.amount')).fill('40');
  await form.getByRole('button', { name: t('goal.entry.save') }).click();
  await expect(page.getByTestId('goal-entry')).toHaveCount(1);
  await more(page, 'goals');
  await page.getByRole('link', { name: 'Trip' }).click();
  await expect.poll(() => here(page)).toBe(trip);
  await page.getByRole('link', { name: t('goal.editAction') }).click();
  await expect(page.locator('#goal-name')).toHaveValue('Trip');
});

test('T3: rules made offline open, move back and forward, and duplicate offline', async ({
  page,
}) => {
  await onboard(page, { opening: '1000' });
  await goOffline(page);
  const rent = await rule(page, 'Rent');
  await rule(page, 'Gym');
  const gym = here(page);
  // Back through the history to Rent, and forward again to Gym, all offline.
  // One step at a time, each screen shown before the next (as a person taps Back).
  for (let step = 0; step < 8 && here(page) !== rent; step++) {
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  }
  expect(here(page)).toBe(rent);
  await expect(h1(page, 'Rent')).toBeVisible();
  for (let step = 0; step < 8 && here(page) !== gym; step++) {
    await page.goForward();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  }
  expect(here(page)).toBe(gym);
  await expect(h1(page, 'Gym')).toBeVisible();
  // Duplicate Rent offline, then Back to Rent.
  await tab(page, 'more');
  await page.getByRole('link', { name: 'Recurring transactions' }).click();
  await page.getByRole('link', { name: 'Rent' }).first().click();
  await page.getByRole('button', { name: t('rec.duplicate'), exact: true }).click();
  await expect.poll(() => here(page)).not.toBe(rent);
  await page.goBack();
  await expect.poll(() => here(page)).toBe(rent);
  await expect(h1(page, 'Rent')).toBeVisible();
});

test('T2: after one person was opened online, another opens offline', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await person(page, 'Ali');
  await person(page, 'Sara');
  await more(page, 'people');
  await page.getByRole('link', { name: 'Ali' }).click();
  await expect(h1(page, 'Ali')).toBeVisible();
  await goOffline(page);
  await more(page, 'people');
  await page.getByRole('link', { name: 'Sara' }).click();
  await expect(h1(page, 'Sara')).toBeVisible();
  await page.getByRole('link', { name: t('people.edit') }).click();
  await expect(page.locator('#person-name')).toHaveValue('Sara');
});

test('T2: after one event was opened online, another opens offline', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await event(page, 'Wedding');
  await event(page, 'Holiday');
  await more(page, 'events');
  await page.getByRole('link', { name: 'Wedding' }).click();
  await expect(h1(page, 'Wedding')).toBeVisible();
  await goOffline(page);
  await more(page, 'events');
  await page.getByRole('link', { name: 'Holiday' }).click();
  await expect(h1(page, 'Holiday')).toBeVisible();
  await page.getByRole('link', { name: t('event.edit') }).click();
  await expect(page.locator('#event-name')).toHaveValue('Holiday');
});

test.describe('full page loads', () => {
  // Playwright's WebKit drops the app's storage on a full page load (EP-010).
  test.skip(({ browserName }) => browserName === 'webkit', 'WebKit drops storage on a full load');

  /** Opens each record by its older `?id=` address and checks it is rewritten in place. */
  async function opensOlder(page: Page, records: [string, string][]) {
    for (const [href, name] of records) {
      const { pathname } = new URL(href, 'http://localhost');
      const id = paramOf(href, 'id') ?? '';
      await page.goto(`${pathname}?id=${id}`);
      await expect(h1(page, name)).toBeVisible();
      await expect.poll(() => new URL(page.url()).hash).toBe(`#id=${id}`);
      expect(new URL(page.url()).search).toBe('');
    }
  }

  test('older ?id= addresses of a goal and a rule open, rewritten in place', async ({ page }) => {
    await onboard(page, { opening: '1000' });
    await opensOlder(page, [
      [await goal(page, 'Trip'), 'Trip'],
      [await rule(page, 'Rent'), 'Rent'],
    ]);
  });

  test('older ?id= addresses of a person and an event open, rewritten in place', async ({
    page,
  }) => {
    await onboard(page, { opening: '1000' });
    await opensOlder(page, [
      [await person(page, 'Ali'), 'Ali'],
      [await event(page, 'Wedding'), 'Wedding'],
    ]);
  });

  const unknown = '01a24000-0000-7000-8000-000000000000';

  test('a malformed or unknown person, goal or event shows not found', async ({ page }) => {
    await onboard(page, { opening: '1000' });
    for (const [address, message] of [
      ['/person/#id=bad', 'people.error.notFound'],
      [`/person/edit/#id=${unknown}`, 'people.error.notFound'],
      ['/person/edit/#id=bad', 'people.error.notFound'],
      ['/goal/', 'goal.error.notFound'],
      [`/goal/edit/#id=${unknown}`, 'goal.error.notFound'],
      ['/goal/edit/#id=bad', 'goal.error.notFound'],
      [`/event/#id=${unknown}`, 'event.error.notFound'],
      ['/event/edit/#id=bad', 'event.error.notFound'],
    ] as const) {
      await page.goto(address);
      await expect(notFound(page)).toContainText(t(message));
    }
  });

  test('a malformed or unknown template, budget or rule shows not found, with a way to the list', async ({
    page,
  }) => {
    await onboard(page, { opening: '1000' });
    for (const [address, message] of [
      [`/template/#id=${unknown}`, 'tpl.error.notFound'],
      ['/template/#id=bad', 'tpl.error.notFound'],
      ['/budget/edit/#id=bad', 'bud.error.notFound'],
      [`/budget/edit/#id=${unknown}`, 'bud.error.notFound'],
      ['/recurring/#id=bad', 'rec.error.notFound'],
      [`/recurring/#id=${unknown}`, 'rec.error.notFound'],
    ] as const) {
      await page.goto(address);
      await expect(notFound(page)).toContainText(t(message));
    }
    await notFound(page)
      .getByRole('link', { name: t('screen.S20') })
      .click();
    await expect(page.locator('[data-screen-id="S20"]')).toBeVisible();
  });
});
