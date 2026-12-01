import { TEMPLATE_SCHEMA_VERSION, type Template, type Uuid } from '@expense-planner/contracts';
import { StoreError, readAll, type LocalStore, type StoreTx } from '../store.ts';
import type { RepositoryContext } from './context.ts';

/** Template fields the user edits (S13); the rest is kept by the repository. */
export type TemplateInput = Omit<
  Template,
  | 'id'
  | 'ownerId'
  | 'createdAt'
  | 'updatedAt'
  | 'schemaVersion'
  | 'version'
  | 'deletedAt'
  | 'deviceId'
  | 'lastUsedAt'
  | 'useCount'
  | 'archivedAt'
  | 'favourite'
>;

/**
 * Transaction templates (S12/S13, EP-015). Templates only hold defaults: nothing here posts
 * to the ledger. Deleting tombstones the record; past transactions never point at templates,
 * so editing or deleting one never changes them (blueprint S13).
 */
export class TemplateRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ctx: RepositoryContext,
  ) {}

  /** Live templates, in creation order (the screen sorts). */
  list(): Promise<Template[]> {
    return this.store.transaction(async (tx) =>
      (await readAll(tx, 'templates', this.ctx.ownerId)).filter((t) => t.deletedAt === null),
    );
  }

  async get(id: Uuid): Promise<Template | null> {
    const found = await this.store.transaction((tx) => tx.get('templates', id));
    return found && found.deletedAt === null ? found : null;
  }

  create(input: TemplateInput): Promise<Template> {
    return this.store.transaction(async (tx) => {
      const now = this.ctx.now();
      const template: Template = {
        ...input,
        id: this.ctx.ids.newId(),
        ownerId: this.ctx.ownerId,
        createdAt: now,
        updatedAt: now,
        schemaVersion: TEMPLATE_SCHEMA_VERSION,
        version: 0,
        deletedAt: null,
        deviceId: this.ctx.deviceId,
        title: input.title.trim(),
        lastUsedAt: null,
        useCount: 0,
      };
      await tx.put('templates', template, null);
      return template;
    });
  }

  update(id: Uuid, input: TemplateInput, expectedVersion: number): Promise<Template> {
    return this.write(id, expectedVersion, (t) => ({ ...t, ...input, title: input.title.trim() }));
  }

  /** Records that the template filled S04 (sort by recent use); no transaction is posted. */
  markUsed(id: Uuid): Promise<Template> {
    return this.store.transaction(async (tx) => {
      const t = await this.existing(tx, id);
      const next = this.touched({ ...t, lastUsedAt: this.ctx.now(), useCount: t.useCount + 1 });
      await tx.put('templates', next, t.version);
      return next;
    });
  }

  /**
   * EP-065: archive (true) or restore (false). A template already in that state is returned as
   * it is, with nothing written. Usage (`lastUsedAt`, `useCount`) is untouched.
   */
  setArchived(id: Uuid, archived: boolean, expectedVersion: number): Promise<Template> {
    return this.flag(id, expectedVersion, (t) =>
      ((t.archivedAt ?? null) !== null) === archived
        ? null
        : { ...t, archivedAt: archived ? this.ctx.now() : null },
    );
  }

  /** EP-065: mark or unmark a favourite; an unchanged value writes nothing. */
  setFavourite(id: Uuid, favourite: boolean, expectedVersion: number): Promise<Template> {
    return this.flag(id, expectedVersion, (t) =>
      (t.favourite ?? false) === favourite ? null : { ...t, favourite },
    );
  }

  async delete(id: Uuid, expectedVersion: number): Promise<void> {
    await this.write(id, expectedVersion, (t) => ({ ...t, deletedAt: this.ctx.now() }));
  }

  private write(
    id: Uuid,
    expectedVersion: number,
    change: (t: Template) => Template,
  ): Promise<Template> {
    return this.store.transaction(async (tx) => {
      const next = this.touched(change(await this.existing(tx, id)));
      await tx.put('templates', next, expectedVersion);
      return next;
    });
  }

  /** A write whose change may be nothing (null): then the stored template is returned. */
  private flag(
    id: Uuid,
    expectedVersion: number,
    change: (t: Template) => Template | null,
  ): Promise<Template> {
    return this.store.transaction(async (tx) => {
      const current = await this.existing(tx, id);
      const changed = change(current);
      if (changed === null) return current;
      const next = this.touched(changed);
      await tx.put('templates', next, expectedVersion);
      return next;
    });
  }

  private async existing(tx: StoreTx, id: Uuid): Promise<Template> {
    const found = await tx.get('templates', id);
    if (!found || found.deletedAt !== null) {
      throw new StoreError('NOT_FOUND', `template ${id} not found`);
    }
    return found;
  }

  private touched(t: Template): Template {
    return {
      ...t,
      version: t.version + 1,
      updatedAt: this.ctx.now(),
      deviceId: this.ctx.deviceId,
      schemaVersion: TEMPLATE_SCHEMA_VERSION,
    };
  }
}
