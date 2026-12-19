// Asset use cases (EP-042 part 1; ADR-019, ADR-023): S33 and its forms. An asset's cash moves
// only through its own ledger commands, as `ASSET_BUY` and `ASSET_SELL` movements: never income or
// expense, and no budget changes. Valuations and ownership changes post nothing (A5, Q2). Every
// figure here is worked out on read (domain assets.ts); nothing is stored.
import {
  AssetNameSchema,
  LocalDateSchema,
  NoteSchema,
  type Asset,
  type AssetKind,
  type AssetOwnership,
  type AssetValuation,
  type CurrencyCode,
  type IanaTimeZone,
  type LocalDate,
  type Movement,
  type Transaction,
  type Uuid,
  type Wallet,
} from '@expense-planner/contracts';
import {
  assetFigures,
  formatBasisPoints,
  instantOf,
  localDateOf,
  parsePercentBasisPoints,
  uuidV5,
  type AssetFigures,
} from '@expense-planner/domain';
import { isForAsset } from './assetLinks.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { amountText, parsePositiveAmount } from './transactions.ts';

const CHANGED = ['assets', 'ledger', 'wallets'] as const;

export const ASSET_KINDS: readonly AssetKind[] = ['vehicle', 'property', 'land', 'other'];

export type AssetField =
  'name' | 'currency' | 'value' | 'ownership' | 'date' | 'note' | 'wallet' | 'paid' | 'proceeds';

export type AssetIssue =
  | AssetField
  /** A2: the wallet is in another currency. */
  | 'currencyMismatch'
  /** Sold or closed: cash, date and new rows wait until it is reopened. */
  | 'disposed'
  | 'notDisposed'
  /** A date before the acquisition, or an acquisition moved after its own rows. */
  | 'beforeAcquired'
  | 'rowsBefore'
  /** A6, Q1: an asset with live cash is sold or closed, not deleted. */
  | 'hasCash'
  | 'walletInactive'
  | 'conflict'
  | 'notFound'
  | 'upgradeRequired'
  | 'generic';

export class AssetError extends Error {
  constructor(
    readonly issue: AssetIssue,
    message: string,
  ) {
    super(message);
    this.name = 'AssetError';
  }
}

const LEDGER_PROBLEMS: Record<string, AssetIssue> = {
  currency: 'currencyMismatch',
  disposed: 'disposed',
  notDisposed: 'notDisposed',
  beforeAcquired: 'beforeAcquired',
  hasCash: 'hasCash',
  cashChanged: 'conflict',
};

/** What a screen shows for an error from an asset use case. */
export function assetIssueOf(error: unknown): AssetIssue {
  if (error instanceof AssetError) return error.issue;
  if (typeof error !== 'object' || error === null) return 'generic';
  const message = error instanceof Error ? error.message : '';
  if (message.startsWith('asset:')) {
    return LEDGER_PROBLEMS[message.slice('asset:'.length)] ?? 'generic';
  }
  // A repository rule (AssetRowError); application does not import data-access (ADR-014).
  const rule = 'rule' in error ? error.rule : null;
  if (rule === 'disposed' || rule === 'beforeAcquired') return rule;
  // The ledger refuses a posting to an archived or deleted wallet ("wallet … is archived").
  if (/^wallet \S+ is (archived|deleted)/.test(message)) return 'walletInactive';
  const code = 'code' in error ? error.code : null;
  if (code === 'UPGRADE_REQUIRED') return 'upgradeRequired';
  if (code === 'VERSION_CONFLICT') return 'conflict';
  if (code === 'NOT_FOUND') return 'notFound';
  return 'generic';
}

async function run<T>(deps: AppDeps, write: () => Promise<T>): Promise<T> {
  try {
    const result = await write();
    deps.events.emit(CHANGED);
    return result;
  } catch (error) {
    if (error instanceof AssetError) throw error;
    throw new AssetError(assetIssueOf(error), String(error));
  }
}

/** An asset's dates are local dates; the instant is noon there, as CSV import does (EP-027). */
function whenOn(date: LocalDate, timeZone: IanaTimeZone) {
  const occurredAt = instantOf(`${date}T12:00`, timeZone);
  return { occurredAt, occurredTz: timeZone, occurredLocalDate: localDateOf(occurredAt, timeZone) };
}

function noteOf(text: string): string | null {
  const note = text.trim();
  return note === '' ? null : note;
}

