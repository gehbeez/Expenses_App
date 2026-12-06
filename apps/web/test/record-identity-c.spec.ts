import type { Page } from '@playwright/test';
import { expect, goOffline, onboard, paramOf, pickCategory, tab, test } from './fixtures.ts';
import { more } from './routes.ts';

// EP-107 PR C (ADR-047): S04 with its refund form, and the S20 rule editor (rows 3 and 20 of
// docs/architecture/ep-107-plan.md). When one of these forms moves to another record or request,
// nothing typed for the first may be saved on the second, and nothing may be saved on the first
// while the second is shown. Every case checks what is stored, versions included, so any write
// shows. The clock is fixed at 4 Nov 2026, 10:00 in Riyadh, so a daily rule starting that day is
// due (as in recurring.spec.ts).

test.use({ timezoneId: 'Asia/Riyadh' });

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-04T10:00:00+03:00') });
});

const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true });

/** The records of these forms, as stored: amounts, titles, states and versions. */
async function stored(page: Page) {
  return page.evaluate(async () => {
    const profile = String(window.localStorage.getItem('ep.activeProfileId'));
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(`expense-planner-${profile}`);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error('cannot open'));
    });
    const all = (store: string) =>
      new Promise<Record<string, unknown>[]>((resolve, reject) => {
        const request = db.transaction(store).objectStore(store).getAll();
        request.onsuccess = () => resolve(request.result as Record<string, unknown>[]);
        request.onerror = () => reject(new Error(store));
      });
    const rules = await all('recurring_rules');
    const rule = Object.fromEntries(rules.map((r) => [String(r.id), String(r.title)]));
    const result = {
      transactions: (await all('transactions'))
        .map((r) => `${String(r.amountMinor)} ${String(r.status)} v${String(r.version)}`)
        .sort(),
      refunds: (await all('refunds'))
        .map((r) => `${String(r.amountMinor)} ${String(r.status)} v${String(r.version)}`)
        .sort(),
      rules: rules.map((r) => `${String(r.title)} v${String(r.version)}`).sort(),
      versions: (await all('recurring_rule_versions'))
        .map(
          (v) =>
            `${rule[String(v.ruleId)] ?? '?'} ${String((v.defaults as { amountMinor: number }).amountMinor)}`,
        )
        .sort(),
      occurrences: (await all('recurring_occurrences'))
        .map((o) => `${rule[String(o.ruleId)] ?? '?'} ${String(o.status)}`)
        .sort(),
      ledger: (await all('ledgerEntries')).length,
    };
    db.close();
    return result;
  });
}

/** A move made by the app's router, as a link does. */
const push = (page: Page, href: string) =>
  page.evaluate((to) => {
    (window as unknown as { next: { router: { push: (h: string) => void } } }).next.router.push(to);
  }, href);

const here = (page: Page) => {
  const url = new URL(page.url());
  return `${url.pathname}${url.search}${url.hash}`;
};

/** An edit's save returns to the screen before it (Back), which here may be another form. */
const saved = (page: Page, href: string) => expect.poll(() => here(page)).not.toBe(href);

type Move = 'link' | 'back' | 'address' | 'legacy';
const MOVES: Move[] = ['link', 'back', 'address', 'legacy'];

/** Waits until the form shows the request `href` names. */
type Shown = (href: string) => Promise<void>;

/** Shows `to`'s form and then `from`'s, so that both are loaded and Back returns to `to`. */
async function arrive(page: Page, from: string, to: string, shown: Shown) {
  await push(page, to);
  await shown(to);
  await push(page, from);
  await shown(from);
}

async function leave(page: Page, move: Move, to: string, shown: Shown) {
  if (move === 'link') await push(page, to);
  if (move === 'back') await page.goBack();
  if (move === 'address') {
    await page.evaluate((hash) => {
      window.location.hash = hash;
    }, new URL(to, 'http://localhost').hash);
  }
  // An older address reaching the form within the app: a bookmark, an old link.
  if (move === 'legacy') {
    const { pathname, hash } = new URL(to, 'http://localhost');
    await push(page, `${pathname}?${hash.slice(1)}`);
  }
  await shown(to);
}

/** Adds an expense on S04 and returns its id. */
async function expense(page: Page, amount: string, category: string) {
  await tab(page, 'add');
  await page.getByLabel('Amount').fill(amount);
  await pickCategory(page, category);
  await save(page).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  await expect.poll(() => paramOf(page.url(), 'id')).not.toBeNull();
  return paramOf(page.url(), 'id') ?? '';
}

