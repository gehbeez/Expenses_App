'use client';

import {
  BackupError,
  checkNewPassphrase,
  createBackup,
  openBackup,
  type BackupProblem,
  type OpenedBackup,
} from '@expense-planner/application';
import { useState } from 'react';
import { fileSource, webCipher, webPbkdf2 } from '../services/pbkdf2.ts';
import { useApp, useServices } from '../app-state/AppProvider.tsx';
import { Button } from '../components/Button.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { photoMegabytes, usePhotoStorage } from '../photos/Photos.tsx';

export const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));

export function download(fileName: string, content: string | readonly BlobPart[]): void {
  const parts = typeof content === 'string' ? [content] : [...content];
  const url = URL.createObjectURL(new Blob(parts, { type: 'application/octet-stream' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const problemOf = (error: unknown): BackupProblem | 'generic' =>
  error instanceof BackupError ? error.problem : 'generic';

/** S16 encrypted backup (EP-028, ADR-008): passphrase twice and an acknowledgement. */
export function BackupCard() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const [passphrase, setPassphrase] = useState('');
  const [repeated, setRepeated] = useState('');
  const [understood, setUnderstood] = useState(false);
  const [problem, setProblem] = useState<BackupProblem | 'generic' | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // EP-094, D7: photos are in the backup unless left out; the size is shown first.
  const photos = usePhotoStorage();
  const [includePhotos, setIncludePhotos] = useState(true);
  const message = (p: BackupProblem | 'generic') =>
    p === 'generic' ? t('error.generic') : t(`backup.problem.${p}`);

  return (
    <div className="card" data-testid="backup">
      <h2 className="card-title">{t('backup.title')}</h2>
      <p className="hint">{t('backup.hint')}</p>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setSaved(null);
          const invalid = checkNewPassphrase(passphrase, repeated, understood);
          setProblem(invalid);
          if (invalid) return;
          setBusy(true);
          createBackup(
            deps,
            active,
            passphrase,
            { randomBytes, pbkdf2: webPbkdf2, cipher: webCipher },
            { includePhotos },
          )
            .then((file) => {
              download(file.fileName, file.parts as BlobPart[]);
              setSaved(file.fileName);
              setPassphrase('');
              setRepeated('');
              setUnderstood(false);
            })
            .catch((error: unknown) => setProblem(problemOf(error)))
            .finally(() => setBusy(false));
        }}
      >
        <div className="field">
          <label className="label" htmlFor="backup-passphrase">
            {t('backup.passphrase')}
          </label>
          <input
            id="backup-passphrase"
            className="input"
            type="password"
            autoComplete="new-password"
            value={passphrase}
            aria-describedby="backup-passphrase-hint"
            aria-invalid={problem === 'passphraseTooShort'}
            onChange={(e) => setPassphrase(e.target.value)}
          />
          <p className="hint" id="backup-passphrase-hint">
            {t('backup.passphrase.hint')}
          </p>
        </div>
        <div className="field">
          <label className="label" htmlFor="backup-repeat">
            {t('backup.repeat')}
          </label>
          <input
            id="backup-repeat"
            className="input"
            type="password"
            autoComplete="new-password"
            value={repeated}
            aria-invalid={problem === 'passphrasesDiffer'}
            onChange={(e) => setRepeated(e.target.value)}
          />
        </div>
        <label className="check">
          <input
            type="checkbox"
            data-testid="backup-understand"
            checked={understood}
            onChange={(e) => setUnderstood(e.target.checked)}
          />
          <span>{t('backup.understand')}</span>
        </label>
        {photos && photos.count > 0 && (
          <div className="field" data-testid="backup-photos">
            <label className="check">
              <input
                type="checkbox"
                data-testid="backup-include-photos"
                checked={includePhotos}
                aria-describedby="backup-photos-size"
                onChange={(e) => setIncludePhotos(e.target.checked)}
              />
              <span>{t('photo.backup.include')}</span>
            </label>
            <p className="hint" id="backup-photos-size">
              {t('photo.backup.size', {
                count: String(photos.count),
                size: t('unit.megabytes', { n: photoMegabytes(photos.bytes, true) }),
              })}
            </p>
          </div>
        )}
        {problem && (
          <p className="field-error" role="alert">
            {message(problem)}
          </p>
        )}
        {busy && <p role="status">{t('backup.working')}</p>}
        {saved && (
          <p role="status" data-testid="backup-done">
            {t('backup.done', { file: saved })}
          </p>
        )}
        <div className="actions">
          <Button kind="primary" type="submit" busy={busy}>
            {t('backup.create')}
          </Button>
        </div>
      </form>
    </div>
  );
}

/**
 * Restore (EP-028, D6): open the file with its passphrase, then restore. When the device holds
 * data (S16) the replacement needs a checkbox and a separate Restore, like Reset data.
 */
export function RestoreForm({ replacing, onDone }: { replacing: boolean; onDone?: () => void }) {
  const { restoreApp } = useApp();
  const { t, language } = useLanguage();
  const [text, setText] = useState<Blob | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [opened, setOpened] = useState<OpenedBackup | null>(null);
  const [understood, setUnderstood] = useState(false);
  const [problem, setProblem] = useState<BackupProblem | 'generic' | null>(null);
  const [busy, setBusy] = useState(false);
  const fail = (error: unknown) => {
    setProblem(problemOf(error));
    setBusy(false);
  };

  return (
    <div data-testid="restore">
      <p className="hint">{t('restore.hint')}</p>
      <div className="field">
        <label className="label" htmlFor="restore-file">
          {t('restore.file')}
        </label>
        <input
          id="restore-file"
          className="input"
          type="file"
          accept=".epbackup,application/octet-stream,application/json"
          onChange={(event) => {
            const file = event.target.files?.[0];
            setOpened(null);
            setProblem(null);
            if (!file) return;
            setText(file);
          }}
        />
      </div>
      <div className="field">
        <label className="label" htmlFor="restore-passphrase">
          {t('backup.passphrase')}
        </label>
        <input
          id="restore-passphrase"
          className="input"
          type="password"
          autoComplete="current-password"
          value={passphrase}
          onChange={(e) => {
            setPassphrase(e.target.value);
            setOpened(null);
          }}
        />
      </div>
      {problem && (
        <p className="field-error" role="alert">
          {problem === 'generic' ? t('error.generic') : t(`backup.problem.${problem}`)}
        </p>
      )}
      {busy && <p role="status">{t('backup.working')}</p>}
      {!opened ? (
        <div className="actions">
          <Button
            kind="primary"
            busy={busy}
            disabled={text === null || passphrase === ''}
            onClick={() => {
              if (text === null) return;
              setBusy(true);
              setProblem(null);
              openBackup(fileSource(text), passphrase, webPbkdf2, webCipher).then((backup) => {
                setOpened(backup);
                setBusy(false);
              }, fail);
            }}
          >
            {t('restore.open')}
          </Button>
        </div>
      ) : (
        <div role="group" aria-labelledby="restore-summary" className="danger-zone">
          <p id="restore-summary" data-testid="restore-summary">
            {t('restore.summary', {
              date: new Date(opened.createdAt).toLocaleString(language),
              wallets: String(opened.wallets),
              entries: String(opened.ledgerEntries),
            })}
          </p>
          {opened.photos > 0 && (
            <p data-testid="restore-photos">
              {t('photo.backup.restoreCount', { count: String(opened.photos) })}
            </p>
          )}
          {replacing && (
            <>
              <p>{t('restore.replaceWarning')}</p>
              <label className="check">
                <input
                  type="checkbox"
                  data-testid="restore-understand"
                  checked={understood}
                  onChange={(e) => setUnderstood(e.target.checked)}
                />
                <span>{t('restore.understand')}</span>
              </label>
            </>
          )}
          <div className="actions">
            <Button onClick={() => setOpened(null)}>{t('common.cancel')}</Button>
            <Button
              kind="primary"
              busy={busy}
              disabled={replacing && !understood}
              onClick={() => {
                setBusy(true);
                setProblem(null);
                restoreApp(opened).then(() => onDone?.(), fail);
              }}
            >
              {t('restore.confirm')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** S16 restore card. */
export function RestoreCard() {
  const { t } = useLanguage();
  return (
    <div className="card" data-testid="restore-card">
      <h2 className="card-title">{t('restore.title')}</h2>
      <RestoreForm replacing />
    </div>
  );
}
