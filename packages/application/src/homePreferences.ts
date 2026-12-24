// EP-053: Home preferences (F-15.16, Batch 8). Which Home sections show, in what order, and the
// period and currency Home opens with, per form factor (D3). Display only: nothing here posts or
// changes a figure. The balance card is not a section: it is always first (P2-5).
import type {
  CurrencyCode,
  DashboardPreferences,
  DashboardSectionPreference,
  FormFactor,
} from '@expense-planner/contracts';
import { arrangeSections, storedSections, type ArrangedSection } from '@expense-planner/domain';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import type { WidgetPreference } from './widgets.ts';

/**
 * Home's sections in their default order (D3). On phones this is the reading order; on desktop
 * each section keeps its column and the order applies within it.
 */
export const HOME_SECTIONS = [
  'quickActions',
  'commitments',
  'wallets',
  'categories',
  'trend',
  'recent',
  'budgetsMonth',
  'savings',
  'priorities',
  'debts',
  'goals',
] as const;
export type HomeSectionId = (typeof HOME_SECTIONS)[number];

/** Desktop columns: the wide inline-start column and the narrower one beside it. */
export type HomeColumn = 'main' | 'side';
export const HOME_SECTION_COLUMNS: Readonly<Record<HomeSectionId, HomeColumn>> = {
  quickActions: 'main',
  wallets: 'main',
  categories: 'main',
  trend: 'main',
  commitments: 'side',
  recent: 'side',
  budgetsMonth: 'side',
  savings: 'side',
  priorities: 'side',
  debts: 'side',
  goals: 'side',
};

export type HomeSection = ArrangedSection<HomeSectionId>;
export type HomePeriodKind = 'week' | 'month';

export interface HomePreferences {
  formFactor: FormFactor;
  /** Every known section, hidden ones included, in display order. */
  sections: HomeSection[];
  defaultPeriod: HomePeriodKind;
  /** Null: the base currency. */
  defaultCurrency: CurrencyCode | null;
  /** The stored record's version, or null while nothing was changed (the defaults). */
  version: number | null;
  /** Sections stored by a newer app, kept on every save (ADR-018). */
  stored: DashboardSectionPreference[];
  /**
   * The screen the app opens on instead of Home, such as `S10` (F-15.16), or null for Home. Kept
   * as stored: a screen this app does not offer stays, and the app opens on Home (ADR-018).
   */
  preferredDashboard: string | null;
}

const DASHBOARD = 'main';

function viewOf(formFactor: FormFactor, record: DashboardPreferences | null): HomePreferences {
  return {
    formFactor,
    sections: arrangeSections(HOME_SECTIONS, record?.sections ?? []),
    defaultPeriod: record?.defaultPeriod ?? 'month',
    defaultCurrency: record?.defaultCurrency ?? null,
    version: record?.version ?? null,
    stored: record?.sections ?? [],
    preferredDashboard: record?.preferredDashboard ?? null,
  };
}

/** The preferences of one form factor, or the defaults while nothing was changed. */
export async function homePreferences(
  { session }: OpenProfile,
  formFactor: FormFactor,
): Promise<HomePreferences> {
  return viewOf(formFactor, await session.dashboardPreferences.get(DASHBOARD, formFactor));
}

/** As the dashboard's widget registry reads them: hidden sections are not computed. */
export function widgetPreferencesOf(prefs: HomePreferences): WidgetPreference[] {
  return prefs.sections.map((s, order) => ({ id: s.id, visible: s.visible, order }));
}

export interface HomePreferencesChange {
  sections?: readonly HomeSection[];
  defaultPeriod?: HomePeriodKind;
  defaultCurrency?: CurrencyCode | null;
  /** Null: Home. */
  preferredDashboard?: string | null;
}

/**
 * Saves a change to one form factor's preferences. `prefs` is what the screen read; a change made
 * meanwhile (another tab, a sync) is a VERSION_CONFLICT, and the screen reads again.
 */
export async function saveHomePreferences(
  deps: AppDeps,
  { session }: OpenProfile,
  prefs: HomePreferences,
  change: HomePreferencesChange,
): Promise<HomePreferences> {
  const sections = change.sections ?? prefs.sections;
  const saved = await session.dashboardPreferences.set(
    {
      dashboardId: DASHBOARD,
      formFactor: prefs.formFactor,
      sections: storedSections(HOME_SECTIONS, sections, prefs.stored),
      defaultPeriod: change.defaultPeriod ?? prefs.defaultPeriod,
      defaultCurrency:
        change.defaultCurrency === undefined ? prefs.defaultCurrency : change.defaultCurrency,
      preferredDashboard:
        change.preferredDashboard === undefined
          ? prefs.preferredDashboard
          : change.preferredDashboard,
    },
    prefs.version,
  );
  deps.events.emit(['settings']);
  return viewOf(prefs.formFactor, saved);
}

/** "Restore default": every section shown in its default place, month, base currency. */
export function resetHomePreferences(
  deps: AppDeps,
  open: OpenProfile,
  prefs: HomePreferences,
): Promise<HomePreferences> {
  return saveHomePreferences(deps, open, prefs, {
    sections: HOME_SECTIONS.map((id) => ({ id, visible: true })),
    defaultPeriod: 'month',
    defaultCurrency: null,
  });
}

/**
 * Whether a save failed because the preferences changed meanwhile (another tab, a sync); the
 * screen reads them again. Application does not import data-access (ADR-014).
 */
export function isHomeConflict(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'VERSION_CONFLICT'
  );
}

/** Whether the preferences equal the defaults, so "Restore default" has nothing to do. */
export function isDefaultHome(prefs: HomePreferences): boolean {
  return (
    prefs.defaultPeriod === 'month' &&
    prefs.defaultCurrency === null &&
    prefs.sections.every((s, i) => s.visible && s.id === HOME_SECTIONS[i])
  );
}

/**
 * The sections a move can swap with: on desktop only those in the same column (D3), so a
 * section never changes column. Null when the section is already first or last there.
 */
export function moveHomeSection(
  prefs: HomePreferences,
  id: HomeSectionId,
  direction: -1 | 1,
): HomeSection[] | null {
  const sections = [...prefs.sections];
  const at = sections.findIndex((s) => s.id === id);
  if (at < 0) return null;
  const sameGroup = (other: HomeSection) =>
    prefs.formFactor === 'phone' || HOME_SECTION_COLUMNS[other.id] === HOME_SECTION_COLUMNS[id];
  let to = at + direction;
  while (to >= 0 && to < sections.length && !sameGroup(sections[to]!)) to += direction;
  if (to < 0 || to >= sections.length) return null;
  [sections[at], sections[to]] = [sections[to]!, sections[at]!];
  return sections;
}

/** The visible sections of one desktop column, or all of them on a phone, in display order. */
export function homeLayout(
  prefs: HomePreferences,
  column: HomeColumn | null = null,
): HomeSectionId[] {
  return prefs.sections
    .filter((s) => s.visible && (column === null || HOME_SECTION_COLUMNS[s.id] === column))
    .map((s) => s.id);
}
