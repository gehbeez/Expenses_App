// Batch 8 on Android: Home's "Coming up" card (EP-056) and Customize Home (EP-053). Android is
// always the "phone" form factor (D3). Nothing here posts or computes money.
import {
  isDefaultHome,
  isHomeConflict,
  moveHomeSection,
  resetHomePreferences,
  saveHomePreferences,
  type CommitmentRow,
  type HomePreferences,
  type HomePreferencesChange,
  type HomeSectionId,
  type WidgetData,
} from '@expense-planner/application';
import type { CurrencyCode } from '@expense-planner/contracts';
import { MIN_TOUCH_TARGET, SPACE, TYPE, formatLocalDate } from '@expense-planner/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { debtRoute } from '../debts/parts.ts';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { confirmRoute, ruleRoute, upcomingRoute } from '../recurring/parts.ts';
import { useTheme } from '../theme/useTheme.ts';
import { AlertText } from './AlertText.tsx';
import { Button } from './Button.tsx';
import { Card } from './Card.tsx';
import { ChoiceList } from './ChoiceList.tsx';
import { Icon } from './Icon.tsx';
import { TransactionListItem } from './premium.tsx';
import { Sheet } from './selectors.tsx';
import { Text } from './Text.tsx';

function addDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** EP-056: what is coming up in the Home currency; expected only, never in a figure (EP-032). */
export function CommitmentsWidget({ data }: { data: WidgetData['commitments'] }) {
  const { language, t } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const when = (date: string) =>
    date === data.today
      ? t('home.commitments.today')
      : date === addDay(data.today)
        ? t('home.commitments.tomorrow')
        : formatLocalDate(date, language, dates);
  const open = (row: CommitmentRow) => {
    if (row.kind === 'debt' && row.debtId) router.push(debtRoute(row.debtId));
    else if (row.kind === 'waiting' && row.occurrenceId)
      router.push(confirmRoute(row.occurrenceId));
    else if (row.ruleId) router.push(ruleRoute(row.ruleId));
  };
  return (
    <View testID="widget-commitments">
      <Card title={t('home.commitments')}>
        <Text style={[styles.caption, { color: colors.textMuted }]} testID="commitments-note">
          {t('home.commitments.note')}
        </Text>
        {data.rows.map((row) => {
          const meta = [
            when(row.date),
            row.kind === 'waiting' ? t('home.commitments.waiting') : null,
            row.direction === 'receivable' ? t('home.commitments.owedToMe') : null,
            row.direction === 'payable' ? t('home.commitments.iOwe') : null,
            row.crossCurrency ? t('home.commitments.leaving') : null,
          ]
            .filter(Boolean)
            .join(' · ');
          const kind = row.type === 'income' || row.type === 'expense' ? row.type : undefined;
          return (
            <TransactionListItem
              key={row.key}
              icon={row.kind === 'debt' ? 'people' : 'recurring'}
              title={row.title}
              meta={meta}
              money={{ currency: row.currency, amountMinor: row.amountMinor }}
              {...(kind ? { kind } : {})}
              onPress={() => open(row)}
              transfer={row.type === 'transfer'}
              {...(row.overdue ? { status: t('home.commitments.overdue') } : {})}
              testID={`commitment-row-${row.kind}`}
            />
          );
        })}
        <Button
          kind="secondary"
          label={t('home.commitments.seeAll', { n: String(data.count) })}
          onPress={() => router.push(upcomingRoute())}
          testID="commitments-all"
        />
      </Card>
    </View>
  );
}

