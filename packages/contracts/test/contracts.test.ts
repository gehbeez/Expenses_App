import { describe, expect, it } from 'vitest';
import {
  CURRENCY_CODES,
  CURRENCY_EXPONENTS,
  CategorySchema,
  CurrencyCodeSchema,
  DEFAULT_CATEGORIES,
  FEES_CATEGORY_KEY,
  defaultCategoryLabel,
  DecimalRateSchema,
  IanaTimeZoneSchema,
  LedgerEntrySchema,
  LedgerCommandSchema,
  LocalDateSchema,
  MinorAmountSchema,
  ProfileSchema,
  RECORD_LINK_RELATIONSHIPS,
  RecordLinkInputSchema,
  RecordLinkSchema,
  RecordRevisionSchema,
  TransactionOriginSchema,
  TransactionSchema,
  TransferSchema,
  UtcTimestampSchema,
  WalletSchema,
  commandSchema,
  currencyInfo,
  isKnownLinkRelationship,
} from '../src/index.ts';
import { z } from 'zod';

const ID = {
  owner: '6f1c8f0e-3b2a-4c5d-9e8f-1a2b3c4d5e6f',
  device: '0b9d6a52-7c1e-4f3a-8b2d-5e6f7a8b9c0d',
  a: '3d4e5f60-7182-4a3b-9c4d-5e6f708192a3',
  b: '8a9b0c1d-2e3f-4a5b-8c6d-7e8f90a1b2c3',
  c: 'c1d2e3f4-a5b6-4c7d-9e8f-0a1b2c3d4e5f',
};
const NOW = '2026-11-02T12:00:00.000Z';

function without<T extends object>(record: T, key: keyof T): Partial<T> {
  const copy: Partial<T> = { ...record };
  delete copy[key];
  return copy;
}

const meta = {
  ownerId: ID.owner,
  createdAt: NOW,
  updatedAt: NOW,
  schemaVersion: 1,
  version: 0,
  deletedAt: null,
  deviceId: ID.device,
};
const occurrence = {
  occurredAt: '2026-03-31T21:30:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-04-01',
};

const wallet = {
  ...meta,
  id: ID.a,
  name: 'Cash',
  currency: 'SAR',
  type: 'cash',
  icon: null,
  sortOrder: 0,
  archivedAt: null,
};
const transaction = {
  ...meta,
  ...occurrence,
  id: ID.b,
  kind: 'expense',
  walletId: ID.a,
  categoryId: null,
  amountMinor: 1250,
  currency: 'SAR',
  note: null,
  priority: 'essential',
  affectsBalance: true,
  inReports: true,
  status: 'posted',
  transferId: null,
};
const transfer = {
  ...meta,
  ...occurrence,
  id: ID.c,
  sourceWalletId: ID.a,
  destinationWalletId: ID.b,
  sourceAmountMinor: 10000,
  sourceCurrency: 'SAR',
  destinationAmountMinor: 10000,
  destinationCurrency: 'SAR',
  rate: null,
  note: null,
  status: 'posted',
};
const entry = {
  id: ID.c,
  ownerId: ID.owner,
  createdAt: NOW,
  schemaVersion: 1,
  deviceId: ID.device,
  ...occurrence,
  walletId: ID.a,
  deltaMinor: -1250,
  currency: 'SAR',
  entryType: 'POSTING',
  sourceType: 'transaction',
  sourceId: ID.b,
  reversesEntryId: null,
  affectsBalance: true,
  inReports: true,
};

describe('ISO 4217 table (ADR-001)', () => {
  it('has the expected exponents and only active codes', () => {
    expect(CURRENCY_CODES).toHaveLength(155);
    expect(currencyInfo('SAR')).toEqual({ code: 'SAR', exponent: 2 });
    expect(CURRENCY_EXPONENTS.KWD).toBe(3);
    expect(CURRENCY_EXPONENTS.BHD).toBe(3);
    expect(CURRENCY_EXPONENTS.JPY).toBe(0);
    for (const excluded of ['XAU', 'XDR', 'CLF', 'XXX']) {
      expect(CurrencyCodeSchema.safeParse(excluded).success).toBe(false);
    }
    expect(CurrencyCodeSchema.safeParse('sar').success).toBe(false);
  });
});

