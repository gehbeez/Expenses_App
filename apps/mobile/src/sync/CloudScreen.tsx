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
import type { Profile } from '@expense-planner/contracts';
import { SPACE, TYPE, formatDateTime } from '@expense-planner/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getRandomBytes } from 'expo-crypto';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useApp, useServices } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { CheckList } from '../components/CheckList.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { saveAndSharePieces } from '../services/files.ts';
import { nativeCipher, nativePbkdf2 } from '../services/pbkdf2.ts';
import { useTheme } from '../theme/useTheme.ts';
import { REVIEW_ROUTE } from './ConflictReview.tsx';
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
  const colors = useTheme();
  if (problem === null) return null;
  return (
    <AlertText style={{ color: colors.expense }} testID="cloud-problem">
      {t(`cloud.problem.${problem}`)}
    </AlertText>
  );
}

function Body({ children, muted = false }: { children: string; muted?: boolean }) {
  const colors = useTheme();
  return (
    <Text
      style={[
        muted ? styles.caption : styles.body,
        { color: muted ? colors.textMuted : colors.text },
      ]}
    >
      {children}
    </Text>
  );
}

/** Email, then the 6-digit code (E1). The adapter is created on "Send code" (E6). */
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

  const run = (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    work()
      .catch((error: unknown) => setProblem(problemOf(error)))
      .finally(() => setBusy(false));
  };
  const send = () =>
    run(async () => {
      opened.current ??= await openCloudAccount(deps, active);
      setSentTo(await requestSignInCode(opened.current.account, email));
      setCode('');
    });

  if (sentTo === null) {
    return (
      <View style={styles.stack}>
        <Field
          label={t('cloud.email')}
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          ltr
          error={problem === 'email' ? t('cloud.problem.email') : null}
          testID="cloud-email"
        />
        {problem !== 'email' && <Problem problem={problem} />}
        <Button
          kind="primary"
          label={t('cloud.sendCode')}
          disabled={busy}
          onPress={send}
          testID="cloud-send-code"
        />
      </View>
    );
  }
  return (
    <View style={styles.stack}>
      <Body>{t('cloud.codeSent', { email: sentTo })}</Body>
      <Field
        label={t('cloud.code')}
        value={code}
        onChangeText={setCode}
        keyboardType="number-pad"
        autoComplete="one-time-code"
        maxLength={6}
        ltr
        error={problem === 'code' ? t('cloud.problem.code') : null}
        testID="cloud-code"
      />
      {problem !== 'code' && <Problem problem={problem} />}
      <Button
        kind="primary"
        label={t('cloud.verify')}
        disabled={busy}
        onPress={() =>
          run(async () => {
            const { account, storage } = opened.current!;
            const user = await verifySignInCode(account, sentTo, code);
            onSignedIn({ account, storage, user });
          })
        }
        testID="cloud-verify"
      />
      <Button label={t('cloud.resend')} disabled={busy} onPress={send} testID="cloud-resend" />
      <Button
        label={t('cloud.changeEmail')}
        disabled={busy}
        onPress={() => {
          setSentTo(null);
          setProblem(null);
        }}
        testID="cloud-change-email"
      />
    </View>
  );
}

