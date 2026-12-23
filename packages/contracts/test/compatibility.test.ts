import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  AssetEventSchema,
  HoldingPriceSchema,
  HoldingSchema,
  HoldingTradeSchema,
  AssetOwnershipSchema,
  AssetSchema,
  AssetValuationSchema,
  BudgetSchema,
  CategorySchema,
  DebtSchema,
  DebtSettlementSchema,
  AttachmentSchema,
  GoalEntrySchema,
  DashboardPreferencesSchema,
  ProfileSettingsSchema,
  DebtScheduleItemSchema,
  MemberBudgetSchema,
  PaymentCardSchema,
  WalletDetailsSchema,
  HouseholdSchema,
  ReceiptSchema,
  MerchantSchema,
  ProductSchema,
  TransactionGroupSchema,
  DebtScheduleVersionSchema,
  GoalSchema,
  TagSchema,
  EventSchema,
  PersonSchema,
  DATA_FORMAT,
  KNOWN_SCHEMA_VERSIONS,
  LedgerEntrySchema,
  MovementSchema,
  RefundSchema,
  ProfileSchema,
  RecordLinkSchema,
  RecurringOccurrenceSchema,
  RecurringRuleSchema,
  RecurringRuleVersionSchema,
  ExchangeRateSchema,
  RecordRevisionSchema,
  StoredLedgerEntrySchema,
  TemplateSchema,
  TransactionSchema,
  TransferSchema,
  WalletSchema,
  syncCompatibility,
  LedgerCommandSchema,
} from '../src/index.ts';

// FC-11: guards the stored shape (ADR-018). Regenerate the snapshot after an allowed change:
//   UPDATE_SCHEMA_SNAPSHOT=1 pnpm --filter @expense-planner/contracts test
const SNAPSHOT = new URL('./stored-schemas.snapshot.json', import.meta.url);

interface FieldShape {
  required: boolean;
  definition: string;
}
interface TableShape {
  version: number;
  fields: Record<string, FieldShape>;
}
type Shapes = Record<string, TableShape>;

function shapeOf(schema: { shape: Record<string, z.ZodType> }, version: number): TableShape {
  const fields: Record<string, FieldShape> = {};
  for (const name of Object.keys(schema.shape).sort()) {
    const field = schema.shape[name] as z.ZodType;
    fields[name] = {
      required: !field.isOptional(),
      definition: JSON.stringify(z.toJSONSchema(field, { unrepresentable: 'any' })),
    };
  }
  return { version, fields };
}

