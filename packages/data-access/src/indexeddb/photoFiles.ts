// EP-094: web photo bytes (ADR-042), in a database of their own next to the profile's, so the
// profile database's schema and transactions stay as they are. Stored as they are, like the rest
// of web data (D5; S16 says so). Reset data deletes it with the profile (`deleteDexiePhotoFiles`).
import Dexie, { type Table } from 'dexie';
import type { PhotoFileStore } from '../photoFiles.ts';

interface PhotoRow {
  id: string;
  full: Uint8Array;
  thumb: Uint8Array;
}

class PhotoDb extends Dexie {
  declare photos: Table<PhotoRow, string>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({ photos: 'id' });
  }
}

/** The photo database's name for a profile database's name. */
export const photoDbName = (profileDbName: string): string => `${profileDbName}-photos`;

/** Opens on first use, so a profile with no photos never creates the database. */
export function openDexiePhotoFiles(profileDbName: string): PhotoFileStore & { close(): void } {
  let db: PhotoDb | null = null;
  const open = (): PhotoDb => (db ??= new PhotoDb(photoDbName(profileDbName)));
  return {
    async put(id, full, thumb) {
      await open().photos.put({ id, full, thumb });
    },
    async get(id, size) {
      const row = await open().photos.get(id);
      return row ? row[size] : null;
    },
    async remove(id) {
      await open().photos.delete(id);
    },
    async ids() {
      return (await open().photos.toCollection().primaryKeys()).sort();
    },
    close() {
      db?.close();
      db = null;
    },
  };
}

/** Deletes a profile's photo database (Reset data, a replaced profile). */
export async function deleteDexiePhotoFiles(profileDbName: string): Promise<void> {
  await Dexie.delete(photoDbName(profileDbName));
}
