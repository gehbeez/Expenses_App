'use client';
// The admin frame: header, the sections the caller's roles allow, and the sign-in flow until the
// session is ready. A section opened by its address without the role still asks the server,
// which refuses it (see NotAllowed).
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { supabase, configured } from './client.ts';
import { useLanguage } from './language.tsx';
import { SECTION_ROLES, SECTIONS, useSession } from './session.tsx';

export function Shell({ children }: { children: React.ReactNode }) {
  const { t, toggle } = useLanguage();
  const { state, signOut, refresh } = useSession();
  const path = usePathname();
  return (
    <>
      <a className="skip" href="#main">
        {t('nav.skip')}
      </a>
      <header className="bar">
        <span className="brand">{t('admin.title')}</span>
        <div className="bar-end">
          {state.kind === 'ready' && (
            <span className="muted">{t('admin.signedInAs', { email: state.email })}</span>
          )}
          <button
            type="button"
            className="button"
            onClick={toggle}
            lang={t('admin.language') === 'English' ? 'en' : 'ar'}
          >
            {t('admin.language')}
          </button>
          {state.kind !== 'signedOut' && state.kind !== 'loading' && (
            <button
              type="button"
              className="button"
              onClick={() => void signOut()}
              data-testid="admin-sign-out"
            >
              {t('admin.signOut')}
            </button>
          )}
        </div>
      </header>
      {state.kind === 'ready' && (
        <nav aria-label={t('admin.nav')} className="sections">
          {SECTIONS.filter((s) => state.roles.includes(SECTION_ROLES[s])).map((s) => (
            <Link
              key={s}
              href={`/${s}/`}
              aria-current={path === `/${s}/` || path === `/${s}` ? 'page' : undefined}
            >
              {t(`admin.nav.${s}`)}
            </Link>
          ))}
        </nav>
      )}
      <main id="main" tabIndex={-1}>
        {!configured ? (
          <p className="card">{t('admin.notConfigured')}</p>
        ) : state.kind === 'loading' ? (
          <p role="status">{t('common.loading')}</p>
        ) : state.kind === 'error' ? (
          <div className="card" role="alert">
            <p>{t('admin.error')}</p>
            <button type="button" className="button" onClick={() => void refresh()}>
              {t('common.retry')}
            </button>
          </div>
        ) : state.kind === 'signedOut' ? (
          <EmailSignIn noAccess={state.noAccess === true} />
        ) : state.kind === 'secondFactor' ? (
          <SecondFactor key={state.factorId} factorId={state.factorId} secret={state.secret} />
        ) : (
          children
        )}
      </main>
    </>
  );
}

function EmailSignIn({ noAccess }: { noAccess: boolean }) {
  const { t } = useLanguage();
  const { refresh } = useSession();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setFailed(false);
    // Admin accounts exist already (D3): no account is created from this page.
    const { error } = await supabase().auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: false },
    });
    setBusy(false);
    if (error) setFailed(true);
    else setSent(true);
  };
  const verify = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setFailed(false);
    const { error } = await supabase().auth.verifyOtp({
      email: email.trim(),
      token: code.trim(),
      type: 'email',
    });
    setBusy(false);
    if (error) setFailed(true);
    else await refresh();
  };

  return (
    <section className="card narrow" aria-labelledby="sign-in-title">
      <h1 id="sign-in-title">{t('admin.signIn.title')}</h1>
      <p className="muted">{t('admin.signIn.body')}</p>
      {noAccess && (
        <p role="alert" className="problem" data-testid="admin-no-access">
          {t('admin.noAccess')}
        </p>
      )}
      {!sent ? (
        <form onSubmit={(e) => void send(e)}>
          <label htmlFor="admin-email">{t('admin.signIn.email')}</label>
          <input
            id="admin-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button type="submit" className="button primary" disabled={busy}>
            {t('admin.signIn.send')}
          </button>
        </form>
      ) : (
        <form onSubmit={(e) => void verify(e)}>
          <p role="status">{t('admin.signIn.codeSent', { email: email.trim() })}</p>
          <label htmlFor="admin-code">{t('admin.signIn.code')}</label>
          <input
            id="admin-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            dir="ltr"
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <button type="submit" className="button primary" disabled={busy}>
            {t('admin.signIn.verify')}
          </button>
        </form>
      )}
      {failed && (
        <p role="alert" className="problem">
          {t('admin.signIn.failed')}
        </p>
      )}
    </section>
  );
}

function SecondFactor({ factorId, secret }: { factorId: string; secret: string | null }) {
  const { t } = useLanguage();
  const { verifySecondFactor } = useSession();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setFailed(false);
    const ok = await verifySecondFactor(factorId, code.trim());
    setBusy(false);
    if (!ok) setFailed(true);
  };
  return (
    <section className="card narrow" aria-labelledby="mfa-title">
      <h1 id="mfa-title">{secret ? t('admin.mfa.enrollTitle') : t('admin.mfa.title')}</h1>
      <p className="muted">{secret ? t('admin.mfa.enrollBody') : t('admin.mfa.body')}</p>
      {secret && (
        <p>
          {t('admin.mfa.secret')}:{' '}
          <code dir="ltr" data-testid="admin-mfa-secret">
            {secret}
          </code>
        </p>
      )}
      <form onSubmit={(e) => void submit(e)}>
        <label htmlFor="admin-totp">{t('admin.mfa.code')}</label>
        <input
          id="admin-totp"
          inputMode="numeric"
          autoComplete="one-time-code"
          dir="ltr"
          required
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <button type="submit" className="button primary" disabled={busy}>
          {t('admin.mfa.verify')}
        </button>
      </form>
      {failed && (
        <p role="alert" className="problem">
          {t('admin.mfa.failed')}
        </p>
      )}
    </section>
  );
}

/** A section the server refused: no role for it, or no second factor (D2, D4). */
export function NotAllowed() {
  const { t } = useLanguage();
  return (
    <p role="alert" className="card problem" data-testid="admin-not-allowed">
      {t('admin.notAllowed')}
    </p>
  );
}

/** Any other failure of a call. */
export function CallFailed({ onRetry }: { onRetry: () => void }) {
  const { t } = useLanguage();
  return (
    <div role="alert" className="card">
      <p>{t('admin.error')}</p>
      <button type="button" className="button" onClick={onRetry}>
        {t('common.retry')}
      </button>
    </div>
  );
}
