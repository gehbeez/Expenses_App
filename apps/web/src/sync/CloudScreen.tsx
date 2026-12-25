'use client';

import {
  AccountError,
  adoptAccountProfile,
  cloudConfigured,
  cloudStatus,
  bytesSource,
  createBackup,
  decideLink,
  deleteCloudData,
  linkThisDevice,
  openCloudAccount,
  requestSignInCode,
  signOutOfCloud,
  verifyBackupForReplace,
  verifySignInCode,
  type AccountProblem,
  type AppDeps,
  type CloudAccountPort,
  type CloudSessionStorage,
  type CloudUser,
  type LinkDecision,
  type OpenProfile,
  type ReplaceProof,
} from '@expense-planner/application';
import { formatDateTime, type IconName } from '@expense-planner/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp, useServices } from '../app-state/AppProvider.tsx';
import { Button } from '../components/Button.tsx';
import { CategoryIcon, EmptyState } from '../components/premium.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { webCipher, webPbkdf2 } from '../services/pbkdf2.ts';
import { download, randomBytes } from '../settings/BackupCard.tsx';
import { REVIEW_PATH } from './ConflictReview.tsx';
import { useSyncController, useSyncView } from './SyncProvider.tsx';

const problemOf = (error: unknown): AccountProblem =>
  error instanceof AccountError ? error.problem : 'unknown';

export interface SignedIn {
  account: CloudAccountPort;
  storage: CloudSessionStorage;
  user: CloudUser;
}

function Problem({ problem }: { problem: AccountProblem | null }) {
  const { t } = useLanguage();
  if (problem === null) return null;
  return (
    <p className="field-error" role="alert" data-testid="cloud-problem">
      {t(`cloud.problem.${problem}`)}
    </p>
  );
}

/**
 * Email, then the 6-digit code (E1). The cloud adapter is created on "Send code", the first
 * moment the app may reach the network (E6). Used by S17 and by S01.
 */
export function SignInForm({
  deps,
  active,
  onSignedIn,
}: {
  deps: AppDeps;
  active: OpenProfile | null;
  onSignedIn: (signedIn: SignedIn) => void;
}) {
  const { t } = useLanguage();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [problem, setProblem] = useState<AccountProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const opened = useRef<{ account: CloudAccountPort; storage: CloudSessionStorage } | null>(null);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  };
  const send = () =>
    run(async () => {
      opened.current ??= await openCloudAccount(deps, active);
      setSentTo(await requestSignInCode(opened.current.account, email));
      setCode('');
    });

  if (sentTo === null) {
    return (
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <div className="field">
          <label className="label" htmlFor="cloud-email">
            {t('cloud.email')}
          </label>
          <input
            id="cloud-email"
            className="input"
            type="email"
            dir="ltr"
            autoComplete="email"
            inputMode="email"
            value={email}
            aria-invalid={problem === 'email'}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <Problem problem={problem} />
        <div className="actions">
          <Button kind="primary" type="submit" busy={busy}>
            {t('cloud.sendCode')}
          </Button>
        </div>
      </form>
    );
  }
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          const { account, storage } = opened.current!;
          const user = await verifySignInCode(account, sentTo, code);
          onSignedIn({ account, storage, user });
        });
      }}
    >
      <p role="status">{t('cloud.codeSent', { email: sentTo })}</p>
      <div className="field">
        <label className="label" htmlFor="cloud-code">
          {t('cloud.code')}
        </label>
        <input
          id="cloud-code"
          className="input"
          dir="ltr"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          aria-invalid={problem === 'code'}
          onChange={(e) => setCode(e.target.value)}
        />
      </div>
      <Problem problem={problem} />
      <div className="actions">
        <Button kind="primary" type="submit" busy={busy}>
          {t('cloud.verify')}
        </Button>
        <Button disabled={busy} onClick={() => void send()}>
          {t('cloud.resend')}
        </Button>
        <Button
          disabled={busy}
          onClick={() => {
            setSentTo(null);
            setProblem(null);
          }}
        >
          {t('cloud.changeEmail')}
        </Button>
      </div>
    </form>
  );
}

