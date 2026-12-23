// Records received from another app version (ADR-018, ADR-051).
import {
  AssetEventSchema,
  AssetOwnershipSchema,
  AssetSchema,
  AssetValuationSchema,
} from './entities/asset.ts';
import { AttachmentSchema } from './entities/attachment.ts';
import { HoldingPriceSchema, HoldingSchema, HoldingTradeSchema } from './entities/holding.ts';
import { BudgetSchema } from './entities/budget.ts';
import { CategorySchema } from './entities/category.ts';
import { DashboardPreferencesSchema } from './entities/dashboardPreferences.ts';
import { ProfileSettingsSchema } from './entities/profileSettings.ts';
import { DebtSchema, DebtSettlementSchema } from './entities/debt.ts';
import { DebtScheduleItemSchema, DebtScheduleVersionSchema } from './entities/debtSchedule.ts';
import { EventSchema } from './entities/event.ts';
import { ExchangeRateSchema } from './entities/exchangeRate.ts';
import { GoalEntrySchema, GoalSchema } from './entities/goal.ts';
import { HouseholdSchema } from './entities/household.ts';
import { ReceiptSchema } from './entities/receipt.ts';
import { MerchantSchema } from './entities/merchant.ts';
import { ProductSchema } from './entities/product.ts';
import { TransactionGroupSchema } from './entities/transactionGroup.ts';
import { MemberBudgetSchema } from './entities/memberBudget.ts';
import { MovementSchema } from './entities/movement.ts';
import { PaymentCardSchema } from './entities/paymentCard.ts';
import { PersonSchema } from './entities/person.ts';
import { ProfileSchema } from './entities/profile.ts';
import { RecordLinkSchema } from './entities/recordLink.ts';
import { RefundSchema } from './entities/refund.ts';
import {
  RecurringOccurrenceSchema,
  RecurringRuleSchema,
  RecurringRuleVersionSchema,
} from './entities/recurring.ts';
import { TagSchema } from './entities/tag.ts';
import { TemplateSchema } from './entities/template.ts';
import { TransactionSchema } from './entities/transaction.ts';
import { TransferSchema } from './entities/transfer.ts';
import { WalletDetailsSchema } from './entities/walletDetails.ts';
import { WalletSchema } from './entities/wallet.ts';

/** The contract schema of every stored table; every write is checked against it. */
export const RECORD_SCHEMAS = {
  profile: ProfileSchema,
  wallets: WalletSchema,
  categories: CategorySchema,
  transactions: TransactionSchema,
  transfers: TransferSchema,
  templates: TemplateSchema,
  budgets: BudgetSchema,
  movements: MovementSchema,
  refunds: RefundSchema,
  record_links: RecordLinkSchema,
  recurring_rules: RecurringRuleSchema,
  recurring_rule_versions: RecurringRuleVersionSchema,
  recurring_occurrences: RecurringOccurrenceSchema,
  exchange_rates: ExchangeRateSchema,
  people: PersonSchema,
  debts: DebtSchema,
  debt_settlements: DebtSettlementSchema,
  attachments: AttachmentSchema,
  goals: GoalSchema,
  goal_entries: GoalEntrySchema,
  tags: TagSchema,
  events: EventSchema,
  dashboard_preferences: DashboardPreferencesSchema,
  profile_settings: ProfileSettingsSchema,
  debt_schedule_versions: DebtScheduleVersionSchema,
  debt_schedule_items: DebtScheduleItemSchema,
  member_budgets: MemberBudgetSchema,
  payment_cards: PaymentCardSchema,
  wallet_details: WalletDetailsSchema,
  household: HouseholdSchema,
  transaction_groups: TransactionGroupSchema,
  receipts: ReceiptSchema,
  merchants: MerchantSchema,
  products: ProductSchema,
  assets: AssetSchema,
  asset_valuations: AssetValuationSchema,
  asset_ownership: AssetOwnershipSchema,
  asset_events: AssetEventSchema,
  holdings: HoldingSchema,
  holding_trades: HoldingTradeSchema,
  holding_prices: HoldingPriceSchema,
} as const;

export type RecordTable = keyof typeof RECORD_SCHEMAS;

/** Top-level fields this app knows for a table. */
export function knownFieldsOf(table: RecordTable): ReadonlySet<string> {
  return new Set(Object.keys(RECORD_SCHEMAS[table].shape));
}

/**
 * Splits a record into the top-level fields this app knows and the ones a newer app added
 * (ADR-051). Only top-level fields can be added without raising `schemaVersion`; a change
 * inside a nested object or list is restricting (ADR-018).
 */
export function splitKnownFields(
  table: RecordTable,
  record: Record<string, unknown>,
): { known: Record<string, unknown>; unknown: Record<string, unknown> } {
  const fields = knownFieldsOf(table);
  const known: Record<string, unknown> = {};
  const unknown: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(record)) {
    (fields.has(field) ? known : unknown)[field] = value;
  }
  return { known, unknown };
}