// ---------------------------------------------------------------------------------------------
// Add and edit (A1, A4, A6)
// ---------------------------------------------------------------------------------------------

export interface AssetForm {
  name: string;
  kind: AssetKind;
  currency: CurrencyCode | '';
  /** The full value when acquired (ADR-023), in major units as typed. */
  value: string;
  /** Your ownership in percent, "100" by default. */
  ownership: string;
  date: string;
  note: string;
  /** Bought with cash, or already owned or received (no cash). */
  acquisition: 'cash' | 'owned';
  /** A wallet's id, or '' for none chosen. */
  walletId: string;
  /** The cash paid, fees in the purchase included (A4). */
  paid: string;
}

export interface AssetEditor {
  asset: Asset | null;
  /** The id a new asset gets, made once per opening of the form (EP-109). */
  assetId: Uuid;
  /** The movement id a new purchase gets, when the asset has no live one. */
  newMovementId: Uuid;
  timeZone: IanaTimeZone;
  today: LocalDate;
  /** Currencies of wallets that are not deleted, base currency first. */
  currencies: CurrencyCode[];
  /** Active wallets, plus the asset's own wallet if it is archived. */
  wallets: Wallet[];
  /** Sold or closed: only the details can change until it is reopened. */
  cashLocked: boolean;
  /** The earliest date of its valuations and ownership changes, which the acquisition may not pass. */
  firstRowDate: LocalDate | null;
  form: AssetForm;
}

export async function openAssetEditor(
  deps: AppDeps,
  open: OpenProfile,
  assetId: Uuid | null,
): Promise<AssetEditor> {
  const { session, profile } = open;
  const asset = assetId === null ? null : await session.assets.get(assetId);
  if (assetId !== null && (!asset || asset.status === 'void' || asset.deletedAt !== null)) {
    throw new AssetError('notFound', 'no asset');
  }
  const wallets = (await session.wallets.list({ includeArchived: true })).filter(
    (w) => w.archivedAt === null || w.id === asset?.walletId,
  );
  const [valuations, ownership] = asset
    ? await Promise.all([session.assets.listValuations(), session.assets.listOwnership()])
    : [[], []];
  const rowDates = [...valuations, ...ownership]
    .filter((r) => r.assetId === asset?.id)
    .map((r) => r.date)
    .sort();
  return {
    asset,
    assetId: asset?.id ?? deps.ids.newId(),
    newMovementId: deps.ids.newId(),
    timeZone: profile.timeZone,
    today: localDateOf(deps.clock.now(), profile.timeZone),
    currencies: [...new Set([profile.baseCurrency, ...wallets.map((w) => w.currency)])],
    wallets,
    cashLocked: asset?.disposal != null,
    firstRowDate: rowDates[0] ?? null,
    form: asset
      ? {
          name: asset.name,
          kind: asset.kind,
          currency: asset.currency,
          value: amountText(asset.valueMinor, asset.currency),
          ownership: formatBasisPoints(asset.ownershipBasisPoints),
          date: asset.occurredLocalDate,
          note: asset.note ?? '',
          acquisition: asset.movementId === null ? 'owned' : 'cash',
          walletId: asset.walletId ?? '',
          paid: asset.paidMinor === null ? '' : amountText(asset.paidMinor, asset.currency),
        }
      : {
          name: '',
          kind: 'vehicle',
          currency: profile.baseCurrency,
          value: '',
          ownership: '100',
          date: localDateOf(deps.clock.now(), profile.timeZone),
          note: '',
          acquisition: 'cash',
          walletId: '',
          paid: '',
        },
  };
}

/** The wallets an asset form offers for its currency: same currency only (A2). */
export function assetWalletOptions(editor: AssetEditor, currency: CurrencyCode | ''): Wallet[] {
  return editor.wallets.filter((w) => w.currency === currency);
}

/** Parses a value: zero is allowed (a gift may be valued at nothing), never below. */
function parseValue(text: string, currency: CurrencyCode): number | null {
  if (text.trim() === '0' || /^0+([.,]0+)?$/.test(text.trim())) return 0;
  return parsePositiveAmount(text, currency);
}

interface CheckedAssetForm {
  name: string;
  currency: CurrencyCode;
  valueMinor: number;
  ownershipBasisPoints: number;
  date: LocalDate;
  note: string | null;
  cash: { walletId: Uuid; amountMinor: number } | null;
}