/** S17 Cloud and sync (EP-020): sign in, link, sign out, delete cloud data. No sync yet. */
export function CloudScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const sync = useSyncController();
  const [signedIn, setSignedInState] = useState<SignedIn | null>(null);
  // Sync uses the screen's signed-in client, so the profile has one auth client.
  const setSignedIn = useCallback(
    (value: SignedIn) => {
      sync.useAccount(value);
      setSignedInState(value);
    },
    [sync],
  );
  // Local only: the link and whether a session is stored; no request (E6).
  const status = useQuery({ queryKey: ['cloud', 'status'], queryFn: () => cloudStatus(active) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['cloud'] });

  return (
    <section className="screen" data-screen-id="S17" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t('screen.S17')}
      </h1>
      {!cloudConfigured(deps) ? (
        <div className="card">
          <EmptyState icon="sync" title={t('screen.S17')}>
            <span data-testid="cloud-not-configured">{t('cloud.notConfigured')}</span>
          </EmptyState>
        </div>
      ) : status.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : status.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void status.refetch()} />
      ) : signedIn ? (
        <SignedInPanel
          signedIn={signedIn}
          onSignedOut={() => {
            sync.forgetAccount();
            // The resume result names the session just ended; a later visit must not reuse it.
            queryClient.removeQueries({ queryKey: ['cloud', 'resume'] });
            setSignedInState(null);
            void refresh();
          }}
          onChanged={() => void refresh()}
        />
      ) : status.data.signedIn ? (
        <ResumeSession onResumed={setSignedIn} onEnded={() => void refresh()} />
      ) : (
        <div className="card">
          <CardHead icon="lock" title={t('cloud.signIn')} />
          <p className="hint">
            {status.data.link
              ? t('cloud.signedOutLinked', { email: status.data.link.email })
              : t('cloud.intro')}
          </p>
          <SignInForm deps={deps} active={active} onSignedIn={setSignedIn} />
        </div>
      )}
    </section>
  );
}

/** A card's title with its icon badge (Batch 2). */
function CardHead({ icon, title }: { icon: IconName; title: string }) {
  return (
    <div className="card-head">
      <CategoryIcon icon={icon} size="md" />
      <h2 className="card-title">{title}</h2>
    </div>
  );
}

/** S17 sync status (EP-021): last sync, waiting and review counts, pauses, Sync now. */
function SyncCard() {
  const { active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const sync = useSyncController();
  const view = useSyncView();
  const status = view.status;
  const notice = view.running
    ? t('sync.running')
    : view.paused
      ? t(`sync.paused.${view.paused}`)
      : view.problem
        ? t(`sync.problem.${view.problem}`)
        : null;
  return (
    <div className="card" data-testid="sync-status">
      <CardHead icon="sync" title={t('sync.title')} />
      {notice && (
        <p role="status" data-testid="sync-notice">
          {notice}
        </p>
      )}
      <p data-testid="sync-last">
        {status?.lastSyncedAt
          ? t('sync.last', {
              date: formatDateTime(status.lastSyncedAt, active.profile.timeZone, language, dates),
            })
          : t('sync.never')}
      </p>
      <p data-testid="sync-waiting">{t('sync.waiting', { count: String(status?.waiting ?? 0) })}</p>
      {(status?.needsReview ?? 0) > 0 && (
        <p className="field-error" data-testid="sync-review">
          {t('sync.review', { count: String(status?.needsReview ?? 0) })}{' '}
          <Link href={REVIEW_PATH} data-testid="sync-review-link">
            {t('sync.review.link')}
          </Link>
        </p>
      )}
      <div className="actions">
        <Button
          kind="primary"
          busy={view.running}
          onClick={() => sync.trigger('now')}
          data-testid="sync-now"
        >
          {t('sync.now')}
        </Button>
      </div>
    </div>
  );
}

/** A session is stored: the adapter is created to read it (the user signed in before). */
function ResumeSession({
  onResumed,
  onEnded,
}: {
  onResumed: (signedIn: SignedIn) => void;
  onEnded: () => void;
}) {
  const { t } = useLanguage();
  const sync = useSyncController();
  const resumed = useQuery({
    queryKey: ['cloud', 'resume'],
    queryFn: async () => {
      // The client sync already uses, if it made one.
      const opened = await sync.signedInAccount();
      if (!opened) return null;
      const { account, storage } = opened;
      const user = await account.currentUser();
      if (user) return { account, storage, user };
      // A stored session that no longer works: clear it, so the screen offers sign-in.
      await account.signOut();
      return null;
    },
    retry: false,
  });
  useEffect(() => {
    if (resumed.data) onResumed(resumed.data);
    else if (resumed.data === null) onEnded();
  }, [resumed.data, onResumed, onEnded]);
  if (resumed.isError) {
    return <Problem problem={problemOf(resumed.error)} />;
  }
  return <p role="status">{t('common.loading')}</p>;
}

function SignedInPanel({
  signedIn,
  onSignedOut,
  onChanged,
}: {
  signedIn: SignedIn;
  onSignedOut: () => void;
  onChanged: () => void;
}) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const sync = useSyncController();
  const decision = useQuery({
    queryKey: ['cloud', 'decision', signedIn.user.id],
    queryFn: () => decideLink(signedIn.account, active, signedIn.user),
    retry: false,
  });
  const signOut = () => signOutOfCloud(deps, signedIn.account).then(onSignedOut);

  return (
    <>
      <div className="card card-head" data-testid="cloud-account">
        <CategoryIcon icon="people" size="md" />
        <p>{t('cloud.signedInAs', { email: signedIn.user.email })}</p>
      </div>
      {decision.isPending && <p role="status">{t('common.loading')}</p>}
      {decision.isError && (
        <div className="card">
          <Problem problem={problemOf(decision.error)} />
          <div className="actions">
            <Button onClick={() => void decision.refetch()}>{t('common.retry')}</Button>
            <Button onClick={() => void signOut()}>{t('cloud.signOut')}</Button>
          </div>
        </div>
      )}
      {decision.data && (
        <Decision
          decision={decision.data}
          signedIn={signedIn}
          onLinked={() => {
            onChanged();
            void decision.refetch();
            sync.trigger('now');
          }}
          onDecideAgain={() => void decision.refetch()}
          onSignOut={() => void signOut()}
        />
      )}
      {decision.data?.kind === 'linked' && (
        <>
          <SyncCard />
          <div className="card">
            <p className="hint">{t('cloud.signOut.body')}</p>
            <div className="actions">
              <Button onClick={() => void signOut()} data-testid="cloud-sign-out">
                {t('cloud.signOut')}
              </Button>
            </div>
          </div>
          <DeleteCard signedIn={signedIn} onDeleted={onSignedOut} />
        </>
      )}
    </>
  );
}

