import type { Locator, Page } from '@playwright/test';
import { translate } from '@expense-planner/ui';
import {
  chooseBudgetCategories,
  expect,
  goOffline,
  onboard,
  paramOf,
  pickCategory,
  pickWallet,
  test,
} from './fixtures.ts';
import { more, tab } from './routes.ts';

// EP-107 PR B2 (ADR-047): people, goals, events, templates, budgets and recurring rules (rows
// 11 to 19 of docs/architecture/ep-107-pr-b-plan.md). When one of these screens moves to another
// record, nothing opened or typed for the first may act on the second, and nothing may act on
// the first while the second is shown. Every case checks what is stored, version numbers
// included, so any write shows.

type Key = Parameters<typeof translate>[1];
const t = (key: Key, params: Record<string, string> = {}) => translate('en', key, params);
const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const save = (page: Page) => page.getByRole('button', { name: t('common.save'), exact: true });

/** The records of these screens, as stored: names, states and versions. */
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
    const state = (r: Record<string, unknown>) =>
      [
        `v${String(r.version)}`,
        r.deletedAt ? 'deleted' : '',
        r.archivedAt ? 'archived' : '',
        r.completedAt ? 'completed' : '',
        r.status === undefined ? '' : String(r.status as string),
        r.pausedUntil ? `until ${String(r.pausedUntil as string)}` : '',
      ]
        .filter((s) => s !== '')
        .join(' ');
    const goals = await all('goals');
    const goal = Object.fromEntries(goals.map((g) => [String(g.id), String(g.name)]));
    const rules = await all('recurring_rules');
    const rule = Object.fromEntries(rules.map((r) => [String(r.id), String(r.title)]));
    const result = {
      people: (await all('people')).map((p) => `${String(p.name)} ${state(p)}`).sort(),
      goals: goals.map((g) => `${String(g.name)} ${state(g)}`).sort(),
      entries: (await all('goal_entries'))
        .map((e) => `${goal[String(e.goalId)] ?? '?'} ${String(e.amountMinor)} ${state(e)}`)
        .sort(),
      events: (await all('events')).map((e) => `${String(e.name)} ${state(e)}`).sort(),
      templates: (await all('templates'))
        .map((r) => `${String(r.title)} ${String(r.amountMinor)} ${state(r)}`)
        .sort(),
      budgets: (await all('budgets'))
        .map((b) => `${String(b.name)} ${String(b.limitMinor)} ${state(b)}`)
        .sort(),
      memberBudgets: (await all('member_budgets'))
        .map((b) => `${String(b.name)} ${String(b.limitMinor)} ${state(b)}`)
        .sort(),
      rules: rules.map((r) => `${String(r.title)} ${state(r)}`).sort(),
      versions: (await all('recurring_rule_versions'))
        .map((v) => rule[String(v.ruleId)] ?? '?')
        .sort(),
      occurrences: (await all('recurring_occurrences'))
        .map((o) => `${rule[String(o.ruleId)] ?? '?'} ${String(o.status)}`)
        .sort(),
      transactions: (await all('transactions')).length,
      entriesInLedger: (await all('ledgerEntries')).length,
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

/** The app's own address of the record shown now (its form, `#id=` or `?id=`, is kept). */
const here = (page: Page) => {
  const url = new URL(page.url());
  return `${url.pathname}${url.search}${url.hash}`;
};

/** The address S12 links to for editing the template `name`. */
async function linkTo(page: Page, name: string) {
  const href = await page
    .locator(`[data-template="${name}"]`)
    .getByRole('link', { name: 'Edit', exact: true })
    .getAttribute('href');
  return href ?? '';
}

type Move = 'link' | 'back' | 'address' | 'legacy';
const MOVES: Move[] = ['link', 'back', 'address', 'legacy'];

/** Waits until the screen shows the record `href` names. */
type Shown = (href: string) => Promise<void>;

/** Shows `to`'s screen and then `from`'s, so that both are loaded and Back returns to `to`. */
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
  // An older address reaching the screen within the app: an old reminder, a bookmark.
  if (move === 'legacy') {
    const { pathname, hash } = new URL(to, 'http://localhost');
    await push(page, `${pathname}?${hash.slice(1)}`);
  }
  await shown(to);
}

