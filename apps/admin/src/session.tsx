'use client';
// EP-023 sign-in (D4): an email code, then the authenticator app (TOTP). A session reaches the
// admin screens only at aal2 and with at least one role; the server checks both again on every
// call, so this state only decides what the app shows.
import type { AdminRole } from '@expense-planner/contracts';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { myRoles, recordSignIn } from './api.ts';
import { supabase } from './client.ts';

export type SessionState =
  | { kind: 'loading' }
  | { kind: 'signedOut'; noAccess?: boolean }
  /** Signed in with the email code; the second factor is next. `secret` only when enrolling. */
  | { kind: 'secondFactor'; factorId: string; secret: string | null }
  | { kind: 'ready'; email: string; roles: readonly AdminRole[] }
  | { kind: 'error' };

interface SessionValue {
  state: SessionState;
  /** Works out the state again from the stored session (after sign-in, or Try again). */
  refresh: () => Promise<void>;
  verifySecondFactor: (factorId: string, code: string) => Promise<boolean>;
  signOut: (noAccess?: boolean) => Promise<void>;
}

const Context = createContext<SessionValue | null>(null);

async function secondFactor(): Promise<SessionState> {
  const auth = supabase().auth;
  const factors = await auth.mfa.listFactors();
  if (factors.error) return { kind: 'error' };
  const verified = factors.data.totp.find((f) => f.status === 'verified');
  if (verified) return { kind: 'secondFactor', factorId: verified.id, secret: null };
  // A factor left half set up by an earlier visit is removed, so enrolling starts clean.
  for (const factor of factors.data.all) {
    if (factor.factor_type === 'totp' && factor.status !== 'verified') {
      await auth.mfa.unenroll({ factorId: factor.id });
    }
  }
  const enrolled = await auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: 'Expense Planner admin',
  });
  if (enrolled.error) return { kind: 'error' };
  return { kind: 'secondFactor', factorId: enrolled.data.id, secret: enrolled.data.totp.secret };
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<SessionState>({ kind: 'loading' });

  const signOut = useCallback(async (noAccess?: boolean) => {
    await supabase().auth.signOut({ scope: 'local' });
    setState({ kind: 'signedOut', ...(noAccess ? { noAccess } : {}) });
  }, []);

  const refresh = useCallback(async () => {
    const { data } = await supabase().auth.getSession();
    const session = data.session;
    if (!session) return setState({ kind: 'signedOut' });
    const roles = await myRoles();
    if (!roles.ok) return setState({ kind: 'error' });
    // D9: an account without a role never sets up a second factor here.
    if (roles.value.roles.length === 0) return signOut(true);
    if (roles.value.aal !== 'aal2') return setState(await secondFactor());
    setState({ kind: 'ready', email: session.user.email ?? '', roles: roles.value.roles });
  }, [signOut]);

  const verifySecondFactor = useCallback(
    async (factorId: string, code: string) => {
      const { error } = await supabase().auth.mfa.challengeAndVerify({ factorId, code });
      if (error) return false;
      // D8: the sign-in is audited once the second factor has passed.
      await recordSignIn();
      await refresh();
      return true;
    },
    [refresh],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <Context.Provider value={{ state, refresh, verifySecondFactor, signOut }}>
      {children}
    </Context.Provider>
  );
}

export function useSession(): SessionValue {
  const value = useContext(Context);
  if (!value) throw new Error('useSession outside SessionProvider');
  return value;
}

/** The role each section needs (D2); the server checks the same role. */
export const SECTION_ROLES = {
  accounts: 'support',
  sync: 'operations',
  config: 'platform',
  audit: 'auditor',
} as const satisfies Record<string, AdminRole>;
export type Section = keyof typeof SECTION_ROLES;
export const SECTIONS = Object.keys(SECTION_ROLES) as Section[];
