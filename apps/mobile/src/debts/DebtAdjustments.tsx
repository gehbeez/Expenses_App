// ADR-048 (Batch 10 PR B, EP-104 and EP-105) on S15, Android, as on web: partial forgiveness in
// both directions, charges on money lent, and the refunds of the purchase taken off what is owed.
// The rules live in the application.
import { CurrencyAmountInput } from '../components/premium.tsx';
import {
  CHARGE_KINDS,
  addLentCharge,
  cancelDebtForgiveness,
  correctLentCharge,
  debtIssueOf,
  forgiveDebt,
  parseDebtAmount,
  voidLentCharge,
  waiveLentCharge,
  type DebtDetail,
  type DebtIssue,
} from '@expense-planner/application';
import type { DebtChargeKind } from '@expense-planner/contracts';
import { instantOf, localDateTimeOf } from '@expense-planner/domain';
import { SPACE, TYPE, formatAmount, formatLocalDate } from '@expense-planner/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { DateTimeField } from '../components/DateTimeField.tsx';
import { Field } from '../components/Field.tsx';
import { Text } from '../components/Text.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useTheme } from '../theme/useTheme.ts';
import { detailRoute } from '../transactions/parts.ts';
import { chargeReturnRoute, debtMessageOf } from './parts.ts';

type Panel =
  | { kind: 'forgive' }
  | { kind: 'lentCharge' }
  | { kind: 'correctCharge'; chargeId: string; paidMinor: number; occurredAt: string }
  | { kind: 'waiveCharge'; chargeId: string; unpaidMinor: number };

