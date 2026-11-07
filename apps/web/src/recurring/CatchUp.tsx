'use client';

import { catchUpRecurring, type CatchUpSummary } from '@expense-planner/application';
import Link from 'next/link';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { RECURRING_HREF } from './parts.ts';

/** D8: every 5 minutes while the app is open. */
export const CATCH_UP_INTERVAL_MS = 5 * 60 * 1000;

interface Notice {
  posted: number;
  pending: number;
}

interface CatchUpValue {
  notice: Notice | null;
  dismiss: () => void;
}

const CatchUpContext = createContext<CatchUpValue>({ notice: null, dismiss: () => undefined });

/**
 * Runs the recurring catch-up (ADR-016) when the app opens, when the tab becomes visible again and
 * every 5 minutes (D8), one run at a time. Its results add up in a notice for S02 (D9), kept in
 * memory until dismissed. The catch-up is idempotent, so another tab running it too posts nothing
 * twice.
 */
export function CatchUpProvider({ children }: { children: React.ReactNode }) {
  const { deps, active } = useServices();
  const [notice, setNotice] = useState<Notice | null>(null);
  const running = useRef<Promise<void> | null>(null);

  const run = useCallback(() => {
    if (running.current) return;
    running.current = catchUpRecurring(deps, active)
      .then((summary: CatchUpSummary) => {
        if (summary.posted + summary.pending === 0) return;
        setNotice((n) => ({
          posted: (n?.posted ?? 0) + summary.posted,
          pending: (n?.pending ?? 0) + summary.pending,
        }));
      })
      // A failed run changes nothing; the next trigger tries again.
      .catch(() => undefined)
      .finally(() => {
        running.current = null;
      });
  }, [deps, active]);

  useEffect(() => {
    run();
    const timer = window.setInterval(run, CATCH_UP_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') run();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [run]);

  const value = useMemo(() => ({ notice, dismiss: () => setNotice(null) }), [notice]);
  return <CatchUpContext value={value}>{children}</CatchUpContext>;
}

/** S02 notice after a catch-up that recorded entries or left some waiting (D9). */
export function RecurringNotice() {
  const { notice, dismiss } = useContext(CatchUpContext);
  const { t } = useLanguage();
  if (!notice) return null;
  return (
    <div className="card notice" role="status" data-testid="recurring-notice">
      <p>{t('rec.notice', { posted: String(notice.posted), pending: String(notice.pending) })}</p>
      <div className="actions actions-start">
        <Link className="button-primary link-button" href={RECURRING_HREF} onClick={dismiss}>
          {t('rec.notice.open')}
        </Link>
        <button type="button" className="button-secondary" onClick={dismiss}>
          {t('rec.notice.dismiss')}
        </button>
      </div>
    </div>
  );
}
