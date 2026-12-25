import type {
  Asset,
  GoldForm,
  GoldPurity,
  Holding,
  HoldingPrice,
  HoldingTrade,
  WeightUnit,
  AssetEvent,
  AssetOwnership,
  AssetValuation,
  Attachment,
  AttachmentSubjectKind,
  Budget,
  Debt,
  DebtInput,
  DebtPaymentInput,
  DebtSettlement,
  Person,
  DashboardPreferences,
  ProfileSettings,
  FormFactor,
  Goal,
  GroupAnnotation,
  GroupInput,
  Receipt,
  TransactionGroup,
  GoalEntry,
  MemberBudget,
  WalletDetails,
  Household,
  PaymentCard,
  CardKind,
  CardNetwork,
  GoalSource,
  PersonGroupKey,
  Category,
  CloudLink,
  CategoryKind,
  CurrencyCode,
  DecimalRate,
  ExchangeRate,
  IanaTimeZone,
  LedgerEntry,
  LocalDate,
  ConflictGroup,
  PullPage,
  SyncTable,
  PushRequest,
  PushResponse,
  Locale,
  ThemeChoice,
  AppLock,
  Movement,
  MovementInput,
  Refund,
  IncomeReturnInput,
  RefundInput,
  RefundAnnotation,
  RefundLink,
  Profile,
  RecordLink,
  RecordLinkInput,
  RecordRevision,
  OccurrenceBlock,
  OccurrenceStatus,
  RecurringDefaults,
  RecurringOccurrence,
  RecurringRule,
  RecurringRuleVersion,
  RecurringSchedule,
  ReminderDays,
  RemindersSwitch,
  Template,
  Transaction,
  TransactionAnnotation,
  TransactionInput,
  Transfer,
  TransferAnnotation,
  TransferInput,
  UtcTimestamp,
  Uuid,
  Wallet,
  WalletType,
  Tag,
  Event,
  Merchant,
  Product,
  AddDebtChargeCommand,
  CorrectFinancedPurchaseCommand,
  EarlySettlementInput,
  LedgerCommand,
  FinancedPurchaseInput,
  RebateDebtChargeCommand,
  VoidDebtChargeCommand,
  DebtScheduleItem,
  DebtScheduleVersion,
  ScheduleFrequency,
  ScheduleReason,
} from '@expense-planner/contracts';
import type { PlannedItem } from '@expense-planner/domain';
import type { WalletDayTotal } from '@expense-planner/domain';

// Ports the use cases need (ADR-014). data-access implements them; TypeScript matches them by
// shape, so data-access never imports this package.

/**
 * Device-level registry, outside any profile database: which profile is active, a profile
 * being created, and the language to start in before a database is open (ADR-013).
 */
export interface RegistryState {
  deviceId: Uuid | null;
  activeProfileId: Uuid | null;
  /** Set before a profile database is created, so an interrupted onboarding resumes it. */
  pendingProfileId: Uuid | null;
  /** Copy of the profile locale for startup; the profile is the source of truth. */
  language: Locale | null;
  /** Theme choice of this device (EP-024); null follows the device. */
  theme: ThemeChoice | null;
  /** App lock of this device (EP-029); null when off. Never in a backup, an export or sync. */
  appLock: AppLock | null;
  /** EP-033: whether this device shows reminders; null means on (ADR-043). */
  reminders: RemindersSwitch | null;
}

export interface AppRegistry {
  load(): Promise<RegistryState>;
  update(patch: Partial<RegistryState>): Promise<void>;
}

export interface NewProfileInput {
  name: string | null;
  locale: Locale;
  baseCurrency: CurrencyCode;
  timeZone: IanaTimeZone;
}

export interface ProfileRepositoryPort {
  get(): Promise<Profile | null>;
  createWithDefaults(input: NewProfileInput): Promise<{ profile: Profile; created: boolean }>;
  update(changes: Partial<NewProfileInput>, expectedVersion: number): Promise<Profile>;
}

export interface NewWalletInput {
  name: string;
  currency: CurrencyCode;
  type: WalletType;
  icon: string | null;
  openingMinor: number;
  occurredAt: UtcTimestamp;
  occurredTz: IanaTimeZone;
  occurredLocalDate: LocalDate;
}

export interface WalletChangesInput {
  name?: string;
  type?: WalletType;
  includeInAvailableCash?: boolean;
  isRestricted?: boolean;
}

export interface Occurrence {
  occurredAt: UtcTimestamp;
  occurredTz: IanaTimeZone;
  occurredLocalDate: LocalDate;
}

/** Wallet storage (EP-007, EP-009). Writes take the version the user saw. */
export interface WalletRepositoryPort {
  list(options?: { includeArchived?: boolean }): Promise<Wallet[]>;
  get(id: Uuid): Promise<Wallet | null>;
  create(input: NewWalletInput, idempotencyKey: Uuid): Promise<Wallet>;
  update(id: Uuid, changes: WalletChangesInput, expectedVersion: number): Promise<Wallet>;
  archive(id: Uuid, expectedVersion: number): Promise<Wallet>;
  unarchive(id: Uuid, expectedVersion: number): Promise<Wallet>;
  reorder(ids: readonly Uuid[]): Promise<void>;
  delete(id: Uuid, expectedVersion: number): Promise<void>;
  listDeleted(): Promise<Wallet[]>;
  restore(id: Uuid, expectedVersion: number): Promise<Wallet>;
  inUse(id: Uuid): Promise<boolean>;
  adjustBalance(
    id: Uuid,
    targetBalanceMinor: number,
    when: Occurrence,
    idempotencyKey: Uuid,
  ): Promise<number>;
  correctOpening(id: Uuid, openingMinor: number, idempotencyKey: Uuid): Promise<number>;
  /** History order: occurrence time, then append order. */
  entries(walletId: Uuid): Promise<LedgerEntry[]>;
  /** Daily totals of all the wallets (ADR-037): balances without reading every entry. */
  dayTotals(): Promise<WalletDayTotal[]>;
  /** EP-043 (ADR-031, Q2): starts a tracking period now; posts nothing. */
  startInvestment(
    id: Uuid,
    period: { id: Uuid; costCurrency: CurrencyCode; openingCostMinor: number | null },
    expectedVersion: number,
  ): Promise<Wallet>;
  /** Ends the open tracking period now; its figures and history are kept. */
  endInvestment(id: Uuid, expectedVersion: number): Promise<Wallet>;
  setInvestmentOpeningCost(
    id: Uuid,
    openingCostMinor: number | null,
    expectedVersion: number,
  ): Promise<Wallet>;
}

