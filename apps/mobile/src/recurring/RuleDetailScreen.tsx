import {
  deleteRecurringRule,
  duplicateRecurringRule,
  holdNextOccurrence,
  pauseRecurringRule,
  recurringRuleDetail,
  resumeRecurringRule,
  skipNextOccurrence,
  stopRecurringRule,
  type RecurringRuleDetail,
} from '@expense-planner/application';
import type { RecurringOccurrence } from '@expense-planner/contracts';
import { addDays, localDateOf } from '@expense-planner/domain';
import {
  SPACE,
  TYPE,
  describeSchedule,
  formatLocalDate,
  reminderChoiceLabel,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { CategoryIcon } from '../components/premium.tsx';
import { Card } from '../components/Card.tsx';
import { Screen } from '../components/Screen.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useTheme } from '../theme/useTheme.ts';
import { detailRoute } from '../transactions/parts.ts';
import {
  RECURRING_ROUTE,
  confirmRoute,
  recMessage,
  recProblemOf,
  ruleEditorRoute,
  ruleRoute,
} from './parts.ts';
import { ScreenError } from '../components/ScreenError.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { DateField } from '../components/DateField.tsx';
import { Sheet } from '../components/selectors.tsx';

/** S20 rule detail: schedule, actions and the history of its dates. */
export function RuleDetailScreen({ id }: { id: string }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['recurring', 'detail', id],
    queryFn: () => recurringRuleDetail(deps, active, id),
  });
  if (detail.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (detail.isError) {
    return (
      <Screen title={t('screen.S20')} testID="screen-S20-rule">
        <ScreenError
          message={t(recMessage(recProblemOf(detail.error)))}
          onRetry={() => void detail.refetch()}
        />
      </Screen>
    );
  }
  return <Detail detail={detail.data} />;
}

