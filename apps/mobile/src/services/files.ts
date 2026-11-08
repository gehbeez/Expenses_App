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