const current: Shapes = {
  profile: shapeOf(ProfileSchema, KNOWN_SCHEMA_VERSIONS.profile),
  wallets: shapeOf(WalletSchema, KNOWN_SCHEMA_VERSIONS.wallets),
  categories: shapeOf(CategorySchema, KNOWN_SCHEMA_VERSIONS.categories),
  transactions: shapeOf(TransactionSchema, KNOWN_SCHEMA_VERSIONS.transactions),
  transfers: shapeOf(TransferSchema, KNOWN_SCHEMA_VERSIONS.transfers),
  templates: shapeOf(TemplateSchema, KNOWN_SCHEMA_VERSIONS.templates),
  budgets: shapeOf(BudgetSchema, KNOWN_SCHEMA_VERSIONS.budgets),
  movements: shapeOf(MovementSchema, KNOWN_SCHEMA_VERSIONS.movements),
  refunds: shapeOf(RefundSchema, KNOWN_SCHEMA_VERSIONS.refunds),
  record_links: shapeOf(RecordLinkSchema, KNOWN_SCHEMA_VERSIONS.record_links),
  recurring_rules: shapeOf(RecurringRuleSchema, KNOWN_SCHEMA_VERSIONS.recurring_rules),
  recurring_rule_versions: shapeOf(
    RecurringRuleVersionSchema,
    KNOWN_SCHEMA_VERSIONS.recurring_rule_versions,
  ),
  recurring_occurrences: shapeOf(
    RecurringOccurrenceSchema,
    KNOWN_SCHEMA_VERSIONS.recurring_occurrences,
  ),
  exchange_rates: shapeOf(ExchangeRateSchema, KNOWN_SCHEMA_VERSIONS.exchange_rates),
  people: shapeOf(PersonSchema, KNOWN_SCHEMA_VERSIONS.people),
  debts: shapeOf(DebtSchema, KNOWN_SCHEMA_VERSIONS.debts),
  debt_settlements: shapeOf(DebtSettlementSchema, KNOWN_SCHEMA_VERSIONS.debt_settlements),
  attachments: shapeOf(AttachmentSchema, KNOWN_SCHEMA_VERSIONS.attachments),
  goals: shapeOf(GoalSchema, KNOWN_SCHEMA_VERSIONS.goals),
  goal_entries: shapeOf(GoalEntrySchema, KNOWN_SCHEMA_VERSIONS.goal_entries),
  tags: shapeOf(TagSchema, KNOWN_SCHEMA_VERSIONS.tags),
  events: shapeOf(EventSchema, KNOWN_SCHEMA_VERSIONS.events),
  dashboard_preferences: shapeOf(
    DashboardPreferencesSchema,
    KNOWN_SCHEMA_VERSIONS.dashboard_preferences,
  ),
  profile_settings: shapeOf(ProfileSettingsSchema, KNOWN_SCHEMA_VERSIONS.profile_settings),
  debt_schedule_versions: shapeOf(
    DebtScheduleVersionSchema,
    KNOWN_SCHEMA_VERSIONS.debt_schedule_versions,
  ),
  debt_schedule_items: shapeOf(DebtScheduleItemSchema, KNOWN_SCHEMA_VERSIONS.debt_schedule_items),
  member_budgets: shapeOf(MemberBudgetSchema, KNOWN_SCHEMA_VERSIONS.member_budgets),
  payment_cards: shapeOf(PaymentCardSchema, KNOWN_SCHEMA_VERSIONS.payment_cards),
  wallet_details: shapeOf(WalletDetailsSchema, KNOWN_SCHEMA_VERSIONS.wallet_details),
  household: shapeOf(HouseholdSchema, KNOWN_SCHEMA_VERSIONS.household),
  transaction_groups: shapeOf(TransactionGroupSchema, KNOWN_SCHEMA_VERSIONS.transaction_groups),
  receipts: shapeOf(ReceiptSchema, KNOWN_SCHEMA_VERSIONS.receipts),
  merchants: shapeOf(MerchantSchema, KNOWN_SCHEMA_VERSIONS.merchants),
  products: shapeOf(ProductSchema, KNOWN_SCHEMA_VERSIONS.products),
  assets: shapeOf(AssetSchema, KNOWN_SCHEMA_VERSIONS.assets),
  asset_valuations: shapeOf(AssetValuationSchema, KNOWN_SCHEMA_VERSIONS.asset_valuations),
  asset_ownership: shapeOf(AssetOwnershipSchema, KNOWN_SCHEMA_VERSIONS.asset_ownership),
  asset_events: shapeOf(AssetEventSchema, KNOWN_SCHEMA_VERSIONS.asset_events),
  holdings: shapeOf(HoldingSchema, KNOWN_SCHEMA_VERSIONS.holdings),
  holding_trades: shapeOf(HoldingTradeSchema, KNOWN_SCHEMA_VERSIONS.holding_trades),
  holding_prices: shapeOf(HoldingPriceSchema, KNOWN_SCHEMA_VERSIONS.holding_prices),
  // Old entries cannot be rewritten, so a raised version applies only to new entries. Version 2
  // adds the movement types (EP-035), and version 3 the refund type and source (EP-063).
  ledgerEntries: shapeOf(LedgerEntrySchema, 4),
  // Append-only like ledger entries, so an app never changes a stored one.
  recordRevisions: shapeOf(RecordRevisionSchema, 1),
};

/** Changes ADR-018 forbids between two versions of the stored shapes. */
function violations(before: Shapes, after: Shapes): string[] {
  const found: string[] = [];
  for (const [table, old] of Object.entries(before)) {
    const now = after[table];
    if (!now) {
      found.push(`${table}: table removed`);
      continue;
    }
    for (const name of Object.keys(old.fields)) {
      if (!now.fields[name]) found.push(`${table}.${name}: field removed`);
    }
    if (now.version > old.version) continue;
    for (const [name, field] of Object.entries(now.fields)) {
      const was = old.fields[name];
      if (!was && field.required) {
        found.push(`${table}.${name}: new required field without a version increase`);
      } else if (was && (was.definition !== field.definition || was.required !== field.required)) {
        found.push(`${table}.${name}: restricting change without a version increase`);
      }
    }
  }
  return found;
}

