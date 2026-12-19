// EP-028: encrypted backup and restore (ADR-008, ADR-018; D5, D6).
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { concatBytes } from '@noble/ciphers/utils.js';
import { describe, expect, it } from 'vitest';
import {
  bytesSource,
  BACKUP_FORMAT,
  BackupError,
  checkNewPassphrase,
  createBackup,
  createWallet,
  fromBase64,
  openBackup,
  pbkdf2Js,
  resetData,
  restoreBackup,
  sealBackup,
  toBase64,
  walletOverview,
  type OpenProfile,
} from '../src/index.ts';
import { KNOWN_SCHEMA_VERSIONS } from '@expense-planner/contracts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xe000;
const id = () => uuid(n++);
const crypto = { randomBytes: (k: number) => new Uint8Array(randomBytes(k)), iterations: 10_000 };

/** A backup file as a source, as the screens read a picked file (format 3, EP-094). */
async function backupFile(...args: Parameters<typeof createBackup>) {
  return bytesSource((await createBackup(...args)).parts);
}
const PASS = 'correct horse 10';

async function profileWithData(firstId = 1) {
  const ctx = await onboardedProfile('SAR', 'Asia/Riyadh', firstId);
  const { deps, active } = ctx;
  const cash = await createWallet(
    deps,
    active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '500' },
    id(),
  );
  const groceries = (await active.session.categories.list()).find(
    (c) => c.seedKey === 'groceries',
  )!;
  const spent = await active.session.transactions.record(
    {
      transactionId: id(),
      kind: 'expense',
      walletId: cash.id,
      categoryId: groceries.id,
      amountMinor: 12_50,
      note: 'خبز',
      priority: 'normal',
      affectsBalance: true,
      inReports: true,
      occurredAt: '2026-11-02T09:00:00.000Z',
      occurredTz: 'Asia/Riyadh',
      occurredLocalDate: '2026-11-02',
    },
    id(),
  );
  await active.session.transactions.annotate(
    { transactionId: spent.id, note: 'bread', categoryId: groceries.id, priority: 'normal' },
    spent.version,
    id(),
  );
  await active.session.settings.set('report.includeExcluded', 'false');
  return { ...ctx, cash };
}

const balances = async (open: OpenProfile) =>
  (await walletOverview(open)).active.map((s) => [s.wallet.name, s.balanceMinor]);