/** The first problem of an asset form, so the screen can focus its field. */
export function assetFormProblem(editor: AssetEditor, form: AssetForm): AssetField | null {
  return checkAssetForm(editor, form).problem;
}

function checkAssetForm(
  editor: AssetEditor,
  form: AssetForm,
): { problem: AssetField; checked?: undefined } | { problem: null; checked: CheckedAssetForm } {
  const name = form.name.trim();
  if (!AssetNameSchema.safeParse(name).success) return { problem: 'name' };
  if (form.currency === '') return { problem: 'currency' };
  const currency = form.currency;
  const valueMinor = parseValue(form.value, currency);
  if (valueMinor === null) return { problem: 'value' };
  const ownershipBasisPoints = parsePercentBasisPoints(form.ownership);
  if (ownershipBasisPoints === null) return { problem: 'ownership' };
  if (!LocalDateSchema.safeParse(form.date).success || form.date > editor.today) {
    return { problem: 'date' };
  }
  const note = noteOf(form.note);
  if (!NoteSchema.safeParse(note).success) return { problem: 'note' };
  let cash: CheckedAssetForm['cash'] = null;
  if (form.acquisition === 'cash') {
    const wallet = editor.wallets.find((w) => w.id === form.walletId);
    if (!wallet || wallet.currency !== currency) return { problem: 'wallet' };
    const amountMinor = parsePositiveAmount(form.paid, currency);
    if (amountMinor === null) return { problem: 'paid' };
    cash = { walletId: wallet.id, amountMinor };
  }
  return {
    problem: null,
    checked: {
      name,
      currency,
      valueMinor,
      ownershipBasisPoints,
      date: form.date,
      note,
      cash,
    },
  };
}

/**
 * Saves the S33 asset form. A new asset is one `asset.acquire`, with its `ASSET_BUY` movement when
 * bought with cash (ADR-019). On edit, a change of cash or date is an `asset.revise` ("Fix
 * acquisition": it reverses and replaces the movement), and a change of the details is an
 * `asset.annotate`, which posts nothing. A save with no change does nothing. Each command's key
 * comes from the save's key, so a retried save posts nothing more.
 */
export async function saveAsset(
  deps: AppDeps,
  { session }: OpenProfile,
  editor: AssetEditor,
  form: AssetForm,
  idempotencyKey: Uuid,
): Promise<Asset> {
  const result = checkAssetForm(editor, form);
  if (result.problem !== null) {
    throw new AssetError(result.problem, `invalid asset ${result.problem}`);
  }
  const checked = result.checked;
  const details = {
    name: checked.name,
    kind: form.kind,
    valueMinor: checked.valueMinor,
    ownershipBasisPoints: checked.ownershipBasisPoints,
    note: checked.note,
  };
  return run(deps, async () => {
    const existing = editor.asset;
    if (!existing) {
      return session.assets.acquire(
        {
          assetId: editor.assetId,
          ...details,
          currency: checked.currency,
          cash:
            checked.cash === null ? null : { ...checked.cash, movementId: editor.newMovementId },
          ...whenOn(checked.date, editor.timeZone),
        },
        idempotencyKey,
      );
    }
    if (checked.currency !== existing.currency) {
      throw new AssetError('currency', 'the currency is fixed once saved');
    }
    let asset = existing;
    const sameDate = checked.date === existing.occurredLocalDate;
    const cashChanged =
      (checked.cash?.walletId ?? null) !== existing.walletId ||
      (checked.cash?.amountMinor ?? null) !== existing.paidMinor;
    if (cashChanged || !sameDate) {
      if (existing.disposal !== null) throw new AssetError('disposed', 'sold or closed');
      if (editor.firstRowDate !== null && checked.date > editor.firstRowDate) {
        throw new AssetError('rowsBefore', 'a valuation or ownership change is dated earlier');
      }
      asset = await session.assets.revise(
        {
          assetId: existing.id,
          cash:
            checked.cash === null
              ? null
              : {
                  ...checked.cash,
                  movementId: existing.movementId ?? editor.newMovementId,
                },
          // An untouched date keeps the stored time, to the second (as S04 does, EP-036).
          ...(sameDate
            ? {
                occurredAt: existing.occurredAt,
                occurredTz: existing.occurredTz,
                occurredLocalDate: existing.occurredLocalDate,
              }
            : whenOn(checked.date, editor.timeZone)),
        },
        existing.version,
        uuidV5(idempotencyKey, 'revise'),
      );
    }
    if (
      asset.name !== details.name ||
      asset.kind !== details.kind ||
      asset.valueMinor !== details.valueMinor ||
      asset.ownershipBasisPoints !== details.ownershipBasisPoints ||
      asset.note !== details.note
    ) {
      asset = await session.assets.annotate(
        { assetId: asset.id, ...details },
        asset.version,
        uuidV5(idempotencyKey, 'annotate'),
      );
    }
    return asset;
  });
}