function Decision({
  decision,
  signedIn,
  onLinked,
  onDecideAgain,
  onSignOut,
}: {
  decision: LinkDecision;
  signedIn: SignedIn;
  onLinked: () => void;
  onDecideAgain: () => void;
  onSignOut: () => void;
}) {
  const { deps, active } = useServices();
  const { adoptedApp } = useApp();
  const { t, language } = useLanguage();
  const dates = useDates();
  const [problem, setProblem] = useState<AccountProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const run = (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    work()
      .catch((error: unknown) => {
        const p = problemOf(error);
        setProblem(p);
        if (p === 'accountChanged') onDecideAgain();
      })
      .finally(() => setBusy(false));
  };
  const link = () =>
    run(async () => {
      await linkThisDevice(deps, signedIn.account, active, signedIn.user);
      onLinked();
    });
  const adopt = (proof: ReplaceProof | null, profile: Parameters<typeof adoptAccountProfile>[3]) =>
    run(async () => {
      const adopted = await adoptAccountProfile(
        deps,
        active,
        signedIn.user,
        profile,
        signedIn.storage,
        { proof },
      );
      await adoptedApp(adopted);
    });

  switch (decision.kind) {
    case 'linked':
      return (
        <div className="card" data-testid="cloud-linked">
          <p>{t('cloud.linkedAs', { email: decision.link.email })}</p>
          <p className="hint">
            {t('cloud.linkedAt', {
              date: formatDateTime(
                decision.link.linkedAt,
                active.profile.timeZone,
                language,
                dates,
              ),
            })}
          </p>
        </div>
      );
    case 'otherAccount':
      return (
        <div className="card">
          <Problem problem="otherAccount" />
          <div className="actions">
            <Button onClick={onSignOut}>{t('cloud.signOut')}</Button>
          </div>
        </div>
      );
    case 'newCloud':
    case 'sameProfile':
      return (
        <div className="card" data-testid={`cloud-${decision.kind}`}>
          <h2 className="card-title">{t('cloud.newCloud.title')}</h2>
          <p>
            {decision.kind === 'newCloud' ? t('cloud.newCloud.body') : t('cloud.sameProfile.body')}
          </p>
          <Problem problem={problem} />
          <div className="actions">
            <Button kind="primary" busy={busy} onClick={link}>
              {decision.kind === 'newCloud'
                ? t('cloud.newCloud.action')
                : t('cloud.sameProfile.action')}
            </Button>
            <Button disabled={busy} onClick={onSignOut}>
              {t('cloud.cancel')}
            </Button>
          </div>
        </div>
      );
    case 'adopt':
      return (
        <div className="card" data-testid="cloud-adopt">
          <h2 className="card-title">{t('cloud.adopt.title')}</h2>
          <p>{t('cloud.adopt.body')}</p>
          <Problem problem={problem} />
          <div className="actions">
            <Button kind="primary" busy={busy} onClick={() => adopt(null, decision.profile)}>
              {t('cloud.adopt.action')}
            </Button>
            <Button disabled={busy} onClick={onSignOut}>
              {t('cloud.cancel')}
            </Button>
          </div>
        </div>
      );
    case 'conflict':
      return (
        <ReplacePanel
          busy={busy}
          problem={problem}
          onKeepLocal={onSignOut}
          onReplace={(proof) => adopt(proof, decision.profile)}
        />
      );
    case 'noLocalProfile':
      return null;
  }
}

