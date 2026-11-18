'use client';

import {
  checkPin,
  locksOnReturn,
  type LockCrypto,
  type PinCheck,
} from '@expense-planner/application';
import type { AppLock } from '@expense-planner/contracts';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useApp } from '../app-state/AppProvider.tsx';
import { Button } from '../components/Button.tsx';
import { Icon } from '../components/Icon.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { webPbkdf2 } from '../services/pbkdf2.ts';

/** EP-029: PIN hashing through WebCrypto (EP-028). */
export const webLockCrypto: LockCrypto = {
  randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
  pbkdf2: webPbkdf2,
};

interface AppLockValue {
  lock: AppLock | null;
  /** S16 calls it after a change, so the gate uses the new setting at once. */
  lockChanged: (lock: AppLock | null) => void;
}

const AppLockContext = createContext<AppLockValue | null>(null);

export function useAppLock(): AppLockValue {
  const value = useContext(AppLockContext);
  if (!value) throw new Error('useAppLock must be used inside LockGate');
  return value;
}

/**
 * EP-029: covers the app while it is locked. On start nothing of the app mounts before the
 * first unlock, so no screen reads or shows data. On return the app stays mounted but hidden (display none, so
 * out of the accessibility tree too) and comes back where it was once unlocked. Sync keeps
 * running underneath; on web this hides the screen only, it does not encrypt the data.
 */
export function LockGate({ children }: { children: React.ReactNode }) {
  const { deps } = useApp();
  const [loaded, setLoaded] = useState(false);
  const [lock, setLock] = useState<AppLock | null>(null);
  const [locked, setLocked] = useState(true);
  // On start the app is not mounted at all until the first unlock, so no screen reads data.
  const [opened, setOpened] = useState(false);
  const awaySince = useRef<number | null>(null);
  const lockRef = useRef<AppLock | null>(null);
  lockRef.current = lock;

  useEffect(() => {
    let live = true;
    void deps.registry.load().then((registry) => {
      if (!live) return;
      setLock(registry.appLock);
      setLocked(registry.appLock !== null);
      setOpened(registry.appLock === null);
      setLoaded(true);
    });
    return () => {
      live = false;
    };
  }, [deps]);

  useEffect(() => {
    const onVisibility = () => {
      const current = lockRef.current;
      if (!current) return;
      if (document.visibilityState === 'hidden') {
        awaySince.current = Date.now();
        // "Immediately" hides the app before the browser takes its tab preview.
        if (current.lockAfterSeconds === 0) setLocked(true);
      } else if (locksOnReturn(awaySince.current, Date.now(), current.lockAfterSeconds)) {
        setLocked(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const lockChanged = useCallback((next: AppLock | null) => setLock(next), []);

  if (!loaded) {
    return <p className="startup" role="status" aria-busy="true" />;
  }
  const showLock = lock !== null && locked;
  return (
    <AppLockContext value={{ lock, lockChanged }}>
      {showLock && (
        <LockScreen
          onUnlocked={() => {
            awaySince.current = null;
            setLocked(false);
            setOpened(true);
          }}
        />
      )}
      {opened && (
        <div style={{ display: showLock ? 'none' : 'contents' }} data-testid="app-content">
          {children}
        </div>
      )}
    </AppLockContext>
  );
}

function LockScreen({ onUnlocked }: { onUnlocked: () => void }) {
  const { deps } = useApp();
  const { t } = useLanguage();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Exclude<PinCheck, { ok: true }> | null>(null);
  const [forgot, setForgot] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const input = useRef<HTMLInputElement>(null);

  const waitUntil = result?.waitUntil ? Date.parse(result.waitUntil) : null;
  const waitSeconds = waitUntil === null ? 0 : Math.max(Math.ceil((waitUntil - now) / 1000), 0);
  useEffect(() => {
    if (waitUntil === null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [waitUntil]);

  if (forgot) return <ForgotPin onBack={() => setForgot(false)} />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || waitSeconds > 0) return;
    setBusy(true);
    try {
      const checked = await checkPin(deps, webLockCrypto, pin);
      setPin('');
      if (checked.ok) {
        setResult(null);
        onUnlocked();
        return;
      }
      setNow(Date.now());
      setResult(checked);
      input.current?.focus();
      // EP-099: the field shakes once (CSS, off under reduced motion); the message says why.
      const field = input.current?.parentElement;
      if (field) {
        field.classList.remove('shake');
        void field.offsetWidth;
        field.classList.add('shake');
      }
    } finally {
      setBusy(false);
    }
  };

  const message =
    result === null
      ? null
      : waitSeconds > 0
        ? t('lock.waiting', { seconds: String(waitSeconds) })
        : result.triesLeft > 0
          ? t('lock.wrong', { count: String(result.triesLeft) })
          : t('lock.wrongWait');

  return (
    <main className="onboarding lock-screen" data-testid="lock-screen" aria-labelledby="lock-title">
      <span className="brand-mark">
        <Icon name="lock" size={28} />
      </span>
      <h1 id="lock-title" className="screen-title">
        {t('lock.title')}
      </h1>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <div className="field">
          <label className="label" htmlFor="lock-pin">
            {t('lock.pin')}
          </label>
          <input
            ref={input}
            id="lock-pin"
            className="input"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={8}
            autoFocus
            value={pin}
            aria-invalid={message !== null || undefined}
            aria-describedby={message ? 'lock-error' : undefined}
            onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, ''))}
          />
          {message && (
            <p id="lock-error" className="field-error" role="alert">
              {message}
            </p>
          )}
        </div>
        <div className="actions">
          <Button
            kind="primary"
            type="submit"
            busy={busy}
            disabled={pin.length < 4 || waitSeconds > 0}
          >
            {t('lock.unlock')}
          </Button>
        </div>
      </form>
      <div className="actions">
        <Button onClick={() => setForgot(true)}>{t('lock.forgot')}</Button>
      </div>
    </main>
  );
}

/** D14: no recovery that skips the PIN; Reset data, then S01 offers a restore (EP-028). */
function ForgotPin({ onBack }: { onBack: () => void }) {
  const { t } = useLanguage();
  const { resetApp } = useApp();
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <main
      className="onboarding lock-screen"
      data-testid="lock-forgot"
      aria-labelledby="forgot-title"
    >
      <span className="brand-mark">
        <Icon name="alert" size={28} />
      </span>
      <h1 id="forgot-title" className="screen-title">
        {t('lock.forgot')}
      </h1>
      <p>{t('lock.forgot.body')}</p>
      <div role="group" aria-labelledby="forgot-erase" className="danger-zone">
        <p id="forgot-erase" className="card-title">
          {t('settings.reset.confirmTitle')}
        </p>
        <p>{t('settings.reset.confirmBody')}</p>
        <label className="check">
          <input
            type="checkbox"
            checked={understood}
            onChange={(e) => setUnderstood(e.target.checked)}
          />
          <span>{t('settings.reset.understand')}</span>
        </label>
        {failed && (
          <p className="field-error" role="alert">
            {t('error.generic')}
          </p>
        )}
        <div className="actions">
          <Button onClick={onBack}>{t('lock.forgot.back')}</Button>
          <Button
            kind="primary"
            busy={busy}
            disabled={!understood}
            onClick={() => {
              setBusy(true);
              setFailed(false);
              resetApp().catch(() => {
                setFailed(true);
                setBusy(false);
              });
            }}
          >
            {t('settings.reset.erase')}
          </Button>
        </div>
      </div>
    </main>
  );
}
