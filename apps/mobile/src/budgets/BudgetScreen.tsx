import {
  drillDownFilter,
  expenseHistoryTypes,
  BudgetError,
  archiveBudget,
  budgetMonth,
  currentMonth,
  historyFilterToParams,
  shiftMonth,
  unarchiveBudget,
  type BudgetCard,
} from '@expense-planner/application';
import {
  RADIUS,
  SPACE,
  TYPE,
  formatAmount,
  formatMonth,
  toIsolatedText,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { Screen } from '../components/Screen.tsx';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { ScreenError } from '../components/ScreenError.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { IncompleteNotice } from '../components/IncompleteNotice.tsx';

/** S08 budget overview (EP-013, ADR-006) on the Budget tab. */
export function BudgetScreen() {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [month, setMonth] = useState(() => currentMonth(deps, active));
  const [problem, setProblem] = useState<string | null>(null);
  const view = useQuery({
    queryKey: ['dashboard', 'budgets', month],
    queryFn: () => budgetMonth(active, month),
    // Keep the previous month on screen while the next one loads.
    placeholderData: (previous) => previous,
  });
  const run = (work: () => Promise<unknown>) => {
    setProblem(null);
    work().catch((error: unknown) =>
      setProblem(
        error instanceof BudgetError ? t(`bud.error.${error.problem}`) : t('error.generic'),
      ),
    );
  };
  const muted = { color: colors.textMuted };
  return (
    <Screen title={t('screen.S08')} testID="screen-S08">
      <ConflictBanner />
      <IncompleteNotice count={view.data?.unreadable} />
      <View style={styles.actions}>
        <Button
          label={t('bud.add')}
          onPress={() => router.push('/budget-edit')}
          testID="budget-add"
        />
      </View>
      <View style={styles.monthNav}>
        <Button
          kind="secondary"
          label="‹"
          accessibilityLabel={t('bud.prevMonth')}
          onPress={() => setMonth(shiftMonth(month, -1))}
          testID="budget-prev"
        />
        <Text
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
          style={[styles.month, { color: colors.text }]}
          testID="budget-month"
        >
          {formatMonth(month, language)}
        </Text>
        <Button
          kind="secondary"
          label="›"
          accessibilityLabel={t('bud.nextMonth')}
          onPress={() => setMonth(shiftMonth(month, 1))}
          testID="budget-next"
        />
      </View>
      <Text style={[styles.caption, muted]}>{t('bud.monthly')}</Text>
      {problem && <AlertText style={{ color: colors.expense }}>{problem}</AlertText>}
      {view.isPending ? (
        <Text style={muted}>{t('common.loading')}</Text>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : view.data.cards.length === 0 ? (
        <View testID="budgets-empty">
          <Card>
            <Text style={muted}>{t('bud.empty')}</Text>
          </Card>
        </View>
      ) : (
        <>
          {view.data.totals.map((total) => (
            <Text key={total.currency} style={[styles.caption, muted]}>
              {t('bud.totals', {
                budgeted: toIsolatedText(
                  formatAmount(
                    { currency: total.currency, amountMinor: total.budgetedMinor },
                    language,
                  ),
                ),
                spent: toIsolatedText(
                  formatAmount(
                    { currency: total.currency, amountMinor: total.spentMinor },
                    language,
                  ),
                ),
              })}
            </Text>
          ))}
          {view.data.cards.map((card) => (
            <BudgetItem
              key={card.budget.id}
              card={card}
              period={view.data.period}
              onArchive={() => run(() => archiveBudget(deps, active, card.budget))}
            />
          ))}
        </>
      )}
      {view.data && view.data.archived.length > 0 && (
        <Card title={t('bud.archivedTitle')}>
          {view.data.archived.map((b) => (
            <View key={b.id} style={styles.inline}>
              <Text style={{ color: colors.text, flexShrink: 1 }}>{b.name}</Text>
              <Button
                kind="secondary"
                label={t('bud.restore')}
                onPress={() => run(() => unarchiveBudget(deps, active, b))}
                testID={`budget-restore-${b.name}`}
              />
            </View>
          ))}
        </Card>
      )}
    </Screen>
  );
}

function BudgetItem({
  card,
  period,
  onArchive,
}: {
  card: BudgetCard;
  period: { from: string; to: string };
  onArchive: () => void;
}) {
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const { budget } = card;
  const money = (amountMinor: number) => ({ currency: budget.currency, amountMinor });
  const percent = Math.floor(card.utilizationBp / 100);
  const fill =
    card.status === 'exceeded'
      ? colors.expense
      : card.status === 'approaching'
        ? colors.warning
        : colors.income;
  return (
    <View
      testID={`budget-${budget.name}`}
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <Pressable
        accessibilityRole="link"
        onPress={() =>
          router.push({
            pathname: '/more/transactions',
            params: historyFilterToParams(
              drillDownFilter(period, budget.currency, {
                types: expenseHistoryTypes(card.refundsMinor),
                categoryIds: budget.categoryIds,
              }),
            ),
          })
        }
        style={styles.inline}
      >
        <Text style={[styles.title, { color: colors.text }]}>{budget.name}</Text>
        <Text style={{ color: card.status === 'onTrack' ? colors.textMuted : fill }}>
          {t(`bud.status.${card.status}`)}
        </Text>
      </Pressable>
      <Text style={[styles.caption, { color: colors.textMuted }]}>
        {card.categoryNames.join(' · ')}
      </Text>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={budget.name}
        accessibilityValue={{
          min: 0,
          max: 100,
          now: Math.min(percent, 100),
          text: t('bud.used', { percent: String(percent) }),
        }}
        style={[styles.meter, { backgroundColor: colors.border }]}
      >
        <View
          style={{ width: `${Math.min(percent, 100)}%`, height: '100%', backgroundColor: fill }}
        />
      </View>
      <Text style={{ color: colors.text }} testID={`budget-used-${budget.name}`}>
        {t('bud.used', { percent: String(percent) })}
      </Text>
      <View style={styles.inline}>
        <Text style={{ color: colors.textMuted }}>{t('bud.spent')}</Text>
        <AmountText money={money(card.spentMinor)} />
      </View>
      {card.refundsMinor > 0 && (
        <>
          <View style={styles.inline} testID={`budget-gross-${budget.name}`}>
            <Text style={{ color: colors.textMuted }}>{t('report.gross')}</Text>
            <AmountText money={money(card.grossMinor)} />
          </View>
          <View style={styles.inline} testID={`budget-refunds-${budget.name}`}>
            <Text style={{ color: colors.textMuted }}>{t('report.refunds')}</Text>
            <AmountText money={money(card.refundsMinor)} />
          </View>
        </>
      )}
      <View style={styles.inline}>
        <Text style={{ color: colors.textMuted }}>{t('bud.limit')}</Text>
        <AmountText money={money(budget.limitMinor)} />
      </View>
      <View style={styles.inline}>
        <Text style={{ color: colors.textMuted }}>
          {card.remainingMinor < 0 ? t('bud.over') : t('bud.remaining')}
        </Text>
        <AmountText money={money(Math.abs(card.remainingMinor))} />
      </View>
      {card.breakdown.length > 0 && (
        <View testID={`budget-breakdown-${budget.name}`}>
          <Text style={[styles.caption, { color: colors.textMuted }]}>{t('bud.breakdown')}</Text>
          {card.breakdown.map((line) => (
            <View key={line.categoryId} style={styles.inline}>
              <Text style={{ color: colors.textMuted, flexShrink: 1 }}>
                {line.direct ? t('home.direct', { name: line.name }) : line.name}
              </Text>
              <AmountText money={money(line.spentMinor)} />
            </View>
          ))}
        </View>
      )}
      {card.nested && (
        <Text style={[styles.caption, { color: colors.textMuted }]}>{t('bud.nested')}</Text>
      )}
      <View style={styles.actions}>
        <Button
          kind="secondary"
          label={t('bud.edit')}
          onPress={() => router.push({ pathname: '/budget-edit', params: { id: budget.id } })}
          testID={`budget-edit-${budget.name}`}
        />
        <Button
          kind="secondary"
          label={t('bud.archive')}
          onPress={onArchive}
          testID={`budget-archive-${budget.name}`}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.sm },
  monthNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: SPACE.md,
  },
  month: { fontSize: TYPE.label.size, fontWeight: '700' },
  caption: {
    fontSize: TYPE.caption.size,
    lineHeight: TYPE.caption.lineHeight,
    marginTop: SPACE.xs,
  },
  card: {
    marginTop: SPACE.md,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.md,
    gap: SPACE.xs,
  },
  title: { fontSize: TYPE.label.size, fontWeight: '700', flexShrink: 1 },
  inline: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
    minHeight: 32,
  },
  meter: { height: 10, borderRadius: RADIUS.pill, overflow: 'hidden' },
});
