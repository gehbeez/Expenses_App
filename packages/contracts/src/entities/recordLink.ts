import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { PositiveMinorAmountSchema, UuidSchema } from '../primitives.ts';

/**
 * A record type or link type name. Stored links accept any well-formed name, so a link written
 * by a newer app is kept (ADR-018); a new local write must also match the registry below.
 */
export const LinkNameSchema = z.string().regex(/^[a-z][a-zA-Z0-9]{0,63}$/);

/** A percentage in basis points: 10000 is 100% (ADR-028). */
export const ShareBpSchema = z.int().min(1).max(10000);

const shareFields = {
  /** A share of the source record, in basis points (ADR-028). */
  shareBp: ShareBpSchema.nullable(),
  /** A share of the source record, in its minor units (ADR-028). */
  shareMinor: PositiveMinorAmountSchema.nullable(),
};

const linkFields = {
  sourceType: LinkNameSchema,
  sourceId: UuidSchema,
  linkType: LinkNameSchema,
  targetType: LinkNameSchema,
  targetId: UuidSchema,
  ...shareFields,
};

const oneShareType = (link: { shareBp: number | null; shareMinor: number | null }) =>
  link.shareBp === null || link.shareMinor === null;
const oneShareTypeError = {
  message: 'a link holds a percentage share or an amount share, never both',
  path: ['shareMinor'],
};

/**
 * Connects any record to any other (ADR-020). A link never touches money: its share divides a
 * figure in attribution reports only (ADR-028). Its id comes from what it connects, so two devices
 * adding the same link create one record. Removing a link leaves a tombstone.
 */
export const RecordLinkSchema = z
  .strictObject({ ...recordMeta, ...linkFields })
  .refine(oneShareType, oneShareTypeError);

/** What a caller gives to add a link, or to change its share. */
export const RecordLinkInputSchema = z
  .strictObject(linkFields)
  .refine(oneShareType, oneShareTypeError);

const FINANCIAL_RECORDS = ['transaction', 'transfer', 'movement'] as const;

const fromFinancialRecord = (linkType: string, targetType: string) =>
  FINANCIAL_RECORDS.map((sourceType) => ({ sourceType, linkType, targetType }));

/**
 * Every relationship a new local write may create. A module adds its own here, with no change to
 * the stored schema. The target tables arrive with their modules (EP-016, EP-039, EP-040, EP-042,
 * EP-043, EP-045, EP-017, EP-041).
 */
export const RECORD_LINK_RELATIONSHIPS: readonly {
  sourceType: string;
  linkType: string;
  targetType: string;
}[] = [
  ...fromFinancialRecord('tagged', 'tag'),
  ...fromFinancialRecord('forEvent', 'event'),
  ...fromFinancialRecord('attributedTo', 'person'),
  // EP-016 (Batch 6, D5): who an income or expense was with. No share; EP-040 uses attributedTo.
  { sourceType: 'transaction', linkType: 'withPerson', targetType: 'person' },
  ...fromFinancialRecord('forAsset', 'asset'),
  ...fromFinancialRecord('forDebt', 'debt'),
  ...fromFinancialRecord('forInstrument', 'instrument'),
  ...fromFinancialRecord('atMerchant', 'merchant'),
  ...fromFinancialRecord('hasReceipt', 'receipt'),
  ...fromFinancialRecord('paidWith', 'paymentInstrument'),
  // EP-042 part 2 (ADR-029): a recurring rule's asset, copied to each transaction it generates.
  { sourceType: 'recurringRule', linkType: 'forAsset', targetType: 'asset' },
  { sourceType: 'asset', linkType: 'coOwnedBy', targetType: 'person' },
  { sourceType: 'asset', linkType: 'hasReceipt', targetType: 'receipt' },
  { sourceType: 'event', linkType: 'hasParticipant', targetType: 'person' },
];

/** True when this app's registry lists the relationship. */
export function isKnownLinkRelationship(link: {
  sourceType: string;
  linkType: string;
  targetType: string;
}): boolean {
  return RECORD_LINK_RELATIONSHIPS.some(
    (r) =>
      r.sourceType === link.sourceType &&
      r.linkType === link.linkType &&
      r.targetType === link.targetType,
  );
}

/** Schema version of new links. */
export const RECORD_LINK_SCHEMA_VERSION = 1;

export type RecordLink = z.infer<typeof RecordLinkSchema>;
export type RecordLinkInput = z.infer<typeof RecordLinkInputSchema>;