// ---------------------------------------------------------------------------------------------
// Sell or close, reopen, delete (A1, A3, A6, Q1)
// ---------------------------------------------------------------------------------------------

export interface AssetDisposalForm {
  kind: 'sold' | 'closed';
  /** A wallet's id, or '' for none chosen. */
  walletId: string;
  proceeds: string;
  date: string;
  note: string;
}

export function assetDisposalProblem(
  asset: Pick<Asset, 'currency' | 'occurredLocalDate'>,
  wallets: readonly Wallet[],
  today: LocalDate,
  form: AssetDisposalForm,
): AssetField | 'beforeAcquired' | null {
  if (form.kind === 'sold') {
    const wallet = wallets.find((w) => w.id === form.walletId);
    if (!wallet || wallet.currency !== asset.currency) return 'wallet';
    if (parsePositiveAmount(form.proceeds, asset.currency) === null) return 'proceeds';
  }
  if (!LocalDateSchema.safeParse(form.date).success || form.date > today) return 'date';
  if (form.date < asset.occurredLocalDate) return 'beforeAcquired';
  if (!NoteSchema.safeParse(noteOf(form.note)).success) return 'note';
  return null;
}

/**
 * Sold (an `ASSET_SELL` movement into the wallet, never income) or closed with no cash. The sale's
 * movement id comes from the form's opening, so a retry posts it once.
 */
export function disposeAsset(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  asset: Pick<Asset, 'id' | 'version' | 'currency' | 'occurredLocalDate'>,
  wallets: readonly Wallet[],
  saleMovementId: Uuid,
  form: AssetDisposalForm,
  idempotencyKey: Uuid,
): Promise<Asset> {
  const today = localDateOf(deps.clock.now(), profile.timeZone);
  const problem = assetDisposalProblem(asset, wallets, today, form);
  if (problem) return Promise.reject(new AssetError(problem, `invalid sale ${problem}`));
  return run(deps, () =>
    session.assets.dispose(
      {
        assetId: asset.id,
        kind: form.kind,
        sale:
          form.kind === 'sold'
            ? {
                walletId: form.walletId,
                movementId: saleMovementId,
                amountMinor: parsePositiveAmount(form.proceeds, asset.currency) as number,
              }
            : null,
        note: noteOf(form.note),
        ...whenOn(form.date, profile.timeZone),
      },
      asset.version,
      idempotencyKey,
    ),
  );
}

/** Undoes a sale or a close: the sale's movement is voided; the history keeps it. */
export function reopenAsset(
  deps: AppDeps,
  { session }: OpenProfile,
  asset: Pick<Asset, 'id' | 'version'>,
  idempotencyKey: Uuid,
): Promise<Asset> {
  return run(deps, () => session.assets.reopen(asset.id, asset.version, idempotencyKey));
}

/** Q1: an asset with no live cash, with its valuations, ownership changes and links. */
export function deleteAsset(
  deps: AppDeps,
  { session }: OpenProfile,
  asset: Pick<Asset, 'id' | 'version'>,
  idempotencyKey: Uuid,
): Promise<void> {
  return run(deps, () => session.assets.delete(asset.id, asset.version, idempotencyKey));
}

/** Whether an asset can be deleted (Q1, A6): no live purchase or sale movement. */
export function canDeleteAsset(asset: Pick<Asset, 'movementId' | 'disposal'>): boolean {
  return asset.movementId === null && (asset.disposal?.movementId ?? null) === null;
}

// ---------------------------------------------------------------------------------------------
// Valuations and ownership changes (A5, Q2): added or deleted, never edited; post nothing
// ---------------------------------------------------------------------------------------------

export interface AssetRowForm {
  date: string;
  /** A valuation's value, or an ownership change's percent. */
  amount: string;
  note: string;
}