/** "Customize Home" at the end of Home, and the sheet it opens (EP-053). */
export function CustomizeHome({
  prefs,
  currencies,
  baseCurrency,
}: {
  prefs: HomePreferences;
  currencies: readonly CurrencyCode[];
  baseCurrency: CurrencyCode;
}) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const save = async (work: () => Promise<HomePreferences>) => {
    if (busy) return;
    setBusy(true);
    setConflict(false);
    try {
      await work();
    } catch (error) {
      if (!isHomeConflict(error)) throw error;
      setConflict(true);
    } finally {
      await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setBusy(false);
    }
  };
  const change = (c: HomePreferencesChange) =>
    void save(() => saveHomePreferences(deps, active, prefs, c));
  const name = (id: HomeSectionId) => t(`home.section.${id}`);
  const others = currencies.filter((c) => c !== baseCurrency);
  const move = (id: HomeSectionId, direction: -1 | 1) => {
    const moved = moveHomeSection(prefs, id, direction);
    if (moved) change({ sections: moved });
  };

  return (
    <View style={styles.customize}>
      <Button
        kind="secondary"
        label={t('home.customize')}
        onPress={() => setOpen(true)}
        testID="customize-home"
      />
      <Sheet
        open={open}
        title={t('home.customize')}
        onClose={() => setOpen(false)}
        testID="customize-panel"
        footer={
          <View style={styles.footer}>
            <Button
              kind="secondary"
              label={t('home.customize.restore')}
              disabled={busy || isDefaultHome(prefs)}
              onPress={() => void save(() => resetHomePreferences(deps, active, prefs))}
              testID="customize-restore"
            />
            <Button
              label={t('home.customize.done')}
              onPress={() => setOpen(false)}
              testID="customize-done"
            />
          </View>
        }
      >
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          {t('home.customize.hint')}
        </Text>
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          {t('home.customize.phone')}
        </Text>
        {conflict && (
          <AlertText style={{ color: colors.expense }}>{t('home.customize.conflict')}</AlertText>
        )}
        <Text style={[styles.heading, { color: colors.text }]} accessibilityRole="header">
          {t('home.customize.sections')}
        </Text>
        {prefs.sections.map((s, index) => (
          <View
            key={s.id}
            style={[styles.row, { borderColor: colors.border }]}
            testID={`customize-row-${s.id}`}
          >
            <Text style={[styles.body, styles.rowName, { color: colors.text }]}>{name(s.id)}</Text>
            <Switch
              testID={`customize-show-${s.id}`}
              accessibilityLabel={t('home.customize.show', { name: name(s.id) })}
              value={s.visible}
              disabled={busy}
              onValueChange={(visible) =>
                change({
                  sections: prefs.sections.map((x) => (x.id === s.id ? { ...x, visible } : x)),
                })
              }
            />
            {([-1, 1] as const).map((direction) => {
              const disabled =
                busy || (direction === -1 ? index === 0 : index === prefs.sections.length - 1);
              return (
                <Pressable
                  key={direction}
                  accessibilityRole="button"
                  accessibilityLabel={t(
                    direction === -1 ? 'home.customize.moveUp' : 'home.customize.moveDown',
                    { name: name(s.id) },
                  )}
                  accessibilityState={{ disabled }}
                  disabled={disabled}
                  onPress={() => move(s.id, direction)}
                  style={styles.moveButton}
                  testID={`customize-${direction === -1 ? 'up' : 'down'}-${s.id}`}
                >
                  <Icon
                    name={direction === -1 ? 'chevronUp' : 'chevronDown'}
                    size={20}
                    color={disabled ? colors.disabled : colors.text}
                  />
                </Pressable>
              );
            })}
          </View>
        ))}
        <Text style={[styles.heading, { color: colors.text }]} accessibilityRole="header">
          {t('home.customize.opensWith')}
        </Text>
        <ChoiceList
          label={t('home.customize.period')}
          choices={[
            { value: 'week', label: t('home.period.week') },
            { value: 'month', label: t('home.period.month') },
          ]}
          value={prefs.defaultPeriod}
          onChange={(v) => change({ defaultPeriod: v as 'week' | 'month' })}
          testID="customize-period"
        />
        {others.length > 0 && (
          <ChoiceList
            label={t('home.customize.currency')}
            choices={[
              {
                value: '',
                label: t('home.customize.baseCurrency', { currency: baseCurrency }),
              },
              ...others.map((c) => ({ value: c, label: c })),
            ]}
            value={prefs.defaultCurrency ?? ''}
            onChange={(v) => change({ defaultCurrency: v === '' ? null : (v as CurrencyCode) })}
            testID="customize-currency"
          />
        )}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  body: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
  heading: {
    fontSize: TYPE.label.size,
    lineHeight: TYPE.label.lineHeight,
    fontWeight: '600',
    marginTop: SPACE.md,
  },
  customize: { marginTop: SPACE.lg, alignItems: 'stretch' },
  footer: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACE.xs,
    minHeight: MIN_TOUCH_TARGET,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowName: { flexGrow: 1, flexShrink: 1, flexBasis: 140 },
  moveButton: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
