// S16 settings (EP-024): report settings, base currency, theme and reset. Settings change what
// reports include and how they are labelled, never a balance or a stored amount (F-17.05).
import type { CurrencyCode, Locale, Profile, ThemeChoice } from '@expense-planner/contracts';
import {
  BUDGET_THRESHOLDS,
  DEFAULT_REPORTING,
  type BudgetThresholds,
  type ReportingOptions,
  type WeekStart,
} from '@expense-planner/domain';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import type { ProfileSession } from './ports.ts';

/**
 * Settings keys in the profile database. Each device keeps its own value here; since EP-103 the
 * synced profile settings record (D8) wins for any field it holds.
 */
export const SETTING_KEYS = Object.freeze({
  includeBalanceExcluded: 'report.includeBalanceExcluded',
  approachingPercent: 'budget.approachingPercent',
  weekStart: 'week.start',
  /** EP-096 (D6): "on" shows Hijri dates beside Gregorian ones; anything else is off. */
  hijri: 'display.hijri',
});

/** D4: only the "approaching" threshold changes, from 50% to 95% in steps of 5. */
export const APPROACHING_PERCENTS = Object.freeze([
  50, 55, 60, 65, 70, 75, 80, 85, 90, 95,
] as const);

/** D5: Saturday, Sunday or Monday (0 is Sunday). */
export const WEEK_STARTS: readonly WeekStart[] = Object.freeze([6, 0, 1] as const);

export interface ReportSettings {
  reporting: ReportingOptions;
  thresholds: BudgetThresholds;
  weekStart: WeekStart;
}

export const DEFAULT_REPORT_SETTINGS: ReportSettings = Object.freeze({
  reporting: DEFAULT_REPORTING,
  thresholds: BUDGET_THRESHOLDS,
  weekStart: 0,
});

function approachingOf(text: string | null): number {
  const value = Number(text);
  return (APPROACHING_PERCENTS as readonly number[]).includes(value) ? value : 80;
}

function weekStartOf(text: string | null): WeekStart {
  const value = Number(text);
  return (WEEK_STARTS as readonly number[]).includes(value) && text !== null
    ? (value as WeekStart)
    : 0;
}

export type SettingsSession = Pick<ProfileSession, 'settings' | 'profileSettings'>;

/**
 * The settings every report reads; an unknown or missing value means the default. EP-103 (D8): a
 * field the synced record holds wins; a field it leaves null is this device's own.
 */
export async function reportSettings(session: SettingsSession): Promise<ReportSettings> {
  const [synced, include, approaching, week] = await Promise.all([
    session.profileSettings.get(),
    session.settings.get(SETTING_KEYS.includeBalanceExcluded),
    session.settings.get(SETTING_KEYS.approachingPercent),
    session.settings.get(SETTING_KEYS.weekStart),
  ]);
  return {
    reporting: {
      includeBalanceExcluded: synced?.includeBalanceExcluded ?? include !== 'false',
    },
    thresholds: {
      warnBp: (synced?.approachingPercent ?? approachingOf(approaching)) * 100,
      limitBp: BUDGET_THRESHOLDS.limitBp,
    },
    weekStart: synced?.weekStart ?? weekStartOf(week),
  };
}

/** S16 as shown: the profile's choices and the report settings. */
export interface SettingsView {
  locale: Locale;
  baseCurrency: CurrencyCode;
  includeBalanceExcluded: boolean;
  approachingPercent: number;
  weekStart: WeekStart;
  /** EP-096: Hijri dates shown beside Gregorian ones. */
  hijri: boolean;
  /** The last CSV export (EP-027), or null. */
  lastExportAt: string | null;
}

/**
 * What the web export reminder needs (EP-005 policy, EP-027): the last export, the profile's
 * first use, and the records saved since. Persistence comes from the browser.
 */
export async function exportStatusOf(open: OpenProfile): Promise<{
  lastExportAt: string | null;
  firstUseAt: string;
  transactionsSinceExport: number;
}> {
  const { lastExportAt, sinceExport } = await open.session.settings.exportStatus();
  return { lastExportAt, firstUseAt: open.profile.createdAt, transactionsSinceExport: sinceExport };
}