/** S17 Cloud and sync (EP-020) on Android: sign in, link, sign out, delete. No sync yet. */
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
  const status = useQuery({ queryKey: ['cloud', 'status'], queryFn: () => cloudStatus(active) });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['cloud'] });

  return (
    <Screen title={t('screen.S17')} testID="screen-S17" avoidKeyboard>
      {!cloudConfigured(deps) ? (
        <Card>
          <Body>{t('cloud.notConfigured')}</Body>
        </Card>
      ) : status.isPending ? (
        <Body muted>{t('common.loading')}</Body>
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
            refresh();
          }}
          onChanged={refresh}
        />
      ) : status.data.signedIn ? (
        <ResumeSession onResumed={setSignedIn} onEnded={refresh} />
      ) : (
        <Card title={t('cloud.signIn')} icon="lock">
          <Body muted>
            {status.data.link
              ? t('cloud.signedOutLinked', { email: status.data.link.email })
              : t('cloud.intro')}
          </Body>
          <SignInForm deps={deps} active={active} onSignedIn={setSignedIn} />
        </Card>
      )}
    </Screen>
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
  const review = status?.needsReview ?? 0;
  return (
    <Card title={t('sync.title')} icon="sync">
      <View testID="sync-status">
        {notice !== null && <Body>{notice}</Body>}
        <Body>
          {status?.lastSyncedAt
            ? t('sync.last', {
                date: formatDateTime(status.lastSyncedAt, active.profile.timeZone, language, dates),
              })
            : t('sync.never')}
        </Body>
        <Body>{t('sync.waiting', { count: String(status?.waiting ?? 0) })}</Body>
        {review > 0 && <AlertText>{t('sync.review', { count: String(review) })}</AlertText>}
      </View>
      {review > 0 && (
        <Button
          kind="secondary"
          label={t('sync.review.link')}
          onPress={() => router.push(REVIEW_ROUTE)}
          testID="sync-review-link"
        />
      )}
      <Button
        kind="primary"
        label={view.running ? t('sync.running') : t('sync.now')}
        disabled={view.running}
        onPress={() => sync.trigger('now')}
        testID="sync-now"
      />
    </Card>
  );
}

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
      await account.signOut();
      return null;
    },
    retry: false,
  });
  useEffect(() => {
    if (resumed.data) onResumed(resumed.data);
    else if (resumed.data === null) onEnded();
  }, [resumed.data, onResumed, onEnded]);
  if (resumed.isError) return <Problem problem={problemOf(resumed.error)} />;
  return <Body muted>{t('common.loading')}</Body>;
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
  const signOut = () => void signOutOfCloud(deps, signedIn.account).then(onSignedOut);

  return (
    <>
      <Card>
        <Body>{t('cloud.signedInAs', { email: signedIn.user.email })}</Body>
      </Card>
      {decision.isPending && <Body muted>{t('common.loading')}</Body>}
      {decision.isError && (
        <Card>
          <Problem problem={problemOf(decision.error)} />
          <Button label={t('common.retry')} onPress={() => void decision.refetch()} />
          <Button label={t('cloud.signOut')} onPress={signOut} />
        </Card>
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
          onSignOut={signOut}
        />
      )}
      {decision.data?.kind === 'linked' && (
        <>
          <SyncCard />
          <Card>
            <Body muted>{t('cloud.signOut.body')}</Body>
            <Button label={t('cloud.signOut')} onPress={signOut} testID="cloud-sign-out" />
          </Card>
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
  const adopt = (proof: ReplaceProof | null, profile: Profile) =>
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
        <Card>
          <View testID="cloud-linked">
            <Body>{t('cloud.linkedAs', { email: decision.link.email })}</Body>
            <Body muted>
              {t('cloud.linkedAt', {
                date: formatDateTime(
                  decision.link.linkedAt,
                  active.profile.timeZone,
                  language,
                  dates,
                ),
              })}
            </Body>
          </View>
        </Card>
      );
    case 'otherAccount':
      return (
        <Card>
          <Problem problem="otherAccount" />
          <Button label={t('cloud.signOut')} onPress={onSignOut} />
        </Card>
      );
    case 'newCloud':
    case 'sameProfile':
      return (
        <Card title={t('cloud.newCloud.title')} icon="sync">
          <Body>
            {decision.kind === 'newCloud' ? t('cloud.newCloud.body') : t('cloud.sameProfile.body')}
          </Body>
          <Problem problem={problem} />
          <Button
            kind="primary"
            label={
              decision.kind === 'newCloud'
                ? t('cloud.newCloud.action')
                : t('cloud.sameProfile.action')
            }
            disabled={busy}
            onPress={link}
            testID="cloud-link"
          />
          <Button label={t('cloud.cancel')} disabled={busy} onPress={onSignOut} />
        </Card>
      );
    case 'adopt':
      return (
        <Card title={t('cloud.adopt.title')} icon="download">
          <Body>{t('cloud.adopt.body')}</Body>
          <Problem problem={problem} />
          <Button
            kind="primary"
            label={t('cloud.adopt.action')}
            disabled={busy}
            onPress={() => adopt(null, decision.profile)}
            testID="cloud-adopt"
          />
          <Button label={t('cloud.cancel')} disabled={busy} onPress={onSignOut} />
        </Card>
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

/** Case D: Replace needs a backup that is made, shared, reopened and matched (2026-11-12). */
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
    <Card title={t('cloud.conflict.title')} icon="alert">
      <Body>{t('cloud.conflict.body')}</Body>
      {!replacing ? (
        <>
          <Button
            kind="primary"
            label={t('cloud.conflict.keep')}
            onPress={onKeepLocal}
            testID="cloud-keep-local"
          />
          <Button
            label={t('cloud.conflict.replace')}
            onPress={() => setReplacing(true)}
            testID="cloud-replace"
          />
        </>
      ) : (
        <View style={styles.stack}>
          <Body>{t('cloud.replace.backupFirst')}</Body>
          {proof === null ? (
            <>
              <Field
                label={t('cloud.replace.passphrase')}
                hint={t('backup.passphrase.hint')}
                value={passphrase}
                onChangeText={setPassphrase}
                secureTextEntry
                error={
                  backupProblem === 'passphrase' ? t('backup.problem.passphraseTooShort') : null
                }
                testID="replace-passphrase"
              />
              {backupProblem !== 'passphrase' && <Problem problem={backupProblem} />}
              <Button
                kind="primary"
                label={t('cloud.replace.makeBackup')}
                disabled={making}
                onPress={() => {
                  setMaking(true);
                  setBackupProblem(null);
                  createBackup(deps, active, passphrase, {
                    randomBytes: getRandomBytes,
                    pbkdf2: nativePbkdf2,
                    cipher: nativeCipher,
                  })
                    .then(async (file) => {
                      await saveAndSharePieces(
                        file.fileName,
                        file.parts,
                        'application/octet-stream',
                      );
                      setProof(
                        await verifyBackupForReplace(
                          active,
                          bytesSource(file.parts),
                          passphrase,
                          nativePbkdf2,
                          nativeCipher,
                        ),
                      );
                    })
                    .catch((error: unknown) =>
                      setBackupProblem(
                        error instanceof AccountError ? error.problem : 'passphrase',
                      ),
                    )
                    .finally(() => setMaking(false));
                }}
                testID="replace-make-backup"
              />
            </>
          ) : (
            <>
              <View testID="replace-verified">
                <Body>
                  {t('cloud.replace.verified', {
                    date: formatDateTime(
                      proof.backupCreatedAt,
                      active.profile.timeZone,
                      language,
                      dates,
                    ),
                  })}
                </Body>
              </View>
              <CheckList
                label={t('cloud.conflict.replace')}
                items={[{ value: 'understood', label: t('cloud.replace.understand') }]}
                selected={understood ? ['understood'] : []}
                onToggle={() => setUnderstood((u) => !u)}
                testID="replace-understand"
              />
              <Problem problem={problem} />
              <Button
                kind="primary"
                label={t('cloud.replace.confirm')}
                disabled={!understood || busy}
                onPress={() => onReplace(proof)}
                testID="replace-confirm"
              />
            </>
          )}
          <Button
            label={t('cloud.cancel')}
            disabled={busy || making}
            onPress={() => {
              setReplacing(false);
              setProof(null);
              setUnderstood(false);
            }}
          />
        </View>
      )}
    </Card>
  );
}

function DeleteCard({ signedIn, onDeleted }: { signedIn: SignedIn; onDeleted: () => void }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const [confirming, setConfirming] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<AccountProblem | null>(null);
  return (
    <Card title={t('cloud.delete')} icon="trash">
      <Body muted>{t('cloud.delete.body')}</Body>
      {!confirming ? (
        <Button
          label={t('cloud.delete')}
          onPress={() => setConfirming(true)}
          testID="cloud-delete"
        />
      ) : (
        <View style={styles.stack}>
          <CheckList
            label={t('cloud.delete')}
            items={[{ value: 'understood', label: t('cloud.delete.understand') }]}
            selected={understood ? ['understood'] : []}
            onToggle={() => setUnderstood((u) => !u)}
            testID="delete-understand"
          />
          <Problem problem={problem} />
          <Button
            label={t('cloud.cancel')}
            disabled={busy}
            onPress={() => {
              setConfirming(false);
              setUnderstood(false);
            }}
          />
          <Button
            kind="primary"
            label={t('cloud.delete.confirm')}
            disabled={!understood || busy}
            onPress={() => {
              setBusy(true);
              setProblem(null);
              deleteCloudData(deps, signedIn.account, active)
                .then(onDeleted)
                .catch((error: unknown) => setProblem(problemOf(error)))
                .finally(() => setBusy(false));
            }}
            testID="delete-confirm"
          />
        </View>
      )}
    </Card>
  );
}

/**
 * S01 "Sign in" (EP-020): an account with a profile is adopted (case C); an empty account
 * signs out again and says to set up the device first (owner, 2026-11-12).
 */
export function OnboardingSignIn() {
  const { deps, adoptedApp } = useApp();
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<AccountProblem | null>(null);
  const [empty, setEmpty] = useState(false);
  const [attempt, setAttempt] = useState(0);
  if (!cloudConfigured(deps)) return null;
  if (!open) {
    return (
      <Button
        kind="secondary"
        label={t('cloud.signIn')}
        testID="s01-sign-in"
        onPress={() => setOpen(true)}
      />
    );
  }
  return (
    <Card title={t('cloud.signIn')} icon="lock">
      {empty && (
        <View testID="s01-empty-account">
          <Body>{t('cloud.s01.emptyAccount')}</Body>
        </View>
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
            } catch (error) {
              await signOutOfCloud(deps, account).catch(() => undefined);
              setProblem(problemOf(error));
              setAttempt((n) => n + 1);
            }
          })();
        }}
      />
    </Card>
  );
}

/** Shown while an adopted profile waits for the account's data (EP-021). No request. */
export function AwaitingDataNotice() {
  const { active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const status = useQuery({ queryKey: ['cloud', 'status'], queryFn: () => cloudStatus(active) });
  if (status.data?.link?.awaitingData !== true) return null;
  return (
    <View
      testID="cloud-awaiting-data"
      accessibilityRole="text"
      style={[styles.notice, { borderColor: colors.border, backgroundColor: colors.surface }]}
    >
      <Text style={[styles.body, { color: colors.text }]}>{t('cloud.awaitingData')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: SPACE.sm, marginTop: SPACE.sm },
  body: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  notice: { borderWidth: 1, borderRadius: 8, padding: SPACE.md, marginBottom: SPACE.md },
});
