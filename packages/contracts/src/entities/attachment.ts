import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { UuidSchema } from '../primitives.ts';

/** Records a photo can belong to (EP-094, ADR-042, D2): everything S05 shows. */
export const AttachmentSubjectKindSchema = z.enum(['transaction', 'transfer', 'refund']);

/** At most this many photos on one record (D3). */
export const MAX_PHOTOS_PER_RECORD = 5;
/** A photo's long side after processing, in px (D3). */
export const PHOTO_MAX_EDGE = 2048;
/** A thumbnail's long side, in px. */
export const PHOTO_THUMB_EDGE = 320;
/** JPEG quality of the processed photo and thumbnail, 0 to 1. */
export const PHOTO_JPEG_QUALITY = 0.8;
/** A source image larger than this is refused before it is read (ADR-042). */
export const MAX_PHOTO_SOURCE_BYTES = 25 * 1024 * 1024;

/**
 * One photo of a bill on a record (EP-094, ADR-042). Device only: never synced, never in CSV.
 * The image bytes live outside the table (a file on Android, a blob on web), under the row's id.
 * Adding or removing a photo posts nothing and changes no other record (ADR-020).
 */
export const AttachmentSchema = z.strictObject({
  ...recordMeta,
  subjectKind: AttachmentSubjectKindSchema,
  subjectId: UuidSchema,
  /** Always JPEG: every photo is re-encoded, which also drops its EXIF data. */
  mediaType: z.literal('image/jpeg'),
  byteSize: z.int().positive(),
  width: z.int().positive().max(PHOTO_MAX_EDGE),
  height: z.int().positive().max(PHOTO_MAX_EDGE),
  /** SHA-256 of the stored JPEG, lowercase hex; for checks only. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  /** Order on its record, from 0. */
  position: z.int().nonnegative(),
});

/** Schema version of new attachments. */
export const ATTACHMENT_SCHEMA_VERSION = 1;

export type AttachmentSubjectKind = z.infer<typeof AttachmentSubjectKindSchema>;
export type Attachment = z.infer<typeof AttachmentSchema>;
