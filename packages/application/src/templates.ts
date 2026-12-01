// S12/S13 transaction templates (EP-015, FR-005). A template only holds defaults: using one
// fills S04 dated now, and nothing is recorded until the user saves there.
import type { HistoryType, Priority, Template, Uuid, Wallet } from '@expense-planner/contracts';
import { normalizeSearchText } from '@expense-planner/domain';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import type { TemplateInputPort } from './ports.ts';
import {
  NOTE_MAX_LENGTH,
  amountText,
  categoryOptionOf,
  categoryOptionsInTreeOrder,
  parsePositiveAmount,
  type CategoryOption,
  type TransactionForm,
} from './transactions.ts';

export const TEMPLATE_TITLE_MAX = 80;

/** The S13 form; amounts are unsigned text in the chosen wallet's currency. */
export interface TemplateForm {
  title: string;
  type: HistoryType;
  amount: string;
  walletId: string;
  destinationWalletId: string;
  destinationAmount: string;
  categoryId: string;
  priority: Priority | null;
  note: string;
  fee: string;
  excludeFromBalance: boolean;
}

export type TemplateField =
  'title' | 'amount' | 'wallet' | 'destinationWallet' | 'destinationAmount' | 'fee' | 'note';

export type TemplateProblem = TemplateField | 'conflict' | 'notFound' | 'upgradeRequired';

export class TemplateError extends Error {
  constructor(
    readonly problem: TemplateProblem,
    message: string,
  ) {
    super(message);
    this.name = 'TemplateError';
  }
}

const codeOf = (error: unknown): unknown =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const code = codeOf(error);
    if (code === 'UPGRADE_REQUIRED') throw new TemplateError('upgradeRequired', String(error));
    if (code === 'VERSION_CONFLICT') throw new TemplateError('conflict', String(error));
    if (code === 'NOT_FOUND') throw new TemplateError('notFound', String(error));
    throw error;
  }
}

export const EMPTY_TEMPLATE_FORM: TemplateForm = Object.freeze({
  title: '',
  type: 'expense',
  amount: '',
  walletId: '',
  destinationWalletId: '',
  destinationAmount: '',
  categoryId: '',
  priority: null,
  note: '',
  fee: '',
  excludeFromBalance: false,
});

/** "Save as template" on S04: the form's defaults, without its date (FR-005). */
export function templateFormOf(form: TransactionForm, title = ''): TemplateForm {
  return {
    title,
    type: form.type,
    amount: form.amount,
    walletId: form.walletId,
    destinationWalletId: form.type === 'transfer' ? form.destinationWalletId : '',
    destinationAmount: form.type === 'transfer' ? form.destinationAmount : '',
    categoryId: form.type === 'transfer' ? '' : form.categoryId,
    priority: form.type === 'expense' ? form.priority : null,
    note: form.note,
    fee: form.type === 'transfer' ? form.fee : '',
    excludeFromBalance: form.type === 'transfer' ? false : form.excludeFromBalance,
  };
}

export function formOfTemplate(t: Template, wallets: readonly Wallet[]): TemplateForm {
  const currency = (id: string | null) => wallets.find((w) => w.id === id)?.currency ?? null;
  const text = (minor: number | null, walletId: string | null) => {
    const c = currency(walletId);
    return minor === null || c === null ? '' : amountText(minor, c);
  };
  return {
    title: t.title,
    type: t.type,
    amount: text(t.amountMinor, t.walletId),
    walletId: t.walletId ?? '',
    destinationWalletId: t.destinationWalletId ?? '',
    destinationAmount: text(t.destinationAmountMinor, t.destinationWalletId),
    categoryId: t.categoryId ?? '',
    priority: t.priority,
    note: t.note ?? '',
    fee: text(t.feeMinor, t.walletId),
    excludeFromBalance: t.excludeFromBalance,
  };
}