export function assetRowProblem(
  asset: Pick<Asset, 'currency' | 'occurredLocalDate' | 'disposal'>,
  kind: 'valuation' | 'ownership',
  today: LocalDate,
  form: AssetRowForm,
): AssetField | 'beforeAcquired' | 'disposed' | null {
  if (asset.disposal !== null) return 'disposed';
  if (!LocalDateSchema.safeParse(form.date).success || form.date > today) return 'date';
  if (form.date < asset.occurredLocalDate) return 'beforeAcquired';
  if (kind === 'valuation' && parseValue(form.amount, asset.currency) === null) return 'value';
  if (kind === 'ownership' && parsePercentBasisPoints(form.amount) === null) return 'ownership';
  if (!NoteSchema.safeParse(noteOf(form.note)).success) return 'note';
  return null;
}

export function addAssetValuation(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  asset: Pick<Asset, 'id' | 'currency' | 'occurredLocalDate' | 'disposal'>,
  rowId: Uuid,
  form: AssetRowForm,
): Promise<AssetValuation> {
  const today = localDateOf(deps.clock.now(), profile.timeZone);
  const problem = assetRowProblem(asset, 'valuation', today, form);
  if (problem) return Promise.reject(new AssetError(problem, `invalid valuation ${problem}`));
  return run(deps, () =>
    session.assets.addValuation(rowId, {
      assetId: asset.id,
      date: form.date,
      valueMinor: parseValue(form.amount, asset.currency) as number,
      note: noteOf(form.note),
    }),
  );
}

export function addAssetOwnership(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  asset: Pick<Asset, 'id' | 'currency' | 'occurredLocalDate' | 'disposal'>,
  rowId: Uuid,
  form: AssetRowForm,
): Promise<AssetOwnership> {
  const today = localDateOf(deps.clock.now(), profile.timeZone);
  const problem = assetRowProblem(asset, 'ownership', today, form);
  if (problem) return Promise.reject(new AssetError(problem, `invalid ownership ${problem}`));
  return run(deps, () =>
    session.assets.addOwnership(rowId, {
      assetId: asset.id,
      date: form.date,
      basisPoints: parsePercentBasisPoints(form.amount) as number,
      note: noteOf(form.note),
    }),
  );
}

export function deleteAssetValuation(
  deps: AppDeps,
  { session }: OpenProfile,
  row: Pick<AssetValuation, 'id' | 'version'>,
): Promise<void> {
  return run(deps, () => session.assets.deleteValuation(row.id, row.version));
}

export function deleteAssetOwnership(
  deps: AppDeps,
  { session }: OpenProfile,
  row: Pick<AssetOwnership, 'id' | 'version'>,
): Promise<void> {
  return run(deps, () => session.assets.deleteOwnership(row.id, row.version));
}

// ---------------------------------------------------------------------------------------------
// S33 list and detail
// ---------------------------------------------------------------------------------------------

export interface AssetSummary {
  asset: Asset;
  figures: AssetFigures;
}

/** Per currency, the active assets' full value and your share, never across currencies (A2). */
export interface AssetTotal {
  currency: CurrencyCode;
  valueMinor: number;
  shareMinor: number;
  count: number;
}

export interface AssetsView {
  /** Active assets, by name. */
  active: AssetSummary[];
  /** Sold or closed, most recent first. */
  disposed: AssetSummary[];
  totals: AssetTotal[];
}

const liveAsset = (a: Asset) => a.status === 'posted' && a.deletedAt === null;

export async function assetsView(open: OpenProfile, today: LocalDate): Promise<AssetsView> {
  const { session } = open;
  const [assets, valuations, ownership] = await Promise.all([
    session.assets.list(),
    session.assets.listValuations(),
    session.assets.listOwnership(),
  ]);
  const summaries = assets.filter(liveAsset).map((asset) => ({
    asset,
    figures: assetFigures(asset, valuations, ownership, today),
  }));
  const active = summaries
    .filter((s) => s.asset.disposal === null)
    .sort((a, b) => a.asset.name.localeCompare(b.asset.name) || (a.asset.id < b.asset.id ? -1 : 1));
  const disposed = summaries
    .filter((s) => s.asset.disposal !== null)
    .sort((a, b) => {
      const ad = a.asset.disposal!.occurredAt;
      const bd = b.asset.disposal!.occurredAt;
      return ad === bd ? (a.asset.id < b.asset.id ? 1 : -1) : ad < bd ? 1 : -1;
    });
  const totals = new Map<CurrencyCode, AssetTotal>();
  for (const { asset, figures } of active) {
    const total = totals.get(asset.currency) ?? {
      currency: asset.currency,
      valueMinor: 0,
      shareMinor: 0,
      count: 0,
    };
    total.valueMinor += figures.valueMinor;
    total.shareMinor += figures.shareMinor;
    total.count += 1;
    totals.set(asset.currency, total);
  }
  return { active, disposed, totals: [...totals.values()] };
}

