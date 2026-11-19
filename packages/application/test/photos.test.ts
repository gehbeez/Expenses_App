// EP-094: bill photos (ADR-042). Photos post nothing, change no record, are not synced and never
// reach CSV; encrypted backups (format 3) carry them; files and rows never drift apart.
import { randomBytes } from 'node:crypto';
import { KNOWN_SCHEMA_VERSIONS } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  bytesSource,
  BackupError,
  PhotoError,
  addPhotos,
  checkPhotoFiles,
  createBackup,
  createWallet,
  entryDetail,
  exportCsv,
  listPhotos,
  openBackup,
  openTransactionEditor,
  photoCounts,
  photoStorage,
  readPhoto,
  removePhoto,
  removePhotosOf,
  resetData,
  restoreBackup,
  saveTransaction,
  sealBackup,
  voidEntry,
  walletOverview,
  type PreparedPhoto,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

const PASS = 'correct horse battery';
const crypto = { randomBytes: (k: number) => new Uint8Array(randomBytes(k)), iterations: 10_000 };

/** A backup file as a source, as the screens read a picked file (format 3, EP-094). */
async function backupFile(...args: Parameters<typeof createBackup>) {
  return bytesSource((await createBackup(...args)).parts);
}

let n = 0xe000;
const key = () => uuid(n++);

const photo = (seed: number): PreparedPhoto => ({
  full: new Uint8Array([0xff, 0xd8, seed, seed + 1, seed + 2]),
  thumb: new Uint8Array([0xff, 0xd8, seed]),
  width: 2048,
  height: 1536,
});

async function setup(firstId = 1) {
  const ctx = await onboardedProfile('SAR', 'Asia/Riyadh', firstId);
  const { deps, active } = ctx;
  const cash = await createWallet(
    deps,
    active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '1000' },
    key(),
  );
  const editor = await openTransactionEditor(deps, active, { action: 'create' });
  const groceries = editor.categories.expense.find((o) => o.category.seedKey === 'groceries')!;
  const ref = await saveTransaction(
    deps,
    active,
    editor,
    {
      ...editor.form,
      amount: '50',
      walletId: cash.id,
      categoryId: groceries.category.id,
      priority: 'normal',
      note: 'bill',
    },
    key(),
  );
  const subject = { kind: 'transaction' as const, id: ref.id };
  const files = ctx.photoFiles.get(active.profile.id)!;
  return { ...ctx, cash, ref, subject, files };
}

const ledgerState = async (s: Awaited<ReturnType<typeof setup>>) => {
  const tx = await s.active.session.transactions.get(s.ref.id);
  const entries = await s.store.transaction((t) => t.countEntries(s.active.profile.id));
  const revision = await s.store.transaction((t) => t.getMeta('ledger.revision'));
  const wallets = (await walletOverview(s.active)).active.map((w) => [w.wallet.id, w.balanceMinor]);
  return { version: tx?.version, entries, revision, wallets };
};

const problem = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (error) {
    if (error instanceof PhotoError || error instanceof BackupError) return error.problem;
    throw error;
  }
  return null;
};

