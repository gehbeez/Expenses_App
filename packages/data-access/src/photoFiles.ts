// EP-094: where photo bytes live (ADR-042). Each platform stores them outside the database under
// the photo row's id: Android in encrypted files (apps/mobile), web in a database of its own
// (indexeddb/photoFiles.ts). This in-memory one is for tests and the benchmark.

/** Same shape as the application's `PhotoFilesPort`. */
export interface PhotoFileStore {
  put(id: string, full: Uint8Array, thumb: Uint8Array): Promise<void>;
  get(id: string, size: 'full' | 'thumb'): Promise<Uint8Array | null>;
  remove(id: string): Promise<void>;
  ids(): Promise<string[]>;
}

export class MemoryPhotoFiles implements PhotoFileStore {
  readonly files = new Map<string, { full: Uint8Array; thumb: Uint8Array }>();

  put(id: string, full: Uint8Array, thumb: Uint8Array): Promise<void> {
    this.files.set(id, { full: full.slice(), thumb: thumb.slice() });
    return Promise.resolve();
  }

  get(id: string, size: 'full' | 'thumb'): Promise<Uint8Array | null> {
    const file = this.files.get(id);
    return Promise.resolve(file ? file[size].slice() : null);
  }

  remove(id: string): Promise<void> {
    this.files.delete(id);
    return Promise.resolve();
  }

  ids(): Promise<string[]> {
    return Promise.resolve([...this.files.keys()].sort());
  }
}
