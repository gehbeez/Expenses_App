import type { BackupSource } from '@expense-planner/application';
import { getDocumentAsync } from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';

/**
 * Writes a text file to the app's cache and opens the share sheet, so the user saves it where
 * they choose (EP-027). The cached copy is overwritten on the next export.
 */
export async function saveAndShare(
  fileName: string,
  text: string,
  mimeType: string,
): Promise<void> {
  const file = new File(Paths.cache, fileName);
  if (file.exists) file.delete();
  file.create();
  await file.write(text);
  if (await isAvailableAsync()) {
    await shareAsync(file.uri, { mimeType, dialogTitle: fileName });
  }
}

/** Lets the user pick a file and returns its text, or null when they cancel. */
export async function pickText(types: string[]): Promise<string | null> {
  const result = await getDocumentAsync({ type: types, copyToCacheDirectory: true });
  if (result.canceled) return null;
  const asset = result.assets[0];
  return asset ? new File(asset.uri).text() : null;
}

/**
 * EP-094: writes a backup's pieces to a file in the app's cache one by one, then opens the share
 * sheet, so a backup with many photos is never one string in memory.
 */
export async function saveAndSharePieces(
  fileName: string,
  parts: readonly Uint8Array[],
  mimeType: string,
): Promise<void> {
  const file = new File(Paths.cache, fileName);
  if (file.exists) file.delete();
  file.create();
  const handle = file.open();
  try {
    for (const part of parts) await handle.writeBytes(part);
  } finally {
    handle.close();
  }
  if (await isAvailableAsync()) {
    await shareAsync(file.uri, { mimeType, dialogTitle: fileName });
  }
}

/** Lets the user pick a file and reads it in pieces; null when they cancel (EP-094). */
export async function pickSource(types: string[]): Promise<BackupSource | null> {
  const result = await getDocumentAsync({ type: types, copyToCacheDirectory: true });
  if (result.canceled) return null;
  const asset = result.assets[0];
  if (!asset) return null;
  const file = new File(asset.uri);
  return {
    size: file.size,
    async read(offset, length) {
      const handle = file.open();
      try {
        handle.offset = offset;
        return await handle.readBytes(length);
      } finally {
        handle.close();
      }
    },
  };
}