export async function settingsView(open: OpenProfile): Promise<SettingsView> {
  const profile = (await open.session.profiles.get()) ?? open.profile;
  const report = await reportSettings(open.session);
  return {
    locale: profile.locale,
    baseCurrency: profile.baseCurrency,
    includeBalanceExcluded: report.reporting.includeBalanceExcluded,
    approachingPercent: report.thresholds.warnBp / 100,
    weekStart: report.weekStart,
    hijri: await hijriDates(open.session),
    lastExportAt: (await open.session.settings.exportStatus()).lastExportAt,
  };
}

/** EP-096: whether dates also show their Hijri date (display only, ADR-005 unchanged). */
export async function hijriDates(session: SettingsSession): Promise<boolean> {
  const synced = await session.profileSettings.get();
  return synced?.hijri ?? (await session.settings.get(SETTING_KEYS.hijri)) === 'on';
}

/** EP-096 (D3, D6): turns Hijri dates on or off for the profile. Changes no stored date. */
export async function changeHijriDates(
  deps: AppDeps,
  { session }: OpenProfile,
  on: boolean,
): Promise<void> {
  // EP-103: this device's own value and the synced record, which other devices follow (D8).
  await session.settings.set(SETTING_KEYS.hijri, on ? 'on' : 'off');
  await session.profileSettings.change({ hijri: on });
  deps.events.emit(['settings']);
}

export type ReportSettingChange =
  { includeBalanceExcluded: boolean } | { approachingPercent: number } | { weekStart: WeekStart };

/** Saves one report setting. A value outside the allowed choices is rejected. */
export async function changeReportSetting(
  deps: AppDeps,
  { session }: OpenProfile,
  change: ReportSettingChange,
): Promise<void> {
  if ('includeBalanceExcluded' in change) {
    await session.settings.set(
      SETTING_KEYS.includeBalanceExcluded,
      String(change.includeBalanceExcluded),
    );
    await session.profileSettings.change({
      includeBalanceExcluded: change.includeBalanceExcluded,
    });
  } else if ('approachingPercent' in change) {
    if (!(APPROACHING_PERCENTS as readonly number[]).includes(change.approachingPercent)) {
      throw new RangeError(`approaching threshold ${String(change.approachingPercent)}`);
    }
    await session.settings.set(SETTING_KEYS.approachingPercent, String(change.approachingPercent));
    await session.profileSettings.change({ approachingPercent: change.approachingPercent });
  } else {
    if (!WEEK_STARTS.includes(change.weekStart)) {
      throw new RangeError(`week start ${String(change.weekStart)}`);
    }
    await session.settings.set(SETTING_KEYS.weekStart, String(change.weekStart));
    await session.profileSettings.change({ weekStart: change.weekStart });
  }
  deps.events.emit(['settings']);
}

/**
 * Changes the base currency (F-17.04): a display preference only. The profile changes; no
 * wallet, entry, transfer rate or exchange rate does.
 */
export async function changeBaseCurrency(
  deps: AppDeps,
  open: OpenProfile,
  currency: CurrencyCode,
): Promise<Profile> {
  const current = (await open.session.profiles.get()) ?? open.profile;
  if (current.baseCurrency === currency) return current;
  const profile = await open.session.profiles.update({ baseCurrency: currency }, current.version);
  deps.events.emit(['profile', 'settings']);
  return profile;
}

/** The device's theme choice (ADR-012), kept with the startup language before any profile. */
export async function changeTheme(deps: AppDeps, theme: ThemeChoice): Promise<void> {
  await deps.registry.update({ theme });
  deps.events.emit(['settings']);
}

/**
 * Reset data (F-17.12, D7): erases this device's profile database and its key, and the app
 * registry, so the app starts again at S01. Irreversible; the screen confirms first. Signing out
 * (EP-020) never calls it.
 */
export async function resetData(deps: AppDeps, active: OpenProfile | null): Promise<void> {
  const registry = await deps.registry.load();
  const profileIds = new Set(
    [active?.session.profileId, registry.activeProfileId, registry.pendingProfileId].filter(
      (id): id is string => typeof id === 'string',
    ),
  );
  if (active) await active.session.close();
  for (const id of profileIds) await deps.opener.erase(id);
  await deps.registry.update({
    deviceId: null,
    activeProfileId: null,
    pendingProfileId: null,
    language: null,
    theme: null,
    // EP-029: Reset data is the way back from a forgotten PIN (D14).
    appLock: null,
    reminders: null,
  });
}
