// S01 onboarding and the local profile (EP-008). Local only: no network, no sign-in.
import {
  CurrencyCodeSchema,
  ProfileNameSchema,
  currencyInfo,
  type CurrencyCode,
  type Locale,
  type Profile,
  type Uuid,
  type Wallet,
} from '@expense-planner/contracts';
import {
  DomainError,
  localDateOf,
  parseAmount,
  type Clock,
  type IdGenerator,
} from '@expense-planner/domain';
import type { ChangeEvents } from './events.ts';
import type { AppRegistry, ProfileOpener, ProfileSession } from './ports.ts';

export interface AppDeps {
  registry: AppRegistry;
  opener: ProfileOpener;
  ids: IdGenerator;
  clock: Clock;
  events: ChangeEvents;
  /** Device time zone (ADR-005); the profile keeps it as its default. */
  deviceTimeZone: () => string;
}

export interface OpenProfile {
  session: ProfileSession;
  profile: Profile;
}

export interface StartState {
  deviceId: Uuid;
  /** Language to show before or without a profile; null means the default (ADR-011). */
  language: Locale | null;
  /** The active profile, or null when onboarding is needed. */
  active: OpenProfile | null;
}

export type OnboardingField = 'name' | 'currency' | 'walletName' | 'openingBalance';

/** A user input problem; `field` tells the screen which message to show. */
export class OnboardingError extends Error {
  constructor(
    readonly field: OnboardingField,
    message: string,
  ) {
    super(message);
    this.name = 'OnboardingError';
  }
}

/**
 * Startup: makes sure the device has an id, opens the active profile, finishes a profile
 * whose creation was interrupted, and repairs the registry language from the profile.
 */
export async function startApp(deps: AppDeps): Promise<StartState> {
  const registry = await deps.registry.load();
  let deviceId = registry.deviceId;
  if (deviceId === null) {
    deviceId = deps.ids.newId();
    await deps.registry.update({ deviceId });
  }
  for (const profileId of [registry.activeProfileId, registry.pendingProfileId]) {
    if (profileId === null) continue;
    const session = await deps.opener.open(profileId, deviceId);
    const profile = await session.profiles.get();
    if (profile === null) {
      // Created database without a committed profile: onboarding resumes with this id.
      await session.close();
      await deps.registry.update({ activeProfileId: null, pendingProfileId: profileId });
      return { deviceId, language: registry.language, active: null };
    }
    if (
      registry.activeProfileId !== profileId ||
      registry.pendingProfileId !== null ||
      registry.language !== profile.locale
    ) {
      await deps.registry.update({
        activeProfileId: profileId,
        pendingProfileId: null,
        language: profile.locale,
      });
    }
    return { deviceId, language: profile.locale, active: { session, profile } };
  }
  return { deviceId, language: registry.language, active: null };
}

export interface ProfileForm {
  name: string;
  locale: Locale;
  baseCurrency: string;
}

/** Checks the S01 fields; returns the first problem, or null. Used to show messages early. */
export function profileFormError(form: Omit<ProfileForm, 'locale'>): OnboardingField | null {
  if (form.name.trim() !== '' && !ProfileNameSchema.safeParse(form.name).success) return 'name';
  if (!CurrencyCodeSchema.safeParse(form.baseCurrency).success) return 'currency';
  return null;
}

/**
 * Creates the local profile with the built-in categories and makes it active. Safe to
 * retry: the profile id is reserved in the registry first, and creating it again returns
 * the profile that already exists.
 */
export async function createLocalProfile(
  deps: AppDeps,
  deviceId: Uuid,
  form: ProfileForm,
): Promise<OpenProfile> {
  const field = profileFormError(form);
  if (field) throw new OnboardingError(field, `invalid ${field}`);
  const registry = await deps.registry.load();
  if (registry.activeProfileId !== null) {
    // Already onboarded (a repeated tap): one local profile per device in R1.
    const session = await deps.opener.open(registry.activeProfileId, deviceId);
    const profile = await session.profiles.get();
    if (profile) return { session, profile };
    await session.close();
  }
  let profileId = registry.pendingProfileId ?? registry.activeProfileId;
  if (profileId === null) {
    profileId = deps.ids.newId();
    await deps.registry.update({ pendingProfileId: profileId });
  }
  const session = await deps.opener.open(profileId, deviceId);
  const name = form.name.trim();
  const { profile } = await session.profiles.createWithDefaults({
    name: name === '' ? null : name,
    locale: form.locale,
    baseCurrency: form.baseCurrency as CurrencyCode,
    timeZone: deps.deviceTimeZone(),
  });
  await deps.registry.update({
    activeProfileId: profileId,
    pendingProfileId: null,
    language: profile.locale,
  });
  deps.events.emit(['profile', 'categories', 'settings']);
  return { session, profile };
}

export interface FirstWalletForm {
  name: string;
  /** Opening balance as typed, e.g. "1250.50" or "-300"; empty means zero. */
  openingBalance: string;
}

function parseOpening(text: string, currency: CurrencyCode): number {
  const trimmed = text.trim();
  if (trimmed === '') return 0;
  const negative = trimmed.startsWith('-');
  try {
    const { amountMinor } = parseAmount(
      negative ? trimmed.slice(1) : trimmed,
      currencyInfo(currency),
    );
    return negative ? -amountMinor : amountMinor;
  } catch (error) {
    if (error instanceof DomainError) throw new OnboardingError('openingBalance', error.message);
    throw error;
  }
}

/** Opening balance in minor units as the user types, or null while it is not valid yet. */
export function previewOpeningBalance(text: string, currency: CurrencyCode): number | null {
  try {
    return parseOpening(text, currency);
  } catch (error) {
    if (error instanceof OnboardingError) return null;
    throw error;
  }
}

/** Decimal places the base currency allows, for the opening-balance message. */
export function currencyDecimals(currency: CurrencyCode): number {
  return currencyInfo(currency).exponent;
}

/**
 * Optional last onboarding step: the first wallet in the base currency, with its opening
 * balance posted as the OPENING entry (ADR-002). If the profile already has a wallet (a
 * repeated tap or a retry), that wallet is returned and nothing is posted.
 */
export async function createFirstWallet(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  form: FirstWalletForm,
): Promise<Wallet> {
  const name = form.name.trim();
  if (name === '' || name.length > 80) throw new OnboardingError('walletName', 'invalid name');
  const openingMinor = parseOpening(form.openingBalance, profile.baseCurrency);
  const [existing] = await session.wallets.list();
  if (existing) return existing;
  const now = deps.clock.now();
  const wallet = await session.wallets.create(
    {
      name,
      currency: profile.baseCurrency,
      type: 'cash',
      icon: null,
      openingMinor,
      occurredAt: now,
      occurredTz: profile.timeZone,
      occurredLocalDate: localDateOf(now, profile.timeZone),
    },
    deps.ids.newId(),
  );
  deps.events.emit(['wallets', 'ledger']);
  return wallet;
}

/**
 * Saves a language choice: the profile first (source of truth), then the registry copy used
 * at startup (ADR-013). Without a profile (during onboarding) only the registry is written.
 * Records other than the profile are never touched (AT-09).
 */
export async function changeLanguage(
  deps: AppDeps,
  active: OpenProfile | null,
  locale: Locale,
): Promise<Profile | null> {
  let profile = active?.profile ?? null;
  if (active) {
    const current = (await active.session.profiles.get()) ?? active.profile;
    profile =
      current.locale === locale
        ? current
        : await active.session.profiles.update({ locale }, current.version);
  }
  await deps.registry.update({ language: locale });
  deps.events.emit(['profile', 'settings']);
  return profile;
}
