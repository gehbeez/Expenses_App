// Asset use cases (EP-042 part 1; ADR-019, ADR-023): S33 and its forms. An asset's cash moves
// only through its own ledger commands, as `ASSET_BUY` and `ASSET_SELL` movements: never income or
// expense, and no budget changes. Valuations and ownership changes post nothing (A5, Q2). Every
// figure here is worked out on read (domain assets.ts); nothing is stored.
import {
  AssetNameSchema,
  LocalDateSchema,
  NoteSchema,
  type Asset,
  type AssetDepreciation,
  type AssetEvent,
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
  countsInReports,
  formatBasisPoints,
  incomeReturnCountsInReports,
  instantOf,
  livePartSalesOf,
  localDateOf,
  outstandingOf,
  ownershipOn,
  parsePercentBasisPoints,
  refundCountsInReports,
  uuidV5,
  type AssetFigures,
} from '@expense-planner/domain';
import { isForAsset } from './assetLinks.ts';
import { removePhotosOf } from './photos.ts';
import { reportSettings } from './settings.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { amountText, parsePositiveAmount } from './transactions.ts';

const CHANGED = ['assets', 'ledger', 'wallets'] as const;

export const ASSET_KINDS: readonly AssetKind[] = ['vehicle', 'property', 'land', 'other'];

export type AssetField =
  | 'name'
  | 'currency'
  | 'value'
  | 'ownership'
  | 'date'
  | 'note'
  | 'wallet'
  | 'paid'
  | 'proceeds'
  // EP-042 part 2 (ADR-029)
  | 'totalCost'
  | 'historicalCost'
  | 'depreciationStart'
  | 'lifeYears'
  | 'residual'
  | 'sellingCosts'
  | 'percentSold'
  | 'person'
  | 'description';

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
  /** ADR-029: a part sale holds the share at acquisition, and dates around it. */
  | 'partSold'
  | 'partSaleBefore'
  | 'beforePartSale'
  /** A part sale of the whole share held (it is a full sale), or more. */
  | 'soldTooMuch'
  /** The shares would pass 100% on some date, or a sale would pass the share held. */
  | 'overAllocated'
  | 'soldMoreThanHeld'
  | 'conflict'
  | 'notFound'
  | 'upgradeRequired'
  /** EP-117 (ADR-054): a financed asset changes its cash and date only through its correction. */
  | 'financed'
  | 'notFinanced'
  /** EP-117: the down payment is the whole price, or more. */
  | 'downPaymentTooLarge'
  /** EP-117: a correction would leave less owed than was paid. */
  | 'belowSettled'
  | 'nothingToCorrect'
  /** EP-117: a financed asset with an active payment cannot be deleted. */
  | 'hasPayments'
  | 'writtenOff'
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
  partSold: 'partSold',
  partSaleBefore: 'partSaleBefore',
  beforePartSale: 'beforePartSale',
  soldTooMuch: 'soldTooMuch',
  historicalCost: 'historicalCost',
  residual: 'residual',
  financed: 'financed',
  notFinanced: 'notFinanced',
};

/** EP-117: the debt rules a financed asset's commands share with EP-038 (`debt:` messages). */
const DEBT_PROBLEMS: Record<string, AssetIssue> = {
  downPaymentTooLarge: 'downPaymentTooLarge',
  belowSettled: 'belowSettled',
  timeline: 'belowSettled',
  nothingToCorrect: 'nothingToCorrect',
  purchaseHasPayments: 'hasPayments',
  writtenOff: 'writtenOff',
  repaidChanged: 'conflict',
  currency: 'currencyMismatch',
};

