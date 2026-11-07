import type {
  Budget,
  Category,
  CategoryKind,
  CurrencyCode,
  IanaTimeZone,
  LedgerEntry,
  LocalDate,
  Locale,
  Movement,
  MovementInput,
  Refund,
  RefundInput,
  RefundLink,
  Profile,
  RecordLink,
  RecordLinkInput,
  RecordRevision,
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
} from '@expense-planner/contracts';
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
}

/** Links between records (ADR-020). They never touch money. */
export interface RecordLinkRepositoryPort {
  link(input: RecordLinkInput): Promise<RecordLink>;
  unlink(id: Uuid): Promise<RecordLink>;
  listBySource(sourceId: Uuid): Promise<RecordLink[]>;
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
>;

/** Transaction templates (EP-015): defaults only, never postings. */
export interface TemplateRepositoryPort {
  list(): Promise<Template[]>;
  get(id: Uuid): Promise<Template | null>;
  create(input: TemplateInputPort): Promise<Template>;
  update(id: Uuid, input: TemplateInputPort, expectedVersion: number): Promise<Template>;
  markUsed(id: Uuid): Promise<Template>;
  delete(id: Uuid, expectedVersion: number): Promise<void>;
}

/** Per-profile settings stored as text (EP-012). */
export interface SettingsRepositoryPort {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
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
  listForWallet(walletId: Uuid): Promise<Refund[]>;
  record(input: RefundInput, idempotencyKey: Uuid): Promise<Refund>;
  revise(input: RefundInput, expectedVersion: number, idempotencyKey: Uuid): Promise<Refund>;
  void(id: Uuid, expectedVersion: number, idempotencyKey: Uuid): Promise<Refund>;
  link(input: RefundLink, expectedVersion: number, idempotencyKey: Uuid): Promise<Refund>;
  voidTransferWithFeeRefunds(
    transferId: Uuid,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<void>;
}

/** Repositories of one open profile database. */
export interface ProfileSession {
  readonly profileId: Uuid;
  readonly profiles: ProfileRepositoryPort;
  readonly wallets: WalletRepositoryPort;
  readonly transactions: TransactionRepositoryPort;
  readonly movements: MovementRepositoryPort;
  readonly refunds: RefundRepositoryPort;
  readonly links: RecordLinkRepositoryPort;
  readonly categories: CategoryRepositoryPort;
  readonly templates: TemplateRepositoryPort;
  readonly settings: SettingsRepositoryPort;
  readonly budgets: BudgetRepositoryPort;
  close(): Promise<void>;
}

/** Opens (creating if needed) the database of one local profile. */
export interface ProfileOpener {
  open(profileId: Uuid, deviceId: Uuid): Promise<ProfileSession>;
}