/** Two expenses, Groceries 10 and Transport 20. */
async function expenses(page: Page) {
  await onboard(page, { opening: '1000' });
  return {
    groceries: await expense(page, '10', 'Groceries'),
    transport: await expense(page, '20', 'Transport'),
  };
}

const editHref = (id: string) => `/add/#edit=transaction%3A${id}`;
const refundOfHref = (id: string) => `/add/#type=refund&of=${id}`;

/** S04 edit shows the record whose amount `amounts` gives for the id in `href`. */
const editShown =
  (page: Page, amounts: Record<string, string>): Shown =>
  async (href) => {
    const ref = paramOf(href, 'edit') ?? '';
    await expect(page.getByRole('heading', { level: 1, name: 'Edit entry' })).toBeVisible();
    await expect(page.getByLabel('Amount')).toHaveValue(amounts[ref.split(':')[1] ?? ''] ?? '?');
  };

/** The refund form shows the expense `href` names, by its category. */
const refundShown =
  (page: Page, categories: Record<string, string>): Shown =>
  async (href) => {
    await expect(page.getByTestId('refund-original')).toContainText(
      categories[paramOf(href, 'of') ?? ''] ?? '?',
    );
  };

async function addRule(page: Page, title: string, amount: string) {
  await more(page, 'recurring');
  await page.getByRole('link', { name: 'Add recurring rule' }).click();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Amount').fill(amount);
  await pickCategory(page, 'Groceries', 'rule-category');
  await page.getByRole('radio', { name: 'Daily' }).click();
  await page.getByLabel('Start date').fill('2026-11-04');
  await save(page).click();
  await expect(page.getByTestId('rule-detail')).toBeVisible();
  return paramOf(page.url(), 'id') ?? '';
}

/** Two confirm-first rules, Rent 100 and Gym 200. */
async function rules(page: Page) {
  await onboard(page, { opening: '1000' });
  return { rent: await addRule(page, 'Rent', '100'), gym: await addRule(page, 'Gym', '200') };
}

const ruleEditHref = (id: string) => `/recurring/edit/#id=${id}`;
const ruleShown =
  (page: Page, titles: Record<string, string>): Shown =>
  async (href) => {
    await expect(
      page.getByRole('heading', { level: 1, name: 'Edit recurring rule' }),
    ).toBeVisible();
    await expect(page.getByLabel('Title')).toHaveValue(titles[paramOf(href, 'id') ?? ''] ?? '?');
  };

for (const move of MOVES) {
  test(`S04 an amount typed on one entry's edit is not saved on another (${move})`, async ({
    page,
  }) => {
    const { groceries, transport } = await expenses(page);
    const shown = editShown(page, { [groceries]: '10.00', [transport]: '20.00' });
    await arrive(page, editHref(groceries), editHref(transport), shown);
    const before = await stored(page);
    await page.getByLabel('Amount').fill('99');
    await leave(page, move, editHref(transport), shown);
    // The form shows Transport as stored; saving it unchanged writes nothing.
    await save(page).click();
    await saved(page, editHref(transport));
    expect(await stored(page)).toEqual(before);
  });

  test(`S04 an amount typed on one refund form is not saved for another expense (${move})`, async ({
    page,
  }) => {
    const { groceries, transport } = await expenses(page);
    const shown = refundShown(page, { [groceries]: 'Groceries', [transport]: 'Transport' });
    await arrive(page, refundOfHref(groceries), refundOfHref(transport), shown);
    const before = await stored(page);
    await page.getByLabel('Amount').fill('5');
    await leave(page, move, refundOfHref(transport), shown);
    await expect(page.getByLabel('Amount')).toHaveValue('');
    await save(page).click();
    await expect(page.getByRole('alert').first()).toBeVisible();
    expect(await stored(page)).toEqual(before);
  });

  test(`S20 a title typed on one rule's editor is not saved on another (${move})`, async ({
    page,
  }) => {
    const { rent, gym } = await rules(page);
    const shown = ruleShown(page, { [rent]: 'Rent', [gym]: 'Gym' });
    await arrive(page, ruleEditHref(rent), ruleEditHref(gym), shown);
    const before = await stored(page);
    await page.getByLabel('Title').fill('Changed');
    await leave(page, move, ruleEditHref(gym), shown);
    await save(page).click();
    await expect(page.getByTestId('rule-detail')).toBeVisible();
    const after = await stored(page);
    expect(after.rules.filter((r) => r.startsWith('Rent'))).toEqual(
      before.rules.filter((r) => r.startsWith('Rent')),
    );
    expect(after.rules.some((r) => r.startsWith('Changed'))).toBe(false);
    expect(after.versions).toEqual(before.versions);
  });
}