/** What a screen shows for an error from an asset use case. */
export function assetIssueOf(error: unknown): AssetIssue {
  if (error instanceof AssetError) return error.issue;
  if (typeof error !== 'object' || error === null) return 'generic';
  const message = error instanceof Error ? error.message : '';
  if (message.startsWith('asset:')) {
    return LEDGER_PROBLEMS[message.slice('asset:'.length)] ?? 'generic';
  }
  if (message.startsWith('debt:')) {
    return DEBT_PROBLEMS[message.slice('debt:'.length).split(' ')[0] ?? ''] ?? 'generic';
  }
  // A repository rule (AssetRowError); application does not import data-access (ADR-014).
  const rule = 'rule' in error ? error.rule : null;
  if (
    rule === 'disposed' ||
    rule === 'beforeAcquired' ||
    rule === 'overAllocated' ||
    rule === 'soldMoreThanHeld' ||
    rule === 'person'
  ) {
    return rule;
  }
  // The ledger refuses a posting to an archived or deleted wallet ("wallet … is archived").
  if (/^wallet \S+ is (archived|deleted)/.test(message)) return 'walletInactive';
  const code = 'code' in error ? error.code : null;
  if (code === 'UPGRADE_REQUIRED') return 'upgradeRequired';
  if (code === 'VERSION_CONFLICT') return 'conflict';
  if (code === 'NOT_FOUND') return 'notFound';
  return 'generic';
}

export async function runAssetWrite<T>(deps: AppDeps, write: () => Promise<T>): Promise<T> {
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
  /** ADR-029: the whole asset's price, optional ('' unknown). */
  totalCost: string;
  /**
   * ADR-029, F1: what an asset already owned or received cost you: '' unknown, '0' an explicit
   * zero. Not used when bought with cash, whose cash is the cost.
   */
  historicalCost: string;
  /** ADR-029, F3: straight-line depreciation, off by default. */
  depreciate: boolean;
  depreciationStart: string;
  /** Useful life in whole years (1 to 100), stored as months. */
  lifeYears: string;
  /** Residual value, '0' by default. */
  residual: string;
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
          totalCost:
            asset.totalCostMinor == null ? '' : amountText(asset.totalCostMinor, asset.currency),
          historicalCost:
            asset.historicalCostMinor == null
              ? ''
              : amountText(asset.historicalCostMinor, asset.currency),
          depreciate: asset.depreciation != null,
          depreciationStart: asset.depreciation?.startDate ?? asset.occurredLocalDate,
          lifeYears: asset.depreciation
            ? String(Math.round(asset.depreciation.lifeMonths / 12))
            : '',
          residual: asset.depreciation
            ? amountText(asset.depreciation.residualMinor, asset.currency)
            : '0',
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
          totalCost: '',
          historicalCost: '',
          depreciate: false,
          depreciationStart: localDateOf(deps.clock.now(), profile.timeZone),
          lifeYears: '',
          residual: '0',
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
  /** ADR-029: what `asset.setDetails` names. */
  totalCostMinor: number | null;
  historicalCostMinor: number | null;
  depreciation: AssetDepreciation | null;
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
  let totalCostMinor: number | null = null;
  if (form.totalCost.trim() !== '') {
    totalCostMinor = parsePositiveAmount(form.totalCost, currency);
    if (totalCostMinor === null) return { problem: 'totalCost' };
  }
  let historicalCostMinor: number | null = null;
  if (form.acquisition === 'owned' && form.historicalCost.trim() !== '') {
    historicalCostMinor = parseValue(form.historicalCost, currency);
    if (historicalCostMinor === null) return { problem: 'historicalCost' };
  }
  let depreciation: AssetDepreciation | null = null;
  if (form.depreciate) {
    if (!LocalDateSchema.safeParse(form.depreciationStart).success) {
      return { problem: 'depreciationStart' };
    }
    const years = /^\d{1,3}$/.test(form.lifeYears.trim()) ? Number(form.lifeYears.trim()) : 0;
    if (years < 1 || years > 100) return { problem: 'lifeYears' };
    const residualMinor = parseValue(form.residual.trim() === '' ? '0' : form.residual, currency);
    if (residualMinor === null || residualMinor > valueMinor) return { problem: 'residual' };
    depreciation = {
      method: 'straightLine',
      startDate: form.depreciationStart,
      lifeMonths: years * 12,
      residualMinor,
    };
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
      totalCostMinor,
      historicalCostMinor,
      depreciation,
    },
  };
}