/** Checks an S13 form and turns it into stored fields; throws TemplateError. */
export function templateInputOf(form: TemplateForm, wallets: readonly Wallet[]): TemplateInputPort {
  const fail = (field: TemplateField): never => {
    throw new TemplateError(field, `invalid template ${field}`);
  };
  const title = form.title.trim();
  if (title === '' || title.length > TEMPLATE_TITLE_MAX) fail('title');
  if (form.note.length > NOTE_MAX_LENGTH) fail('note');
  const wallet = wallets.find((w) => w.id === form.walletId) ?? null;
  if (form.walletId !== '' && !wallet) fail('wallet');
  const isTransfer = form.type === 'transfer';
  const destination = isTransfer
    ? (wallets.find((w) => w.id === form.destinationWalletId) ?? null)
    : null;
  if (isTransfer && form.destinationWalletId !== '' && !destination) fail('destinationWallet');
  if (isTransfer && destination && wallet && destination.id === wallet.id)
    fail('destinationWallet');
  // An amount needs the wallet's currency (ADR-001).
  const amountOf = (text: string, w: Wallet | null, field: TemplateField) => {
    if (text.trim() === '') return null;
    if (!w) return fail(field === 'destinationAmount' ? 'destinationWallet' : 'wallet');
    return parsePositiveAmount(text, w.currency) ?? fail(field);
  };
  const amountMinor = amountOf(form.amount, wallet, 'amount');
  const crossCurrency =
    isTransfer &&
    wallet !== null &&
    destination !== null &&
    wallet.currency !== destination.currency;
  return {
    title,
    type: form.type,
    amountMinor,
    walletId: wallet?.id ?? null,
    destinationWalletId: destination?.id ?? null,
    destinationAmountMinor: crossCurrency
      ? amountOf(form.destinationAmount, destination, 'destinationAmount')
      : null,
    categoryId: isTransfer || form.categoryId === '' ? null : form.categoryId,
    priority: form.type === 'expense' ? form.priority : null,
    note: form.note.trim() === '' ? null : form.note,
    excludeFromBalance: isTransfer ? false : form.excludeFromBalance,
    feeMinor: isTransfer ? amountOf(form.fee, wallet, 'fee') : null,
  };
}

export interface TemplateSummary {
  template: Template;
  walletName: string | null;
  /** "Main › Sub" (ADR-017). */
  categoryName: string | null;
  /** Currency of the default amount, when there is one. */
  currency: Wallet['currency'] | null;
}

export type TemplateSort = 'recent' | 'name';

export interface TemplateQuery {
  text: string;
  sort: TemplateSort;
  type: HistoryType | null;
}

/**
 * S12: active templates matching the search (title and note) and type. Favourites come first
 * (EP-065, D6); within each group, sorted by recent use (never used last, then by name) or by
 * name. Archived templates are left out, so "Add from template" never offers them.
 */
export function templateList(open: OpenProfile, query: TemplateQuery): Promise<TemplateSummary[]> {
  return summaries(open, query, false);
}

/** S12 "Archived (n)" (EP-065, D4): archived templates, with the same search, type and sort. */
export function archivedTemplateList(
  open: OpenProfile,
  query: TemplateQuery,
): Promise<TemplateSummary[]> {
  return summaries(open, query, true);
}

export const isTemplateArchived = (t: Template): boolean => (t.archivedAt ?? null) !== null;

async function summaries(
  { session, profile }: OpenProfile,
  query: TemplateQuery,
  archived: boolean,
): Promise<TemplateSummary[]> {
  const [templates, wallets, categories] = await Promise.all([
    session.templates.list(),
    session.wallets.list({ includeArchived: true }),
    session.categories.list({ includeArchived: true }),
  ]);
  const byId = new Map(categories.map((c) => [c.id, c]));
  const q = normalizeSearchText(query.text);
  const collator = new Intl.Collator(profile.locale);
  const byName = (a: Template, b: Template) => collator.compare(a.title, b.title);
  const rank = (t: Template) => (t.favourite === true ? 0 : 1);
  return templates
    .filter((t) => isTemplateArchived(t) === archived)
    .filter((t) => query.type === null || t.type === query.type)
    .filter(
      (t) =>
        q === '' ||
        normalizeSearchText(t.title).includes(q) ||
        normalizeSearchText(t.note ?? '').includes(q),
    )
    .sort((a, b) => {
      if (rank(a) !== rank(b)) return rank(a) - rank(b);
      if (query.sort === 'name') return byName(a, b);
      if (a.lastUsedAt !== b.lastUsedAt) {
        if (a.lastUsedAt === null) return 1;
        if (b.lastUsedAt === null) return -1;
        return a.lastUsedAt < b.lastUsedAt ? 1 : -1;
      }
      return byName(a, b);
    })
    .map((template) => {
      const wallet = wallets.find((w) => w.id === template.walletId) ?? null;
      const category = template.categoryId ? byId.get(template.categoryId) : undefined;
      return {
        template,
        walletName: wallet?.name ?? null,
        categoryName: category ? categoryOptionOf(category, byId, profile.locale).fullName : null,
        currency: template.amountMinor === null ? null : (wallet?.currency ?? null),
      };
    });
}

