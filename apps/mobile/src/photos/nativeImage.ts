import { PhotoError, toBase64, type PreparedPhoto } from '@expense-planner/application';
import {
  MAX_PHOTO_SOURCE_BYTES,
  PHOTO_JPEG_QUALITY,
  PHOTO_MAX_EDGE,
  PHOTO_THUMB_EDGE,
} from '@expense-planner/contracts';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

/** What the picker hands back: a local file and its size, when known. */
export interface PickedImage {
  uri: string;
  width: number;
  height: number;
  fileSize?: number | undefined;
}

async function jpegAt(uri: string, width: number, height: number, edge: number) {
  const context = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > edge) {
    context.resize(width >= height ? { width: edge } : { height: edge });
  }
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: PHOTO_JPEG_QUALITY });
  const file = new File(saved.uri);
  try {
    return { bytes: await file.bytes(), width: saved.width, height: saved.height };
  } finally {
    // The re-encoded copy is plain JPEG in the cache; only the encrypted store keeps it.
    if (file.exists) file.delete();
  }
}

/**
 * EP-094 (ADR-042): a picked image as it is stored. The manipulator decodes it, scales it to at
 * most 2048 px and re-encodes it as JPEG, with a 320 px thumbnail. Re-encoding writes only the
 * pixels, so no EXIF data (location, camera) is kept.
 */
export async function prepareImage(picked: PickedImage): Promise<PreparedPhoto> {
  if ((picked.fileSize ?? 0) > MAX_PHOTO_SOURCE_BYTES) throw new PhotoError('tooLarge');
  try {
    const full = await jpegAt(picked.uri, picked.width, picked.height, PHOTO_MAX_EDGE);
    const thumb = await jpegAt(picked.uri, picked.width, picked.height, PHOTO_THUMB_EDGE);
    return { full: full.bytes, thumb: thumb.bytes, width: full.width, height: full.height };
  } catch (error) {
    if (error instanceof PhotoError) throw error;
    throw new PhotoError('unreadable');
  }
}

export type PickResult =
  { status: 'picked'; images: PickedImage[] } | { status: 'cancelled' } | { status: 'denied' };

const OPTIONS = { mediaTypes: ['images'] as ImagePicker.MediaType[], quality: 1, exif: false };

/** The camera, asking for permission on first use; a refusal leaves the gallery working. */
export async function takePhoto(): Promise<PickResult> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) return { status: 'denied' };
  const result = await ImagePicker.launchCameraAsync(OPTIONS);
  if (result.canceled) return { status: 'cancelled' };
  return { status: 'picked', images: result.assets };
}

/** The system photo picker: no storage permission is needed. */
export async function chooseFromGallery(limit: number): Promise<PickResult> {
  const result = await ImagePicker.launchImageLibraryAsync({
    ...OPTIONS,
    allowsMultipleSelection: limit > 1,
    selectionLimit: limit,
  });
  if (result.canceled) return { status: 'cancelled' };
  return { status: 'picked', images: result.assets.slice(0, limit) };
}

/** A data URI for stored JPEG bytes, so a decrypted photo never sits on disk to be shown. */
export const photoDataUri = (bytes: Uint8Array): string =>
  `data:image/jpeg;base64,${toBase64(bytes)}`;