describe('backup file', () => {
  it('derives the same PBKDF2-SHA256 key as a native implementation', async () => {
    // RFC 7914 section 11 vector, then random inputs against Node's OpenSSL.
    const vector = await pbkdf2Js(
      new TextEncoder().encode('passwd'),
      new TextEncoder().encode('salt'),
      1,
      64,
    );
    expect(Buffer.from(vector).toString('hex')).toBe(
      '55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc' +
        '49ca9cccf179b645991664b39d77ef317c71b845b1e30bd509112041d3a19783',
    );
    const password = new Uint8Array(randomBytes(17));
    const salt = new Uint8Array(randomBytes(16));
    expect(Buffer.from(await pbkdf2Js(password, salt, 1000, 32))).toEqual(
      pbkdf2Sync(password, salt, 1000, 32, 'sha256'),
    );
  });

  it('opens a file whose key came from another implementation', async () => {
    const { deps, active } = await profileWithData();
    const native = (p: Uint8Array, s: Uint8Array, c: number, len: number) =>
      Promise.resolve(new Uint8Array(pbkdf2Sync(p, s, c, len, 'sha256')));
    const text = await backupFile(deps, active, PASS, { ...crypto, pbkdf2: native });
    expect((await openBackup(text, PASS)).wallets).toBe(1);
  });

  it('base64 round-trips every length', () => {
    for (let k = 0; k < 7; k++) {
      const bytes = new Uint8Array(randomBytes(k));
      expect(fromBase64(toBase64(bytes))).toEqual(bytes);
    }
    expect(toBase64(new TextEncoder().encode('Man'))).toBe('TWFu');
  });

  it('checks the new passphrase (ADR-008)', () => {
    expect(checkNewPassphrase('short', 'short', true)).toBe('passphraseTooShort');
    expect(checkNewPassphrase('long enough!', 'long enough?', true)).toBe('passphrasesDiffer');
    expect(checkNewPassphrase('long enough!', 'long enough!', false)).toBe('notAcknowledged');
    expect(checkNewPassphrase('long enough!', 'long enough!', true)).toBeNull();
  });

  it('is encrypted: no record text appears in the file', async () => {
    const { deps, active } = await profileWithData();
    const { parts, fileName, size } = await createBackup(deps, active, PASS, crypto);
    expect(fileName).toMatch(/^expense-planner-backup-\d{4}-\d{2}-\d{2}\.epbackup$/);
    const bytes = concatBytes(...parts);
    expect(bytes.length).toBe(size);
    const latin = new TextDecoder('latin1').decode(bytes);
    expect(latin).not.toContain('Cash');
    expect(latin).not.toContain('bread');
    const { header } = splitFile(bytes);
    expect(header['format']).toBe(BACKUP_FORMAT);
    expect(header['kdf']).toMatchObject({ name: 'PBKDF2-SHA256', iterations: 10_000 });
  });

  it('refuses a wrong passphrase, a changed byte, a changed header and a foreign file', async () => {
    const { deps, active } = await profileWithData();
    const bytes = concatBytes(...(await createBackup(deps, active, PASS, crypto)).parts);
    const problem = (work: Promise<unknown>) =>
      work.then(
        () => null,
        (e: unknown) => (e instanceof BackupError ? e.problem : String(e)),
      );
    expect(await problem(openBackup(bytesSource(bytes), 'wrong passphrase'))).toBe(
      'wrongPassphraseOrDamaged',
    );
    const flipped = bytes.slice();
    flipped[flipped.length - 20] = flipped[flipped.length - 20]! ^ 1;
    expect(await problem(openBackup(bytesSource(flipped), PASS))).toBe('wrongPassphraseOrDamaged');
    const { header, body } = splitFile(bytes);
    const relabelled = joinFile({ ...header, createdAt: '2020-01-01T00:00:00.000Z' }, body);
    expect(await problem(openBackup(relabelled, PASS))).toBe('wrongPassphraseOrDamaged');
    const truncated = bytesSource(bytes.slice(0, bytes.length - 1));
    expect(await problem(openBackup(truncated, PASS))).toBe('damaged');
    expect(await problem(openBackup('date,amount\n', PASS))).toBe('notABackup');
    const slow = joinFile(
      { ...header, kdf: { ...(header['kdf'] as object), iterations: 1e9 } },
      body,
    );
    expect(await problem(openBackup(slow, PASS))).toBe('notABackup');
  });

  it('an older app refuses a newer backup before anything else (ADR-018)', async () => {
    const { deps, active } = await profileWithData();
    const { header, body } = splitFile(
      concatBytes(...(await createBackup(deps, active, PASS, crypto)).parts),
    );
    const refuse = async (changed: object) =>
      expect(openBackup(joinFile({ ...header, ...changed }, body), PASS)).rejects.toMatchObject({
        problem: 'newerVersion',
      });
    await refuse({ format: BACKUP_FORMAT + 1 });
    await refuse({ dataFormat: 2 });
    await refuse({ tableVersions: { ...(header['tableVersions'] as object), wallets: 99 } });
    await refuse({ tableVersions: { ...(header['tableVersions'] as object), future_table: 1 } });
  });
});

/** A format 3 file's header line and the segments after it. */
function splitFile(bytes: Uint8Array) {
  const at = bytes.indexOf(10);
  return {
    header: JSON.parse(new TextDecoder().decode(bytes.subarray(0, at))) as Record<string, unknown>,
    body: bytes.subarray(at + 1),
  };
}

function joinFile(header: object, body: Uint8Array) {
  return bytesSource(concatBytes(new TextEncoder().encode(`${JSON.stringify(header)}\n`), body));
}