describe('primitives', () => {
  it('accepts only safe integers as minor amounts', () => {
    expect(MinorAmountSchema.safeParse(-1250).success).toBe(true);
    expect(MinorAmountSchema.safeParse(Number.MAX_SAFE_INTEGER).success).toBe(true);
    expect(MinorAmountSchema.safeParse(Number.MAX_SAFE_INTEGER + 1).success).toBe(false);
    expect(MinorAmountSchema.safeParse(12.5).success).toBe(false);
    expect(MinorAmountSchema.safeParse('1250').success).toBe(false);
  });

  it('accepts positive decimal-string rates only', () => {
    expect(DecimalRateSchema.safeParse('3.75').success).toBe(true);
    expect(DecimalRateSchema.safeParse('0.000123').success).toBe(true);
    for (const bad of ['0', '0.00', '-1', '1e3', '3,75', '.5', '']) {
      expect(DecimalRateSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it('requires UTC timestamps, real dates and known time zones', () => {
    expect(UtcTimestampSchema.safeParse(NOW).success).toBe(true);
    expect(UtcTimestampSchema.safeParse('2026-11-02T15:00:00+03:00').success).toBe(false);
    expect(LocalDateSchema.safeParse('2026-02-28').success).toBe(true);
    expect(LocalDateSchema.safeParse('2026-02-30').success).toBe(false);
    expect(IanaTimeZoneSchema.safeParse('Asia/Riyadh').success).toBe(true);
    expect(IanaTimeZoneSchema.safeParse('Mars/Olympus').success).toBe(false);
  });
});

describe('entities', () => {
  it('accept valid records', () => {
    expect(WalletSchema.parse(wallet)).toEqual(wallet);
    expect(TransactionSchema.parse(transaction)).toEqual(transaction);
    expect(TransferSchema.parse(transfer)).toEqual(transfer);
    expect(LedgerEntrySchema.parse(entry)).toEqual(entry);
    expect(
      ProfileSchema.safeParse({
        ...meta,
        id: ID.owner,
        name: null,
        locale: 'en',
        baseCurrency: 'SAR',
        timeZone: 'Asia/Riyadh',
      }).success,
    ).toBe(true);
  });

  it('limit the optional profile name to 1-80 characters (S01)', () => {
    const profile = {
      ...meta,
      id: ID.owner,
      locale: 'ar',
      baseCurrency: 'SAR',
      timeZone: 'Asia/Riyadh',
    };
    expect(ProfileSchema.safeParse({ ...profile, name: 'سارة' }).success).toBe(true);
    expect(ProfileSchema.safeParse({ ...profile, name: 'x'.repeat(80) }).success).toBe(true);
    expect(ProfileSchema.safeParse({ ...profile, name: 'x'.repeat(81) }).success).toBe(false);
    expect(ProfileSchema.safeParse({ ...profile, name: '   ' }).success).toBe(false);
    expect(ProfileSchema.safeParse(profile).success).toBe(false);
  });

  it('allow an adjustment kind on ADJUSTMENT entries only (EP-009)', () => {
    const adjustment = {
      ...entry,
      entryType: 'ADJUSTMENT',
      sourceType: 'wallet',
      sourceId: entry.walletId,
      reversesEntryId: null,
    };
    expect(LedgerEntrySchema.safeParse(adjustment).success).toBe(true);
    for (const kind of ['reconcile', 'openingCorrection']) {
      expect(LedgerEntrySchema.safeParse({ ...adjustment, adjustmentKind: kind }).success).toBe(
        true,
      );
    }
    expect(LedgerEntrySchema.safeParse({ ...adjustment, adjustmentKind: 'other' }).success).toBe(
      false,
    );
    expect(
      LedgerEntrySchema.safeParse({
        ...adjustment,
        entryType: 'OPENING',
        adjustmentKind: 'reconcile',
      }).success,
    ).toBe(false);
  });

  it('reject unknown fields and missing tombstones', () => {
    expect(WalletSchema.safeParse({ ...wallet, balanceMinor: 100 }).success).toBe(false);
    expect(WalletSchema.safeParse(without(wallet, 'deletedAt')).success).toBe(false);
    expect(WalletSchema.safeParse({ ...wallet, name: '   ' }).success).toBe(false);
  });

  it('limit notes to 2,000 characters and priorities to the three levels (S04, FR-003)', () => {
    expect(TransactionSchema.safeParse({ ...transaction, note: 'x'.repeat(2000) }).success).toBe(
      true,
    );
    expect(TransactionSchema.safeParse({ ...transaction, note: 'x'.repeat(2001) }).success).toBe(
      false,
    );
    expect(TransactionSchema.safeParse({ ...transaction, priority: 'urgent' }).success).toBe(false);
    expect(TransactionSchema.safeParse({ ...transaction, priority: null }).success).toBe(true);
    expect(TransferSchema.safeParse({ ...transfer, note: 'x'.repeat(2001) }).success).toBe(false);
  });

  it('keep transaction amounts positive and in minor units', () => {
    expect(TransactionSchema.safeParse({ ...transaction, amountMinor: 0 }).success).toBe(false);
    expect(TransactionSchema.safeParse({ ...transaction, amountMinor: -5 }).success).toBe(false);
    expect(TransactionSchema.safeParse({ ...transaction, amountMinor: 12.5 }).success).toBe(false);
    expect(TransactionSchema.safeParse({ ...transaction, kind: 'transfer' }).success).toBe(false);
  });

  it('enforce transfer rules (ADR-001, ADR-003)', () => {
    expect(TransferSchema.safeParse({ ...transfer, destinationWalletId: ID.a }).success).toBe(
      false,
    );
    expect(TransferSchema.safeParse({ ...transfer, destinationAmountMinor: 9999 }).success).toBe(
      false,
    );
    const crossCurrency = {
      ...transfer,
      destinationCurrency: 'USD',
      destinationAmountMinor: 2667,
      rate: '0.2667',
    };
    expect(TransferSchema.safeParse(crossCurrency).success).toBe(true);
  });

  it('enforce ledger entry rules (ADR-002)', () => {
    expect(LedgerEntrySchema.safeParse({ ...entry, entryType: 'REVERSAL' }).success).toBe(false);
    expect(
      LedgerEntrySchema.safeParse({ ...entry, entryType: 'REVERSAL', reversesEntryId: ID.a })
        .success,
    ).toBe(true);
    expect(LedgerEntrySchema.safeParse({ ...entry, reversesEntryId: ID.a }).success).toBe(false);
    expect(LedgerEntrySchema.safeParse({ ...entry, entryType: 'OPENING' }).success).toBe(false);
    expect(
      LedgerEntrySchema.safeParse({ ...entry, entryType: 'OPENING', sourceType: 'wallet' }).success,
    ).toBe(true);
    // Immutable: no update, version or tombstone fields.
    expect(LedgerEntrySchema.safeParse({ ...entry, deletedAt: null }).success).toBe(false);
  });

  it('reject a category that is its own parent', () => {
    const category = {
      ...meta,
      id: ID.a,
      kind: 'expense',
      name: 'Food',
      seedKey: null,
      parentId: null,
      icon: null,
      color: null,
      sortOrder: 0,
      archivedAt: null,
    };
    expect(CategorySchema.safeParse(category).success).toBe(true);
    expect(CategorySchema.safeParse({ ...category, parentId: ID.a }).success).toBe(false);
  });
});

describe('commands', () => {
  const CreateWallet = commandSchema('wallet.create', z.strictObject({ name: z.string() }));
  const command = {
    type: 'wallet.create',
    idempotencyKey: ID.c,
    actorId: ID.owner,
    deviceId: ID.device,
    issuedAt: NOW,
    payload: { name: 'Cash' },
  };

  it('carry an idempotency key, actor, device and issue time', () => {
    expect(CreateWallet.safeParse(command).success).toBe(true);
    expect(CreateWallet.safeParse(without(command, 'idempotencyKey')).success).toBe(false);
    expect(CreateWallet.safeParse({ ...command, type: 'wallet.delete' }).success).toBe(false);
    expect(CreateWallet.safeParse({ ...command, expectedVersion: -1 }).success).toBe(false);
  });
});

describe('ledger commands (EP-006)', () => {
  const envelope = {
    idempotencyKey: ID.c,
    actorId: ID.owner,
    deviceId: ID.device,
    issuedAt: NOW,
  };
  const record = {
    ...envelope,
    type: 'transaction.record',
    payload: {
      transactionId: ID.b,
      kind: 'expense',
      walletId: ID.a,
      categoryId: null,
      amountMinor: 5000,
      note: null,
      priority: null,
      affectsBalance: true,
      inReports: true,
      ...occurrence,
    },
  };

  it('parse through the discriminated union', () => {
    expect(LedgerCommandSchema.parse(record).type).toBe('transaction.record');
    const transfer = {
      ...envelope,
      type: 'transfer.record',
      payload: {
        transferId: ID.c,
        sourceWalletId: ID.a,
        destinationWalletId: ID.b,
        sourceAmountMinor: 10000,
        destinationAmountMinor: 37500,
        rate: '3.75',
        note: null,
        fee: { transactionId: ID.owner, amountMinor: 250, categoryId: ID.device },
        ...occurrence,
      },
    };
    expect(LedgerCommandSchema.safeParse(transfer).success).toBe(true);
    expect(LedgerCommandSchema.safeParse({ ...record, type: 'transaction.delete' }).success).toBe(
      false,
    );
  });

  it('require expectedVersion to change an existing record', () => {
    const revise = { ...record, type: 'transaction.revise' };
    expect(LedgerCommandSchema.safeParse(revise).success).toBe(false);
    expect(LedgerCommandSchema.safeParse({ ...revise, expectedVersion: 0 }).success).toBe(true);
    const voidCmd = { ...envelope, type: 'transfer.void', payload: { transferId: ID.c } };
    expect(LedgerCommandSchema.safeParse(voidCmd).success).toBe(false);
    expect(LedgerCommandSchema.safeParse({ ...voidCmd, expectedVersion: 3 }).success).toBe(true);
  });

  it('reject non-positive amounts and currencies in the payload', () => {
    const bad = (payload: object) =>
      LedgerCommandSchema.safeParse({ ...record, payload: { ...record.payload, ...payload } })
        .success;
    expect(bad({ amountMinor: 0 })).toBe(false);
    expect(bad({ amountMinor: 12.5 })).toBe(false);
    expect(bad({ currency: 'SAR' })).toBe(false);
  });
});

describe('wallet and category fields (EP-007)', () => {
  it('validates wallet type and name length', () => {
    expect(WalletSchema.safeParse({ ...wallet, type: 'savings' }).success).toBe(false);
    expect(WalletSchema.safeParse({ ...wallet, name: 'x'.repeat(80) }).success).toBe(true);
    expect(WalletSchema.safeParse({ ...wallet, name: 'x'.repeat(81) }).success).toBe(false);
    expect(WalletSchema.safeParse({ ...wallet, sortOrder: -1 }).success).toBe(false);
  });

  it('allows a nameless category only when it is built in', () => {
    const category = {
      ...meta,
      id: ID.a,
      kind: 'expense',
      name: null,
      seedKey: 'groceries',
      parentId: null,
      icon: 'basket',
      color: null,
      sortOrder: 0,
      archivedAt: null,
    };
    expect(CategorySchema.safeParse(category).success).toBe(true);
    expect(CategorySchema.safeParse({ ...category, seedKey: null }).success).toBe(false);
    expect(CategorySchema.safeParse({ ...category, seedKey: 'refunds' }).success).toBe(false);
  });

  it('ships the approved default categories in English and Arabic', () => {
    expect(DEFAULT_CATEGORIES.filter((c) => c.kind === 'expense')).toHaveLength(16);
    expect(DEFAULT_CATEGORIES.filter((c) => c.kind === 'income')).toHaveLength(5);
    expect(new Set(DEFAULT_CATEGORIES.map((c) => c.key)).size).toBe(21);
    for (const c of DEFAULT_CATEGORIES) {
      expect(c.label.en.length, c.key).toBeGreaterThan(0);
      expect(c.label.ar, c.key).toMatch(/^[\p{Script=Arabic} ]+$/u);
    }
    expect(defaultCategoryLabel(FEES_CATEGORY_KEY, 'en')).toBe('Fees & charges');
    expect(defaultCategoryLabel('salary', 'ar')).toBe('الراتب');
  });
});

describe('record links (ADR-020, ADR-028)', () => {
  const input = {
    sourceType: 'transaction',
    sourceId: ID.a,
    linkType: 'attributedTo',
    targetType: 'person',
    targetId: ID.b,
    shareBp: null,
    shareMinor: null,
  };
  const stored = {
    ...input,
    id: ID.a,
    ownerId: ID.owner,
    createdAt: '2026-11-05T09:00:00.000Z',
    updatedAt: '2026-11-05T09:00:00.000Z',
    schemaVersion: 1,
    version: 0,
    deletedAt: null,
    deviceId: ID.device,
  };

  it('holds a percentage share, an amount share, or neither, and never both', () => {
    expect(RecordLinkInputSchema.safeParse(input).success).toBe(true);
    expect(RecordLinkInputSchema.safeParse({ ...input, shareBp: 5000 }).success).toBe(true);
    expect(RecordLinkInputSchema.safeParse({ ...input, shareMinor: 500 }).success).toBe(true);
    const both = { ...input, shareBp: 5000, shareMinor: 500 };
    expect(RecordLinkInputSchema.safeParse(both).success).toBe(false);
    expect(RecordLinkSchema.safeParse({ ...stored, ...both }).success).toBe(false);
  });

  it('keeps shares in range and exact', () => {
    for (const shareBp of [0, 10001, 12.5, -1]) {
      expect(RecordLinkInputSchema.safeParse({ ...input, shareBp }).success).toBe(false);
    }
    for (const shareMinor of [0, -5, 1.5]) {
      expect(RecordLinkInputSchema.safeParse({ ...input, shareMinor }).success).toBe(false);
    }
  });

  it('stores a type from a newer app, but the registry does not list it', () => {
    const newer = { ...stored, linkType: 'fromTheFuture', targetType: 'moonBase' };
    expect(RecordLinkSchema.safeParse(newer).success).toBe(true);
    expect(isKnownLinkRelationship(newer)).toBe(false);
    expect(isKnownLinkRelationship(stored)).toBe(true);
    expect(isKnownLinkRelationship({ ...stored, targetType: 'event' })).toBe(false);
    expect(RecordLinkSchema.safeParse({ ...stored, linkType: 'has space' }).success).toBe(false);
  });

  it('lists each relationship once, with well-formed names', () => {
    const keys = RECORD_LINK_RELATIONSHIPS.map(
      (r) => `${r.sourceType} ${r.linkType} ${r.targetType}`,
    );
    expect(new Set(keys).size).toBe(keys.length);
    for (const r of RECORD_LINK_RELATIONSHIPS) {
      const candidate = { ...input, ...r };
      expect(RecordLinkInputSchema.safeParse(candidate).success).toBe(true);
    }
    for (const target of ['tag', 'event', 'person', 'asset', 'debt', 'merchant', 'receipt']) {
      expect(RECORD_LINK_RELATIONSHIPS.some((r) => r.targetType === target)).toBe(true);
    }
  });
});

describe('annotate commands and origin (ADR-020)', () => {
  const base = {
    idempotencyKey: ID.a,
    actorId: ID.owner,
    deviceId: ID.device,
    issuedAt: '2026-11-05T09:00:00.000Z',
    expectedVersion: 0,
  };
  const annotate = {
    ...base,
    type: 'transaction.annotate',
    payload: { transactionId: ID.a, categoryId: ID.b, note: 'x', priority: null },
  };

  it('need the version the user saw', () => {
    expect(LedgerCommandSchema.safeParse(annotate).success).toBe(true);
    expect(LedgerCommandSchema.safeParse({ ...annotate, expectedVersion: undefined }).success).toBe(
      false,
    );
    const transfer = { ...base, type: 'transfer.annotate' };
    const payload = { transferId: ID.a, note: null };
    expect(LedgerCommandSchema.safeParse({ ...transfer, payload }).success).toBe(true);
    expect(
      LedgerCommandSchema.safeParse({ ...transfer, payload: { ...payload, x: 1 } }).success,
    ).toBe(false);
  });

  it('carry no ledger field', () => {
    const payload = { ...annotate.payload, amountMinor: 100 };
    expect(LedgerCommandSchema.safeParse({ ...annotate, payload }).success).toBe(false);
  });

  it('knows the origins ADR-020 lists', () => {
    expect(TransactionOriginSchema.options).toEqual([
      'manual',
      'template',
      'recurring',
      'import',
      'receipt',
      'voice',
      'chat',
    ]);
  });

  it('a revision records the earlier values only, with no unknown field', () => {
    const revision = {
      id: ID.a,
      ownerId: ID.owner,
      createdAt: '2026-11-05T09:00:00.000Z',
      schemaVersion: 1,
      deviceId: ID.device,
      recordType: 'transaction',
      recordId: ID.b,
      version: 1,
      earlier: { note: null },
    };
    expect(RecordRevisionSchema.safeParse(revision).success).toBe(true);
    expect(
      RecordRevisionSchema.safeParse({ ...revision, earlier: { amountMinor: 1 } }).success,
    ).toBe(false);
  });
});

describe('asset sales and details (EP-042 part 2, ADR-029)', () => {
  const base = {
    idempotencyKey: ID.a,
    actorId: ID.owner,
    deviceId: ID.device,
    issuedAt: '2026-12-20T09:00:00.000Z',
    expectedVersion: 1,
  };
  const when = {
    occurredAt: '2026-12-20T09:00:00.000Z',
    occurredTz: 'Asia/Riyadh',
    occurredLocalDate: '2026-12-20',
  };
  const part = (payload: Record<string, unknown> = {}) => ({
    ...base,
    type: 'asset.sellPart',
    payload: {
      assetId: ID.a,
      saleId: ID.b,
      basisPointsSold: 2_500,
      heldBasisPoints: 10_000,
      sale: { walletId: ID.c, movementId: ID.owner, amountMinor: 900 },
      grossMinor: 1_000,
      sellingCostsMinor: 100,
      note: null,
      ...when,
      ...payload,
    },
  });
  const all = (payload: Record<string, unknown> = {}) => ({
    ...base,
    type: 'asset.sellAll',
    payload: {
      assetId: ID.a,
      sale: { walletId: ID.c, movementId: ID.owner, amountMinor: 900 },
      grossMinor: 1_000,
      sellingCostsMinor: 100,
      note: null,
      ...when,
      ...payload,
    },
  });
  const ok = (c: unknown) => LedgerCommandSchema.safeParse(c).success;

  it('a sale posts the net: gross proceeds less selling costs', () => {
    expect(ok(part())).toBe(true);
    expect(ok(all())).toBe(true);
    expect(ok(part({ sellingCostsMinor: 0, grossMinor: 900 }))).toBe(true);
    expect(ok(part({ grossMinor: 1_001 }))).toBe(false);
    expect(ok(all({ sellingCostsMinor: 99 }))).toBe(false);
    expect(ok(all({ sellingCostsMinor: -1, grossMinor: 899 }))).toBe(false);
  });

  it('a part sale sells less than the share held; all of it is a full sale', () => {
    expect(ok(part({ basisPointsSold: 10_000 }))).toBe(false);
    expect(ok(part({ basisPointsSold: 5_000, heldBasisPoints: 5_000 }))).toBe(false);
    expect(ok(part({ basisPointsSold: 0 }))).toBe(false);
  });

  it('needs the version the user saw', () => {
    expect(ok({ ...part(), expectedVersion: undefined })).toBe(false);
    expect(ok({ ...all(), expectedVersion: undefined })).toBe(false);
  });

  it('details: explicit zero cost is allowed; depreciation keeps a sane life', () => {
    const details = (payload: Record<string, unknown>) => ({
      ...base,
      type: 'asset.setDetails',
      payload: {
        assetId: ID.a,
        totalCostMinor: null,
        historicalCostMinor: null,
        depreciation: null,
        ...payload,
      },
    });
    const plan = {
      method: 'straightLine',
      startDate: '2026-01-01',
      lifeMonths: 60,
      residualMinor: 0,
    };
    expect(ok(details({ historicalCostMinor: 0 }))).toBe(true);
    expect(ok(details({ historicalCostMinor: -1 }))).toBe(false);
    expect(ok(details({ totalCostMinor: 0 }))).toBe(false);
    expect(ok(details({ depreciation: plan }))).toBe(true);
    expect(ok(details({ depreciation: { ...plan, lifeMonths: 0 } }))).toBe(false);
    expect(ok(details({ depreciation: { ...plan, residualMinor: -1 } }))).toBe(false);
  });
});