/** A detail screen whose heading names the record its address names. */
const detail =
  (names: Record<string, string>) =>
  (page: Page): Shown =>
  async (href) => {
    await expect(h1(page, names[paramOf(href, 'id') ?? ''] ?? '?')).toBeVisible();
  };

const byId = (hrefs: Record<string, string>) =>
  Object.fromEntries(Object.entries(hrefs).map(([n, h]) => [paramOf(h, 'id') ?? '', n]));

// ---------------------------------------------------------------------------------------------
// Two of each record
// ---------------------------------------------------------------------------------------------

/**
 * Fills a new record's form and saves it. A background refresh no longer starts the form again
 * (EP-109), so setup does not retry.
 */
async function create(page: Page, fill: () => Promise<void>, submit: Locator, name: string) {
  await fill();
  await submit.click();
  await expect(h1(page, name)).toBeVisible();
}

async function goals(page: Page): Promise<Record<string, string>> {
  await onboard(page, { opening: '5000' });
  const hrefs: Record<string, string> = {};
  for (const name of ['Trip', 'Car']) {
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
      save(page),
      name,
    );
    await setAside(page, '100');
    hrefs[name] = here(page);
  }
  return hrefs;
}

async function setAside(page: Page, amount: string) {
  const form = page.getByTestId('goal-entry-form');
  const before = await page.getByTestId('goal-entry').count();
  await form.getByLabel(t('goal.entry.amount')).fill(amount);
  await form.getByRole('button', { name: t('goal.entry.save') }).click();
  await expect(page.getByTestId('goal-entry')).toHaveCount(before + 1);
}

async function rules(page: Page): Promise<Record<string, string>> {
  await onboard(page, { opening: '5000' });
  const hrefs: Record<string, string> = {};
  for (const title of ['Rent', 'Gym']) {
    await tab(page, 'more');
    await page.getByRole('link', { name: 'Recurring transactions' }).click();
    await page.getByRole('link', { name: 'Add recurring rule' }).click();
    await page.getByLabel('Title').fill(title);
    await page.getByLabel('Amount').fill('100');
    await pickCategory(page, 'Groceries', 'rule-category');
    await page.getByRole('radio', { name: 'Monthly' }).click();
    await save(page).click();
    await expect(page.getByTestId('rule-detail')).toBeVisible();
    await expect(h1(page, title)).toBeVisible();
    hrefs[title] = here(page);
  }
  return hrefs;
}

async function people(page: Page): Promise<Record<string, string>> {
  await onboard(page, { opening: '5000' });
  const hrefs: Record<string, string> = {};
  for (const name of ['Ali', 'Sara']) {
    await more(page, 'people');
    await page
      .getByRole('link', { name: t('people.add') })
      .first()
      .click();
    await create(
      page,
      () => page.getByLabel(t('people.name'), { exact: true }).fill(name),
      page.getByRole('button', { name: t('people.save') }),
      name,
    );
    hrefs[name] = here(page);
  }
  return hrefs;
}

async function events(page: Page): Promise<Record<string, string>> {
  await onboard(page, { opening: '5000' });
  const hrefs: Record<string, string> = {};
  for (const name of ['Wedding', 'Holiday']) {
    await more(page, 'events');
    await page.locator('main a[href="/event/edit/"]').first().click();
    await create(
      page,
      async () => {
        await page.getByLabel(t('event.name')).fill(name);
        await page.getByLabel(t('event.startDate')).fill('2000-01-01');
      },
      save(page),
      name,
    );
    hrefs[name] = here(page);
  }
  return hrefs;
}

async function templates(page: Page): Promise<Record<string, string>> {
  await onboard(page, { opening: '5000' });
  for (const [title, amount] of [
    ['Coffee', '15'],
    ['Lunch', '40'],
  ] as const) {
    await more(page, 'templates');
    await page.getByRole('link', { name: 'Add template' }).first().click();
    await page.getByLabel('Title').fill(title);
    await pickWallet(page, 'Cash', 'template-wallet');
    await page.getByLabel('Default amount (optional)').fill(amount);
    await save(page).click();
    await expect(page.locator(`[data-template="${title}"]`)).toBeVisible();
  }
  return { Coffee: await linkTo(page, 'Coffee'), Lunch: await linkTo(page, 'Lunch') };
}