/** What S13 needs: the form, active wallets and category choices. */
export interface TemplateEditor {
  template: Template | null;
  wallets: Wallet[];
  categories: { expense: CategoryOption[]; income: CategoryOption[] };
  form: TemplateForm;
}

export async function openTemplateEditor(
  { session, profile }: OpenProfile,
  templateId: Uuid | null,
  initial: TemplateForm = EMPTY_TEMPLATE_FORM,
): Promise<TemplateEditor> {
  const template = templateId === null ? null : await session.templates.get(templateId);
  if (templateId !== null && !template) throw new TemplateError('notFound', 'no template');
  const wallets = await session.wallets.list({ includeArchived: true });
  const all = await session.categories.list({ includeArchived: true });
  const kept = template?.categoryId ?? null;
  const options = (kind: 'expense' | 'income') =>
    categoryOptionsInTreeOrder(
      all,
      kind,
      profile.locale,
      (c) => c.archivedAt === null || c.id === kept,
    );
  return {
    template,
    // Archived wallets stay listed only when the template already uses them.
    wallets: wallets.filter(
      (w) =>
        w.archivedAt === null ||
        w.id === template?.walletId ||
        w.id === template?.destinationWalletId,
    ),
    categories: { expense: options('expense'), income: options('income') },
    form: template ? formOfTemplate(template, wallets) : { ...initial },
  };
}

/** Creates or updates a template from S13 or "Save as template" on S04. */
export async function saveTemplate(
  deps: AppDeps,
  { session }: OpenProfile,
  editor: Pick<TemplateEditor, 'template' | 'wallets'>,
  form: TemplateForm,
): Promise<Template> {
  const input = templateInputOf(form, editor.wallets);
  const saved = await guarded(() =>
    editor.template
      ? session.templates.update(editor.template.id, input, editor.template.version)
      : session.templates.create(input),
  );
  deps.events.emit(['templates']);
  return saved;
}

/** Copies a template under a new title (S12 "Duplicate"); usage starts again at zero. */
export async function duplicateTemplate(
  deps: AppDeps,
  { session }: OpenProfile,
  template: Template,
  title: string,
): Promise<Template> {
  const copy = await guarded(() =>
    session.templates.create({
      title: title.trim().slice(0, TEMPLATE_TITLE_MAX),
      type: template.type,
      amountMinor: template.amountMinor,
      walletId: template.walletId,
      destinationWalletId: template.destinationWalletId,
      destinationAmountMinor: template.destinationAmountMinor,
      categoryId: template.categoryId,
      priority: template.priority,
      note: template.note,
      excludeFromBalance: template.excludeFromBalance,
      feeMinor: template.feeMinor,
    }),
  );
  deps.events.emit(['templates']);
  return copy;
}

/**
 * EP-065: archive (true) or restore (false) from S12 or S13. Posts nothing and changes no
 * transaction or rule; a rule made from the template keeps its copied defaults.
 */
export async function setTemplateArchived(
  deps: AppDeps,
  { session }: OpenProfile,
  t: Template,
  archived: boolean,
): Promise<Template> {
  const saved = await guarded(() => session.templates.setArchived(t.id, archived, t.version));
  if (saved.version !== t.version) deps.events.emit(['templates']);
  return saved;
}

/** EP-065: Restore from the S04 notice, which holds only the template's id. */
export async function restoreTemplateById(
  deps: AppDeps,
  open: OpenProfile,
  id: Uuid,
): Promise<Template> {
  const t = await open.session.templates.get(id);
  if (!t) throw new TemplateError('notFound', 'no template');
  return setTemplateArchived(deps, open, t, false);
}

/** EP-065 (D3): the S12 star. */
export async function setTemplateFavourite(
  deps: AppDeps,
  { session }: OpenProfile,
  t: Template,
  favourite: boolean,
): Promise<Template> {
  const saved = await guarded(() => session.templates.setFavourite(t.id, favourite, t.version));
  if (saved.version !== t.version) deps.events.emit(['templates']);
  return saved;
}

export async function deleteTemplate(deps: AppDeps, { session }: OpenProfile, t: Template) {
  await guarded(() => session.templates.delete(t.id, t.version));
  deps.events.emit(['templates']);
}
