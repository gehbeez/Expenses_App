// Web storage health (EP-005). In EP-003a no browser granted persistent storage to a fresh
// profile, so the web app treats storage as best-effort and relies on export reminders.

export interface StorageHealth {
  supported: boolean;
  persisted: boolean;
  /** Outcome of navigator.storage.persist(); browsers may prompt, which times out here. */
  request: 'granted' | 'denied' | 'timeout' | 'unsupported' | 'error';
  usageBytes: number | null;
  quotaBytes: number | null;
}

interface StorageManagerLike {
  persist?: () => Promise<boolean>;
  persisted?: () => Promise<boolean>;
  estimate?: () => Promise<{ usage?: number; quota?: number }>;
}

function defaultStorage(): StorageManagerLike | undefined {
  return (globalThis as { navigator?: { storage?: StorageManagerLike } }).navigator?.storage;
}

/** Asks the browser to keep this site's data, then reports the result and the quota. */
export async function requestPersistentStorage(
  storage: StorageManagerLike | undefined = defaultStorage(),
  timeoutMs = 3000,
): Promise<StorageHealth> {
  if (!storage?.persist || !storage.persisted) {
    return {
      supported: false,
      persisted: false,
      request: 'unsupported',
      usageBytes: null,
      quotaBytes: null,
    };
  }
  let request: StorageHealth['request'];
  try {
    if (await storage.persisted()) {
      request = 'granted';
    } else {
      const answer = await Promise.race([
        storage.persist(),
        new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), timeoutMs)),
      ]);
      request = answer === 'timeout' ? 'timeout' : answer ? 'granted' : 'denied';
    }
  } catch {
    request = 'error';
  }
  const estimate = storage.estimate ? await storage.estimate().catch(() => ({})) : {};
  return {
    supported: true,
    persisted: await storage.persisted().catch(() => false),
    request,
    usageBytes: (estimate as { usage?: number }).usage ?? null,
    quotaBytes: (estimate as { quota?: number }).quota ?? null,
  };
}

/** The storage status for S16 (EP-024), without asking the browser for anything. */
export async function storageStatus(
  storage: StorageManagerLike | undefined = defaultStorage(),
): Promise<Pick<StorageHealth, 'supported' | 'persisted'>> {
  if (!storage?.persisted) return { supported: false, persisted: false };
  return { supported: true, persisted: await storage.persisted().catch(() => false) };
}
