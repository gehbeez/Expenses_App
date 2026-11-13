import { CloudLinkSchema, type CloudLink } from '@expense-planner/contracts';
import { DEVICE_ONLY_META_PREFIX, type LocalStore } from '../store.ts';

const LINK = `${DEVICE_ONLY_META_PREFIX}link`;
const SESSION = `${DEVICE_ONLY_META_PREFIX}session`;

function parsedJson(text: string | null): unknown {
  if (text === null || text === '') return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * The cloud link and the sign-in session of this profile (EP-020, E3, E5), in the meta table
 * under "cloud.". Snapshots leave these keys out, so they are never in a backup, and a restore
 * removes them (store.ts). No migration: meta already exists.
 */
export class CloudStateRepository {
  constructor(private readonly store: LocalStore) {}

  async link(): Promise<CloudLink | null> {
    const raw = await this.store.transaction((tx) => tx.getMeta(LINK));
    const parsed = CloudLinkSchema.safeParse(parsedJson(raw));
    return parsed.success ? parsed.data : null;
  }

  setLink(link: CloudLink | null): Promise<void> {
    const text = link === null ? '' : JSON.stringify(CloudLinkSchema.parse(link));
    return this.store.transaction((tx) => tx.setMeta(LINK, text));
  }

  /** The auth client's stored items (one JSON object), for its storage adapter. */
  async sessionItems(): Promise<Record<string, string>> {
    const raw = await this.store.transaction((tx) => tx.getMeta(SESSION));
    const value = parsedJson(raw);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter((e): e is [string, string] => typeof e[1] === 'string'),
    );
  }

  /** Sets (or with null removes) one item, read and written in one transaction. */
  setSessionItem(key: string, value: string | null): Promise<void> {
    return this.store.transaction(async (tx) => {
      const current = parsedJson(await tx.getMeta(SESSION));
      const items: Record<string, unknown> =
        typeof current === 'object' && current !== null && !Array.isArray(current)
          ? { ...current }
          : {};
      if (value === null) delete items[key];
      else items[key] = value;
      await tx.setMeta(SESSION, JSON.stringify(items));
    });
  }
}
