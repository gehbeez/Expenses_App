import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { CurrencyCodeSchema } from '../primitives.ts';

/** Schema version of new dashboard preference records (EP-053). */
export const DASHBOARD_PREFERENCES_SCHEMA_VERSION = 1;

/** At most this many stored sections, known and unknown together. */
export const MAX_DASHBOARD_SECTIONS = 60;

/**
 * Where preferences apply (Batch 8, D3): Android and the web below 1,024 px are `phone`; the web
 * at 1,024 px and wider is `desktop`. Each has its own record.
 */
export const FormFactorSchema = z.enum(['phone', 'desktop']);

/** A dashboard or section id: stable names such as `main` or `budgetsMonth`. */
const SectionIdSchema = z
  .string()
  .min(1)
  .max(40)
  .regex(/^[a-z][A-Za-z0-9]*$/);

/**
 * One section of a dashboard as the user arranged it. An id this app does not know, from a newer
 * app, is kept as it is (ADR-018) and never shown.
 */
export const DashboardSectionPreferenceSchema = z.strictObject({
  id: SectionIdSchema,
  visible: z.boolean(),
  order: z.int().nonnegative(),
});

/**
 * A dashboard's preferences for one form factor (EP-053, F-15.16). Display only: nothing here
 * posts or changes a figure. Its id is derived from the profile, dashboard and form factor, so two
 * devices never hold two records for the same set (Batch 8, D4).
 */
export const DashboardPreferencesSchema = z
  .strictObject({
    ...recordMeta,
    dashboardId: SectionIdSchema,
    formFactor: FormFactorSchema,
    sections: z.array(DashboardSectionPreferenceSchema).max(MAX_DASHBOARD_SECTIONS),
    /** The period the dashboard opens with; null: the app's default (month). */
    defaultPeriod: z.enum(['week', 'month']).nullable(),
    /** The currency it opens with when the profile has wallets in it; null: the base currency. */
    defaultCurrency: CurrencyCodeSchema.nullable(),
    /**
     * The screen the app opens on instead of Home (F-15.16; owner, 2026-12-24, D1 to D4), such as
     * `S10`. Absent or null: Home. A screen this app does not offer is kept and not used (ADR-018).
     * A new top-level optional field, so the schema version stays (ADR-051).
     */
    preferredDashboard: z
      .string()
      .regex(/^S\d{2}$/)
      .nullable()
      .optional(),
  })
  .refine((p) => new Set(p.sections.map((s) => s.id)).size === p.sections.length, {
    message: 'a section is listed once',
    path: ['sections'],
  });

export type FormFactor = z.infer<typeof FormFactorSchema>;
export type DashboardSectionPreference = z.infer<typeof DashboardSectionPreferenceSchema>;
export type DashboardPreferences = z.infer<typeof DashboardPreferencesSchema>;