function sameDetails(asset: Asset, checked: CheckedAssetForm): boolean {
  return (
    (asset.totalCostMinor ?? null) === checked.totalCostMinor &&
    (asset.historicalCostMinor ?? null) === checked.historicalCostMinor &&
    JSON.stringify(asset.depreciation ?? null) === JSON.stringify(checked.depreciation)
  );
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
  // ADR-029: price, known cost and depreciation, which post nothing (`asset.setDetails`).
  const setDetails = (asset: Asset) =>
    sameDetails(asset, checked)
      ? Promise.resolve(asset)
      : session.assets.setDetails(
          {
            assetId: asset.id,
            totalCostMinor: checked.totalCostMinor,
            historicalCostMinor: checked.historicalCostMinor,
            depreciation: checked.depreciation,
          },
          asset.version,
          uuidV5(idempotencyKey, 'details'),
        );
  return runAssetWrite(deps, async () => {
    const existing = editor.asset;
    if (!existing) {
      const acquired = await session.assets.acquire(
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
      return setDetails(acquired);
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
    const annotate = async (a: Asset) =>
      a.name !== details.name ||
      a.kind !== details.kind ||
      a.valueMinor !== details.valueMinor ||
      a.ownershipBasisPoints !== details.ownershipBasisPoints ||
      a.note !== details.note
        ? session.assets.annotate(
            { assetId: a.id, ...details },
            a.version,
            uuidV5(idempotencyKey, 'annotate'),
          )
        : a;
    // The residual stays within the value at every step: a lower value goes after the new
    // depreciation, a higher one before it.
    return details.valueMinor < asset.valueMinor
      ? annotate(await setDetails(asset))
      : setDetails(await annotate(asset));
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
  return runAssetWrite(deps, () =>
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
  return runAssetWrite(deps, () => session.assets.reopen(asset.id, asset.version, idempotencyKey));
}

/** Q1: an asset with no live cash, with its valuations, ownership changes and links. */
export function deleteAsset(
  deps: AppDeps,
  open: OpenProfile,
  asset: Pick<Asset, 'id' | 'version'>,
  idempotencyKey: Uuid,
): Promise<void> {
  return runAssetWrite(deps, async () => {
    // Its damage records go with it (repository); their photos and its own go too (ADR-042, D4).
    const events = (await open.session.assets.listEvents()).filter((e) => e.assetId === asset.id);
    await open.session.assets.delete(asset.id, asset.version, idempotencyKey);
    await removePhotosOf(deps, open, [asset.id, ...events.map((e) => e.id)]);
  });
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
  return runAssetWrite(deps, () =>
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
  return runAssetWrite(deps, () =>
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
  return runAssetWrite(deps, () => session.assets.deleteValuation(row.id, row.version));
}

export function deleteAssetOwnership(
  deps: AppDeps,
  { session }: OpenProfile,
  row: Pick<AssetOwnership, 'id' | 'version'>,
): Promise<void> {
  return runAssetWrite(deps, () => session.assets.deleteOwnership(row.id, row.version));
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
  /**
   * EP-117 (ADR-054): how a financed asset was paid for. Its cost is the full price, the down
   * payment plus the financed principal; charges are expenses and never part of it.
   */
  financed: {
    debtId: Uuid;
    counterpartyName: string;
    priceMinor: number;
    downPaymentMinor: number;
    principalMinor: number;
    /** What is still owed on the debt today. */
    owedMinor: number;
    /** The price can be corrected while the asset is held and the debt open (not written off). */
    canCorrect: boolean;
  } | null;
  /** EP-042 part 2: damage records, newest first; they post nothing (ADR-029). */
  damage: AssetEvent[];
  /** Co-owners' current shares with their names (archived people included), by share. */
  coOwners: { personId: Uuid; name: string; basisPoints: number }[];
  /** Co-owner rows, newest first, with names. */
  coOwnerRows: { row: AssetOwnership; name: string }[];
  /**
   * Linked income and operating expenses per currency, at their full amounts, whatever the share
   * (ADR-029): never combined with valuations or the acquisition and sale cash. Each record, refund
   * and return counts under the ADR-002 reporting rule, as on S03 and S23, so a record left out of
   * reports is listed but not counted.
   */
  operating: AssetOperatingTotal[];
  /** Wallets that can receive a sale, for the sale form. */
  saleWallets: Wallet[];
  /**
   * People who can be named as co-owners: active, and not the person marked "This is me", whose
   * share is the user's own (EP-040), so it is never counted twice.
   */
  coOwnerChoices: { id: Uuid; name: string }[];
}

/** Per currency: linked income less returns, linked expenses less refunds, and the difference. */
export interface AssetOperatingTotal {
  currency: CurrencyCode;
  incomeMinor: number;
  expensesMinor: number;
  netMinor: number;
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

/** A period of local dates, both ends included; null for all time. */
export interface AssetPeriod {
  from: LocalDate;
  to: LocalDate;
}

export async function assetDetail(
  open: OpenProfile,
  assetId: Uuid,
  today: LocalDate,
  period: AssetPeriod | null = null,
): Promise<AssetDetail | null> {
  const inPeriod = (date: LocalDate) =>
    period === null || (date >= period.from && date <= period.to);
  const { session } = open;
  const asset = await session.assets.get(assetId);
  if (!asset || !liveAsset(asset)) return null;
  const [allValuations, allOwnership, links, wallets, deletedWallets, events, people] =
    await Promise.all([
      session.assets.listValuations(),
      session.assets.listOwnership(),
      session.links.listByTarget(asset.id),
      session.wallets.list({ includeArchived: true }),
      session.wallets.listDeleted(),
      session.assets.listEvents(),
      session.people.list(),
    ]);
  const selfId = await session.household.selfPersonId();
  const personNames = new Map(people.map((p) => [p.id, p.name]));
  const walletNames = new Map([...wallets, ...deletedWallets].map((w) => [w.id, w.name]));
  const valuations = allValuations.filter((v) => v.assetId === asset.id).sort(byDateDesc);
  const mine = allOwnership.filter((o) => o.assetId === asset.id).sort(byDateDesc);
  const ownership = mine.filter((o) => (o.personId ?? null) === null);
  const linked: Transaction[] = [];
  for (const link of links) {
    if (!isForAsset(link) || link.sourceType !== 'transaction') continue;
    const t = await session.transactions.get(link.sourceId);
    if (t && t.status === 'posted' && t.deletedAt === null) linked.push(t);
  }
  linked.sort((a, b) =>
    a.occurredAt === b.occurredAt ? (a.id < b.id ? 1 : -1) : a.occurredAt < b.occurredAt ? 1 : -1,
  );
  const { reporting } = await reportSettings(session);
  const operatingBy = new Map<CurrencyCode, AssetOperatingTotal>();
  for (const t of linked) {
    if (t.kind !== 'income' && t.kind !== 'expense') continue;
    const counts = countsInReports(t, reporting);
    const total = operatingBy.get(t.currency) ?? {
      currency: t.currency,
      incomeMinor: 0,
      expensesMinor: 0,
      netMinor: 0,
    };
    // Refunds of a linked expense, and returns of a linked income, lower it in their own month
    // (ADR-025, ADR-050).
    // Each counts under its own copy of the reporting flags (ADR-025, ADR-050), as on S03.
    const refundCounts = t.kind === 'income' ? incomeReturnCountsInReports : refundCountsInReports;
    let amount = counts && inPeriod(t.occurredLocalDate) ? t.amountMinor : 0;
    let any = amount !== 0;
    for (const r of await session.refunds.listForOriginal(t.id)) {
      if (refundCounts(r, reporting) && inPeriod(r.occurredLocalDate)) {
        amount -= r.appliedAmountMinor;
        any = true;
      }
    }
    if (!any) continue;
    if (t.kind === 'income') total.incomeMinor += amount;
    else total.expensesMinor += amount;
    total.netMinor = total.incomeMinor - total.expensesMinor;
    operatingBy.set(t.currency, total);
  }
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
  const figures = assetFigures(asset, allValuations, allOwnership, today);
  let financed: AssetDetail['financed'] = null;
  if (asset.financing !== undefined) {
    const debt = await session.debts.get(asset.financing.debtId);
    if (debt) {
      const settlements = await session.debts.settlementsOf(debt.id);
      const person =
        debt.personId === null ? undefined : people.find((p) => p.id === debt.personId);
      financed = {
        debtId: debt.id,
        counterpartyName: person?.name ?? debt.counterpartyName ?? '',
        priceMinor: (asset.paidMinor ?? 0) + asset.financing.principalMinor,
        downPaymentMinor: asset.paidMinor ?? 0,
        principalMinor: asset.financing.principalMinor,
        owedMinor: outstandingOf(debt, settlements),
        canCorrect: asset.disposal === null && debt.status === 'posted' && debt.writeOff === null,
      };
    }
  }
  return {
    asset,
    financed,
    figures,
    valuations,
    ownership,
    damage: events.filter((e) => e.assetId === asset.id).sort(byDateDesc),
    coOwners: [...figures.coOwners]
      .filter(([, bp]) => bp > 0)
      .map(([personId, basisPoints]) => ({
        personId,
        name: personNames.get(personId) ?? '',
        basisPoints,
      }))
      .sort((a, b) => b.basisPoints - a.basisPoints || a.name.localeCompare(b.name)),
    coOwnerRows: mine
      .filter((o) => (o.personId ?? null) !== null)
      .map((row) => ({ row, name: personNames.get(row.personId!) ?? '' })),
    operating: [...operatingBy.values()],
    saleWallets: wallets.filter((w) => w.archivedAt === null && w.currency === asset.currency),
    coOwnerChoices: people
      .filter((p) => p.archivedAt === null && p.deletedAt === null && p.id !== selfId)
      .map((p) => ({ id: p.id, name: p.name })),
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

// ---------------------------------------------------------------------------------------------
// EP-042 part 2 (ADR-029): sales with selling costs, part sales, co-owners, damage records
// ---------------------------------------------------------------------------------------------

export interface AssetSaleForm {
  /** All of the share held, or part of it (a percent of the whole asset). */
  portion: 'all' | 'part';
  percentSold: string;
  walletId: string;
  /** The sale price before selling costs. */
  gross: string;
  /** Selling costs taken from the price ('' or '0' for none); the wallet receives the rest. */
  sellingCosts: string;
  date: string;
  note: string;
}

export interface CheckedAssetSale {
  basisPointsSold: number | null;
  heldBasisPoints: number;
  grossMinor: number;
  sellingCostsMinor: number;
  netMinor: number;
}

/**
 * The first problem of a sale form, or the checked sale. A part sale sells less than the share
 * held on its date, from the ownership history and earlier part sales; selling all of it is the
 * full sale. The net (price less selling costs) is what reaches the wallet, and is above zero.
 */
export function checkAssetSale(
  asset: Pick<
    Asset,
    'id' | 'currency' | 'occurredLocalDate' | 'ownershipBasisPoints' | 'partSales' | 'disposal'
  >,
  ownership: readonly AssetOwnership[],
  wallets: readonly Wallet[],
  today: LocalDate,
  form: AssetSaleForm,
): { problem: AssetIssue; checked?: undefined } | { problem: null; checked: CheckedAssetSale } {
  if (asset.disposal !== null) return { problem: 'disposed' };
  const wallet = wallets.find((w) => w.id === form.walletId);
  if (!wallet || wallet.currency !== asset.currency) return { problem: 'wallet' };
  const grossMinor = parsePositiveAmount(form.gross, asset.currency);
  if (grossMinor === null) return { problem: 'proceeds' };
  const sellingCostsMinor =
    form.sellingCosts.trim() === '' ? 0 : parseValue(form.sellingCosts, asset.currency);
  if (sellingCostsMinor === null || sellingCostsMinor >= grossMinor) {
    return { problem: 'sellingCosts' };
  }
  if (!LocalDateSchema.safeParse(form.date).success || form.date > today) {
    return { problem: 'date' };
  }
  if (form.date < asset.occurredLocalDate) return { problem: 'beforeAcquired' };
  const lastPart = livePartSalesOf(asset).at(-1)?.occurredLocalDate ?? null;
  if (lastPart !== null && form.date < lastPart) return { problem: 'beforePartSale' };
  const heldBasisPoints = ownershipOn(asset, ownership, form.date);
  let basisPointsSold: number | null = null;
  if (form.portion === 'part') {
    basisPointsSold = parsePercentBasisPoints(form.percentSold);
    if (basisPointsSold === null) return { problem: 'percentSold' };
    if (basisPointsSold >= heldBasisPoints) return { problem: 'soldTooMuch' };
  }
  if (!NoteSchema.safeParse(noteOf(form.note)).success) return { problem: 'note' };
  return {
    problem: null,
    checked: {
      basisPointsSold,
      heldBasisPoints,
      grossMinor,
      sellingCostsMinor,
      netMinor: grossMinor - sellingCostsMinor,
    },
  };
}

/**
 * Sells all or part of the share (ADR-029, F2): one `ASSET_SELL` movement of the net, never
 * income. A full sale with no selling costs is the part 1 `asset.dispose`, so an older app keeps
 * reading it; with costs it is `asset.sellAll`. The ids come from the form's opening, so a retry
 * posts once.
 */
export function sellAsset(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  asset: Asset,
  ownership: readonly AssetOwnership[],
  wallets: readonly Wallet[],
  ids: { movementId: Uuid; saleId: Uuid },
  form: AssetSaleForm,
  idempotencyKey: Uuid,
): Promise<Asset> {
  const today = localDateOf(deps.clock.now(), profile.timeZone);
  const result = checkAssetSale(asset, ownership, wallets, today, form);
  if (result.problem !== null) {
    return Promise.reject(new AssetError(result.problem, `invalid sale ${result.problem}`));
  }
  const c = result.checked;
  const sale = { walletId: form.walletId, movementId: ids.movementId, amountMinor: c.netMinor };
  const when = whenOn(form.date, profile.timeZone);
  const note = noteOf(form.note);
  return runAssetWrite(deps, () =>
    c.basisPointsSold !== null
      ? session.assets.sellPart(
          {
            assetId: asset.id,
            saleId: ids.saleId,
            basisPointsSold: c.basisPointsSold,
            heldBasisPoints: c.heldBasisPoints,
            sale,
            grossMinor: c.grossMinor,
            sellingCostsMinor: c.sellingCostsMinor,
            note,
            ...when,
          },
          asset.version,
          idempotencyKey,
        )
      : c.sellingCostsMinor === 0
        ? session.assets.dispose(
            { assetId: asset.id, kind: 'sold', sale, note, ...when },
            asset.version,
            idempotencyKey,
          )
        : session.assets.sellAll(
            {
              assetId: asset.id,
              sale,
              grossMinor: c.grossMinor,
              sellingCostsMinor: c.sellingCostsMinor,
              note,
              ...when,
            },
            asset.version,
            idempotencyKey,
          ),
  );
}

/** Undoes a part sale: its movement is voided and the sale stays in the history, marked undone. */
export function undoAssetPartSale(
  deps: AppDeps,
  { session }: OpenProfile,
  asset: Pick<Asset, 'id' | 'version'>,
  saleId: Uuid,
  idempotencyKey: Uuid,
): Promise<Asset> {
  return runAssetWrite(deps, () =>
    session.assets.undoPartSale(asset.id, saleId, asset.version, idempotencyKey),
  );
}

export interface AssetCoOwnerForm {
  /** A person's id, or '' for none chosen. */
  personId: string;
  date: string;
  /** Their share in percent; "0" ends it. */
  percent: string;
  note: string;
}

/**
 * Adds a named co-owner's share from a date (ADR-029). It posts nothing and never changes a
 * transaction; the repository refuses shares that would pass 100% on any date.
 */
export async function addAssetCoOwner(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  asset: Pick<Asset, 'id' | 'currency' | 'occurredLocalDate' | 'disposal'>,
  rowId: Uuid,
  form: AssetCoOwnerForm,
): Promise<AssetOwnership> {
  const today = localDateOf(deps.clock.now(), profile.timeZone);
  if (form.personId === '') return Promise.reject(new AssetError('person', 'no person'));
  // The person marked "This is me" holds the user's own share (EP-040): never a co-owner too.
  if (form.personId === (await session.household.selfPersonId())) {
    throw new AssetError('person', 'self as co-owner');
  }
  const zero = /^0+([.,]0+)?$/.test(form.percent.trim());
  const basisPoints = zero ? 0 : parsePercentBasisPoints(form.percent);
  if (basisPoints === null) return Promise.reject(new AssetError('ownership', 'invalid share'));
  const problem = assetRowProblem(asset, 'ownership', today, {
    date: form.date,
    amount: zero ? '100' : form.percent,
    note: form.note,
  });
  if (problem) return Promise.reject(new AssetError(problem, `invalid co-owner ${problem}`));
  return runAssetWrite(deps, () =>
    session.assets.addOwnership(rowId, {
      assetId: asset.id,
      date: form.date,
      basisPoints,
      personId: form.personId,
      note: noteOf(form.note),
    }),
  );
}

export interface AssetDamageForm {
  date: string;
  description: string;
  note: string;
}

export function assetDamageProblem(
  asset: Pick<Asset, 'occurredLocalDate'>,
  today: LocalDate,
  form: AssetDamageForm,
): AssetIssue | null {
  if (!LocalDateSchema.safeParse(form.date).success || form.date > today) return 'date';
  if (form.date < asset.occurredLocalDate) return 'beforeAcquired';
  const description = form.description.trim();
  if (description.length < 1 || description.length > 120) return 'description';
  const note = noteOf(form.note);
  if (note !== null && note.length > 500) return 'note';
  return null;
}

/**
 * Adds (`event` null) or changes a damage record. It never creates an expense or changes a
 * valuation (ADR-029): a repair is a transaction linked to the asset.
 */
export function saveAssetDamage(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  asset: Pick<Asset, 'id' | 'occurredLocalDate'>,
  id: Uuid,
  event: Pick<AssetEvent, 'version'> | null,
  form: AssetDamageForm,
): Promise<AssetEvent> {
  const today = localDateOf(deps.clock.now(), profile.timeZone);
  const problem = assetDamageProblem(asset, today, form);
  if (problem) return Promise.reject(new AssetError(problem, `invalid damage ${problem}`));
  return runAssetWrite(deps, () =>
    session.assets.saveEvent(
      id,
      {
        assetId: asset.id,
        date: form.date,
        description: form.description.trim(),
        note: noteOf(form.note),
      },
      event?.version ?? null,
    ),
  );
}

export function deleteAssetDamage(
  deps: AppDeps,
  open: OpenProfile,
  event: Pick<AssetEvent, 'id' | 'version'>,
): Promise<void> {
  return runAssetWrite(deps, async () => {
    await open.session.assets.deleteEvent(event.id, event.version);
    await removePhotosOf(deps, open, [event.id]);
  });
}