export function DebtAdjustments({ detail }: { detail: DebtDetail }) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { debt } = detail.summary;
  const tz = active.profile.timeZone;
  const money = (amountMinor: number) =>
    formatAmount({ currency: debt.currency, amountMinor }, language).text;
  const date = (d: string) => formatLocalDate(d, language, dates);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [kind, setKind] = useState<DebtChargeKind>('latePayment');
  const [prefilled, setPrefilled] = useState('');
  const [localDateTime, setLocalDateTime] = useState('');
  const [problem, setProblem] = useState<DebtIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(() => deps.ids.newId());
  const openPanel = (next: Panel | null) => {
    const now = localDateTimeOf(new Date().toISOString(), tz);
    setPanel(next);
    setAmount('');
    setReason('');
    setKind('latePayment');
    setPrefilled(now);
    setLocalDateTime(now);
    setProblem(null);
    setKey(deps.ids.newId());
  };
  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    work()
      .then(() => {
        setPanel(null);
        void queryClient.invalidateQueries({ queryKey: ['debts'] });
      })
      .catch((e: unknown) => setProblem(debtIssueOf(e)))
      .finally(() => setBusy(false));
  };
  const when = (): { occurredAt: string } | null => {
    if (localDateTime === prefilled) return { occurredAt: new Date().toISOString() };
    try {
      return { occurredAt: instantOf(localDateTime, tz) };
    } catch {
      return null;
    }
  };
  const amountOrProblem = (): number | null => {
    const minor = parseDebtAmount(debt, amount);
    if (minor === null) setProblem('amount');
    return minor;
  };
  const confirm = (title: string, message: string, work: () => Promise<unknown>) =>
    Alert.alert(title, message, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: title,
        style: 'destructive',
        onPress: () => {
          setPanel(null);
          run(work);
        },
      },
    ]);

  const open = debt.status === 'posted' && debt.writeOff === null;
  const unpaidCharges = detail.lentCharges.reduce((sum, c) => sum + c.unpaidMinor, 0);
  const muted = [styles.caption, { color: colors.textMuted }];
  const title = [styles.title, { color: colors.text }];

  return (
    <>
      {open && (detail.canForgive || detail.canAddLentCharge) && (
        <View style={styles.actions} testID="debt-adjust-actions">
          {detail.canForgive && (
            <Button
              kind="secondary"
              label={t('forgive.action')}
              testID="debt-forgive"
              onPress={() => openPanel({ kind: 'forgive' })}
            />
          )}
          {detail.canAddLentCharge && (
            <Button
              kind="secondary"
              label={t('lent.add')}
              testID="debt-lent-charge"
              onPress={() => openPanel({ kind: 'lentCharge' })}
            />
          )}
        </View>
      )}

      {(panel?.kind === 'forgive' || panel?.kind === 'lentCharge') && (
        <Card>
          <Text style={title} accessibilityRole="header">
            {panel.kind === 'forgive' ? t('forgive.title') : t('lent.add')}
          </Text>
          <Text style={muted}>
            {panel.kind === 'forgive'
              ? t(`forgive.hint.${debt.direction}`, { name: detail.summary.counterparty })
              : t('lent.hint', { name: detail.summary.counterparty })}
          </Text>
          {panel.kind === 'forgive' && (
            <Text style={muted} testID="forgive-owed">
              {t('forgive.owedNow', {
                amount: money(detail.summary.outstandingMinor - unpaidCharges),
              })}
            </Text>
          )}
          {panel.kind === 'lentCharge' && (
            <ChoiceList
              label={t('lent.kind')}
              choices={CHARGE_KINDS.map((k) => ({ value: k, label: t(`inst.chargeKind.${k}`) }))}
              value={kind}
              onChange={(k) => setKind(k as DebtChargeKind)}
              testID="lent-kind"
            />
          )}
          <CurrencyAmountInput
            compact
            currency={debt.currency}
            label={panel.kind === 'forgive' ? t('forgive.amount') : t('lent.amount')}
            value={amount}
            onChange={setAmount}
            keyboardType="decimal-pad"
            testID="adjust-amount"
          />
          <Field
            label={panel.kind === 'forgive' ? t('forgive.reason') : t('lent.note')}
            value={reason}
            onChangeText={setReason}
            maxLength={200}
            testID="adjust-reason"
          />
          <DateTimeField
            hijri
            label={panel.kind === 'forgive' ? t('forgive.date') : t('lent.date')}
            value={localDateTime}
            onChange={setLocalDateTime}
            display={localDateTime.replace('T', ' ')}
          />
          {problem !== null && (
            <AlertText style={{ color: colors.expense }}>{t(debtMessageOf(problem))}</AlertText>
          )}
          <View style={styles.actions}>
            <Button
              label={panel.kind === 'forgive' ? t('forgive.save') : t('lent.save')}
              disabled={busy}
              testID="adjust-save"
              onPress={() => {
                const minor = amountOrProblem();
                if (minor === null) return;
                const at = when();
                if (at === null) {
                  setProblem('date');
                  return;
                }
                const text = reason.trim() === '' ? null : reason.trim();
                if (panel.kind === 'forgive') {
                  run(() => forgiveDebt(deps, active, debt, minor, text, at, key));
                } else {
                  run(() =>
                    addLentCharge(
                      deps,
                      active,
                      debt,
                      { kind, amountMinor: minor, note: text },
                      at,
                      key,
                    ),
                  );
                }
              }}
            />
            <Button kind="secondary" label={t('common.cancel')} onPress={() => setPanel(null)} />
          </View>
        </Card>
      )}

      {detail.lentCharges.length > 0 && (
        <Card>
          <Text style={title} accessibilityRole="header">
            {t('lent.title')}
          </Text>
          {detail.lentCharges.map((state) => {
            const c = state.charge;
            const waived = c.waives.reduce((sum, w) => sum + w.amountMinor, 0);
            const returns = detail.chargeReturns.find((r) => r.chargeId === c.id);
            const returned = returns?.returnedMinor ?? 0;
            const returnable = returns?.returnableMinor ?? 0;
            const status =
              c.status === 'void'
                ? 'cancelled'
                : state.unpaidMinor === 0
                  ? 'paid'
                  : state.paidMinor > 0
                    ? 'partlyPaid'
                    : 'unpaid';
            return (
              <View
                key={c.id}
                style={[styles.row, { borderColor: colors.border }]}
                testID={`lent-charge-row-${status}`}
              >
                <Text style={{ color: colors.text }}>
                  {t(`inst.chargeKind.${c.kind}`)} · {money(c.amountMinor)}
                </Text>
                <Text style={muted}>
                  {date(c.occurredLocalDate)} · {t(`lent.status.${status}`)}
                  {state.paidMinor > 0
                    ? ` · ${t('lent.paidOf', {
                        paid: money(state.paidMinor),
                        amount: money(state.amountMinor),
                      })}`
                    : ''}
                  {waived > 0 ? ` · ${t('lent.waived', { amount: money(waived) })}` : ''}
                  {returned > 0 ? ` · ${t('lent.returned', { amount: money(returned) })}` : ''}
                  {c.note ? ` · ${c.note}` : ''}
                </Text>
                {returnable > 0 && (
                  // ADR-049 (R11): a paid charge can be returned, also once the debt is closed.
                  <View style={styles.inline}>
                    <Button
                      kind="secondary"
                      size="compact"
                      label={t('chargeReturn.action')}
                      testID="charge-return-action"
                      onPress={() => router.push(chargeReturnRoute(debt.id, c.id))}
                    />
                  </View>
                )}
                {open && c.status === 'posted' && state.unpaidMinor > 0 && (
                  <View style={styles.inline}>
                    <Button
                      kind="secondary"
                      size="compact"
                      label={t('lent.correct')}
                      testID="lent-correct"
                      onPress={() =>
                        openPanel({
                          kind: 'correctCharge',
                          chargeId: c.id,
                          paidMinor: state.paidMinor,
                          occurredAt: c.occurredAt,
                        })
                      }
                    />
                    <Button
                      kind="secondary"
                      size="compact"
                      label={t('lent.waive')}
                      testID="lent-waive"
                      onPress={() =>
                        openPanel({
                          kind: 'waiveCharge',
                          chargeId: c.id,
                          unpaidMinor: state.unpaidMinor,
                        })
                      }
                    />
                    {state.paidMinor === 0 && (
                      <Button
                        kind="secondary"
                        size="compact"
                        label={t('lent.cancel')}
                        testID="lent-cancel"
                        onPress={() =>
                          confirm(
                            t('lent.cancel'),
                            t('lent.cancelConfirm', { amount: money(state.unpaidMinor) }),
                            () => voidLentCharge(deps, active, debt, c.id, deps.ids.newId()),
                          )
                        }
                      />
                    )}
                  </View>
                )}
              </View>
            );
          })}
        </Card>
      )}

      {(panel?.kind === 'correctCharge' || panel?.kind === 'waiveCharge') && (
        <Card>
          <Text style={title} accessibilityRole="header">
            {panel.kind === 'correctCharge' ? t('lent.correct') : t('lent.waive')}
          </Text>
          <Text style={muted}>
            {panel.kind === 'correctCharge'
              ? t('lent.correctHint', { amount: money(panel.paidMinor) })
              : t('lent.waiveHint')}
          </Text>
          <CurrencyAmountInput
            compact
            currency={debt.currency}
            label={t('lent.amount')}
            {...(panel.kind === 'waiveCharge'
              ? { hint: t('lent.waiveLeft', { amount: money(panel.unpaidMinor) }) }
              : {})}
            value={amount}
            onChange={setAmount}
            keyboardType="decimal-pad"
            testID="lent-dialog-amount"
          />
          {problem !== null && (
            <AlertText style={{ color: colors.expense }}>{t(debtMessageOf(problem))}</AlertText>
          )}
          <View style={styles.actions}>
            <Button
              label={t('common.save')}
              disabled={busy}
              testID="lent-dialog-save"
              onPress={() => {
                const minor = amountOrProblem();
                if (minor === null) return;
                if (panel.kind === 'correctCharge') {
                  const { chargeId, occurredAt } = panel;
                  run(() =>
                    correctLentCharge(deps, active, debt, chargeId, minor, { occurredAt }, key),
                  );
                } else {
                  const { chargeId } = panel;
                  run(() =>
                    waiveLentCharge(
                      deps,
                      active,
                      debt,
                      chargeId,
                      minor,
                      { occurredAt: new Date().toISOString() },
                      key,
                    ),
                  );
                }
              }}
            />
            <Button kind="secondary" label={t('common.cancel')} onPress={() => setPanel(null)} />
          </View>
        </Card>
      )}

      {detail.forgiveness.length > 0 && (
        <Card>
          <Text style={title} accessibilityRole="header">
            {t('forgive.history')}
          </Text>
          {detail.forgiveness.map((f) => (
            <View
              key={f.id}
              style={[styles.row, { borderColor: colors.border }]}
              testID={f.cancelledAt === null ? 'forgiveness-row' : 'forgiveness-row-cancelled'}
            >
              <Text style={{ color: colors.text }}>
                {date(f.occurredLocalDate)} · {money(f.amountMinor)}
              </Text>
              {(f.reason !== null || f.cancelledAt !== null) && (
                <Text style={muted}>
                  {f.reason ?? ''}
                  {f.reason !== null && f.cancelledAt !== null ? ' · ' : ''}
                  {f.cancelledAt !== null ? t('forgive.cancelled') : ''}
                </Text>
              )}
              {debt.status === 'posted' && f.cancelledAt === null && (
                <View style={styles.inline}>
                  <Button
                    kind="secondary"
                    size="compact"
                    label={t('forgive.cancel')}
                    testID="forgive-cancel"
                    onPress={() =>
                      confirm(
                        t('forgive.cancel'),
                        t('forgive.cancelConfirm', { amount: money(f.amountMinor) }),
                        () => cancelDebtForgiveness(deps, active, debt, f.id, deps.ids.newId()),
                      )
                    }
                  />
                </View>
              )}
            </View>
          ))}
        </Card>
      )}
      {problem !== null && panel === null && (
        <AlertText style={{ color: colors.expense }}>{t(debtMessageOf(problem))}</AlertText>
      )}

      {detail.refundsOffDebt.length > 0 && (
        <Card>
          <Text style={title} accessibilityRole="header">
            {t('returns.history')}
          </Text>
          {detail.refundsOffDebt.map((r) => (
            <Pressable
              key={r.refundId}
              accessibilityRole="link"
              testID="return-off-debt-row"
              onPress={() => router.push(detailRoute({ type: 'refund', id: r.refundId }))}
              style={[styles.row, { borderColor: colors.border }]}
            >
              <Text style={{ color: colors.text }}>
                {date(r.occurredLocalDate)} · {money(r.amountMinor)}
                {r.status === 'void' ? ` · ${t('tx.voided')}` : ''}
              </Text>
            </Pressable>
          ))}
        </Card>
      )}

      {detail.incomeReturns.length > 0 && (
        <Card>
          <Text style={title} accessibilityRole="header">
            {t('chargeReturn.history')}
          </Text>
          {detail.incomeReturns.map((r) => (
            <Pressable
              key={r.id}
              accessibilityRole="link"
              testID="charge-return-row"
              onPress={() => router.push(detailRoute({ type: 'refund', id: r.id }))}
              style={[styles.row, { borderColor: colors.border }]}
            >
              <Text style={{ color: colors.text }}>
                {date(r.occurredLocalDate)} · {money(r.amountMinor)}
                {r.status === 'void' ? ` · ${t('tx.voided')}` : ''}
              </Text>
              {r.note ? <Text style={muted}>{r.note}</Text> : null}
            </Pressable>
          ))}
        </Card>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  title: { fontSize: TYPE.label.size, fontWeight: '600' },
  actions: { marginTop: SPACE.md, gap: SPACE.sm },
  row: {
    marginTop: SPACE.sm,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    gap: 2,
  },
  inline: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.sm },
});
