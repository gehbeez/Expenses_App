import { describe, expect, it } from 'vitest';
import {
  TemplateError,
  archiveCategory,
  archivedTemplateList,
  restoreTemplateById,
  setTemplateArchived,
  setTemplateFavourite,
  archiveWallet,
  createCategory,
  createWallet,
  deleteTemplate,
  duplicateTemplate,
  openTemplateEditor,
  openTransactionEditor,
  saveTemplate,
  saveTransaction,
  templateFormOf,
  templateList,
  walletDetail,
  type TemplateForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xb000;
const key = () => uuid(n++);

async function setup() {
  const ctx = await onboardedProfile();
  const cash = await createWallet(
    ctx.deps,
    ctx.active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '1000' },
    key(),
  );
  const bank = await createWallet(
    ctx.deps,
    ctx.active,
    { name: 'Bank', type: 'bank', currency: 'SAR', openingBalance: '0' },
    key(),
  );
  const editor = await openTemplateEditor(ctx.active, null);
  const groceries = editor.categories.expense.find((o) => o.category.seedKey === 'groceries')!;
  const form = (over: Partial<TemplateForm>): TemplateForm => ({
    ...editor.form,
    title: 'Weekly groceries',
    amount: '250',
    walletId: cash.id,
    categoryId: groceries.category.id,
    priority: 'essential',
    ...over,
  });
  const make = (over: Partial<TemplateForm> = {}) =>
    saveTemplate(ctx.deps, ctx.active, editor, form(over));
  return { ...ctx, cash, bank, groceries, form, make };
}

const ledgerSize = async (active: Awaited<ReturnType<typeof setup>>['active'], walletId: string) =>
  (await walletDetail(active, walletId)).history.length;

async function problemOf(work: Promise<unknown>) {
  try {
    await work;
    return null;
  } catch (error) {
    return error instanceof TemplateError ? error.problem : `unexpected ${String(error)}`;
  }
}

