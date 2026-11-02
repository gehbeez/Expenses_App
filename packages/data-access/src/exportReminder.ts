// Web export reminder policy (product owner, 2026-11-02; DECISIONS.md). The banner itself
// ships with the web screens (EP-024).

export interface ExportReminderInput {
  /** Whether the browser granted persistent storage. */
  persisted: boolean;
  /** Last successful export, or null if the user has never exported. */
  lastExportAt: string | null;
  /** First use of this local profile; counts as the start when there was no export. */
  firstUseAt: string;
  /** Transactions recorded since the last export. */
  transactionsSinceExport: number;
  now: string;
}

export type ExportReminder =
  { due: false } | { due: true; reason: 'days' | 'transactions'; daysSinceExport: number };

const DAY_MS = 24 * 60 * 60 * 1000;
export const REMINDER_RULES = {
  notPersisted: { days: 30, transactions: 50 },
  persisted: { days: 90 },
} as const;

export function exportReminder(input: ExportReminderInput): ExportReminder {
  const since = Date.parse(input.lastExportAt ?? input.firstUseAt);
  const daysSinceExport = Math.floor((Date.parse(input.now) - since) / DAY_MS);
  if (input.persisted) {
    return daysSinceExport >= REMINDER_RULES.persisted.days
      ? { due: true, reason: 'days', daysSinceExport }
      : { due: false };
  }
  if (daysSinceExport >= REMINDER_RULES.notPersisted.days) {
    return { due: true, reason: 'days', daysSinceExport };
  }
  if (input.transactionsSinceExport >= REMINDER_RULES.notPersisted.transactions) {
    return { due: true, reason: 'transactions', daysSinceExport };
  }
  return { due: false };
}