describe('restore', () => {
  it('on a fresh install gives an exact copy: rows, ledger, revisions, settings, balances', async () => {
    const a = await profileWithData();
    const text = await backupFile(a.deps, a.active, PASS, crypto);
    const source = await a.active.session.snapshot();

    const b = await onboardedProfile('SAR', 'Asia/Riyadh', 0x900000);
    await resetData(b.deps, b.active);
    const opened = await openBackup(text, PASS);
    expect(opened).toMatchObject({ profileId: a.active.profile.id, wallets: 1, ledgerEntries: 2 });
    const restored = await restoreBackup(b.deps, null, opened);

    const copy = await restored.session.snapshot();
    expect(copy.records).toEqual(source.records);
    expect(copy.entries).toEqual(source.entries);
    expect(copy.revisions).toEqual(source.revisions);
    expect(copy.revisions).toHaveLength(1);
    expect(copy.commands).toEqual(source.commands);
    const withoutRevision = (m: Record<string, unknown>) =>
      Object.fromEntries(Object.entries(m).filter(([k]) => k !== 'ledger.revision'));
    expect(withoutRevision(copy.meta)).toEqual(withoutRevision(source.meta));
    expect(await restored.session.settings.get('report.includeExcluded')).toBe('false');
    expect(await balances(restored)).toEqual(await balances(a.active));
    expect(await balances(restored)).toEqual([['Cash', 500_00 - 12_50]]);
    const registry = await b.deps.registry.load();
    expect(registry.activeProfileId).toBe(a.active.profile.id);
    expect(registry.deviceId).not.toBeNull();
    expect(b.emitted.at(-1)).toContain('ledger');

    // The restored profile works as normal, and a replayed command is still recognised.
    await createWallet(
      b.deps,
      restored,
      { name: 'Bank', type: 'bank', currency: 'SAR', openingBalance: '1' },
      id(),
    );
    expect((await walletOverview(restored)).active).toHaveLength(2);
  });

  it('restores a format 1 backup, made before people and debts, with those tables empty', async () => {
    const a = await profileWithData();
    const snapshot = await a.active.session.snapshot();
    const records: Record<string, unknown> = { ...snapshot.records };
    const versions: Record<string, number> = { ...KNOWN_SCHEMA_VERSIONS };
    for (const table of ['people', 'debts', 'debt_settlements']) {
      delete records[table];
      delete versions[table];
    }
    const text = await sealBackup(
      {
        profileId: a.active.session.profileId,
        snapshot: { ...snapshot, records: records as never },
        attachments: [],
      },
      PASS,
      crypto,
      { format: 1, tableVersions: versions, createdAt: '2026-11-08T09:00:00.000Z' },
    );
    const b = await onboardedProfile('SAR', 'Asia/Riyadh', 0x910000);
    await resetData(b.deps, b.active);
    const restored = await restoreBackup(b.deps, null, await openBackup(text, PASS));
    expect(await restored.session.people.list()).toEqual([]);
    expect(await restored.session.debts.list()).toEqual([]);
    expect(await balances(restored)).toEqual([['Cash', 500_00 - 12_50]]);
  });

  it('replaces a different profile on this device and erases it (D6)', async () => {
    const a = await profileWithData();
    const text = await backupFile(a.deps, a.active, PASS, crypto);
    const b = await profileWithData(0x900000);
    const oldId = b.active.profile.id;
    expect(oldId).not.toBe(a.active.profile.id);
    const restored = await restoreBackup(b.deps, b.active, await openBackup(text, PASS));
    expect(restored.profile.id).toBe(a.active.profile.id);
    expect((await b.deps.registry.load()).activeProfileId).toBe(a.active.profile.id);
    // The old database was erased: opening it again gives an empty one.
    const old = await b.deps.opener.open(oldId, (await b.deps.registry.load()).deviceId!);
    expect(await old.profiles.get()).toBeNull();
  });

  it('restores over the same profile, dropping what came after the backup', async () => {
    const a = await profileWithData();
    const text = await backupFile(a.deps, a.active, PASS, crypto);
    const before = await balances(a.active);
    await createWallet(
      a.deps,
      a.active,
      { name: 'Later', type: 'cash', currency: 'SAR', openingBalance: '9' },
      id(),
    );
    const restored = await restoreBackup(a.deps, a.active, await openBackup(text, PASS));
    expect(await balances(restored)).toEqual(before);
  });

  it('a backup that fails midway changes nothing on this device', async () => {
    const a = await profileWithData();
    const opened = await openBackup(await backupFile(a.deps, a.active, PASS, crypto), PASS);
    const b = await profileWithData(0x900000);
    const before = await b.active.session.snapshot();
    const broken = {
      ...opened,
      snapshot: {
        ...opened.snapshot,
        entries: [...opened.snapshot.entries, opened.snapshot.entries[0]!],
      },
    };
    await expect(restoreBackup(b.deps, b.active, broken)).rejects.toMatchObject({
      problem: 'damaged',
    });
    expect(await b.active.session.snapshot()).toEqual(before);
    expect((await b.deps.registry.load()).activeProfileId).toBe(b.active.profile.id);

    // Same profile: the transaction rolls back.
    const same = await openBackup(await backupFile(b.deps, b.active, PASS, crypto), PASS);
    const sameBroken = {
      ...same,
      snapshot: {
        ...same.snapshot,
        entries: [...same.snapshot.entries, same.snapshot.entries[0]!],
      },
    };
    await expect(restoreBackup(b.deps, b.active, sameBroken)).rejects.toBeInstanceOf(BackupError);
    expect(await b.active.session.snapshot()).toEqual(before);
  });
});