async function budgets(page: Page): Promise<Record<string, string>> {
  await onboard(page, { opening: '5000' });
  for (const [name, category] of [
    ['Food', 'Groceries'],
    ['Fun', 'Dining out'],
  ] as const) {
    await tab(page, 'budget');
    await page.getByRole('link', { name: 'Create budget' }).first().click();
    await page.getByLabel('Name').fill(name);
    await page.getByLabel('Monthly limit').fill('500');
    await chooseBudgetCategories(page, [category]);
    await save(page).click();
    await expect(page.locator(`[data-budget="${name}"]`)).toBeVisible();
  }
  const hrefs: Record<string, string> = {};
  for (const name of ['Food', 'Fun']) {
    const href = await page
      .locator(`[data-budget="${name}"] a[href*="/budget/edit/"]`)
      .first()
      .getAttribute('href');
    hrefs[name] = href ?? '';
  }
  return hrefs;
}

/** EP-040: two member budgets for one person, Food and Fun; their form addresses. */
async function memberBudgets(page: Page): Promise<Record<string, string>> {
  await onboard(page, { opening: '5000' });
  await more(page, 'people');
  await page.getByRole('link', { name: t('people.add') }).click();
  await page.getByLabel(t('people.name'), { exact: true }).fill('Sara');
  await save(page).click();
  await expect(h1(page, 'Sara')).toBeVisible();
  for (const name of ['Food', 'Fun']) {
    await tab(page, 'budget');
    // EP-118: S08's budgets load above this link and push it down 224 px. Wait for S08 itself
    // (the tab click returns while the last screen is still shown), then until nothing on it is
    // loading, or the click can land on the section instead of the link.
    await expect(page.locator('[data-screen-id="S08"]')).toBeVisible();
    await expect(page.locator('main [role="status"]')).toHaveCount(0);
    await page.getByRole('link', { name: t('member.add') }).click();
    await page.locator('#member-person').selectOption({ label: 'Sara' });
    await page.locator('#member-name').fill(name);
    await page.locator('#member-amount').fill('100');
    await save(page).click();
    await expect(
      page.locator(`[data-testid="member-budget-card"][data-budget="${name}"]`),
    ).toBeVisible();
  }
  const hrefs: Record<string, string> = {};
  for (const name of ['Food', 'Fun']) {
    const href = await page
      .locator(
        `[data-testid="member-budget-card"][data-budget="${name}"] a[href*="/budget/member/"]`,
      )
      .last()
      .getAttribute('href');
    hrefs[name] = href ?? '';
  }
  return hrefs;
}

// ---------------------------------------------------------------------------------------------
// Row 13, S28 goal detail: money and deletes, the four moves (ADR-047, points 1 and 2)
// ---------------------------------------------------------------------------------------------

const GOAL_DIALOGS: Record<
  string,
  { open: (page: Page) => Promise<void>; shown: (page: Page) => Locator }
> = {
  'delete goal': {
    open: (page) => page.getByTestId('goal-delete').click(),
    shown: (page) => page.getByRole('alertdialog'),
  },
  'delete set-aside entry': {
    open: (page) =>
      page
        .getByTestId('goal-entry')
        .first()
        .getByRole('button', { name: t('goal.entry.delete') })
        .click(),
    shown: (page) => page.getByRole('alertdialog'),
  },
};

for (const [name, dialog] of Object.entries(GOAL_DIALOGS)) {
  for (const move of MOVES) {
    test(`S28 ${name} opened on Trip does not survive a move to Car (${move})`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      const hrefs = await goals(page);
      const shown = detail(byId(hrefs))(page);
      await arrive(page, hrefs.Trip ?? '', hrefs.Car ?? '', shown);
      const before = await stored(page);
      await dialog.open(page);
      await expect(dialog.shown(page)).toBeVisible();
      await leave(page, move, hrefs.Car ?? '', shown);
      await expect(dialog.shown(page)).toHaveCount(0);
      expect(await stored(page)).toEqual(before);
    });
  }
}

for (const move of MOVES) {
  test(`S28 an amount typed to set aside for Trip is not saved on Car (${move})`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const hrefs = await goals(page);
    const shown = detail(byId(hrefs))(page);
    await arrive(page, hrefs.Trip ?? '', hrefs.Car ?? '', shown);
    const before = await stored(page);
    await page.locator('#goal-entry-amount').fill('77');
    await leave(page, move, hrefs.Car ?? '', shown);
    await expect(page.locator('#goal-entry-amount')).toHaveValue('');
    expect(await stored(page)).toEqual(before);
  });
}