describe('FC-11: stored schema guard (ADR-018)', () => {
  if (process.env['UPDATE_SCHEMA_SNAPSHOT'] === '1') {
    writeFileSync(SNAPSHOT, `${JSON.stringify(current, null, 2)}\n`);
  }
  const snapshot = JSON.parse(readFileSync(SNAPSHOT, 'utf8')) as Shapes;

  it('allows only additive changes unless the schema version is raised', () => {
    expect(violations(snapshot, current)).toEqual([]);
  });

  it('has a snapshot that matches the current schemas', () => {
    expect(current).toEqual(snapshot);
  });

  it('covers every stored table', () => {
    const appendOnly = ['ledgerEntries', 'recordRevisions'];
    expect(Object.keys(current).filter((t) => !appendOnly.includes(t))).toEqual(
      Object.keys(KNOWN_SCHEMA_VERSIONS),
    );
  });

  const base = (fields: Record<string, z.ZodType>) =>
    ({ t: shapeOf(z.strictObject({ a: z.string(), ...fields }), 1) }) as Shapes;
  const was = base({ kind: z.enum(['x', 'y']) });

  it('accepts a new optional field', () => {
    const next = base({ kind: z.enum(['x', 'y']), extra: z.string().optional() });
    expect(violations(was, next)).toEqual([]);
  });

  it('rejects a removed field, even with a version increase', () => {
    const next = { t: shapeOf(z.strictObject({ a: z.string() }), 2) };
    expect(violations(was, next)).toEqual(['t.kind: field removed']);
  });

  it('rejects a new required field without a version increase', () => {
    const next = base({ kind: z.enum(['x', 'y']), extra: z.string() });
    expect(violations(was, next)).toEqual([
      't.extra: new required field without a version increase',
    ]);
  });

  it('rejects a new optional field inside a nested object unless the version is raised', () => {
    // ADR-051 (F4): only top-level fields are kept by older apps, so a nested addition restricts.
    const line = (extra: Record<string, z.ZodType>) =>
      z.strictObject({ a: z.string(), lines: z.array(z.strictObject({ n: z.int(), ...extra })) });
    const before = { t: shapeOf(line({}), 1) };
    expect(violations(before, { t: shapeOf(line({ note: z.string().optional() }), 1) })).toEqual([
      't.lines: restricting change without a version increase',
    ]);
    expect(violations(before, { t: shapeOf(line({ note: z.string().optional() }), 2) })).toEqual(
      [],
    );
  });

  it('rejects a new enum value unless the version is raised', () => {
    const fields = { a: z.string(), kind: z.enum(['x', 'y', 'z']) };
    expect(violations(was, { t: shapeOf(z.strictObject(fields), 1) })).toEqual([
      't.kind: restricting change without a version increase',
    ]);
    expect(violations(was, { t: shapeOf(z.strictObject(fields), 2) })).toEqual([]);
  });
});

describe('FC-10: sync format check (ADR-018)', () => {
  it('allows sync at or above the minimum format and pauses it below', () => {
    expect(syncCompatibility(DATA_FORMAT)).toBe('ok');
    expect(syncCompatibility(DATA_FORMAT - 1)).toBe('ok');
    expect(syncCompatibility(DATA_FORMAT + 1)).toBe('upgradeRequired');
    expect(syncCompatibility(3, 2)).toBe('upgradeRequired');
    expect(syncCompatibility(2, 3)).toBe('ok');
  });
});