export interface TransferWithFeePort {
  transfer: Transfer;
  fee: Transaction | null;
}

export interface PagePort<T> {
  items: T[];
  /** Pass as `after` for the next page; null at the end. */
  next: string | null;
}

/** Newest-first read (EP-011): inclusive UTC bounds and a cursor from a previous page. */
export interface OccurredRangePort {
  fromAt?: UtcTimestamp | null;
  toAt?: UtcTimestamp | null;
  after?: string | null;
  limit?: number;
}

/** Capital movements (ADR-019). Each write takes the user action's idempotency key. */
export interface MovementRepositoryPort {
  get(id: Uuid): Promise<Movement | null>;
  listForWallet(walletId: Uuid): Promise<Movement[]>;
  record(input: MovementInput, idempotencyKey: Uuid): Promise<Movement>;
  revise(input: MovementInput, expectedVersion: number, idempotencyKey: Uuid): Promise<Movement>;
  void(id: Uuid, expectedVersion: number, idempotencyKey: Uuid): Promise<Movement>;
}

/** Transactions and transfers (EP-010). Each write takes the user action's idempotency key. */
export interface TransactionRepositoryPort {
  /** Newest first (occurredAt, then id, descending), voided included (EP-011). */
  listByOccurred(range?: OccurredRangePort): Promise<PagePort<Transaction>>;
  listTransfersByOccurred(range?: OccurredRangePort): Promise<PagePort<Transfer>>;
  get(id: Uuid): Promise<Transaction | null>;
  getTransfer(id: Uuid): Promise<TransferWithFeePort | null>;
  record(input: TransactionInput, idempotencyKey: Uuid): Promise<Transaction>;
  revise(
    input: TransactionInput,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Transaction>;
  /** Category, note or priority: posts nothing (ADR-020). */
  annotate(
    input: TransactionAnnotation,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Transaction>;
  void(id: Uuid, expectedVersion: number, idempotencyKey: Uuid): Promise<Transaction>;
  recordTransfer(input: TransferInput, idempotencyKey: Uuid): Promise<TransferWithFeePort>;
  reviseTransfer(
    input: TransferInput,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<TransferWithFeePort>;
  /** A transfer's note: posts nothing (ADR-020). */
  annotateTransfer(
    input: TransferAnnotation,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<TransferWithFeePort>;
  voidTransfer(
    id: Uuid,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<TransferWithFeePort>;
  /** A record's category and metadata changes, oldest first (OD-40). */
  revisions(recordId: Uuid): Promise<RecordRevision[]>;
  /** EP-017: a purchase paid from several wallets with its payments, voided ones included. */
  getGroup(id: Uuid): Promise<PurchaseGroupPort | null>;
  recordGroup(input: GroupInput, idempotencyKey: Uuid): Promise<PurchaseGroupPort>;
  /** Sets every live payment's categories from the purchase's; posts nothing (ADR-020). */
  annotateGroup(input: GroupAnnotation, idempotencyKey: Uuid): Promise<PurchaseGroupPort>;
  voidGroup(id: Uuid, expectedVersion: number, idempotencyKey: Uuid): Promise<PurchaseGroupPort>;
}

export interface PurchaseGroupPort {
  group: TransactionGroup;
  payments: Transaction[];
}

/** EP-017: what S18 edits on a receipt; its subject is fixed once saved (ADR-052). */
export type ReceiptInputPort = Pick<
  Receipt,
  'merchantName' | 'receiptDate' | 'invoiceNumber' | 'pricesIncludeTax' | 'status' | 'lines'
> &
  /** EP-045: absent clears the merchant record (ADR-053). */
  Partial<Pick<Receipt, 'merchantId'>>;

export type ReceiptSubjectPort =
  { transactionId: Uuid; groupId: null } | { transactionId: null; groupId: Uuid };

/** EP-017: receipts; they post nothing (ADR-052). */
export interface ReceiptRepositoryPort {
  get(id: Uuid): Promise<Receipt | null>;
  /** The live receipt of an expense or a purchase, or null. */
  forSubject(subjectId: Uuid): Promise<Receipt | null>;
  list(): Promise<Receipt[]>;
  create(id: Uuid, subject: ReceiptSubjectPort, input: ReceiptInputPort): Promise<Receipt>;
  update(id: Uuid, input: ReceiptInputPort, expectedVersion: number): Promise<Receipt>;
  delete(id: Uuid, expectedVersion: number): Promise<Receipt>;
}

/** What S14 edits on a person (ADR-028). */
export interface PersonInputPort {
  name: string;
  phone: string | null;
  note: string | null;
  groupKey: PersonGroupKey | null;
  customGroup: string | null;
}

/** People (ADR-028, EP-016). Archived, never deleted. */
export interface PersonRepositoryPort {
  get(id: Uuid): Promise<Person | null>;
  /** Archived people included, by name. */
  list(): Promise<Person[]>;
  create(id: Uuid, input: PersonInputPort): Promise<Person>;
  update(id: Uuid, input: PersonInputPort, expectedVersion: number): Promise<Person>;
  archive(id: Uuid, expectedVersion: number): Promise<Person>;
  restore(id: Uuid, expectedVersion: number): Promise<Person>;
}

/** EP-041 (option A): a wallet's bank details and credit terms; null clears a field. */
export interface WalletDetailsChangesPort {
  bankName?: string | null;
  accountLast4?: string | null;
  creditLimitMinor?: number | null;
  statementDay?: number | null;
  paymentDueDay?: number | null;
  dueReminderDaysBefore?: ReminderDays | null;
}

/** EP-041 (ADR-032, option A): one details record per wallet, never a balance. */
export interface WalletDetailsRepositoryPort {
  get(walletId: Uuid): Promise<WalletDetails | null>;
  set(walletId: Uuid, changes: WalletDetailsChangesPort): Promise<WalletDetails>;
}

/** EP-040 (D2, option A): the profile's household record, which person is "This is me". */
export interface HouseholdRepositoryPort {
  get(): Promise<Household | null>;
  selfPersonId(): Promise<Uuid | null>;
  setSelf(personId: Uuid | null): Promise<Household>;
}

/** What a member budget form edits (EP-040, D6). The person is fixed once saved. */
export interface MemberBudgetInputPort {
  personId: Uuid;
  name: string;
  currency: CurrencyCode;
  limitMinor: number;
  categoryIds: Uuid[];
  period: 'month';
}

/** Member budgets (EP-040, ADR-028): never in "total budgeted". */
export interface MemberBudgetRepositoryPort {
  list(options?: { includeArchived?: boolean }): Promise<MemberBudget[]>;
  get(id: Uuid): Promise<MemberBudget | null>;
  create(id: Uuid, input: MemberBudgetInputPort): Promise<MemberBudget>;
  update(
    id: Uuid,
    input: Omit<MemberBudgetInputPort, 'personId'>,
    expectedVersion: number,
  ): Promise<MemberBudget>;
  archive(id: Uuid, expectedVersion: number): Promise<MemberBudget>;
  unarchive(id: Uuid, expectedVersion: number): Promise<MemberBudget>;
}

/** What the card form edits (EP-041). Wallet and kind are fixed once saved. */
export interface PaymentCardInputPort {
  walletId: Uuid;
  kind: CardKind;
  nickname: string;
  network: CardNetwork;
  last4: string | null;
  expiryMonth: number | null;
  expiryYear: number | null;
}

/** Cards (EP-041, ADR-032): labels only, never a balance. */
export interface PaymentCardRepositoryPort {
  list(): Promise<PaymentCard[]>;
  get(id: Uuid): Promise<PaymentCard | null>;
  create(id: Uuid, input: PaymentCardInputPort): Promise<PaymentCard>;
  update(
    id: Uuid,
    input: Omit<PaymentCardInputPort, 'walletId' | 'kind'>,
    expectedVersion: number,
  ): Promise<PaymentCard>;
  archive(id: Uuid, expectedVersion: number): Promise<PaymentCard>;
  restore(id: Uuid, expectedVersion: number): Promise<PaymentCard>;
}

/** What S28 edits on a goal (ADR-041). Currency and source are fixed once saved (D2). */
export interface GoalInputPort {
  name: string;
  currency: CurrencyCode;
  targetMinor: number;
  targetDate: LocalDate | null;
  source: GoalSource;
  walletIds: Uuid[];
}

/** A set-aside entry (D5): positive sets aside, negative takes back. */
export interface GoalEntryInputPort {
  amountMinor: number;
  date: LocalDate;
  note: string | null;
}

/** Savings goals (EP-095, ADR-041). Nothing here posts or changes a balance. */
export interface GoalRepositoryPort {
  get(id: Uuid): Promise<Goal | null>;
  /** Completed goals included, oldest first. */
  list(): Promise<Goal[]>;
  listEntries(): Promise<GoalEntry[]>;
  entriesOf(goalId: Uuid): Promise<GoalEntry[]>;
  create(id: Uuid, input: GoalInputPort): Promise<Goal>;
  update(id: Uuid, input: GoalInputPort, expectedVersion: number): Promise<Goal>;
  complete(id: Uuid, expectedVersion: number): Promise<Goal>;
  reopen(id: Uuid, expectedVersion: number): Promise<Goal>;
  delete(id: Uuid, expectedVersion: number): Promise<void>;
  addEntry(id: Uuid, goalId: Uuid, input: GoalEntryInputPort): Promise<GoalEntry>;
  deleteEntry(id: Uuid, expectedVersion: number): Promise<void>;
}

/** Tags (ADR-045, EP-039). Nothing here posts or changes a transaction. */
export interface TagRepositoryPort {
  get(id: Uuid): Promise<Tag | null>;
  /** By name. */
  list(): Promise<Tag[]>;
  /** The tag with this name, made if there is none (D4). */
  create(name: string): Promise<Tag>;
  /** Refused onto a name another tag has (`TagNameInUseError`). */
  rename(id: Uuid, name: string, expectedVersion: number): Promise<Tag>;
  /** Tombstones the tag and its links in one write. */
  delete(id: Uuid, expectedVersion: number): Promise<void>;
}

/** What S31 edits on a merchant (ADR-053). */
export interface MerchantInputPort {
  name: string;
  note: string | null;
  /** 1 to 5, or null. */
  rating: number | null;
}

/** Merchants (ADR-053, EP-045). Nothing here posts or changes a transaction. */
export interface MerchantRepositoryPort {
  get(id: Uuid): Promise<Merchant | null>;
  /** By name. */
  list(): Promise<Merchant[]>;
  /** The live merchant with this name, case and spaces ignored. */
  findByName(name: string): Promise<Merchant | null>;
  /** The merchant with this name, made if there is none. */
  create(input: MerchantInputPort): Promise<Merchant>;
  /** Refused onto a name another merchant has (`NameInUseError`). */
  update(id: Uuid, input: MerchantInputPort, expectedVersion: number): Promise<Merchant>;
  /** Tombstones the merchant and its links in one write. */
  delete(id: Uuid, expectedVersion: number): Promise<void>;
}

/** A valuation or ownership change as the S33 forms give it (EP-042, Q2). */
export interface AssetRowInputPort {
  assetId: Uuid;
  date: LocalDate;
  note: string | null;
}

type AssetPayload<T extends LedgerCommand['type']> = Extract<LedgerCommand, { type: T }>['payload'];

/** A manual gold price as the form gives it (ADR-031). */
export interface HoldingPriceInputPort {
  form: GoldForm;
  purity: GoldPurity;
  unit: WeightUnit;
  currency: CurrencyCode;
  priceMinor: number;
  date: LocalDate;
  note: string | null;
}

/**
 * Gold holdings (EP-043; ADR-023, ADR-031). A holding and its trades change only through ledger
 * commands with the action's idempotency key; prices post nothing.
 */
export interface HoldingRepositoryPort {
  get(id: Uuid): Promise<Holding | null>;
  /** Every holding, deleted ones included. */
  list(): Promise<Holding[]>;
  /** Every trade, voided ones included. */
  listTrades(): Promise<HoldingTrade[]>;
  getTrade(id: Uuid): Promise<HoldingTrade | null>;
  buy(input: AssetPayload<'holding.buy'>, idempotencyKey: Uuid): Promise<HoldingTrade>;
  sell(input: AssetPayload<'holding.sell'>, idempotencyKey: Uuid): Promise<HoldingTrade>;
  voidTrade(trade: HoldingTrade, idempotencyKey: Uuid): Promise<HoldingTrade>;
  annotate(
    input: AssetPayload<'holding.annotate'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Holding>;
  delete(holdingId: Uuid, expectedVersion: number, idempotencyKey: Uuid): Promise<Holding>;
  /** Live prices. */
  listPrices(): Promise<HoldingPrice[]>;
  addPrice(id: Uuid, input: HoldingPriceInputPort): Promise<HoldingPrice>;
  deletePrice(id: Uuid, expectedVersion: number): Promise<void>;
}

/**
 * Assets (EP-042 part 1; ADR-019, ADR-023). The asset and its cash change only through ledger
 * commands with the action's idempotency key; valuations and ownership changes post nothing.
 */
export interface AssetRepositoryPort {
  get(id: Uuid): Promise<Asset | null>;
  /** Every asset, deleted ones included. */
  list(): Promise<Asset[]>;
  /** Live valuations and ownership changes of every asset. */
  listValuations(): Promise<AssetValuation[]>;
  listOwnership(): Promise<AssetOwnership[]>;
  acquire(input: AssetPayload<'asset.acquire'>, idempotencyKey: Uuid): Promise<Asset>;
  /** EP-117 (ADR-054): the asset, its down payment, its debt and charges, in one commit. */
  acquireFinanced(
    input: AssetPayload<'asset.acquireFinanced'>,
    idempotencyKey: Uuid,
  ): Promise<Asset>;
  correctFinanced(
    input: AssetPayload<'asset.correctFinanced'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Asset>;
  revise(
    input: AssetPayload<'asset.revise'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Asset>;
  annotate(
    input: AssetPayload<'asset.annotate'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Asset>;
  dispose(
    input: AssetPayload<'asset.dispose'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Asset>;
  /** EP-042 part 2 (ADR-029): total price, known cost and depreciation; posts nothing. */
  setDetails(
    input: AssetPayload<'asset.setDetails'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Asset>;
  sellAll(
    input: AssetPayload<'asset.sellAll'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Asset>;
  sellPart(
    input: AssetPayload<'asset.sellPart'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Asset>;
  undoPartSale(
    assetId: Uuid,
    saleId: Uuid,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Asset>;
  reopen(id: Uuid, expectedVersion: number, idempotencyKey: Uuid): Promise<Asset>;
  /** Q1: an asset with no live cash, with its valuations, ownership changes and links. */
  delete(id: Uuid, expectedVersion: number, idempotencyKey: Uuid): Promise<void>;
  addValuation(
    id: Uuid,
    input: AssetRowInputPort & { valueMinor: number },
  ): Promise<AssetValuation>;
  /** With `personId`, a named co-owner's share (ADR-029). */
  addOwnership(
    id: Uuid,
    input: AssetRowInputPort & { basisPoints: number; personId?: Uuid | null },
  ): Promise<AssetOwnership>;
  deleteValuation(id: Uuid, expectedVersion: number): Promise<void>;
  deleteOwnership(id: Uuid, expectedVersion: number): Promise<void>;
  /** Damage records (ADR-029): post nothing. */
  listEvents(): Promise<AssetEvent[]>;
  saveEvent(
    id: Uuid,
    input: AssetRowInputPort & { description: string },
    expectedVersion: number | null,
  ): Promise<AssetEvent>;
  deleteEvent(id: Uuid, expectedVersion: number): Promise<void>;
}

/** What S32 edits on a product (ADR-053). */
export interface ProductInputPort {
  name: string;
  brand: string | null;
  defaultUnit: string | null;
}

/** Products (ADR-053, EP-045): prices are read from confirmed receipts, never stored. */
export interface ProductRepositoryPort {
  get(id: Uuid): Promise<Product | null>;
  list(): Promise<Product[]>;
  create(input: ProductInputPort): Promise<Product>;
  update(id: Uuid, input: ProductInputPort, expectedVersion: number): Promise<Product>;
  delete(id: Uuid, expectedVersion: number): Promise<void>;
}

/** What S29 edits on an event (ADR-045). */
export interface EventInputPort {
  name: string;
  startDate: LocalDate;
  endDate: LocalDate | null;
  note: string | null;
  budgetMinor: number | null;
  budgetCurrency: CurrencyCode | null;
}

/** Events and trips (ADR-045, EP-039). Nothing here posts or changes a transaction. */
export interface EventRepositoryPort {
  get(id: Uuid): Promise<Event | null>;
  /** Archived events included, latest start first. */
  list(): Promise<Event[]>;
  create(id: Uuid, input: EventInputPort): Promise<Event>;
  update(id: Uuid, input: EventInputPort, expectedVersion: number): Promise<Event>;
  archive(id: Uuid, expectedVersion: number): Promise<Event>;
  restore(id: Uuid, expectedVersion: number): Promise<Event>;
  /** Tombstones the event, the links to it and its participants in one write. */
  delete(id: Uuid, expectedVersion: number): Promise<void>;
}

/** Home preferences per form factor (EP-053, Batch 8). Nothing here posts. */
/** EP-038 PR B: repayment schedule versions and items; saved together, never changed. */
export interface DebtSchedulePort {
  listAll(): Promise<{ versions: DebtScheduleVersion[]; items: DebtScheduleItem[] }>;
  listFor(debtId: Uuid): Promise<{ versions: DebtScheduleVersion[]; items: DebtScheduleItem[] }>;
  saveVersion(input: {
    debtId: Uuid;
    number: number;
    effectiveDate: LocalDate;
    frequency: ScheduleFrequency;
    reason: ScheduleReason;
    repaidBeforeMinor: number;
    items: readonly PlannedItem[];
  }): Promise<DebtScheduleVersion>;
}

export interface DashboardPreferencesPort {
  /** Null while the user has changed nothing for this dashboard and form factor. */
  get(dashboardId: string, formFactor: FormFactor): Promise<DashboardPreferences | null>;
  set(
    input: Pick<
      DashboardPreferences,
      'dashboardId' | 'formFactor' | 'sections' | 'defaultPeriod' | 'defaultCurrency'
    > & { preferredDashboard?: string | null },
    expectedVersion: number | null,
  ): Promise<DashboardPreferences>;
}

/** Debts and payments (ADR-004, ADR-021). Each write takes the user action's idempotency key. */
export interface DebtRepositoryPort {
  get(id: Uuid): Promise<Debt | null>;
  list(): Promise<Debt[]>;
  listSettlements(): Promise<DebtSettlement[]>;
  settlementsOf(debtId: Uuid): Promise<DebtSettlement[]>;
  getSettlement(id: Uuid): Promise<DebtSettlement | null>;
  open(input: DebtInput, idempotencyKey: Uuid): Promise<Debt>;
  revise(
    input: {
      debtId: Uuid;
      principalMinor: number;
      cash: { walletId: Uuid; movementId: Uuid } | null;
    } & Occurrence,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Debt>;
  annotate(
    input: {
      debtId: Uuid;
      personId: Uuid | null;
      counterpartyName: string | null;
      dueDate: LocalDate | null;
      reminderDaysBefore?: ReminderDays | null;
      overdueReminder?: boolean;
      note: string | null;
    },
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Debt>;
  void(id: Uuid, expectedVersion: number, idempotencyKey: Uuid): Promise<Debt>;
  settle(input: DebtPaymentInput, idempotencyKey: Uuid): Promise<DebtSettlement>;
  voidSettlement(id: Uuid, expectedVersion: number, idempotencyKey: Uuid): Promise<DebtSettlement>;
  writeOff(
    id: Uuid,
    when: Occurrence & { reason?: string | null },
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Debt>;
  reopen(id: Uuid, expectedVersion: number, idempotencyKey: Uuid): Promise<Debt>;
  // EP-038: financed purchases, charges, rebates and early settlement (ADR-021, ADR-030).
  createFinancedPurchase(input: FinancedPurchaseInput, idempotencyKey: Uuid): Promise<Debt>;
  correctFinancedPurchase(
    input: CorrectFinancedPurchaseCommand['payload'],
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<unknown>;
  addCharge(
    input: AddDebtChargeCommand['payload'],
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Debt>;
  voidCharge(
    input: VoidDebtChargeCommand['payload'],
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Debt>;
  rebateCharge(
    input: RebateDebtChargeCommand['payload'],
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Debt>;
  settleEarly(
    input: EarlySettlementInput,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Debt>;
  // ADR-048 (EP-104, EP-105): the Return, forgiveness and charges on money lent.
  returnFinancedPurchase(
    input: LedgerPayload<'financedPurchase.return'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<unknown>;
  /** ADR-049 (EP-113): a paid charge on money lent given back. */
  returnCharge(input: LedgerPayload<'debt.returnCharge'>, idempotencyKey: Uuid): Promise<unknown>;
  forgive(
    input: LedgerPayload<'debt.forgive'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Debt>;
  cancelForgiveness(
    input: LedgerPayload<'debt.cancelForgiveness'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Debt>;
  addLentCharge(
    input: LedgerPayload<'debt.addLentCharge'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Debt>;
  correctLentCharge(
    input: LedgerPayload<'debt.correctLentCharge'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Debt>;
  waiveLentCharge(
    input: LedgerPayload<'debt.waiveLentCharge'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Debt>;
  voidLentCharge(
    input: LedgerPayload<'debt.voidLentCharge'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Debt>;
}

/** The payload of one ledger command type. */
type LedgerPayload<T extends LedgerCommand['type']> = Extract<
  LedgerCommand,
  { type: T }
>['payload'];

/** Links between records (ADR-020). They never touch money. */
export interface RecordLinkRepositoryPort {
  /**
   * `at` dates a new link (EP-039): a link written by the save that created its record carries
   * the record's creation time, so a later link shows the record as Edited.
   */
  link(input: RecordLinkInput, options?: { at?: UtcTimestamp }): Promise<RecordLink>;
  unlink(id: Uuid): Promise<RecordLink>;
  /** Live links, or tombstones too with `includeDeleted`. */
  listBySource(sourceId: Uuid, options?: { includeDeleted?: boolean }): Promise<RecordLink[]>;
  listByTarget(targetId: Uuid): Promise<RecordLink[]>;
}

export interface NewCategoryInput {
  kind: CategoryKind;
  name: string;
  parentId?: Uuid | null;
  icon?: string | null;
  color?: string | null;
}

export interface CategoryChangesInput {
  name?: string;
  parentId?: Uuid | null;
  icon?: string | null;
  color?: string | null;
}

/** Categories (EP-007, ADR-017). Writes take the version the user saw. */
export interface CategoryRepositoryPort {
  /** Live categories in list order; archived ones only when asked for. */
  list(options?: { kind?: CategoryKind; includeArchived?: boolean }): Promise<Category[]>;
  /** Archived ones included, so history stays readable. */
  get(id: Uuid): Promise<Category | null>;
  create(input: NewCategoryInput): Promise<Category>;
  update(id: Uuid, changes: CategoryChangesInput, expectedVersion: number): Promise<Category>;
  archive(id: Uuid, expectedVersion: number): Promise<Category>;
  unarchive(id: Uuid, expectedVersion: number): Promise<Category>;
  /** Sets the order of one kind's categories; `ids` lists each of them once. */
  reorder(kind: CategoryKind, ids: readonly Uuid[]): Promise<void>;
  /** True when a transaction or a budget names this category directly (ADR-036). */
  affectsRecords(id: Uuid): Promise<boolean>;
  /** Tombstones an unused category; VALIDATION_ERROR when it is in use. */
  delete(id: Uuid, expectedVersion: number): Promise<void>;
}

export type TemplateInputPort = Omit<
  Template,
  | 'id'
  | 'ownerId'
  | 'createdAt'
  | 'updatedAt'
  | 'schemaVersion'
  | 'version'
  | 'deletedAt'
  | 'deviceId'
  | 'lastUsedAt'
  | 'useCount'
  | 'archivedAt'
  | 'favourite'
>;

/** Transaction templates (EP-015): defaults only, never postings. */
export interface TemplateRepositoryPort {
  list(): Promise<Template[]>;
  get(id: Uuid): Promise<Template | null>;
  create(input: TemplateInputPort): Promise<Template>;
  update(id: Uuid, input: TemplateInputPort, expectedVersion: number): Promise<Template>;
  markUsed(id: Uuid): Promise<Template>;
  /** EP-065: archive (true) or restore (false); an unchanged value writes nothing. */
  setArchived(id: Uuid, archived: boolean, expectedVersion: number): Promise<Template>;
  /** EP-065: mark or unmark a favourite; an unchanged value writes nothing. */
  setFavourite(id: Uuid, favourite: boolean, expectedVersion: number): Promise<Template>;
  delete(id: Uuid, expectedVersion: number): Promise<void>;
}

export type RecurringRuleInputPort = Pick<
  RecurringRule,
  'title' | 'postingMode' | 'timeZone' | 'sourceTemplateId'
> &
  Partial<Pick<RecurringRule, 'reminderDaysBefore'>>;

export interface RecurringVersionInputPort {
  effectiveFrom: LocalDate;
  defaults: RecurringDefaults;
  schedule: RecurringSchedule;
}

export interface NewOccurrencePort {
  id: Uuid;
  ruleId: Uuid;
  scheduledDate: LocalDate;
  status: 'pending' | 'skipped';
  versionId: Uuid | null;
  blockedReason: OccurrenceBlock | null;
}

export type OccurrencePostingPort =
  | { type: 'transaction.record'; payload: TransactionInput }
  | { type: 'transfer.record'; payload: TransferInput };

export type RecurringRuleChangePort = Partial<
  Pick<
    RecurringRule,
    | 'title'
    | 'postingMode'
    | 'status'
    | 'pausedAt'
    | 'resumedAt'
    | 'autoSwitchedAt'
    | 'deletedAt'
    | 'pausedUntil'
    | 'reminderDaysBefore'
  >
>;

/** Recurring rules, versions and occurrences (S20, ADR-016, ADR-027). */
export interface RecurringRepositoryPort {
  listRules(): Promise<RecurringRule[]>;
  getRule(id: Uuid): Promise<RecurringRule | null>;
  /** Oldest effective date first. */
  listVersions(ruleId: Uuid): Promise<RecurringRuleVersion[]>;
  allVersions(): Promise<Map<Uuid, RecurringRuleVersion[]>>;
  createRule(
    input: RecurringRuleInputPort,
    first: RecurringVersionInputPort,
  ): Promise<{ rule: RecurringRule; version: RecurringRuleVersion }>;
  updateRule(
    id: Uuid,
    expectedVersion: number,
    change: RecurringRuleChangePort,
    options?: { cancelPending?: boolean; version?: RecurringVersionInputPort },
  ): Promise<RecurringRule>;
  putVersion(ruleId: Uuid, input: RecurringVersionInputPort): Promise<RecurringRuleVersion>;
  getOccurrence(id: Uuid): Promise<RecurringOccurrence | null>;
  occurrencesOf(ruleId: Uuid): Promise<RecurringOccurrence[]>;
  occurrencesIn(status: OccurrenceStatus): Promise<RecurringOccurrence[]>;
  latestOf(
    ruleId: Uuid,
    options: { withCount: boolean },
  ): Promise<{ last: RecurringOccurrence | null; count: number }>;
  addOccurrence(
    input: NewOccurrencePort,
  ): Promise<{ occurrence: RecurringOccurrence; created: boolean }>;
  skip(id: Uuid, expectedVersion: number): Promise<RecurringOccurrence>;
  post(
    occurrence: Omit<NewOccurrencePort, 'status' | 'blockedReason'>,
    posting: OccurrencePostingPort,
  ): Promise<RecurringOccurrence>;
}

export interface ExchangeRateInputPort {
  currency: CurrencyCode;
  quoteCurrency: CurrencyCode;
  rate: DecimalRate;
  setOn: LocalDate;
}

/** Manual exchange rates (EP-030, ADR-038): one live rate per pair. */
export interface ExchangeRateRepositoryPort {
  list(): Promise<ExchangeRate[]>;
  set(input: ExchangeRateInputPort, expectedVersion: number | null): Promise<ExchangeRate>;
  delete(id: Uuid, expectedVersion: number): Promise<void>;
}

/** EP-103: the profile settings that sync, one record per profile (D8). Nothing here posts. */
export interface ProfileSettingsPort {
  /** Null while no setting has been changed since this update. */
  get(): Promise<ProfileSettings | null>;
  /** Sets the given fields and keeps the others. */
  change(
    change: Partial<
      Pick<ProfileSettings, 'weekStart' | 'approachingPercent' | 'includeBalanceExcluded' | 'hijri'>
    >,
  ): Promise<ProfileSettings>;
}

/** Per-profile settings stored as text (EP-012). */
export interface SettingsRepositoryPort {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  /** A sync engine value (`sync.*`, unprefixed), read only: incomplete dates, held records. */
  syncMeta(key: `sync.${string}`): Promise<string | null>;
  /** The last export and the financial records saved since (EP-005, EP-027). */
  exportStatus(): Promise<{ lastExportAt: string | null; sinceExport: number }>;
  /** Records an export and restarts the count. */
  markExported(at: string): Promise<void>;
}

export type BudgetInputPort = Pick<
  Budget,
  'name' | 'currency' | 'limitMinor' | 'categoryIds' | 'period'
>;

/** Budgets (EP-013, ADR-006). VALIDATION_ERROR when a category already has an active budget. */
export interface BudgetRepositoryPort {
  list(options?: { includeArchived?: boolean }): Promise<Budget[]>;
  get(id: Uuid): Promise<Budget | null>;
  create(input: BudgetInputPort): Promise<Budget>;
  update(id: Uuid, input: BudgetInputPort, expectedVersion: number): Promise<Budget>;
  archive(id: Uuid, expectedVersion: number): Promise<Budget>;
  unarchive(id: Uuid, expectedVersion: number): Promise<Budget>;
}

/** Refunds (ADR-025). Each write takes the user action's idempotency key. */
export interface RefundRepositoryPort {
  get(id: Uuid): Promise<Refund | null>;
  list(): Promise<Refund[]>;
  /** Newest first, voided included. */
  listByOccurred(range?: OccurredRangePort): Promise<PagePort<Refund>>;
  listForOriginal(transactionId: Uuid): Promise<Refund[]>;
  /** ADR-048 and ADR-049: refunds that name a debt, voided ones included. */
  listAgainstDebt(debtId: Uuid): Promise<Refund[]>;
  listForWallet(walletId: Uuid): Promise<Refund[]>;
  record(input: RefundInput, idempotencyKey: Uuid): Promise<Refund>;
  revise(input: RefundInput, expectedVersion: number, idempotencyKey: Uuid): Promise<Refund>;
  void(id: Uuid, expectedVersion: number, idempotencyKey: Uuid): Promise<Refund>;
  annotate(input: RefundAnnotation, expectedVersion: number, idempotencyKey: Uuid): Promise<Refund>;
  link(input: RefundLink, expectedVersion: number, idempotencyKey: Uuid): Promise<Refund>;
  /** ADR-050 (EP-116): one `income.return` command. */
  returnIncome(input: IncomeReturnInput, idempotencyKey: Uuid): Promise<Refund>;
  voidTransferWithFeeRefunds(
    transferId: Uuid,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<void>;
}

/** Every stored row of one profile database (EP-028); data-access's `StoreSnapshot`. */
export interface BackupSnapshot {
  records: Record<string, object[]>;
  entries: LedgerEntry[];
  revisions: RecordRevision[];
  commands: object[];
  meta: Record<string, string>;
}

/**
 * Cloud link and sign-in session of one profile database (EP-020, E3, E5). Never in backups
 * or exports; Reset data and a restore remove it.
 */
export interface CloudStatePort {
  link(): Promise<CloudLink | null>;
  setLink(link: CloudLink | null): Promise<void>;
  /** The auth client's stored items. */
  sessionItems(): Promise<Record<string, string>>;
  /** Sets one item; null removes it. */
  setSessionItem(key: string, value: string | null): Promise<void>;
}

export interface CloudUser {
  id: Uuid;
  email: string;
}

/** A row of the account's cloud `profiles` table: the stored profile record (EP-019). */
export interface CloudProfileRow {
  id: Uuid;
  data: Record<string, unknown>;
}

/**
 * The cloud account (EP-020), implemented over Supabase in data-access. Failures throw a
 * contracts `CloudFailure`. Nothing here runs until the user starts signing in (E6).
 */
export interface CloudAccountPort {
  /** Emails a one-time code; creates the account on first use (E1). */
  requestCode(email: string): Promise<void>;
  verifyCode(email: string, code: string): Promise<CloudUser>;
  /** The user of the stored session, or null when signed out. */
  currentUser(): Promise<CloudUser | null>;
  /** The account's cloud profiles that are not tombstoned. */
  profiles(): Promise<CloudProfileRow[]>;
  /**
   * Uploads this device's profile row. 'taken': its id belongs to another account.
   * 'accountHasProfile': the account already holds another active profile; the server keeps
   * only the first one committed (one active profile per account).
   */
  insertProfile(profile: Profile): Promise<'inserted' | 'taken' | 'accountHasProfile'>;
  /** Ends the session on this device; works offline (E3). */
  signOut(): Promise<void>;
  /** Deletes the caller's cloud rows and account (E4). */
  deleteCloudData(): Promise<void>;
  /** EP-021: the `sync-push` function and `pull_changes`. */
  push(request: PushRequest): Promise<PushResponse>;
  pull(after: number, limit: number): Promise<PullPage>;
}

/**
 * Creates the cloud account adapter on first use (E6). Null when this build has no cloud
 * configuration. Nothing calls it before the user starts signing in.
 */
export type CloudAccountFactory = (storage: {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}) => Promise<CloudAccountPort | null>;

/** The server as sync reaches it: the signed-in cloud account (EP-021). */
export interface SyncTransportPort {
  push(request: PushRequest): Promise<PushResponse>;
  pull(after: number, limit: number): Promise<PullPage>;
}

/** Why sync stopped until something changes (ADR-018, EP-019 plan 3d). */
export type SyncPause =
  | 'formatTooOld'
  | 'idTaken'
  | 'uploadRefused'
  /** EP-023 (D6, D9). */
  | 'accountSuspended'
  | 'adminAccount';

/** Sync state of one profile, read locally with no request (S17). */
export interface SyncLocalStatus {
  paused: SyncPause | null;
  lastSyncedAt: string | null;
  /** Changes waiting to be sent. */
  waiting: number;
  /** Changes the server refused and server versions kept aside, for review (EP-022). */
  needsReview: number;
}

export type SyncRunOutcome =
  | { status: 'synced'; pulled: number }
  | { status: 'paused'; reason: SyncPause }
  | { status: 'notLinked' };

/** Push then pull for one profile (packages/sync). Network failures throw. */
export interface SyncSessionPort {
  status(): Promise<SyncLocalStatus>;
  run(transport: SyncTransportPort): Promise<SyncRunOutcome>;
  /** Changes set aside for review (EP-022). */
  conflicts(): Promise<ConflictGroup[]>;
  /** Closes one after the user's choice has been applied. */
  dismiss(key: string): Promise<void>;
  /** A stored record as this device shows it, or null. */
  read(table: SyncTable, id: Uuid): Promise<Record<string, unknown> | null>;
  /** Writes a settings record as a normal change that syncs ("Use my version", D4). */
  writeRecord(
    table: SyncTable,
    record: Record<string, unknown>,
    expectedVersion: number,
  ): Promise<void>;
}

/** A record that photos belong to (EP-094). */
export interface PhotoSubject {
  kind: AttachmentSubjectKind;
  id: Uuid;
}

/** Bill photo rows (EP-094, ADR-042); the bytes are in `PhotoFilesPort`. */
export interface AttachmentRepositoryPort {
  add(
    subject: PhotoSubject,
    photos: readonly {
      id: Uuid;
      byteSize: number;
      width: number;
      height: number;
      sha256: string;
    }[],
  ): Promise<Attachment[]>;
  remove(ids: readonly Uuid[]): Promise<Attachment[]>;
  listFor(subjectId: Uuid): Promise<Attachment[]>;
  listAll(): Promise<Attachment[]>;
}

/**
 * The bytes of one profile's photos, kept outside the database under each row's id (EP-094):
 * encrypted files on Android (D5), blobs in a database of their own on web. `thumb` is the small
 * copy shown in lists.
 */
export interface PhotoFilesPort {
  put(id: Uuid, full: Uint8Array, thumb: Uint8Array): Promise<void>;
  /** Null when this device has no file for the id. */
  get(id: Uuid, size: 'full' | 'thumb'): Promise<Uint8Array | null>;
  /** Removing a missing file is not an error. */
  remove(id: Uuid): Promise<void>;
  /** The ids that have a file, for the start-up check. */
  ids(): Promise<Uuid[]>;
}

/** Repositories of one open profile database. */
export interface ProfileSession {
  readonly profileId: Uuid;
  readonly profiles: ProfileRepositoryPort;
  readonly wallets: WalletRepositoryPort;
  readonly transactions: TransactionRepositoryPort;
  readonly movements: MovementRepositoryPort;
  readonly refunds: RefundRepositoryPort;
  readonly people: PersonRepositoryPort;
  readonly debts: DebtRepositoryPort;
  /** EP-095: savings goals and their set-aside entries. */
  readonly goals: GoalRepositoryPort;
  /** EP-017: receipts (ADR-052). */
  readonly receipts: ReceiptRepositoryPort;
  /** EP-039: tags and events (ADR-045). */
  readonly tags: TagRepositoryPort;
  /** EP-045: merchants and products (ADR-053). */
  readonly merchants: MerchantRepositoryPort;
  readonly products: ProductRepositoryPort;
  /** EP-042 part 1: assets, valuations and ownership changes (ADR-019, ADR-023). */
  readonly assets: AssetRepositoryPort;
  /** EP-043: gold holdings, trades and prices (ADR-023, ADR-031). */
  readonly holdings: HoldingRepositoryPort;
  readonly events: EventRepositoryPort;
  /** EP-053: Home preferences per form factor. */
  readonly dashboardPreferences: DashboardPreferencesPort;
  /** EP-103: the profile settings that sync (D8). */
  readonly profileSettings: ProfileSettingsPort;
  /** EP-038 PR B: repayment schedules (ADR-021, ADR-030). */
  readonly debtSchedules: DebtSchedulePort;
  /** EP-040: member budgets (Batch 11, D6). */
  readonly memberBudgets: MemberBudgetRepositoryPort;
  /** EP-041: debit and credit cards (ADR-032). */
  readonly cards: PaymentCardRepositoryPort;
  /** EP-041: wallet bank details and credit terms (option A). */
  readonly walletDetails: WalletDetailsRepositoryPort;
  /** EP-040: the household record (option A). */
  readonly household: HouseholdRepositoryPort;
  readonly links: RecordLinkRepositoryPort;
  /** EP-094: bill photo rows and their files. */
  readonly attachments: AttachmentRepositoryPort;
  readonly photoFiles: PhotoFilesPort;
  readonly categories: CategoryRepositoryPort;
  readonly templates: TemplateRepositoryPort;
  readonly recurring: RecurringRepositoryPort;
  readonly rates: ExchangeRateRepositoryPort;
  readonly settings: SettingsRepositoryPort;
  readonly budgets: BudgetRepositoryPort;
  readonly cloud: CloudStatePort;
  readonly sync: SyncSessionPort;
  /** Reads every stored row, for a backup (EP-028). */
  snapshot(): Promise<BackupSnapshot>;
  /** Replaces everything with a backup's rows in one transaction; nothing changes on failure. */
  replaceAll(snapshot: BackupSnapshot): Promise<void>;
  close(): Promise<void>;
}

/** Opens (creating if needed) the database of one local profile. */
export interface ProfileOpener {
  open(profileId: Uuid, deviceId: Uuid): Promise<ProfileSession>;
  /**
   * Deletes the profile's database (and its key on mobile), for Reset data (EP-024), with its
   * photo files (EP-094).
   */
  erase(profileId: Uuid): Promise<void>;
}
