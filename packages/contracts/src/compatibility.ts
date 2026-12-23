// Forward compatibility of stored data (ADR-018).

/**
 * Format of this app's stored data. Raised only for changes older apps cannot handle safely.
 * The sync server (EP-021) publishes the minimum format it accepts.
 */
export const DATA_FORMAT = 1;

/**
 * Highest `schemaVersion` this app can change, per stored table. A record above it was
 * written by a newer app: it can be read but not changed. Raise a table's version for a
 * restricting change (ADR-018), and never for a new optional field.
 */
export const KNOWN_SCHEMA_VERSIONS = {
  profile: 2,
  // Version 3: a wallet with investment tracking periods (EP-043, ADR-031).
  wallets: 3,
  // Version 3 adds the starter subcategory seed keys (ADR-036).
  categories: 3,
  // Version 3: a split transaction, with `allocations` (ADR-022, EP-048).
  // Version 4: a financed purchase or a debt charge (EP-038, D12).
  transactions: 4,
  transfers: 1,
  templates: 1,
  budgets: 1,
  movements: 1,
  // Version 2: a refund off what is owed or part of a Return (ADR-048).
  // Version 3: a paid charge on money lent given back (ADR-049, EP-113).
  // Version 4: an income transaction given back (ADR-050, EP-116).
  refunds: 4,
  record_links: 1,
  // EP-018: recurring rules, their versions and occurrences (ADR-016, ADR-027).
  recurring_rules: 1,
  recurring_rule_versions: 1,
  recurring_occurrences: 1,
  // EP-030: manual exchange rates (ADR-038).
  exchange_rates: 1,
  // EP-016: people, debts and debt payments (ADR-004, ADR-028).
  people: 1,
  // Version 2: a financed purchase's debt, charges, corrections, write-off history (EP-038).
  // Version 3: refunds off what is owed, forgiveness, charges on money lent (ADR-048).
  // Version 4: the debt of a financed asset (EP-117, ADR-054).
  debts: 4,
  // Version 2: a payment with a charge part (ADR-048, A1).
  debt_settlements: 2,
  // EP-094: bill photos, device only (ADR-042).
  attachments: 3,
  // EP-095: savings goals and amounts set aside for them (ADR-041).
  goals: 1,
  goal_entries: 1,
  // EP-039: tags and events (ADR-045).
  tags: 1,
  events: 1,
  // EP-053: Home preferences per form factor (Batch 8, D4).
  dashboard_preferences: 1,
  // EP-103: the profile settings that sync (Release 2 plan, D8).
  profile_settings: 1,
  // EP-038 PR B: repayment schedule versions and their items (ADR-021, ADR-030).
  debt_schedule_versions: 1,
  debt_schedule_items: 1,
  // EP-040 and EP-041: member budgets and payment cards (ADR-028, ADR-032; Batch 11 D6, D12).
  member_budgets: 1,
  payment_cards: 1,
  // Batch 11 option A (2026-12-12): extension records, so wallets and people keep their shape.
  wallet_details: 1,
  household: 1,
  // EP-017: purchases paid from several wallets and receipts (ADR-022, ADR-052).
  transaction_groups: 1,
  // EP-045: 2 when an item names a product (ADR-051, F4).
  receipts: 2,
  // EP-045: merchants and products (ADR-053).
  merchants: 1,
  products: 1,
  // EP-042 part 1: assets, their valuations and ownership changes (ADR-019, ADR-023).
  // Version 2: an asset with a part sale (EP-042 part 2, ADR-029).
  // Version 3: an asset bought with a loan or in installments (EP-117, ADR-054).
  assets: 3,
  asset_valuations: 1,
  // Version 2: a co-owner's share (EP-042 part 2, ADR-029).
  asset_ownership: 2,
  // EP-042 part 2: damage records (ADR-029).
  asset_events: 1,
  // EP-043: gold holdings, their trades and manual prices (ADR-023, ADR-031).
  holdings: 1,
  holding_trades: 1,
  holding_prices: 1,
} as const;

export type SyncCompatibility = 'ok' | 'upgradeRequired';

/** Below the server's minimum, sync pauses with an update message; local use keeps working. */
export function syncCompatibility(
  serverMinFormat: number,
  clientFormat: number = DATA_FORMAT,
): SyncCompatibility {
  return clientFormat >= serverMinFormat ? 'ok' : 'upgradeRequired';
}