describe('stored ledger entries (ADR-018)', () => {
  const id = '3d4e5f60-7182-4a3b-9c4d-5e6f708192a3';
  const entry = {
    id,
    ownerId: id,
    createdAt: '2026-11-05T09:00:00.000Z',
    schemaVersion: 9,
    deviceId: id,
    occurredAt: '2026-11-05T09:00:00.000Z',
    occurredTz: 'Asia/Riyadh',
    occurredLocalDate: '2026-11-05',
    walletId: id,
    deltaMinor: -100,
    currency: 'SAR',
    entryType: 'ENTRY_FROM_THE_FUTURE',
    sourceType: 'sourceFromTheFuture',
    sourceId: id,
    reversesEntryId: null,
    affectsBalance: true,
    inReports: false,
  };

  it('accepts a type and fields from a newer app, and keeps them', () => {
    const result = StoredLedgerEntrySchema.parse({ ...entry, addedLater: 1 });
    expect(result).toMatchObject({ entryType: 'ENTRY_FROM_THE_FUTURE', addedLater: 1 });
  });

  it('still requires what a balance needs, as an exact integer', () => {
    expect(StoredLedgerEntrySchema.safeParse({ ...entry, deltaMinor: 1.5 }).success).toBe(false);
    expect(StoredLedgerEntrySchema.safeParse({ ...entry, walletId: undefined }).success).toBe(
      false,
    );
  });

  it('does not loosen the strict schema used for new writes', () => {
    expect(LedgerEntrySchema.safeParse(entry).success).toBe(false);
  });
});

// ADR-051 (F5): a newer server must accept every command an older app sends. Commands may gain
// optional fields and new types; anything else needs DATA_FORMAT raised. Regenerate after an
// allowed change: UPDATE_SCHEMA_SNAPSHOT=1 pnpm --filter @expense-planner/contracts test
const COMMANDS_SNAPSHOT = new URL('./ledger-commands.snapshot.json', import.meta.url);

interface CommandShapes {
  dataFormat: number;
  commands: Record<string, Record<string, FieldShape>>;
}

function commandShapes(): CommandShapes {
  const commands: Record<string, Record<string, FieldShape>> = {};
  for (const option of LedgerCommandSchema.options) {
    const type = String((option.shape.type as z.ZodLiteral).value);
    commands[type] = shapeOf(option, 0).fields;
  }
  return { dataFormat: DATA_FORMAT, commands };
}

/** Changes that would make a newer server refuse an older app's command. */
function commandViolations(before: CommandShapes, after: CommandShapes): string[] {
  if (after.dataFormat > before.dataFormat) return [];
  const found: string[] = [];
  for (const [type, fields] of Object.entries(before.commands)) {
    const now = after.commands[type];
    if (!now) {
      found.push(`${type}: command removed`);
      continue;
    }
    for (const [name, was] of Object.entries(fields)) {
      const field = now[name];
      if (!field) found.push(`${type}.${name}: field removed`);
      else if (field.definition !== was.definition || field.required !== was.required) {
        found.push(`${type}.${name}: changed`);
      }
    }
    for (const [name, field] of Object.entries(now)) {
      if (!fields[name] && field.required) found.push(`${type}.${name}: new required field`);
    }
  }
  return found;
}

describe('ADR-051: command evolution guard', () => {
  const current = commandShapes();
  if (process.env['UPDATE_SCHEMA_SNAPSHOT'] === '1') {
    writeFileSync(COMMANDS_SNAPSHOT, `${JSON.stringify(current, null, 2)}\n`);
  }
  const snapshot = JSON.parse(readFileSync(COMMANDS_SNAPSHOT, 'utf8')) as CommandShapes;

  it('changes commands only additively unless the data format is raised', () => {
    expect(commandViolations(snapshot, current)).toEqual([]);
  });

  it('has a snapshot that matches the current commands', () => {
    expect(current).toEqual(snapshot);
  });

  const was: CommandShapes = {
    dataFormat: 1,
    commands: { 'x.do': { a: { required: true, definition: '"s"' } } },
  };
  it('accepts a new optional field and a new command', () => {
    const next: CommandShapes = {
      dataFormat: 1,
      commands: {
        'x.do': { ...was.commands['x.do'], b: { required: false, definition: '"s"' } },
        'y.do': { c: { required: true, definition: '"s"' } },
      },
    };
    expect(commandViolations(was, next)).toEqual([]);
  });

  it('refuses a removed, changed or newly required field, unless the format is raised', () => {
    const next: CommandShapes = {
      dataFormat: 1,
      commands: {
        'x.do': {
          a: { required: true, definition: '"n"' },
          b: { required: true, definition: '"s"' },
        },
      },
    };
    expect(commandViolations(was, next)).toEqual(['x.do.a: changed', 'x.do.b: new required field']);
    expect(commandViolations(was, { dataFormat: 1, commands: {} })).toEqual([
      'x.do: command removed',
    ]);
    expect(commandViolations(was, { ...next, dataFormat: 2 })).toEqual([]);
  });
});