test('S28 delete confirmed after Back deletes Car only', async ({ page }) => {
  test.setTimeout(90_000);
  const hrefs = await goals(page);
  const shown = detail(byId(hrefs))(page);
  await arrive(page, hrefs.Trip ?? '', hrefs.Car ?? '', shown);
  await page.getByTestId('goal-delete').click();
  await leave(page, 'back', hrefs.Car ?? '', shown);
  await page.getByTestId('goal-delete').click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: t('goal.delete') })
    .click();
  await expect(page.locator('[data-screen-id="S28"] [data-testid="goal-row"]')).toHaveCount(1);
  const after = await stored(page);
  expect(after.goals).toEqual(['Car v1 deleted', 'Trip v0']);
});

test('S28 offline: a delete opened on Trip does not follow Back to Car', async ({ page }) => {
  test.setTimeout(90_000);
  const hrefs = await goals(page);
  const shown = detail(byId(hrefs))(page);
  await goOffline(page);
  await arrive(page, hrefs.Trip ?? '', hrefs.Car ?? '', shown);
  const before = await stored(page);
  await page.getByTestId('goal-delete').click();
  await leave(page, 'back', hrefs.Car ?? '', shown);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(await stored(page)).toEqual(before);
});

test('S28 rapid moves with deletes opened on the way: screen matches address, nothing written', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const hrefs = await goals(page);
  const names = byId(hrefs);
  const before = await stored(page);
  for (let i = 0; i < 8; i++) {
    const name = i % 2 === 0 ? 'Trip' : 'Car';
    await push(page, hrefs[name] ?? '');
    if (i % 2 === 0) {
      // The move has landed. When the screen never left this record (the other was passed
      // through too fast to render), its own confirmation may still be open: open one only if
      // none is.
      await expect.poll(() => paramOf(page.url(), 'id')).toBe(paramOf(hrefs[name] ?? '', 'id'));
      await expect(h1(page, name)).toBeVisible();
      if ((await page.getByRole('alertdialog').count()) > 0) continue;
      await page.getByTestId('goal-delete').first().click();
    }
  }
  await push(page, hrefs.Trip ?? '');
  await push(page, hrefs.Car ?? '');
  await expect
    .poll(async () => {
      const name = names[paramOf(page.url(), 'id') ?? ''] ?? '?';
      return (await h1(page, name).count()) === 1 ? 'matches' : `address ${name}, screen differs`;
    })
    .toBe('matches');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(await stored(page)).toEqual(before);
});

test('S28 a double tap on Save sets aside one amount', async ({ page }) => {
  test.setTimeout(90_000);
  const hrefs = await goals(page);
  await push(page, hrefs.Trip ?? '');
  await expect(h1(page, 'Trip')).toBeVisible();
  await page.locator('#goal-entry-amount').fill('25');
  await page
    .getByTestId('goal-entry-form')
    .getByRole('button', { name: t('goal.entry.save') })
    .dblclick();
  await expect(page.getByTestId('goal-entry')).toHaveCount(2);
  expect((await stored(page)).entries).toEqual(['Car 10000 v0', 'Trip 10000 v0', 'Trip 2500 v0']);
});

// ---------------------------------------------------------------------------------------------
// Row 19, S20 rule detail: stop, delete and pause, the four moves; Duplicate and Back
// ---------------------------------------------------------------------------------------------

const RULE_DIALOGS: Record<
  string,
  { open: (page: Page) => Promise<void>; shown: (page: Page) => Locator }
> = {
  stop: {
    open: (page) => page.getByRole('button', { name: t('rec.stop'), exact: true }).click(),
    shown: (page) => page.getByRole('alertdialog'),
  },
  delete: {
    open: (page) => page.getByRole('button', { name: t('rec.delete'), exact: true }).click(),
    shown: (page) => page.getByRole('alertdialog'),
  },
  pause: {
    open: async (page) => {
      await page.getByRole('button', { name: t('rec.pause'), exact: true }).click();
      await page.getByLabel(t('rec.pauseUntil')).fill('2099-01-01');
    },
    shown: (page) => page.getByTestId('pause-form'),
  },
};