export interface AssetMovementLine {
  movement: Movement;
  walletName: string;
}

export interface AssetDetail extends AssetSummary {
  /** Newest first (Q2). */
  valuations: AssetValuation[];
  ownership: AssetOwnership[];
  /** Income and expenses linked to it (A7), newest first; voided ones left out. No total. */
  linked: Transaction[];
  /** Its purchase and sale movements, voided ones included, newest first. */
  movements: AssetMovementLine[];
  walletName: string | null;
  saleWalletName: string | null;
  canDelete: boolean;
}

const byDateDesc = <T extends { date: LocalDate; createdAt: string; id: string }>(a: T, b: T) =>
  a.date !== b.date
    ? a.date < b.date
      ? 1
      : -1
    : a.createdAt !== b.createdAt
      ? a.createdAt < b.createdAt
        ? 1
        : -1
      : a.id < b.id
        ? 1
        : -1;

export async function assetDetail(
  open: OpenProfile,
  assetId: Uuid,
  today: LocalDate,
): Promise<AssetDetail | null> {
  const { session } = open;
  const asset = await session.assets.get(assetId);
  if (!asset || !liveAsset(asset)) return null;
  const [allValuations, allOwnership, links, wallets, deletedWallets] = await Promise.all([
    session.assets.listValuations(),
    session.assets.listOwnership(),
    session.links.listByTarget(asset.id),
    session.wallets.list({ includeArchived: true }),
    session.wallets.listDeleted(),
  ]);
  const walletNames = new Map([...wallets, ...deletedWallets].map((w) => [w.id, w.name]));
  const valuations = allValuations.filter((v) => v.assetId === asset.id).sort(byDateDesc);
  const ownership = allOwnership.filter((o) => o.assetId === asset.id).sort(byDateDesc);
  const linked: Transaction[] = [];
  for (const link of links) {
    if (!isForAsset(link) || link.sourceType !== 'transaction') continue;
    const t = await session.transactions.get(link.sourceId);
    if (t && t.status === 'posted' && t.deletedAt === null) linked.push(t);
  }
  linked.sort((a, b) =>
    a.occurredAt === b.occurredAt ? (a.id < b.id ? 1 : -1) : a.occurredAt < b.occurredAt ? 1 : -1,
  );
  const movementIds = new Set<Uuid>();
  if (asset.movementId) movementIds.add(asset.movementId);
  if (asset.disposal?.movementId) movementIds.add(asset.disposal.movementId);
  for (const past of asset.pastDisposals) if (past.movementId) movementIds.add(past.movementId);
  const movements: AssetMovementLine[] = [];
  for (const id of movementIds) {
    const movement = await session.movements.get(id);
    if (movement) {
      movements.push({ movement, walletName: walletNames.get(movement.walletId) ?? '' });
    }
  }
  movements.sort((a, b) =>
    a.movement.occurredAt === b.movement.occurredAt
      ? a.movement.id < b.movement.id
        ? 1
        : -1
      : a.movement.occurredAt < b.movement.occurredAt
        ? 1
        : -1,
  );
  return {
    asset,
    figures: assetFigures(asset, allValuations, allOwnership, today),
    valuations,
    ownership,
    linked,
    movements,
    walletName: asset.walletId === null ? null : (walletNames.get(asset.walletId) ?? null),
    saleWalletName:
      asset.disposal?.walletId == null ? null : (walletNames.get(asset.disposal.walletId) ?? null),
    canDelete: canDeleteAsset(asset),
  };
}

/** S07: the asset a movement bought or sold, for its link (no figures). */
export async function assetOfMovement(
  { session }: Pick<OpenProfile, 'session'>,
  movement: Pick<Movement, 'subject'>,
): Promise<Asset | null> {
  if (movement.subject?.type !== 'asset') return null;
  const asset = await session.assets.get(movement.subject.id);
  return asset && liveAsset(asset) ? asset : null;
}