test('S04 offline: an amount typed on one entry does not follow a move to another', async ({
  page,
}) => {
  const { groceries, transport } = await expenses(page);
  const shown = editShown(page, { [groceries]: '10.00', [transport]: '20.00' });
  await goOffline(page);
  await arrive(page, editHref(groceries), editHref(transport), shown);
  const before = await stored(page);
  await page.getByLabel('Amount').fill('99');
  await page.goBack();
  await shown(editHref(transport));
  await save(page).click();
  await saved(page, editHref(transport));
  expect(await stored(page)).toEqual(before);
});

test('S04 rapid moves between two edits: the form matches the address, nothing written', async ({
  page,
}) => {
  const { groceries, transport } = await expenses(page);
  const shown = editShown(page, { [groceries]: '10.00', [transport]: '20.00' });
  await push(page, editHref(groceries));
  await shown(editHref(groceries));
  const before = await stored(page);
  for (let i = 0; i < 6; i++) {
    const to = editHref(i % 2 === 0 ? transport : groceries);
    await push(page, to);
    await page.getByLabel('Amount').fill(String(50 + i));
  }
  // The last move was to Groceries; its typed 55 is the only value on screen.
  await expect.poll(() => here(page)).toBe(editHref(groceries));
  await expect(page.getByLabel('Amount')).toHaveValue('55');
  await page.getByRole('button', { name: 'Cancel' }).click();
  expect(await stored(page)).toEqual(before);
});

test('S20 offline: a title typed on one rule does not follow Back to another', async ({ page }) => {
  const { rent, gym } = await rules(page);
  const shown = ruleShown(page, { [rent]: 'Rent', [gym]: 'Gym' });
  await goOffline(page);
  await arrive(page, ruleEditHref(rent), ruleEditHref(gym), shown);
  const before = await stored(page);
  await page.getByLabel('Title').fill('Changed');
  await page.goBack();
  await shown(ruleEditHref(gym));
  await save(page).click();
  await expect(page.getByTestId('rule-detail')).toBeVisible();
  const after = await stored(page);
  expect(after.rules.some((r) => r.startsWith('Changed'))).toBe(false);
  expect(after.versions).toEqual(before.versions);
});

test('S04 confirming an occurrence: an amount typed for Rent is not posted for Gym', async ({
  page,
}) => {
  await rules(page);
  // Returning to the tab runs the catch-up: today's dates of both rules wait for confirmation.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await more(page, 'recurring');
  const link = (title: string) =>
    page.getByRole('link', { name: new RegExp(`Review and confirm ${title}`) });
  await expect(link('Rent')).toBeVisible();
  const rentHref = (await link('Rent').getAttribute('href')) ?? '';
  const gymHref = (await link('Gym').getAttribute('href')) ?? '';
  const shown: Shown = async (href) => {
    await expect(page.getByTestId('from-occurrence')).toContainText(
      href === rentHref ? 'Rent' : 'Gym',
    );
  };
  await arrive(page, rentHref, gymHref, shown);
  await page.getByLabel('Amount').fill('999');
  await page.goBack();
  await shown(gymHref);
  await expect(page.getByLabel('Amount')).toHaveValue('200.00');
  await save(page).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  const after = await stored(page);
  expect(after.occurrences).toEqual(['Gym posted', 'Rent pending']);
  expect(after.transactions).toEqual(['20000 posted v0']);
});

test('S04 a double tap on Save adds one entry', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await tab(page, 'add');
  await page.getByLabel('Amount').fill('10');
  await pickCategory(page, 'Groceries');
  await save(page).dblclick();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  expect((await stored(page)).transactions).toEqual(['1000 posted v0']);
});

test('S04 a double tap on Save on the refund form adds one refund', async ({ page }) => {
  const { groceries } = await expenses(page);
  await push(page, refundOfHref(groceries));
  await page.getByLabel('Amount').fill('4');
  await save(page).dblclick();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  expect((await stored(page)).refunds).toEqual(['400 posted v0']);
});

test('S20 a double tap on Save adds one rule', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await more(page, 'recurring');
  await page.getByRole('link', { name: 'Add recurring rule' }).click();
  await page.getByLabel('Title').fill('Rent');
  await page.getByLabel('Amount').fill('100');
  await pickCategory(page, 'Groceries', 'rule-category');
  await save(page).dblclick();
  await expect(page.getByTestId('rule-detail')).toBeVisible();
  expect((await stored(page)).rules).toEqual(['Rent v0']);
});
