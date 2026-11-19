// EP-094: bill photos on a transaction, transfer or refund (ADR-042). Device only: never synced,
// never in CSV; encrypted backups hold them (format 3). Adding or removing a photo posts nothing
// and changes no other record (ADR-020). The platform resizes and re-encodes each image first
// (2048 px, JPEG, EXIF dropped), so this module only stores what it is given.
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { MAX_PHOTOS_PER_RECORD, type Attachment, type Uuid } from '@expense-planner/contracts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import type { PhotoSubject } from './ports.ts';

/** A photo the platform has processed: the JPEG, its thumbnail and its size in px. */
export interface PreparedPhoto {
  full: Uint8Array;
  thumb: Uint8Array;
  width: number;
  height: number;
}

export type PhotoProblem =
  /** More than five photos on one record (D3). */
  | 'tooMany'
  /** The record is gone (deleted, or replaced by a restore). */
  | 'notFound'
  /** The source image is over the size limit. */
  | 'tooLarge'
  /** The platform could not read the image (a format it cannot decode, or a damaged file). */
  | 'unreadable'
  /** Storing failed; nothing was kept. */
  | 'saveFailed';

export class PhotoError extends Error {
  constructor(readonly problem: PhotoProblem) {
    super(`photo: ${problem}`);
    this.name = 'PhotoError';
  }
}

const codeOf = (error: unknown): string | undefined =>
  typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : undefined;

/**
 * Adds photos to a record. The files are written first, then the rows in one transaction; if the
 * rows fail, the files are removed again. A crash in between leaves only files without rows,
 * which the start-up check removes (`checkPhotoFiles`).
 */
export async function addPhotos(
  deps: AppDeps,
  open: OpenProfile,
  subject: PhotoSubject,
  photos: readonly PreparedPhoto[],
): Promise<Attachment[]> {
  if (photos.length === 0) return [];
  const { attachments, photoFiles } = open.session;
  const existing = await attachments.listFor(subject.id);
  if (existing.length + photos.length > MAX_PHOTOS_PER_RECORD) throw new PhotoError('tooMany');
  const written: Uuid[] = [];
  const inputs = [];
  try {
    for (const photo of photos) {
      const id = deps.ids.newId();
      await photoFiles.put(id, photo.full, photo.thumb);
      written.push(id);
      inputs.push({
        id,
        byteSize: photo.full.length,
        width: photo.width,
        height: photo.height,
        sha256: bytesToHex(sha256(photo.full)),
      });
    }
    const added = await attachments.add(subject, inputs);
    deps.events.emit(['photos']);
    return added;
  } catch (error) {
    for (const id of written) await photoFiles.remove(id).catch(() => undefined);
    if (error instanceof PhotoError) throw error;
    const code = codeOf(error);
    if (code === 'NOT_FOUND') throw new PhotoError('notFound');
    if (code === 'VALIDATION_ERROR') throw new PhotoError('tooMany');
    throw new PhotoError('saveFailed');
  }
}

/** Removes one photo: its row gets a tombstone, then its file is deleted. */
export async function removePhoto(deps: AppDeps, open: OpenProfile, id: Uuid): Promise<void> {
  await open.session.attachments.remove([id]);
  // A file left behind by a failed delete is removed by the next start-up check.
  await open.session.photoFiles.remove(id).catch(() => undefined);
  deps.events.emit(['photos']);
}

/**
 * Removes every photo of these records: a refused new record discarded after review (EP-022).
 * Voiding a record keeps its photos (D4).
 */
export async function removePhotosOf(
  deps: AppDeps,
  open: OpenProfile,
  subjectIds: readonly Uuid[],
): Promise<void> {
  const ids: Uuid[] = [];
  for (const subjectId of subjectIds) {
    for (const photo of await open.session.attachments.listFor(subjectId)) ids.push(photo.id);
  }
  if (ids.length === 0) return;
  await open.session.attachments.remove(ids);
  for (const id of ids) await open.session.photoFiles.remove(id).catch(() => undefined);
  deps.events.emit(['photos']);
}

/** A record's photos, in their order. */
export function listPhotos(open: OpenProfile, subjectId: Uuid): Promise<Attachment[]> {
  return open.session.attachments.listFor(subjectId);
}

/** How many photos each record has, for the S03 mark. */
export async function photoCounts(open: OpenProfile): Promise<Map<Uuid, number>> {
  const counts = new Map<Uuid, number>();
  for (const photo of await open.session.attachments.listAll()) {
    counts.set(photo.subjectId, (counts.get(photo.subjectId) ?? 0) + 1);
  }
  return counts;
}

/** A photo's bytes, or null when this device has no file for it. */
export function readPhoto(
  open: OpenProfile,
  id: Uuid,
  size: 'full' | 'thumb',
): Promise<Uint8Array | null> {
  return open.session.photoFiles.get(id, size);
}

/**
 * The start-up check: deletes every file that has no live row (a crash between writing a file
 * and its row, or a failed delete), and returns the live photos whose file is missing, which
 * S05 shows as "not available on this device" instead of hiding them.
 */
export async function checkPhotoFiles(
  open: OpenProfile,
): Promise<{ removedFiles: number; missing: Uuid[] }> {
  const live = await open.session.attachments.listAll();
  const liveIds = new Set(live.map((a) => a.id));
  const onDisk = await open.session.photoFiles.ids();
  const present = new Set(onDisk);
  let removedFiles = 0;
  for (const id of onDisk) {
    if (liveIds.has(id)) continue;
    await open.session.photoFiles.remove(id);
    removedFiles += 1;
  }
  return { removedFiles, missing: live.filter((a) => !present.has(a.id)).map((a) => a.id) };
}

/** Photo count and stored size, shown before a backup is made (R7). */
export async function photoStorage(open: OpenProfile): Promise<{ count: number; bytes: number }> {
  const live = await open.session.attachments.listAll();
  return { count: live.length, bytes: live.reduce((sum, a) => sum + a.byteSize, 0) };
}
