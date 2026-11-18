'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { Icon } from './Icon.tsx';

/** How long the message stays (EP-099): long enough to read, never in the way. */
export const TOAST_MS = 3000;

interface ToastValue {
  /** Shows "Saved" on whatever screen comes next; it never holds up the save. */
  saved: () => void;
}

const ToastContext = createContext<ToastValue>({ saved: () => undefined });

export function useToast(): ToastValue {
  return useContext(ToastContext);
}

/**
 * A short "Saved" message after a form saves (Batch 2, B2-4). Its live region is always in
 * the page, so screen readers announce the text when it appears; it takes no focus and has no
 * button. Under reduced motion it appears without moving.
 */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const { t } = useLanguage();
  const [shown, setShown] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saved = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setShown(Date.now());
    timer.current = setTimeout(() => setShown(null), TOAST_MS);
  }, []);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return (
    <ToastContext value={{ saved }}>
      {children}
      <div className="toast-region" role="status" aria-live="polite" data-testid="toast">
        {shown !== null && (
          <p key={shown} className="toast">
            <Icon name="check" size={18} />
            <span>{t('toast.saved')}</span>
          </p>
        )}
      </div>
    </ToastContext>
  );
}
