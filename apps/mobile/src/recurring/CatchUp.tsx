import { catchUpRecurring } from '@expense-planner/application';
import { SPACE } from '@expense-planner/ui';
import { useRouter } from 'expo-router';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { RECURRING_ROUTE } from './parts.ts';

/** D8: every 5 minutes while the app is open. */
export const CATCH_UP_INTERVAL_MS = 5 * 60 * 1000;

interface Notice {
  posted: number;
  pending: number;
}

const CatchUpContext = createContext<{ notice: Notice | null; dismiss: () => void }>({
  notice: null,
  dismiss: () => undefined,
});

/**
 * Runs the recurring catch-up (ADR-016) when the app opens, when it returns to the foreground and
 * every 5 minutes (D8), one run at a time. Results add up in a notice for S02 (D9), kept in
 * memory until dismissed.
 */
export function CatchUpProvider({ children }: { children: React.ReactNode }) {
  const { deps, active } = useServices();
  const [notice, setNotice] = useState<Notice | null>(null);
  const running = useRef(false);

  const run = useCallback(() => {
    if (running.current) return;
    running.current = true;
    catchUpRecurring(deps, active)
      .then((summary) => {
        if (summary.posted + summary.pending === 0) return;
        setNotice((n) => ({
          posted: (n?.posted ?? 0) + summary.posted,
          pending: (n?.pending ?? 0) + summary.pending,
        }));
      })
      // A failed run changes nothing; the next trigger tries again.
      .catch(() => undefined)
      .finally(() => {
        running.current = false;
      });
  }, [deps, active]);

  useEffect(() => {
    run();
    const timer = setInterval(run, CATCH_UP_INTERVAL_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') run();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [run]);

  const value = useMemo(() => ({ notice, dismiss: () => setNotice(null) }), [notice]);
  return <CatchUpContext value={value}>{children}</CatchUpContext>;
}

/** S02 notice after a catch-up that recorded entries or left some waiting (D9). */
export function RecurringNotice() {
  const { notice, dismiss } = useContext(CatchUpContext);
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  if (!notice) return null;
  return (
    <View testID="recurring-notice" accessibilityLiveRegion="polite">
      <Card>
        <Text style={{ color: colors.text }}>
          {t('rec.notice', { posted: String(notice.posted), pending: String(notice.pending) })}
        </Text>
        <View style={styles.actions}>
          <Button
            label={t('rec.notice.open')}
            testID="recurring-notice-open"
            onPress={() => {
              dismiss();
              router.push(RECURRING_ROUTE);
            }}
          />
          <Button
            kind="secondary"
            label={t('rec.notice.dismiss')}
            testID="recurring-notice-dismiss"
            onPress={dismiss}
          />
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
});