for (const [name, dialog] of Object.entries(RULE_DIALOGS)) {
  for (const move of MOVES) {
    test(`S20 ${name} opened on Rent does not survive a move to Gym (${move})`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      const hrefs = await rules(page);
      const shown = detail(byId(hrefs))(page);
      await arrive(page, hrefs.Rent ?? '', hrefs.Gym ?? '', shown);
      const before = await stored(page);
      await dialog.open(page);
      await expect(dialog.shown(page)).toBeVisible();
      await leave(page, move, hrefs.Gym ?? '', shown);
      await expect(dialog.shown(page)).toHaveCount(0);
      expect(await stored(page)).toEqual(before);
    });
  }
}

test('S20 Duplicate then Back: the original is shown and a stop then stops it only', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const hrefs = await rules(page);
  await push(page, hrefs.Rent ?? '');
  await expect(h1(page, 'Rent')).toBeVisible();
  await page.getByRole('button', { name: t('rec.duplicate'), exact: true }).click();
  await expect.poll(() => paramOf(page.url(), 'id')).not.toBe(paramOf(hrefs.Rent ?? '', 'id'));
  await expect(h1(page, 'Rent')).toBeVisible();
  const copy = paramOf(page.url(), 'id');
  await page.goBack();
  await expect.poll(() => paramOf(page.url(), 'id')).toBe(paramOf(hrefs.Rent ?? '', 'id'));
  await page.getByRole('button', { name: t('rec.stop'), exact: true }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: t('rec.stop') })
    .click();
  await expect(page.getByTestId('rule-status')).toContainText('Stopped');
  const after = await stored(page);
  expect(after.rules.filter((r) => r.startsWith('Rent'))).toEqual([
    'Rent v0 active',
    'Rent v1 stopped',
  ]);
  expect(copy).not.toBeNull();
});

test('S20 stop confirmed after Back stops Gym only', async ({ page }) => {
  test.setTimeout(90_000);
  const hrefs = await rules(page);
  const shown = detail(byId(hrefs))(page);
  await arrive(page, hrefs.Rent ?? '', hrefs.Gym ?? '', shown);
  await page.getByRole('button', { name: t('rec.stop'), exact: true }).click();
  await leave(page, 'back', hrefs.Gym ?? '', shown);
  await page.getByRole('button', { name: t('rec.stop'), exact: true }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: t('rec.stop') })
    .click();
  await expect(page.getByTestId('rule-status')).toContainText('Stopped');
  expect((await stored(page)).rules).toEqual(['Gym v1 stopped', 'Rent v0 active']);
});

test('S20 offline: a stop opened on Rent does not follow Back to Gym', async ({ page }) => {
  test.setTimeout(90_000);
  const hrefs = await rules(page);
  const shown = detail(byId(hrefs))(page);
  await goOffline(page);
  await arrive(page, hrefs.Rent ?? '', hrefs.Gym ?? '', shown);
  const before = await stored(page);
  await RULE_DIALOGS.stop?.open(page);
  await leave(page, 'back', hrefs.Gym ?? '', shown);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(await stored(page)).toEqual(before);
});

test('S20 rapid moves with stops opened on the way: screen matches address, nothing written', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const hrefs = await rules(page);
  const names = byId(hrefs);
  const before = await stored(page);
  for (let i = 0; i < 8; i++) {
    const name = i % 2 === 0 ? 'Rent' : 'Gym';
    await push(page, hrefs[name] ?? '');
    if (i % 2 === 0) {
      // The move has landed. When the screen never left this record (the other was passed
      // through too fast to render), its own confirmation may still be open: open one only if
      // none is.
      await expect.poll(() => paramOf(page.url(), 'id')).toBe(paramOf(hrefs[name] ?? '', 'id'));
      await expect(h1(page, name)).toBeVisible();
      if ((await page.getByRole('alertdialog').count()) > 0) continue;
      await page
        .getByRole('button', { name: t('rec.stop'), exact: true })
        .first()
        .click();
    }
  }
  await push(page, hrefs.Rent ?? '');
  await push(page, hrefs.Gym ?? '');
  await expect
    .poll(async () => {
      const name = names[paramOf(page.url(), 'id') ?? ''] ?? '?';
      return (await h1(page, name).count()) === 1 ? 'matches' : `address ${name}, screen differs`;
    })
    .toBe('matches');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(await stored(page)).toEqual(before);
});

