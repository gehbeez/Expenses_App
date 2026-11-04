import { z } from 'zod';
import { NoteSchema } from './transaction.ts';
import { recordMeta } from '../meta.ts';
import {
  CurrencyCodeSchema,
  DecimalRateSchema,
  PositiveMinorAmountSchema,
  UuidSchema,
} from '../primitives.ts';
import { TransactionStatusSchema } from './transaction.ts';
import { occurrence } from './occurrence.ts';

/**
 * A move between two wallets. Across currencies the user-entered destination amount is
 * authoritative and the rate is informational (ADR-001). A fee is a separate expense
 * transaction that points back here through transferId (ADR-003).
 */
export const TransferSchema = z
  .strictObject({
    ...recordMeta,
    ...occurrence,
    sourceWalletId: UuidSchema,
    destinationWalletId: UuidSchema,
    sourceAmountMinor: PositiveMinorAmountSchema,
    sourceCurrency: CurrencyCodeSchema,
    destinationAmountMinor: PositiveMinorAmountSchema,
    destinationCurrency: CurrencyCodeSchema,
    rate: DecimalRateSchema.nullable(),
    note: NoteSchema,
    status: TransactionStatusSchema,
  })
  .refine((t) => t.sourceWalletId !== t.destinationWalletId, {
    message: 'source and destination wallets must differ',
    path: ['destinationWalletId'],
  })
  .refine(
    (t) =>
      t.sourceCurrency !== t.destinationCurrency ||
      t.sourceAmountMinor === t.destinationAmountMinor,
    {
      message: 'same-currency transfer legs must be equal (ADR-003 INV-1)',
      path: ['destinationAmountMinor'],
    },
  );

export type Transfer = z.infer<typeof TransferSchema>;
