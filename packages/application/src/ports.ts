import type {
  CurrencyCode,
  IanaTimeZone,
  LocalDate,
  Locale,
  Profile,
  UtcTimestamp,
  Uuid,
  Wallet,
  WalletType,
} from '@expense-planner/contracts';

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

export interface WalletRepositoryPort {
  list(): Promise<Wallet[]>;
  create(input: NewWalletInput, idempotencyKey: Uuid): Promise<Wallet>;
}

/** Repositories of one open profile database. */
export interface ProfileSession {
  readonly profileId: Uuid;
  readonly profiles: ProfileRepositoryPort;
  readonly wallets: WalletRepositoryPort;
  close(): Promise<void>;
}

/** Opens (creating if needed) the database of one local profile. */
export interface ProfileOpener {
  open(profileId: Uuid, deviceId: Uuid): Promise<ProfileSession>;
}
