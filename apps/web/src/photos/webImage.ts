import { PhotoError, type PreparedPhoto } from '@expense-planner/application';
import {
  MAX_PHOTO_SOURCE_BYTES,
  PHOTO_JPEG_QUALITY,
  PHOTO_MAX_EDGE,
  PHOTO_THUMB_EDGE,
} from '@expense-planner/contracts';

/** Fits a size inside a square of `edge` px, keeping its shape; never enlarges. */
export function fitWithin(width: number, height: number, edge: number) {
  const scale = Math.min(1, edge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

async function jpeg(bitmap: ImageBitmap, width: number, height: number): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new PhotoError('unreadable');
  // JPEG has no transparency: a transparent PNG gets a white background, as on paper.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', PHOTO_JPEG_QUALITY),
  );
  if (!blob) throw new PhotoError('unreadable');
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * EP-094 (ADR-042): turns a chosen image into what is stored. The browser decodes it (turned
 * upright by its EXIF orientation), and a canvas re-encodes it as JPEG at most 2048 px, plus a
 * 320 px thumbnail. Re-encoding keeps only the pixels, so no EXIF data (location, camera) is kept.
 * A file over 25 MB, or one the browser cannot decode (HEIC in most browsers), is refused.
 */
export async function prepareImage(file: Blob): Promise<PreparedPhoto> {
  if (file.size > MAX_PHOTO_SOURCE_BYTES) throw new PhotoError('tooLarge');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new PhotoError('unreadable');
  }
  try {
    const size = fitWithin(bitmap.width, bitmap.height, PHOTO_MAX_EDGE);
    const thumbSize = fitWithin(bitmap.width, bitmap.height, PHOTO_THUMB_EDGE);
    return {
      full: await jpeg(bitmap, size.width, size.height),
      thumb: await jpeg(bitmap, thumbSize.width, thumbSize.height),
      width: size.width,
      height: size.height,
    };
  } finally {
    bitmap.close();
  }
}

/** An object URL for stored JPEG bytes; the caller revokes it. */
export function photoUrl(bytes: Uint8Array): string {
  return URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/jpeg' }));
}