test('S20 a double tap on Duplicate makes one copy', async ({ page }) => {
  test.setTimeout(90_000);
  const hrefs = await rules(page);
  await push(page, hrefs.Rent ?? '');
  await expect(h1(page, 'Rent')).toBeVisible();
  await page.getByRole('button', { name: t('rec.duplicate'), exact: true }).dblclick();
  await expect.poll(() => paramOf(page.url(), 'id')).not.toBe(paramOf(hrefs.Rent ?? '', 'id'));
  await expect(h1(page, 'Rent')).toBeVisible();
  expect((await stored(page)).rules).toEqual(['Gym v0 active', 'Rent v0 active', 'Rent v0 active']);
});

// ---------------------------------------------------------------------------------------------
// Rows 11, 12 and 14 to 18: one move each (B2)
// ---------------------------------------------------------------------------------------------

test('S14 an archive opened on Ali does not survive Back to Sara', async ({ page }) => {
  test.setTimeout(90_000);
  const hrefs = await people(page);
  const shown = detail(byId(hrefs))(page);
  await arrive(page, hrefs.Ali ?? '', hrefs.Sara ?? '', shown);
  const before = await stored(page);
  await page.getByRole('button', { name: t('people.archive') }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await leave(page, 'back', hrefs.Sara ?? '', shown);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(await stored(page)).toEqual(before);
});

test('S29 a delete opened on Wedding does not survive Back to Holiday', async ({ page }) => {
  test.setTimeout(90_000);
  const hrefs = await events(page);
  const shown = detail(byId(hrefs))(page);
  await arrive(page, hrefs.Wedding ?? '', hrefs.Holiday ?? '', shown);
  const before = await stored(page);
  await page.getByTestId('event-delete').click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await leave(page, 'back', hrefs.Holiday ?? '', shown);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(await stored(page)).toEqual(before);
});

/** A form opened on `href`, with its name field showing that record's name. */
const formOf =
  (field: string, names: Record<string, string>) =>
  (page: Page): Shown =>
  async (href) => {
    await expect.poll(() => paramOf(page.url(), 'id')).toBe(paramOf(href, 'id'));
    await expect(page.locator(field)).toHaveValue(names[paramOf(href, 'id') ?? ''] ?? '?');
  };

const FORMS: {
  screen: string;
  make: (page: Page) => Promise<Record<string, string>>;
  form: (href: string) => string;
  field: string;
}[] = [
  {
    screen: 'S14 person',
    make: people,
    form: (h) => h.replace(/^\/person\//, '/person/edit/'),
    field: '#person-name',
  },
  {
    screen: 'S28 goal',
    make: goals,
    form: (h) => h.replace(/^\/goal\//, '/goal/edit/'),
    field: '#goal-name',
  },
  {
    screen: 'S29 event',
    make: events,
    form: (h) => h.replace(/^\/event\//, '/event/edit/'),
    field: '#event-name',
  },
  { screen: 'S13 template', make: templates, form: (h) => h, field: '#template-title' },
  { screen: 'S09 budget', make: budgets, form: (h) => h, field: '#budget-name' },
  { screen: 'S08 member budget', make: memberBudgets, form: (h) => h, field: '#member-name' },
];

// EP-040, the member budget form: Archive is bound to the budget its confirmation opened on.
for (const move of MOVES) {
  test(`S08 member budget archive opened on Food does not survive a move to Fun (${move})`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const hrefs = await memberBudgets(page);
    const shown = formOf('#member-name', byId(hrefs))(page);
    await arrive(page, hrefs.Food ?? '', hrefs.Fun ?? '', shown);
    const before = await stored(page);
    await page.getByRole('button', { name: t('member.archive') }).click();
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await leave(page, move, hrefs.Fun ?? '', shown);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    expect(await stored(page)).toEqual(before);
  });
}

for (const spec of FORMS) {
  test(`${spec.screen} form typed for one record starts fresh on another, nothing written`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const made = await spec.make(page);
    const [first, second] = Object.keys(made) as [string, string];
    const hrefs = {
      [first]: spec.form(made[first] ?? ''),
      [second]: spec.form(made[second] ?? ''),
    };
    const shown = formOf(spec.field, byId(hrefs))(page);
    await arrive(page, hrefs[first] ?? '', hrefs[second] ?? '', shown);
    const before = await stored(page);
    await page.locator(spec.field).fill('Typed for the first');
    await leave(page, 'link', hrefs[second] ?? '', shown);
    await expect(page.getByRole('alert').filter({ hasText: 'cancelled' })).toHaveCount(0);
    expect(await stored(page)).toEqual(before);
  });
}