/**
 * Case D: "Keep this device local" signs out. "Replace this device's data" needs a backup that
 * is made, downloaded, reopened and matched against the data now (owner, 2026-11-12), then a
 * checkbox and a separate Replace.
 */
function ReplacePanel({
  busy,
  problem,
  onKeepLocal,
  onReplace,
}: {
  busy: boolean;
  problem: AccountProblem | null;
  onKeepLocal: () => void;
  onReplace: (proof: ReplaceProof) => void;
}) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const [replacing, setReplacing] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [proof, setProof] = useState<ReplaceProof | null>(null);
  const [understood, setUnderstood] = useState(false);
  const [backupProblem, setBackupProblem] = useState<AccountProblem | 'passphrase' | null>(null);
  const [making, setMaking] = useState(false);

  return (
    <div className="card" data-testid="cloud-conflict">
      <h2 className="card-title">{t('cloud.conflict.title')}</h2>
      <p>{t('cloud.conflict.body')}</p>
      {!replacing ? (
        <div className="actions">
          <Button kind="primary" onClick={onKeepLocal}>
            {t('cloud.conflict.keep')}
          </Button>
          <Button onClick={() => setReplacing(true)}>{t('cloud.conflict.replace')}</Button>
        </div>
      ) : (
        <div role="group" aria-labelledby="replace-title" className="danger-zone">
          <p id="replace-title" className="card-title">
            {t('cloud.conflict.replace')}
          </p>
          <p>{t('cloud.replace.backupFirst')}</p>
          {proof === null ? (
            <form
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                setMaking(true);
                setBackupProblem(null);
                createBackup(deps, active, passphrase, {
                  randomBytes,
                  pbkdf2: webPbkdf2,
                  cipher: webCipher,
                })
                  .then(async (file) => {
                    download(file.fileName, file.parts as BlobPart[]);
                    setProof(
                      await verifyBackupForReplace(
                        active,
                        bytesSource(file.parts),
                        passphrase,
                        webPbkdf2,
                        webCipher,
                      ),
                    );
                  })
                  .catch((error: unknown) =>
                    setBackupProblem(error instanceof AccountError ? error.problem : 'passphrase'),
                  )
                  .finally(() => setMaking(false));
              }}
            >
              <div className="field">
                <label className="label" htmlFor="replace-passphrase">
                  {t('cloud.replace.passphrase')}
                </label>
                <input
                  id="replace-passphrase"
                  className="input"
                  type="password"
                  autoComplete="new-password"
                  value={passphrase}
                  aria-describedby="replace-passphrase-hint"
                  aria-invalid={backupProblem === 'passphrase'}
                  onChange={(e) => setPassphrase(e.target.value)}
                />
                <p className="hint" id="replace-passphrase-hint">
                  {t('backup.passphrase.hint')}
                </p>
              </div>
              {backupProblem === 'passphrase' ? (
                <p className="field-error" role="alert">
                  {t('backup.problem.passphraseTooShort')}
                </p>
              ) : (
                <Problem problem={backupProblem} />
              )}
              <div className="actions">
                <Button kind="primary" type="submit" busy={making}>
                  {t('cloud.replace.makeBackup')}
                </Button>
              </div>
            </form>
          ) : (
            <>
              <p role="status" data-testid="replace-verified">
                {t('cloud.replace.verified', {
                  date: formatDateTime(
                    proof.backupCreatedAt,
                    active.profile.timeZone,
                    language,
                    dates,
                  ),
                })}
              </p>
              <label className="check">
                <input
                  type="checkbox"
                  checked={understood}
                  onChange={(e) => setUnderstood(e.target.checked)}
                />
                <span>{t('cloud.replace.understand')}</span>
              </label>
              <Problem problem={problem} />
              <div className="actions">
                <Button
                  kind="primary"
                  busy={busy}
                  disabled={!understood}
                  onClick={() => onReplace(proof)}
                >
                  {t('cloud.replace.confirm')}
                </Button>
              </div>
            </>
          )}
          <div className="actions">
            <Button
              disabled={busy || making}
              onClick={() => {
                setReplacing(false);
                setProof(null);
                setUnderstood(false);
              }}
            >
              {t('cloud.cancel')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Delete cloud data (E4): a checkbox and a separate Delete; local data stays. */
function DeleteCard({ signedIn, onDeleted }: { signedIn: SignedIn; onDeleted: () => void }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const [confirming, setConfirming] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<AccountProblem | null>(null);
  return (
    <div className="card" data-testid="cloud-delete">
      <CardHead icon="trash" title={t('cloud.delete')} />
      <p className="hint">{t('cloud.delete.body')}</p>
      {!confirming ? (
        <Button onClick={() => setConfirming(true)}>{t('cloud.delete')}</Button>
      ) : (
        <div role="group" aria-label={t('cloud.delete')} className="danger-zone">
          <label className="check">
            <input
              type="checkbox"
              checked={understood}
              onChange={(e) => setUnderstood(e.target.checked)}
            />
            <span>{t('cloud.delete.understand')}</span>
          </label>
          <Problem problem={problem} />
          <div className="actions">
            <Button
              disabled={busy}
              onClick={() => {
                setConfirming(false);
                setUnderstood(false);
              }}
            >
              {t('cloud.cancel')}
            </Button>
            <Button
              kind="primary"
              busy={busy}
              disabled={!understood}
              onClick={() => {
                setBusy(true);
                setProblem(null);
                deleteCloudData(deps, signedIn.account, active)
                  .then(onDeleted)
                  .catch((error: unknown) => setProblem(problemOf(error)))
                  .finally(() => setBusy(false));
              }}
            >
              {t('cloud.delete.confirm')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * S01 "Sign in" (EP-020): an account with a profile is adopted on this new device (case C);
 * an empty account signs out again and says to set up the device first, then link it in
 * S17 (owner, 2026-11-12). Nothing on this device is uploaded from here.
 */
export function OnboardingSignIn({ onDone }: { onDone: () => void }) {
  const { deps, adoptedApp } = useApp();
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<AccountProblem | null>(null);
  const [empty, setEmpty] = useState(false);
  // A new form after a sign-out, so it starts again at the email step.
  const [attempt, setAttempt] = useState(0);
  if (!cloudConfigured(deps)) return null;
  if (!open) {
    return (
      <div className="actions">
        <Button data-testid="s01-sign-in" onClick={() => setOpen(true)}>
          {t('cloud.signIn')}
        </Button>
      </div>
    );
  }
  return (
    <section aria-labelledby="s01-sign-in-title" className="card">
      <h2 id="s01-sign-in-title" className="card-title">
        {t('cloud.signIn')}
      </h2>
      {empty && (
        <p role="status" data-testid="s01-empty-account">
          {t('cloud.s01.emptyAccount')}
        </p>
      )}
      <Problem problem={problem} />
      <SignInForm
        key={attempt}
        deps={deps}
        active={null}
        onSignedIn={({ account, storage, user }) => {
          setProblem(null);
          setEmpty(false);
          void (async () => {
            try {
              const decision = await decideLink(account, null, user);
              if (decision.kind !== 'adopt') {
                await signOutOfCloud(deps, account);
                setEmpty(true);
                setAttempt((n) => n + 1);
                return;
              }
              const adopted = await adoptAccountProfile(
                deps,
                null,
                user,
                decision.profile,
                storage,
                { proof: null },
              );
              await adoptedApp(adopted);
              onDone();
            } catch (error) {
              await signOutOfCloud(deps, account).catch(() => undefined);
              setProblem(problemOf(error));
              setAttempt((n) => n + 1);
            }
          })();
        }}
      />
    </section>
  );
}

/**
 * Shown while an adopted profile waits for the account's data (EP-021): categories arrive
 * with it, so screens that need them say why they are empty. Local only, no request.
 */
export function AwaitingDataNotice() {
  const { active } = useServices();
  const { t } = useLanguage();
  const status = useQuery({ queryKey: ['cloud', 'status'], queryFn: () => cloudStatus(active) });
  if (status.data?.link?.awaitingData !== true) return null;
  return (
    <p className="card notice" role="status" data-testid="cloud-awaiting-data">
      {t('cloud.awaitingData')}
    </p>
  );
}