describe('S12/S13 templates (EP-015, FR-005)', () => {
  it('fills S04 dated now and posts nothing until the user saves; one save, one transaction', async () => {
    const { deps, active, cash, groceries, make } = await setup();
    const template = await make();
    const before = await ledgerSize(active, cash.id);
    const editor = await openTransactionEditor(deps, active, {
      action: 'create',
      templateId: template.id,
    });
    expect(await ledgerSize(active, cash.id)).toBe(before); // filling never posts
    expect(editor.template).toEqual({ id: template.id, title: 'Weekly groceries', replaced: [] });
    expect(editor.form).toMatchObject({
      type: 'expense',
      amount: '250.00',
      walletId: cash.id,
      categoryId: groceries.category.id,
      priority: 'essential',
    });
    expect(editor.prefilledLocalDateTime).not.toBeNull();
    expect(editor.form.localDateTime).toBe(editor.prefilledLocalDateTime);
    const formKey = key();
    const ref = await saveTransaction(deps, active, editor, editor.form, formKey);
    const again = await saveTransaction(deps, active, editor, editor.form, formKey); // retry
    expect(again).toEqual(ref);
    expect(await ledgerSize(active, cash.id)).toBe(before + 1);
    const [listed] = await templateList(active, { text: '', sort: 'recent', type: null });
    expect(listed?.template.useCount).toBe(1);
  });

  it('asks for a replacement when a default wallet or category is archived', async () => {
    const { deps, active, cash, make, groceries } = await setup();
    const template = await make();
    await archiveWallet(deps, active, cash);
    await archiveCategory(deps, active, groceries.category);
    const editor = await openTransactionEditor(deps, active, {
      action: 'create',
      templateId: template.id,
    });
    expect(editor.template?.replaced).toEqual(['wallet', 'category']);
    expect(editor.form.walletId).toBe('');
    expect(editor.form.categoryId).toBe('');
    expect(editor.form.amount).toBe(''); // no wallet, so no currency for the amount
  });

  it('editing or deleting a template never changes transactions made from it', async () => {
    const { deps, active, make, form } = await setup();
    const template = await make();
    const editor = await openTransactionEditor(deps, active, {
      action: 'create',
      templateId: template.id,
    });
    const ref = await saveTransaction(deps, active, editor, editor.form, key());
    const before = await active.session.transactions.get(ref.id);
    const reopened = await openTemplateEditor(active, template.id);
    const updated = await saveTemplate(deps, active, reopened, form({ amount: '999' }));
    expect(updated.amountMinor).toBe(99900);
    await deleteTemplate(deps, active, updated);
    expect(await active.session.transactions.get(ref.id)).toEqual(before);
  });

  it('validates titles, amounts and wallets', async () => {
    const { make, bank } = await setup();
    expect(await problemOf(make({ title: '  ' }))).toBe('title');
    expect(await problemOf(make({ title: 'x'.repeat(81) }))).toBe('title');
    expect(await problemOf(make({ amount: '1.234' }))).toBe('amount');
    expect(await problemOf(make({ walletId: '' }))).toBe('wallet'); // amount needs a currency
    expect(await problemOf(make({ walletId: '', amount: '' }))).toBeNull();
    expect(
      await problemOf(make({ type: 'transfer', destinationWalletId: bank.id, fee: 'abc' })),
    ).toBe('fee');
  });

  it('searches by title and note, filters by type, sorts by name or recent use, duplicates', async () => {
    const { deps, active, make, bank } = await setup();
    const groceries = await make();
    await make({ title: 'Rent', note: 'Apartment', amount: '3000' });
    await make({
      title: 'Savings',
      type: 'transfer',
      destinationWalletId: bank.id,
      categoryId: '',
      priority: null,
    });
    const list = (q: Partial<{ text: string; sort: 'recent' | 'name'; type: null | 'transfer' }>) =>
      templateList(active, { text: '', sort: 'name', type: null, ...q }).then((r) =>
        r.map((s) => s.template.title),
      );
    expect(await list({})).toEqual(['Rent', 'Savings', 'Weekly groceries']);
    expect(await list({ text: 'apartment' })).toEqual(['Rent']);
    expect(await list({ type: 'transfer' })).toEqual(['Savings']);
    const editor = await openTransactionEditor(deps, active, {
      action: 'create',
      templateId: groceries.id,
    });
    await saveTransaction(deps, active, editor, editor.form, key());
    expect((await list({ sort: 'recent' }))[0]).toBe('Weekly groceries');
    const copy = await duplicateTemplate(deps, active, groceries, 'Weekly groceries (copy)');
    expect(copy.useCount).toBe(0);
    expect(copy.amountMinor).toBe(groceries.amountMinor);
    const summaries = await templateList(active, { text: 'copy', sort: 'name', type: null });
    expect(summaries[0]).toMatchObject({
      walletName: 'Cash',
      categoryName: 'Groceries',
      currency: 'SAR',
    });
  });

  it('"Save as template" takes the S04 form without its date, with subcategories kept', async () => {
    const { deps, active, cash } = await setup();
    const food = await createCategory(deps, active, {
      kind: 'expense',
      name: 'Food & dining',
      parentId: null,
      icon: null,
      color: null,
    });
    const coffee = await createCategory(deps, active, {
      kind: 'expense',
      name: 'Coffee shops',
      parentId: food.id,
      icon: null,
      color: null,
    });
    const editor = await openTransactionEditor(deps, active, { action: 'create' });
    const form = { ...editor.form, amount: '18', walletId: cash.id, categoryId: coffee.id };
    const templateForm = templateFormOf(form, 'Coffee');
    expect(templateForm).not.toHaveProperty('localDateTime');
    const saved = await saveTemplate(
      deps,
      active,
      { template: null, wallets: editor.wallets },
      templateForm,
    );
    expect(saved.categoryId).toBe(coffee.id);
    const [summary] = await templateList(active, { text: 'coffee', sort: 'name', type: null });
    expect(summary?.categoryName).toBe('Food & dining › Coffee shops');
  });
});