describe('EP-094: photos on a record', () => {
  it('adds photos in order and reads their bytes back', async () => {
    const s = await setup();
    const added = await addPhotos(s.deps, s.active, s.subject, [photo(1), photo(2)]);
    await addPhotos(s.deps, s.active, s.subject, [photo(3)]);
    const listed = await listPhotos(s.active, s.ref.id);
    expect(listed.map((p) => p.position)).toEqual([0, 1, 2]);
    expect(listed[0]).toMatchObject({
      subjectKind: 'transaction',
      mediaType: 'image/jpeg',
      byteSize: 5,
      width: 2048,
      height: 1536,
    });
    expect(listed[0]!.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(await readPhoto(s.active, added[1]!.id, 'full')).toEqual(photo(2).full);
    expect(await readPhoto(s.active, added[1]!.id, 'thumb')).toEqual(photo(2).thumb);
    expect((await photoCounts(s.active)).get(s.ref.id)).toBe(3);
    expect(await photoStorage(s.active)).toEqual({ count: 3, bytes: 15 });
    expect(s.emitted.at(-1)).toEqual(['photos']);
  });

  it('posts nothing and changes no record, balance or ledger revision (ADR-020)', async () => {
    const s = await setup();
    const before = await ledgerState(s);
    const [added] = await addPhotos(s.deps, s.active, s.subject, [photo(1)]);
    expect(await ledgerState(s)).toEqual(before);
    await removePhoto(s.deps, s.active, added!.id);
    expect(await ledgerState(s)).toEqual(before);
  });

  it('allows at most five photos on one record, and keeps nothing of a refused add (D3)', async () => {
    const s = await setup();
    await addPhotos(s.deps, s.active, s.subject, [1, 2, 3, 4].map(photo));
    expect(await problem(addPhotos(s.deps, s.active, s.subject, [photo(5), photo(6)]))).toBe(
      'tooMany',
    );
    expect(s.files.files.size).toBe(4);
    await addPhotos(s.deps, s.active, s.subject, [photo(5)]);
    expect(await problem(addPhotos(s.deps, s.active, s.subject, [photo(6)]))).toBe('tooMany');
    expect((await listPhotos(s.active, s.ref.id)).length).toBe(5);
  });

  it('refuses a missing record and removes the files it wrote', async () => {
    const s = await setup();
    const missing = { kind: 'transaction' as const, id: uuid(0xfff1) };
    expect(await problem(addPhotos(s.deps, s.active, missing, [photo(1)]))).toBe('notFound');
    expect(s.files.files.size).toBe(0);
  });

  it('removes a photo: tombstone, then the file; removing again changes nothing', async () => {
    const s = await setup();
    const [a, b] = await addPhotos(s.deps, s.active, s.subject, [photo(1), photo(2)]);
    await removePhoto(s.deps, s.active, a!.id);
    await removePhoto(s.deps, s.active, a!.id);
    expect((await listPhotos(s.active, s.ref.id)).map((p) => p.id)).toEqual([b!.id]);
    expect(await readPhoto(s.active, a!.id, 'full')).toBeNull();
    const row = await s.store.transaction((tx) => tx.get('attachments', a!.id));
    expect(row?.deletedAt).not.toBeNull();
  });

  it('keeps the photos of a voided record (D4)', async () => {
    const s = await setup();
    await addPhotos(s.deps, s.active, s.subject, [photo(1)]);
    await voidEntry(s.deps, s.active, await entryDetail(s.active, s.ref), key());
    expect((await listPhotos(s.active, s.ref.id)).length).toBe(1);
  });

  it('removes the photos of discarded records (EP-022, D4)', async () => {
    const s = await setup();
    const [a] = await addPhotos(s.deps, s.active, s.subject, [photo(1)]);
    await removePhotosOf(s.deps, s.active, [s.ref.id]);
    expect(await listPhotos(s.active, s.ref.id)).toEqual([]);
    expect(await readPhoto(s.active, a!.id, 'full')).toBeNull();
  });

  it('the start-up check removes files without a row and reports rows without a file', async () => {
    const s = await setup();
    const [a, b] = await addPhotos(s.deps, s.active, s.subject, [photo(1), photo(2)]);
    // A crash after writing a file and before its row; and a file lost from the device.
    await s.files.put(uuid(0xfff2), photo(9).full, photo(9).thumb);
    await s.files.remove(b!.id);
    expect(await checkPhotoFiles(s.active)).toEqual({ removedFiles: 1, missing: [b!.id] });
    expect(await s.files.ids()).toEqual([a!.id]);
    expect((await listPhotos(s.active, s.ref.id)).length).toBe(2);
  });

  it('is never synced: a linked profile queues no change for a photo (R8)', async () => {
    const s = await setup();
    await s.store.transaction((tx) =>
      tx.setMeta('cloud.link', JSON.stringify({ profileId: s.active.profile.id })),
    );
    const outbox = () => s.store.transaction((tx) => tx.listSyncItems('outbox'));
    await addPhotos(s.deps, s.active, s.subject, [photo(1)]);
    expect(await outbox()).toEqual([]);
  });

  it('never reaches the CSV export (R7)', async () => {
    const s = await setup();
    const [a] = await addPhotos(s.deps, s.active, s.subject, [photo(1)]);
    const before = (await exportCsv(s.deps, s.active)).text;
    expect(before).not.toContain(a!.id);
    expect(before).not.toContain(a!.sha256);
    await removePhoto(s.deps, s.active, a!.id);
    expect((await exportCsv(s.deps, s.active)).text.split('\n').length).toBe(
      before.split('\n').length,
    );
  });

  it('Reset data erases the photo files with the profile', async () => {
    const s = await setup();
    await addPhotos(s.deps, s.active, s.subject, [photo(1)]);
    await resetData(s.deps, s.active);
    expect(s.photoFiles.get(s.active.profile.id)).toBeUndefined();
  });
});

describe('EP-094: photos in backups (format 3, R7)', () => {
  it('restores photos and their bytes on another device', async () => {
    const a = await setup();
    const [p1, p2] = await addPhotos(a.deps, a.active, a.subject, [photo(1), photo(2)]);
    const text = await backupFile(a.deps, a.active, PASS, crypto);
    const opened = await openBackup(text, PASS);
    expect(opened.photos).toBe(2);
    const b = await onboardedProfile('SAR', 'Asia/Riyadh', 0x920000);
    await resetData(b.deps, b.active);
    const restored = await restoreBackup(b.deps, null, opened);
    expect((await listPhotos(restored, a.ref.id)).map((p) => p.id)).toEqual([p1!.id, p2!.id]);
    expect(await readPhoto(restored, p2!.id, 'full')).toEqual(photo(2).full);
    expect(await readPhoto(restored, p2!.id, 'thumb')).toEqual(photo(2).thumb);
  });

  it('leaves photos out when asked (D7), and the restore replaces the photos there', async () => {
    const a = await setup();
    await addPhotos(a.deps, a.active, a.subject, [photo(1)]);
    const text = await backupFile(a.deps, a.active, PASS, crypto, { includePhotos: false });
    const opened = await openBackup(text, PASS);
    expect(opened.photos).toBe(0);
    expect(opened.snapshot.records['attachments']).toEqual([]);
    // Restoring it here replaces this device's data: its photos go too (D6).
    const restored = await restoreBackup(a.deps, a.active, opened);
    expect(await listPhotos(restored, a.ref.id)).toEqual([]);
    expect(await a.files.ids()).toEqual([]);
  });

  it('carries only live photos; a removed one has no bytes to restore', async () => {
    const a = await setup();
    const [p1, p2] = await addPhotos(a.deps, a.active, a.subject, [photo(1), photo(2)]);
    await removePhoto(a.deps, a.active, p1!.id);
    const opened = await openBackup(await backupFile(a.deps, a.active, PASS, crypto), PASS);
    const carried: string[] = [];
    for await (const p of opened.readPhotos()) carried.push(p.id);
    expect(carried).toEqual([p2!.id]);
    expect((opened.snapshot.records['attachments'] as { id: string }[]).map((r) => r.id)).toEqual([
      p2!.id,
    ]);
  });

  it('restores a format 2 backup, made before photos, with none', async () => {
    const a = await setup();
    const snapshot = await a.active.session.snapshot();
    const records: Record<string, unknown> = { ...snapshot.records };
    const versions: Record<string, number> = { ...KNOWN_SCHEMA_VERSIONS };
    delete records['attachments'];
    delete versions['attachments'];
    const text = await sealBackup(
      {
        profileId: a.active.session.profileId,
        snapshot: { ...snapshot, records: records as never },
        attachments: [],
      },
      PASS,
      crypto,
      { format: 2, tableVersions: versions, createdAt: '2026-11-15T09:00:00.000Z' },
    );
    const b = await onboardedProfile('SAR', 'Asia/Riyadh', 0x930000);
    await resetData(b.deps, b.active);
    const restored = await restoreBackup(b.deps, null, await openBackup(text, PASS));
    expect(await listPhotos(restored, a.ref.id)).toEqual([]);
    expect((await walletOverview(restored)).active).toHaveLength(1);
  });

  it('refuses a file with a photo segment dropped, and a changed photo at restore', async () => {
    const a = await setup();
    await addPhotos(a.deps, a.active, a.subject, [photo(1), photo(2)]);
    const { parts } = await createBackup(a.deps, a.active, PASS, crypto);
    // Header, rows, then one part per photo.
    expect(parts).toHaveLength(4);
    // The segment count is checked with every segment, so this reads as a changed file.
    expect(await problem(openBackup(bytesSource(parts.slice(0, 3)), PASS))).toBe(
      'wrongPassphraseOrDamaged',
    );
    const changed = parts.map((p) => p.slice());
    const last = changed[3]!;
    last[last.length - 5] = last[last.length - 5]! ^ 1;
    const opened = await openBackup(bytesSource(changed), PASS);
    const b = await setup(0x950000);
    const [kept] = await addPhotos(b.deps, b.active, b.subject, [photo(8)]);
    expect(await problem(restoreBackup(b.deps, b.active, opened))).toBe('damaged');
    expect(await b.files.ids()).toEqual([kept!.id]);
  });

  it('a failed restore leaves the current photos as they were', async () => {
    const a = await setup();
    const [kept] = await addPhotos(a.deps, a.active, a.subject, [photo(1)]);
    const b = await setup(0x940000);
    await addPhotos(b.deps, b.active, b.subject, [photo(7)]);
    const opened = await openBackup(await backupFile(b.deps, b.active, PASS, crypto), PASS);
    // Damage the rows so the restore's transaction fails after the files were written.
    const broken = {
      ...opened,
      profileId: a.active.profile.id,
      snapshot: { ...opened.snapshot, entries: [{ id: 'not valid' } as never] },
    };
    expect(await problem(restoreBackup(a.deps, a.active, broken))).toBe('damaged');
    expect(await a.files.ids()).toEqual([kept!.id]);
    expect(await readPhoto(a.active, kept!.id, 'full')).toEqual(photo(1).full);
  });
});
