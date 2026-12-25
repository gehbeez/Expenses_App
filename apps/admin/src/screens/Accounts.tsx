'use client';
// D5 and D6: find one account by exact email or id (each lookup is audited), then suspend or
// restore it with a reason from the fixed list. Shows no record counts or financial data.
import { ADMIN_REASONS, type AdminAccount, type AdminReason } from '@expense-planner/contracts';
import type { MessageKey } from '@expense-planner/ui';
import { useState } from 'react';
import { lookupAccount, setAccountStatus } from '../api.ts';
import { useLanguage } from '../language.tsx';
import { CallFailed, NotAllowed } from '../Shell.tsx';

type Lookup =
  | { kind: 'idle' }
  | { kind: 'found'; account: AdminAccount }
  | { kind: 'notFound' }
  | { kind: 'forbidden' }
  | { kind: 'failed' };

export function Accounts() {
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const [lookup, setLookup] = useState<Lookup>({ kind: 'idle' });
  const [busy, setBusy] = useState(false);

  const find = async (q: string) => {
    setBusy(true);
    const answer = await lookupAccount(q.trim());
    setBusy(false);
    if (!answer.ok) setLookup({ kind: answer.error === 'FORBIDDEN' ? 'forbidden' : 'failed' });
    else if (answer.value.account) setLookup({ kind: 'found', account: answer.value.account });
    else setLookup({ kind: 'notFound' });
  };

  return (
    <section aria-labelledby="accounts-title">
      <h1 id="accounts-title">{t('admin.accounts.title')}</h1>
      <p className="muted">{t('admin.accounts.hint')}</p>
      <form
        className="card row"
        onSubmit={(e) => {
          e.preventDefault();
          void find(query);
        }}
      >
        <label htmlFor="account-query">{t('admin.accounts.query')}</label>
        <input
          id="account-query"
          dir="ltr"
          required
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="submit" className="button primary" disabled={busy}>
          {t('admin.accounts.find')}
        </button>
      </form>
      {lookup.kind === 'forbidden' && <NotAllowed />}
      {lookup.kind === 'failed' && <CallFailed onRetry={() => void find(query)} />}
      {lookup.kind === 'notFound' && (
        <p role="status" className="card" data-testid="account-not-found">
          {t('admin.accounts.notFound')}
        </p>
      )}
      {lookup.kind === 'found' && (
        <AccountCard
          key={lookup.account.id}
          account={lookup.account}
          onChanged={() => void find(lookup.account.id)}
        />
      )}
    </section>
  );
}

function AccountCard({ account, onChanged }: { account: AdminAccount; onChanged: () => void }) {
  const { t, when } = useLanguage();
  const yesNo = (v: boolean) => (v ? t('admin.yes') : t('admin.no'));
  const rows: [MessageKey, string, boolean?][] = [
    ['admin.accounts.id', account.id, true],
    ['admin.accounts.email', account.email ?? '', true],
    ['admin.accounts.status', t(`admin.accounts.status.${account.status}`)],
    ['admin.accounts.statusChanged', when(account.statusChangedAt)],
    ['admin.accounts.created', when(account.createdAt)],
    ['admin.accounts.lastSignIn', when(account.lastSignInAt)],
    ['admin.accounts.profile', yesNo(account.profileLinked)],
    ['admin.accounts.admin', yesNo(account.isAdmin)],
    ['admin.accounts.lastPush', when(account.lastPushAt)],
    ['admin.accounts.lastPull', when(account.lastPullAt)],
    [
      'admin.accounts.lastError',
      account.lastErrorCode
        ? `${account.lastErrorCode} · ${when(account.lastErrorAt)}`
        : t('admin.never'),
    ],
  ];
  return (
    <div className="card" data-testid="account-card">
      <dl className="facts">
        {rows.map(([label, value, ltr]) => (
          <div key={label}>
            <dt>{t(label)}</dt>
            <dd dir={ltr ? 'ltr' : undefined} data-testid={label}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <StatusAction account={account} onChanged={onChanged} />
    </div>
  );
}

type Outcome = 'done' | 'unchanged' | 'banPending' | 'self' | 'forbidden' | 'failed';

function StatusAction({ account, onChanged }: { account: AdminAccount; onChanged: () => void }) {
  const { t } = useLanguage();
  const action = account.status === 'active' ? 'suspend' : 'restore';
  const [reason, setReason] = useState<AdminReason | ''>('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ kind: Outcome; action: typeof action } | null>(null);

  const run = async () => {
    if (reason === '' || busy) return;
    setBusy(true);
    const answer = await setAccountStatus(action, account.id, reason);
    setBusy(false);
    setConfirming(false);
    if (!answer.ok) {
      const kind =
        answer.error === 'FORBIDDEN' ? 'forbidden' : answer.error === 'SELF' ? 'self' : 'failed';
      setOutcome({ kind, action });
      return;
    }
    const kind = !answer.value.banApplied
      ? 'banPending'
      : answer.value.changed
        ? 'done'
        : 'unchanged';
    setOutcome({ kind, action });
    onChanged();
  };

  const message: Record<Outcome, string> = {
    // The action that ran: after it the card shows the opposite one.
    done: t(outcome?.action === 'suspend' ? 'admin.accounts.suspended' : 'admin.accounts.restored'),
    unchanged: t('admin.accounts.unchanged'),
    banPending: t('admin.accounts.banPending'),
    self: t('admin.accounts.self'),
    forbidden: t('admin.notAllowed'),
    failed: t('admin.error'),
  };
  const email = account.email ?? account.id;

  return (
    <div className="action">
      <label htmlFor="status-reason">{t('admin.accounts.reason')}</label>
      <select
        id="status-reason"
        value={reason}
        required
        onChange={(e) => {
          setReason(e.target.value as AdminReason | '');
          setConfirming(false);
        }}
      >
        <option value="" />
        {ADMIN_REASONS.map((r) => (
          <option key={r} value={r}>
            {t(`admin.reason.${r}`)}
          </option>
        ))}
      </select>
      {!confirming ? (
        <button
          type="button"
          className={`button ${action === 'suspend' ? 'danger' : 'primary'}`}
          disabled={reason === ''}
          onClick={() => {
            setOutcome(null);
            setConfirming(true);
          }}
        >
          {t(action === 'suspend' ? 'admin.accounts.suspend' : 'admin.accounts.restore')}
        </button>
      ) : (
        <div className="confirm" role="group" aria-labelledby="status-confirm">
          <p id="status-confirm">
            {t(
              action === 'suspend'
                ? 'admin.accounts.confirmSuspend'
                : 'admin.accounts.confirmRestore',
              {
                email,
              },
            )}
          </p>
          <button type="button" className="button" onClick={() => setConfirming(false)}>
            {t('admin.cancel')}
          </button>
          <button
            type="button"
            className={`button ${action === 'suspend' ? 'danger' : 'primary'}`}
            disabled={busy}
            onClick={() => void run()}
            data-testid="status-confirm"
          >
            {t('admin.accounts.confirm')}
          </button>
        </div>
      )}
      {outcome && (
        <p
          role={outcome.kind === 'done' || outcome.kind === 'unchanged' ? 'status' : 'alert'}
          data-testid="status-outcome"
        >
          {message[outcome.kind]}
        </p>
      )}
    </div>
  );
}
