'use client';
// D1: configuration, the minimum data format only (ADR-018). A change asks for confirmation and
// is audited with its old and new values on the server.
import { useCallback, useEffect, useState } from 'react';
import { getConfig, setMinDataFormat } from '../api.ts';
import { useLanguage } from '../language.tsx';
import { CallFailed, NotAllowed } from '../Shell.tsx';

type Load =
  | { kind: 'loading' }
  | { kind: 'ready'; value: number }
  | { kind: 'forbidden' }
  | { kind: 'failed' };

export function Config() {
  const { t } = useLanguage();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [draft, setDraft] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<'saved' | 'invalid' | 'failed' | 'forbidden' | null>(null);

  const read = useCallback(() => {
    setLoad({ kind: 'loading' });
    void getConfig().then((answer) =>
      setLoad(
        answer.ok
          ? { kind: 'ready', value: answer.value.minDataFormat }
          : { kind: answer.error === 'FORBIDDEN' ? 'forbidden' : 'failed' },
      ),
    );
  }, []);
  useEffect(read, [read]);

  const value = /^\d+$/.test(draft.trim()) ? Number(draft.trim()) : NaN;
  const valid = Number.isSafeInteger(value) && value >= 1;

  const save = async () => {
    if (!valid || busy) return;
    setBusy(true);
    const answer = await setMinDataFormat(value);
    setBusy(false);
    setConfirming(false);
    if (!answer.ok)
      return setNote(
        answer.error === 'FORBIDDEN'
          ? 'forbidden'
          : answer.error === 'INVALID_VALUE'
            ? 'invalid'
            : 'failed',
      );
    setNote('saved');
    setDraft('');
    setLoad({ kind: 'ready', value: answer.value.minDataFormat });
  };

  return (
    <section aria-labelledby="config-title">
      <h1 id="config-title">{t('admin.config.title')}</h1>
      {load.kind === 'loading' ? (
        <p role="status">{t('common.loading')}</p>
      ) : load.kind === 'forbidden' ? (
        <NotAllowed />
      ) : load.kind === 'failed' ? (
        <CallFailed onRetry={read} />
      ) : (
        <div className="card">
          <dl className="facts">
            <div>
              <dt>{t('admin.config.minDataFormat')}</dt>
              <dd data-testid="config-current">{load.value}</dd>
            </div>
          </dl>
          <p className="muted">{t('admin.config.hint')}</p>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              setNote(valid ? null : 'invalid');
              setConfirming(valid);
            }}
          >
            <label htmlFor="config-value">{t('admin.config.newValue')}</label>
            <input
              id="config-value"
              inputMode="numeric"
              dir="ltr"
              value={draft}
              aria-invalid={note === 'invalid' ? true : undefined}
              aria-describedby={note === 'invalid' ? 'config-note' : undefined}
              onChange={(e) => {
                setDraft(e.target.value);
                setConfirming(false);
              }}
            />
            <button type="submit" className="button primary">
              {t('admin.config.save')}
            </button>
          </form>
          {confirming && (
            <div className="confirm" role="group" aria-labelledby="config-confirm">
              <p id="config-confirm">{t('admin.config.confirm', { value: String(value) })}</p>
              <button type="button" className="button" onClick={() => setConfirming(false)}>
                {t('admin.cancel')}
              </button>
              <button
                type="button"
                className="button danger"
                disabled={busy}
                onClick={() => void save()}
                data-testid="config-confirm-button"
              >
                {t('admin.accounts.confirm')}
              </button>
            </div>
          )}
          {note && (
            <p
              id="config-note"
              role={note === 'saved' ? 'status' : 'alert'}
              data-testid="config-note"
            >
              {t(
                note === 'saved'
                  ? 'admin.config.saved'
                  : note === 'invalid'
                    ? 'admin.config.invalid'
                    : note === 'forbidden'
                      ? 'admin.notAllowed'
                      : 'admin.error',
              )}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
