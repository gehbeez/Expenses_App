import {
  categoryName,
  listConflicts,
  resolveConflict,
  type ConflictChoice,
  type ConflictView,
} from '@expense-planner/application';
import {
  MIN_TOUCH_TARGET,
  SPACE,
  TYPE,
  conflictRecordLabel,
  conflictRows,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { EmptyState } from '../components/premium.tsx';
import { Screen } from '../components/Screen.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { useAnnounce } from '../components/useAnnounce.ts';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useTheme } from '../theme/useTheme.ts';
import { editorRoute } from '../transactions/parts.ts';

export const REVIEW_ROUTE = '/more/sync-review' as const;

/** Changes waiting for review (EP-022), read again with every ledger change. */
export function useConflicts() {
  const { active } = useServices();
  return useQuery({ queryKey: ['ledger', 'conflicts'], queryFn: () => listConflicts(active) });
}

/** Ids of records with a change waiting for review, for the S03 mark (D10). */
export function useConflictedIds(): ReadonlySet<string> {
  const conflicts = useConflicts();
  return new Set((conflicts.data ?? []).flatMap((v) => v.records.map((r) => r.id)));
}

/** S02, S03, S07, S08 and S10 while any change waits for review (D10). Not dismissible. */
export function ConflictBanner() {
  const colors = useTheme();
  const { t } = useLanguage();
  const conflicts = useConflicts();
  const text = (conflicts.data?.length ?? 0) > 0 ? t('conflict.banner') : null;
  useAnnounce(text);
  if (!text) return null;
  return (
    <View
      testID="conflict-banner"
      style={[
        styles.box,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderStartColor: colors.warning,
        },
      ]}
    >
      <Text style={[styles.text, { color: colors.text }]}>{text}</Text>
      <Pressable
        accessibilityRole="link"
        onPress={() => router.push(REVIEW_ROUTE)}
        testID="conflict-banner-link"
        style={styles.link}
      >
        <Text style={[styles.text, { color: colors.link, textDecorationLine: 'underline' }]}>
          {t('conflict.banner.link')}
        </Text>
      </Pressable>
    </View>
  );
}

function useLookups() {
  const { active } = useServices();
  const wallets = useQuery({
    queryKey: ['wallets', 'conflict-names'],
    queryFn: async () => [
      ...(await active.session.wallets.list({ includeArchived: true })),
      ...(await active.session.wallets.listDeleted()),
    ],
  });
  const categories = useQuery({
    queryKey: ['categories', 'conflict-names'],
    queryFn: () => active.session.categories.list({ includeArchived: true }),
  });
  return {
    walletName: (id: string) => wallets.data?.find((w) => w.id === id)?.name ?? null,
    categoryName: (id: string) => {
      const found = categories.data?.find((c) => c.id === id);
      return found ? categoryName(found, active.profile.locale) : null;
    },
    timeZone: active.profile.timeZone,
  };
}

/** One change waiting for review: both versions field by field, and the choices (D4). */
export function ConflictCard({ view }: { view: ConflictView }) {
  const { deps, active } = useServices();
  const colors = useTheme();
  const { t, language } = useLanguage();
  const lookups = useLookups();
  const dates = useDates();
  const [busy, setBusy] = useState<ConflictChoice | null>(null);
  const [failed, setFailed] = useState(false);
  const rows = view.records.flatMap((r) =>
    conflictRows(r.synced ?? r.mine, r.fields, language, {
      ...lookups,
      hijri: dates.hijri === true,
    }),
  );
  const choose = (choice: ConflictChoice) => {
    setBusy(choice);
    setFailed(false);
    resolveConflict(deps, active, view.key, choice)
      .catch(() => setFailed(true))
      .finally(() => setBusy(null));
  };
  const addable =
    view.syncedVoided &&
    (view.primary.table === 'transactions' || view.primary.table === 'transfers');
  const muted = [styles.caption, { color: colors.textMuted }];
  const body = [styles.text, { color: colors.text }];
  return (
    <Card title={conflictRecordLabel(view.primary.table, language)} icon="alert">
      <View testID="conflict-card" accessibilityHint={view.kind}>
        <Text style={body}>{t(`conflict.reason.${view.reason}`)}</Text>
        <Text style={muted}>
          {view.syncedVoided ? t('conflict.syncedVoided') : t(`conflict.kind.${view.kind}`)}
        </Text>
        {view.kind !== 'created' &&
          rows.map((row) => (
            <View
              key={row.field}
              testID={`conflict-row-${row.field}`}
              style={[styles.row, { borderColor: colors.border }]}
            >
              <Text style={[body, styles.label]}>{row.label}</Text>
              <Text style={body} testID="conflict-synced">
                {`${t('conflict.col.synced')}: ${row.synced}`}
              </Text>
              <Text style={body} testID="conflict-mine">
                {`${t('conflict.col.mine')}: ${row.mine}`}
              </Text>
            </View>
          ))}
        {failed && <AlertText>{t('conflict.error')}</AlertText>}
      </View>
      {view.canUseMine && (
        <Button
          kind="primary"
          label={t('conflict.useMine')}
          disabled={busy !== null}
          onPress={() => choose('useMine')}
          testID="conflict-use-mine"
        />
      )}
      {addable && (
        <Button
          kind="primary"
          label={t('conflict.addNew')}
          onPress={() =>
            router.push(
              editorRoute({
                action: 'duplicate',
                ref: {
                  type: view.primary.table === 'transfers' ? 'transfer' : 'transaction',
                  id: view.primary.id,
                },
                conflictKey: view.key,
              }),
            )
          }
          testID="conflict-add-new"
        />
      )}
      <Button
        kind="secondary"
        label={
          view.kind === 'created' || view.reason === 'failed'
            ? t('conflict.discard')
            : t('conflict.keep')
        }
        disabled={busy !== null}
        onPress={() => choose('keepSynced')}
        testID="conflict-keep"
      />
    </Card>
  );
}

/** S05: the changes waiting for review on this record (D10). */
export function RecordConflicts({ id }: { id: string }) {
  const conflicts = useConflicts();
  const views = (conflicts.data ?? []).filter((v) => v.records.some((r) => r.id === id));
  return (
    <>
      {views.map((view) => (
        <ConflictCard key={view.key} view={view} />
      ))}
    </>
  );
}

/** Inside S17: every change waiting for review on this device (D3, D10). */
export function ConflictReviewScreen() {
  const colors = useTheme();
  const { t } = useLanguage();
  const conflicts = useConflicts();
  const body = [styles.text, { color: colors.text }];
  return (
    <Screen title={t('conflict.title')} testID="screen-S17-review">
      {conflicts.isPending ? (
        <Text style={body}>{t('common.loading')}</Text>
      ) : conflicts.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void conflicts.refetch()} />
      ) : conflicts.data.length === 0 ? (
        // Nothing to review: no action to offer (Batch 2).
        <View testID="conflict-empty">
          <EmptyState icon="check" title={t('conflict.empty')} />
        </View>
      ) : (
        <>
          <Text style={body}>{t('conflict.intro')}</Text>
          {conflicts.data.map((view) => (
            <ConflictCard key={view.key} view={view} />
          ))}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  box: {
    marginTop: SPACE.md,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderStartWidth: 4,
    borderRadius: SPACE.sm,
  },
  text: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  link: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' },
  row: { paddingVertical: SPACE.xs, borderBottomWidth: StyleSheet.hairlineWidth },
  label: { fontWeight: '600' },
});