describe('S12 archive and favourites (EP-065, Batch 7 D3 to D6)', () => {
  const titles = (r: { template: { title: string } }[]) => r.map((s) => s.template.title);

  it('lists favourites first under both sorts, and archived templates only in their section', async () => {
    const { deps, active, make } = await setup();
    const rent = await make({ title: 'Rent', note: 'Apartment', amount: '3000' });
    const coffee = await make({ title: 'Coffee', amount: '15' });
    const water = await make({ title: 'Water bill', amount: '90' });
    const lunch = await make({ title: 'Lunch', amount: '40' });
    const q = (over: Partial<{ text: string; sort: 'recent' | 'name' }> = {}) => ({
      text: '',
      sort: 'name' as const,
      type: null,
      ...over,
    });
    await setTemplateFavourite(deps, active, water, true);
    await setTemplateFavourite(deps, active, rent, true);
    expect(titles(await templateList(active, q()))).toEqual([
      'Rent',
      'Water bill',
      'Coffee',
      'Lunch',
    ]);
    // Recent use within each group: Lunch used, so it leads the others.
    const editor = await openTransactionEditor(deps, active, {
      action: 'create',
      templateId: lunch.id,
    });
    await saveTransaction(deps, active, editor, editor.form, key());
    expect(titles(await templateList(active, q({ sort: 'recent' })))).toEqual([
      'Rent',
      'Water bill',
      'Lunch',
      'Coffee',
    ]);
    await setTemplateArchived(deps, active, coffee, true);
    expect(titles(await templateList(active, q()))).toEqual(['Rent', 'Water bill', 'Lunch']);
    expect(titles(await archivedTemplateList(active, q()))).toEqual(['Coffee']);
    expect(titles(await archivedTemplateList(active, q({ text: 'rent' })))).toEqual([]);
    expect(titles(await archivedTemplateList(active, { ...q(), type: 'income' }))).toEqual([]);
  });

  it('archives, restores and stars without posting or changing usage; repeats write nothing', async () => {
    const { deps, active, make, cash } = await setup();
    const t = await make();
    const editor = await openTransactionEditor(deps, active, {
      action: 'create',
      templateId: t.id,
    });
    await saveTransaction(deps, active, editor, editor.form, key());
    const entries = await ledgerSize(active, cash.id);
    const used = (await templateList(active, { text: '', sort: 'name', type: null }))[0]!.template;
    const archived = await setTemplateArchived(deps, active, used, true);
    expect(archived.archivedAt).toEqual(expect.any(String));
    expect(archived).toMatchObject({ useCount: 1, lastUsedAt: used.lastUsedAt });
    const again = await setTemplateArchived(deps, active, archived, true);
    expect(again.version).toBe(archived.version);
    const starred = await setTemplateFavourite(deps, active, archived, true);
    expect((await setTemplateFavourite(deps, active, starred, true)).version).toBe(starred.version);
    const restored = await restoreTemplateById(deps, active, t.id);
    expect(restored).toMatchObject({ archivedAt: null, favourite: true, useCount: 1 });
    expect(await ledgerSize(active, cash.id)).toBe(entries);
    // A stale copy is refused, as with any template edit.
    expect(await problemOf(setTemplateFavourite(deps, active, starred, false))).toBe('conflict');
    // Delete stays available for an archived template (D5).
    const gone = await setTemplateArchived(deps, active, restored, true);
    await deleteTemplate(deps, active, gone);
    expect(await archivedTemplateList(active, { text: '', sort: 'name', type: null })).toEqual([]);
  });

  it('an old link to an archived template still fills S04, and says it is archived', async () => {
    const { deps, active, make } = await setup();
    const t = await setTemplateArchived(deps, active, await make(), true);
    const editor = await openTransactionEditor(deps, active, {
      action: 'create',
      templateId: t.id,
    });
    expect(editor.template).toMatchObject({ id: t.id, archived: true });
    expect(editor.form.amount).toBe('250.00');
    await restoreTemplateById(deps, active, t.id);
    const again = await openTransactionEditor(deps, active, { action: 'create', templateId: t.id });
    expect(again.template?.archived).toBeUndefined();
  });
});