function Detail({ detail }: { detail: RecurringRuleDetail }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [pausing, setPausing] = useState(false);
  const [until, setUntil] = useState('');
  const [untilError, setUntilError] = useState<string | null>(null);
  const { summary } = detail;
  const { rule, version } = summary;
  const d = version.defaults;
  const live = summary.status === 'active' || summary.status === 'paused';
  const run = (work: () => Promise<unknown>, done?: (result: unknown) => string | void) => {
    setMessage(null);
    work().then(
      (result) => {
        const text = done?.(result);
        if (text) setMessage({ text, error: false });
      },
      (e: unknown) => setMessage({ text: t(recMessage(recProblemOf(e))), error: true }),
    );
  };
  const dateOf = (o: unknown) =>
    formatLocalDate((o as RecurringOccurrence).scheduledDate, language, dates);
  const confirm = (title: string, action: string, onPress: () => void) =>
    Alert.alert(title, undefined, [
      { text: t('common.cancel'), style: 'cancel' },
      { text: action, style: 'destructive', onPress },
    ]);
  const line = (label: string, value: string | null, testID?: string) =>
    value ? (
      <View style={styles.line}>
        <Text style={[styles.caption, { color: colors.textMuted }]}>{label}</Text>
        <Text style={{ color: colors.text }} testID={testID}>
          {value}
        </Text>
      </View>
    ) : null;
  return (
    <Screen title={rule.title} testID="screen-S20-rule">
      {/* Batch 2: the rule at a glance, as S05 shows a record, then its facts. */}
      <Card>
        <View style={styles.hero}>
          <CategoryIcon icon="recurring" size={48} />
          <Text style={[styles.heroText, { color: colors.text }]}>
            {describeSchedule(version.schedule, language)}
          </Text>
        </View>
        {summary.currency && (
          <AmountText
            size="hero"
            fill
            money={{ currency: summary.currency, amountMinor: d.amountMinor }}
            {...(d.type === 'transfer' ? {} : { kind: d.type })}
          />
        )}
      </Card>
      <Card>
        {line(t('tx.type'), t(`tx.type.${d.type}`))}
        {line(t(d.type === 'transfer' ? 'tx.from' : 'tx.wallet'), summary.walletName)}
        {d.type === 'transfer'
          ? line(t('tx.to'), summary.destinationName)
          : line(t('tx.category'), summary.categoryName)}
        {line(t('rec.schedule'), describeSchedule(version.schedule, language), 'rule-schedule')}
        {line(t('rec.mode'), t(`rec.mode.${rule.postingMode}`))}
        {line(
          t('rec.status'),
          summary.status === 'paused' && rule.pausedUntil
            ? t('rec.pausedUntil', { date: formatLocalDate(rule.pausedUntil, language, dates) })
            : t(`rec.status.${summary.status}`),
          'rule-status',
        )}
        {line(
          t('reminder.label'),
          reminderChoiceLabel(rule.reminderDaysBefore, language),
          'rule-reminder',
        )}
        {line(
          t('rec.sort.next'),
          summary.next ? formatLocalDate(summary.next, language, dates) : t('rec.noNext'),
          'rule-next',
        )}
        {line(t('tx.note'), d.note)}
        {summary.crossCurrency && (
          <Text style={[styles.caption, { color: colors.textMuted }]}>
            {t('rec.crossCurrency')}
          </Text>
        )}
        {rule.autoSwitchedAt && (
          <Text style={[styles.caption, { color: colors.textMuted }]}>{t('rec.autoSwitched')}</Text>
        )}
      </Card>
      <Sheet
        open={pausing}
        title={t('rec.pause.title', { title: rule.title })}
        onClose={() => setPausing(false)}
        testID="pause-sheet"
        footer={
          <View style={styles.actions}>
            <Button
              kind="secondary"
              label={t('common.cancel')}
              testID="pause-cancel"
              onPress={() => setPausing(false)}
            />
            <Button
              label={t('rec.pause')}
              testID="pause-confirm"
              onPress={() => {
                setUntilError(null);
                pauseRecurringRule(deps, active, rule.id, until === '' ? null : until).then(
                  () => setPausing(false),
                  (e: unknown) => setUntilError(t(recMessage(recProblemOf(e)))),
                );
              }}
            />
          </View>
        }
      >
        {until === '' ? (
          <Button
            kind="secondary"
            label={t('rec.pauseUntil')}
            testID="pause-until-add"
            onPress={() => setUntil(addDays(localDateOf(deps.clock.now(), rule.timeZone), 1))}
          />
        ) : (
          <>
            <DateField
              hijri
              label={t('rec.pauseUntil')}
              value={until}
              onChange={setUntil}
              testID="pause-until"
            />
            <Button
              kind="secondary"
              size="compact"
              label={t('rec.pauseUntil.clear')}
              testID="pause-until-clear"
              onPress={() => setUntil('')}
            />
          </>
        )}
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          {t('rec.pauseUntil.hint')}
        </Text>
        {untilError && (
          <AlertText style={{ color: colors.expense }} testID="pause-until-error">
            {untilError}
          </AlertText>
        )}
      </Sheet>
      <View style={styles.actions}>
        {live && (
          <Button
            size="compact"
            kind="secondary"
            label={t('rec.edit')}
            testID="rule-edit"
            onPress={() => router.push(ruleEditorRoute({ ruleId: rule.id }))}
          />
        )}
        {summary.status === 'active' && (
          <>
            <Button
              size="compact"
              kind="secondary"
              label={t('rec.pause')}
              testID="rule-pause"
              onPress={() => {
                setUntil('');
                setUntilError(null);
                setPausing(true);
              }}
            />
            <Button
              size="compact"
              kind="secondary"
              label={t('rec.skipNext')}
              testID="rule-skip-next"
              onPress={() =>
                run(
                  () => skipNextOccurrence(deps, active, rule.id),
                  (o) => t('rec.skippedNext', { date: dateOf(o) }),
                )
              }
            />
            <Button
              size="compact"
              kind="secondary"
              label={t('rec.editNext')}
              testID="rule-edit-next"
              onPress={() =>
                run(
                  () => holdNextOccurrence(deps, active, rule.id),
                  (o) => t('rec.heldNext', { date: dateOf(o) }),
                )
              }
            />
          </>
        )}
        {summary.status === 'paused' && (
          <Button
            size="compact"
            kind="secondary"
            label={t('rec.resume')}
            testID="rule-resume"
            onPress={() => run(() => resumeRecurringRule(deps, active, rule.id, rule.version))}
          />
        )}
        <Button
          size="compact"
          kind="secondary"
          label={t('rec.duplicate')}
          testID="rule-duplicate"
          onPress={() =>
            run(
              () => duplicateRecurringRule(deps, active, rule.id),
              (copy) => {
                router.push(ruleRoute((copy as { id: string }).id));
              },
            )
          }
        />
        {live && (
          <Button
            size="compact"
            kind="secondary"
            label={t('rec.stop')}
            testID="rule-stop"
            onPress={() =>
              confirm(t('rec.stopConfirm', { title: rule.title }), t('rec.stop'), () =>
                run(() => stopRecurringRule(deps, active, rule.id, rule.version)),
              )
            }
          />
        )}
        <Button
          size="compact"
          kind="secondary"
          label={t('rec.delete')}
          testID="rule-delete"
          onPress={() =>
            confirm(t('rec.deleteConfirm', { title: rule.title }), t('rec.delete'), () =>
              run(
                () => deleteRecurringRule(deps, active, rule.id, rule.version),
                () => {
                  router.replace(RECURRING_ROUTE);
                },
              ),
            )
          }
        />
      </View>
      {message && (
        <Text
          accessibilityRole={message.error ? 'alert' : undefined}
          accessibilityLiveRegion="polite"
          style={{ color: message.error ? colors.expense : colors.text, marginTop: SPACE.sm }}
        >
          {message.text}
        </Text>
      )}
      <Card title={t('rec.history')}>
        {detail.occurrences.length === 0 ? (
          <Text style={{ color: colors.textMuted }}>{t('rec.history.empty')}</Text>
        ) : (
          detail.occurrences.map((o) => <HistoryRow key={o.id} occurrence={o} />)
        )}
      </Card>
    </Screen>
  );
}

function HistoryRow({ occurrence: o }: { occurrence: RecurringOccurrence }) {
  const { language, t } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const posted =
    o.transferId !== null
      ? ({ type: 'transfer', id: o.transferId } as const)
      : o.transactionId !== null
        ? ({ type: 'transaction', id: o.transactionId } as const)
        : null;
  return (
    <View testID={`occurrence-${o.scheduledDate}`} style={styles.history}>
      <Text style={{ color: colors.text, flex: 1 }}>
        {formatLocalDate(o.scheduledDate, language, dates)} · {t(`rec.occ.${o.status}`)}
      </Text>
      {posted && (
        <Button
          kind="secondary"
          label={t('rec.openEntry')}
          onPress={() => router.push(detailRoute(posted))}
        />
      )}
      {o.status === 'pending' && (
        <Button
          kind="secondary"
          label={t('rec.review')}
          onPress={() => router.push(confirmRoute(o.id))}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  heroText: {
    flex: 1,
    fontSize: TYPE.body.size,
    lineHeight: TYPE.body.lineHeight,
    fontWeight: '600',
  },
  line: { gap: 2 },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.lg },
  history: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: SPACE.sm },
});
