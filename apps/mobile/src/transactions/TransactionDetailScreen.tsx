import {
  entryDetail,
  sharePercentText,
  deletePurchase,
  voidEntry,
  voidTransferWithFeeRefunds,
  type EntryDetail,
  type EntryRef,
} from '@expense-planner/application';
import {
  MIN_TOUCH_TARGET,
  RADIUS,
  SPACE,
  TYPE,
  cardLabel,
  formatAmount,
  toIsolatedText,
  formatDateTime,
  formatLocalDate,
  translate,
  type CategoryLook,
  personDisplayName,
} from '@expense-planner/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { useCategoryLooks } from '../components/categoryLooks.ts';
import { CategoryIcon } from '../components/premium.tsx';
import { Screen } from '../components/Screen.tsx';
import { debtRoute, returnRoute } from '../debts/parts.ts';
import { ruleEditorRoute } from '../recurring/parts.ts';
import { merchantRoute } from '../merchants/parts.ts';
import { assetRoute } from '../assets/parts.ts';
import { RecordConflicts } from '../sync/ConflictReview.tsx';
import { NewerVersionNotice } from '../sync/NewerVersionNotice.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { UnsavedLinksNotice } from './UnsavedLinksNotice.tsx';
import { useDates } from '../language/useDates.ts';
import { useTheme } from '../theme/useTheme.ts';
import { ErrorText } from '../wallets/parts.tsx';
import {
  TX_MESSAGES,
  detailRoute,
  editorRoute,
  incomeReturnRoute,
  receiptRoute,
  refundRoute,
  txProblemOf,
  type TxProblem,
} from './parts.ts';
import { PhotosSection } from '../photos/Photos.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { LabelFacts } from '../tags/LabelFacts.tsx';

/** S05 transaction detail (EP-010). */
export function TransactionDetailScreen({ entry }: { entry: EntryRef }) {
  const { active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['transactions', 'detail', entry.type, entry.id],
    queryFn: () => entryDetail(active, entry),
  });
  if (detail.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (detail.isError) {
    return (
      <Screen title={t('screen.S05')} testID="screen-S05">
        <ScreenError
          message={t(TX_MESSAGES[txProblemOf(detail.error)])}
          onRetry={() => void detail.refetch()}
        />
      </Screen>
    );
  }
  return <DetailView detail={detail.data} entry={entry} />;
}

function DetailView({ detail, entry }: { detail: EntryDetail; entry: EntryRef }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  // At large text the amount takes the amount size, so its currency never splits.
  const large = useWindowDimensions().fontScale >= 1.3;
  const router = useRouter();
  const queryClient = useQueryClient();
  const [problem, setProblem] = useState<TxProblem | null>(null);
  const [auditOpen, setAuditOpen] = useState(false);
  const record = detail.type === 'transfer' ? detail.transfer : detail.transaction;
  const when = (instant: string) => formatDateTime(instant, record.occurredTz, language, dates);
  const isFee = detail.type === 'transaction' && detail.feeOfTransferId !== null;
  // EP-016: a debt payment's interest changes only through its payment (ADR-021).
  const interestDebtId = detail.type === 'transaction' ? detail.interestOfDebtId : null;
  // EP-038: a financed purchase or a debt charge changes through its debt (plan, section 5).
  const financedDebtId = detail.type === 'transaction' ? detail.financedByDebtId : null;
  const chargeDebtId = detail.type === 'transaction' ? detail.chargeOfDebtId : null;
  const changeable = !detail.voided && !isFee && interestDebtId === null && chargeDebtId === null;
  const deletable = changeable && financedDebtId === null;
  // ADR-025: the user confirms that the fee's refunds are deleted with the transfer.
  const withFeeRefunds = detail.type === 'transfer' && (detail.feeRefunds?.refundedMinor ?? 0) > 0;
  const refunds = detail.type === 'transaction' ? detail.refunds : null;
  // EP-017: the receipt, and the purchase a payment belongs to (D9, D10).
  const receipt = detail.type === 'transaction' ? detail.receipt : null;
  const purchase = detail.type === 'transaction' ? detail.purchase : null;
  const isExpense = detail.type === 'transaction' && detail.transaction.kind === 'expense';
  // Whole purchase is refused while a payment has an active refund; then only this payment.
  const purchaseChoice = purchase !== null && purchase.liveCount > 1 && !purchase.hasRefunds;
  // ADR-050 (EP-116): what was returned of an income.
  const incomeReturns = detail.type === 'transaction' ? detail.incomeReturns : null;
  const title =
    detail.type === 'transfer'
      ? t('tx.type.transfer')
      : t(detail.transaction.kind === 'income' ? 'tx.type.income' : 'tx.type.expense');

  const looks = useCategoryLooks();
  // The category's icon and S11 colour; a transfer, or a category not found, gets a type icon.
  const look: CategoryLook | undefined =
    detail.type === 'transaction' && detail.category
      ? looks.get(detail.category.category.id)
      : undefined;
  const icon =
    look?.icon ??
    (detail.type === 'transfer'
      ? 'transfer'
      : detail.transaction.kind === 'income'
        ? 'income'
        : 'expense');
  // EP-048: a split shows "Split" under its type, and its lines below.
  const split = detail.type === 'transaction' ? detail.split : null;
  const subtitle =
    detail.type === 'transfer'
      ? `${detail.source?.name ?? '—'} → ${detail.destination?.name ?? '—'}`
      : split
        ? t('txlist.split')
        : (detail.category?.fullName ?? null);

  const fact = (label: string, value: React.ReactNode, testID?: string) => (
    <View style={styles.fact} key={label} {...(testID ? { testID } : {})}>
      <Text style={[styles.caption, { color: colors.textMuted }]}>{label}</Text>
      {typeof value === 'string' ? <Text style={{ color: colors.text }}>{value}</Text> : value}
    </View>
  );

  const confirmDelete = () =>
    Alert.alert(
      translate(language, 'tx.delete'),
      translate(
        language,
        withFeeRefunds
          ? 'refund.voidTransferConfirm'
          : purchaseChoice
            ? 'purchase.deleteChoice'
            : 'tx.deleteConfirm',
      ),
      [
        { text: translate(language, 'common.cancel'), style: 'cancel' },
        // EP-017 (D9): the whole purchase, voided in one command.
        ...(purchaseChoice
          ? [
              {
                text: translate(language, 'purchase.deleteAll'),
                style: 'destructive' as const,
                onPress: () => {
                  setProblem(null);
                  deletePurchase(
                    deps,
                    active,
                    purchase.group.id,
                    purchase.group.version,
                    deps.ids.newId(),
                  ).catch((e: unknown) => setProblem(txProblemOf(e)));
                },
              },
            ]
          : []),
        {
          text: translate(language, purchaseChoice ? 'purchase.deleteThis' : 'tx.delete'),
          style: 'destructive',
          onPress: () => {
            setProblem(null);
            (withFeeRefunds
              ? voidTransferWithFeeRefunds(deps, active, detail.transfer, deps.ids.newId())
              : voidEntry(deps, active, detail, deps.ids.newId())
            ).catch((e: unknown) => setProblem(txProblemOf(e)));
          },
        },
      ],
    );

  return (
    <Screen title={title} testID="screen-S05">
      <View style={styles.badges}>
        {detail.edited && (
          <Text style={[styles.badge, { color: colors.textMuted, borderColor: colors.border }]}>
            {t('tx.edited')}
          </Text>
        )}
        {detail.voided && (
          <Text style={[styles.badge, { color: colors.expense, borderColor: colors.expense }]}>
            {t('tx.voided')}
          </Text>
        )}
      </View>
      <RecordConflicts
        id={detail.type === 'transfer' ? detail.transfer.id : detail.transaction.id}
      />
      <NewerVersionNotice
        id={detail.type === 'transfer' ? detail.transfer.id : detail.transaction.id}
      />
      {detail.type === 'transaction' && (
        <UnsavedLinksNotice transactionId={detail.transaction.id} />
      )}
      {/* Batch 2: the record at a glance, then its facts (spec 5.8). */}
      <Card>
        <View style={styles.hero}>
          <CategoryIcon icon={icon} colorKey={look?.key} size={48} />
          <View style={styles.heroText}>
            {subtitle !== null && (
              <Text style={[styles.subtitle, { color: colors.text }]}>{subtitle}</Text>
            )}
          </View>
        </View>
        <View testID="detail-amount">
          {detail.type === 'transfer' ? (
            <AmountText
              size={large ? 'amount' : 'hero'}
              fill
              money={{
                currency: detail.transfer.sourceCurrency,
                amountMinor: detail.transfer.sourceAmountMinor,
              }}
            />
          ) : (
            <AmountText
              size={large ? 'amount' : 'hero'}
              fill
              money={{
                currency: detail.transaction.currency,
                amountMinor: detail.transaction.amountMinor,
              }}
              kind={detail.transaction.kind}
            />
          )}
        </View>
      </Card>
      <Card>
        {detail.type === 'transfer' ? (
          <>
            {fact(t('tx.source'), detail.source?.name ?? '—')}
            {fact(t('tx.destination'), detail.destination?.name ?? '—')}
            {detail.transfer.sourceCurrency !== detail.transfer.destinationCurrency &&
              fact(
                t('tx.received'),
                <AmountText
                  money={{
                    currency: detail.transfer.destinationCurrency,
                    amountMinor: detail.transfer.destinationAmountMinor,
                  }}
                />,
              )}
            {detail.transfer.rate &&
              fact(
                t('tx.type.transfer'),
                t('tx.rate', {
                  from: detail.transfer.sourceCurrency,
                  rate: detail.transfer.rate,
                  to: detail.transfer.destinationCurrency,
                }),
                'detail-rate',
              )}
            {detail.fee &&
              fact(
                t('tx.fee'),
                <AmountText
                  money={{ currency: detail.fee.currency, amountMinor: detail.fee.amountMinor }}
                />,
              )}
          </>
        ) : (
          <>
            {fact(t('tx.wallet'), detail.wallet?.name ?? '—')}
            {split
              ? fact(
                  t('tx.split.facts'),
                  <View style={styles.splitLines}>
                    {split.map((line, i) => (
                      <View key={i} testID={`split-fact-${i}`} style={styles.splitLine}>
                        <View style={styles.splitRow}>
                          <Text style={[styles.splitName, { color: colors.text }]}>
                            {line.category?.fullName ?? t('txlist.noCategory')}
                          </Text>
                          <AmountText
                            money={{
                              currency: detail.transaction.currency,
                              amountMinor: line.amountMinor,
                            }}
                            size="body"
                          />
                        </View>
                        {line.note !== null && (
                          <Text style={{ color: colors.textMuted }}>{line.note}</Text>
                        )}
                      </View>
                    ))}
                  </View>,
                  'split-facts',
                )
              : fact(t('tx.category'), detail.category?.fullName ?? '—')}
            {detail.transaction.priority &&
              fact(t('tx.priority'), t(`priority.${detail.transaction.priority}`))}
            {!detail.transaction.affectsBalance && fact(t('tx.exclude'), t('tx.excluded'))}
            {detail.person &&
              fact(
                t('tx.person.with'),
                personDisplayName(detail.person.name, detail.personIsSelf, language),
              )}
            <LabelFacts tags={detail.tags} event={detail.event} />
            {/* EP-045 (ADR-053): its merchant, opening S31. */}
            {detail.merchant &&
              fact(
                t('detail.merchant'),
                <Pressable
                  accessibilityRole="link"
                  onPress={() => router.push(merchantRoute(detail.merchant!.id))}
                  style={styles.factLink}
                  testID="detail-merchant"
                >
                  <Text style={{ color: colors.link }}>{detail.merchant.name}</Text>
                </Pressable>,
              )}
            {/* EP-042 (A7): the asset it is for, opening S33. */}
            {detail.asset &&
              fact(
                t('tx.asset'),
                <Pressable
                  accessibilityRole="link"
                  onPress={() => router.push(assetRoute(detail.asset!.id))}
                  style={styles.factLink}
                  testID="detail-asset"
                >
                  <Text style={{ color: colors.link }}>{detail.asset.name}</Text>
                </Pressable>,
              )}
            {/* EP-040: who it is for, with each part; Needs review never rescales (D7). */}
            {detail.forShares.length > 0 &&
              fact(
                t('for.facts'),
                <View testID="for-facts">
                  {detail.forShares.map((share) => (
                    <Text key={share.personId} style={{ color: colors.text }}>
                      {`${personDisplayName(share.name, share.isSelf, language)}${
                        share.archived ? ` (${t('family.archived')})` : ''
                      }${share.shareBp !== null ? ` · ${sharePercentText(share.shareBp)}%` : ''} · ${toIsolatedText(
                        formatAmount(
                          { currency: detail.transaction.currency, amountMinor: share.partMinor },
                          language,
                        ),
                      )}`}
                    </Text>
                  ))}
                  {detail.forStatus === 'needsReview' && (
                    <View testID="for-needs-review">
                      <Text style={{ color: colors.warning }}>
                        {`${t('for.needsReview')} ${toIsolatedText(
                          formatAmount(
                            {
                              currency: detail.transaction.currency,
                              amountMinor: detail.unallocatedMinor,
                            },
                            language,
                          ),
                        )}`}
                      </Text>
                      {detail.transaction.status === 'posted' && (
                        <Button
                          kind="secondary"
                          size="compact"
                          label={t('for.fix')}
                          onPress={() =>
                            router.push(
                              editorRoute({
                                action: 'edit',
                                ref: { type: 'transaction', id: detail.transaction.id },
                              }),
                            )
                          }
                          testID="for-fix"
                        />
                      )}
                    </View>
                  )}
                </View>,
                'for-facts-row',
              )}
            {detail.card &&
              fact(t('card.paidWith.fact'), cardLabel(detail.card, language), 'card-fact')}
          </>
        )}
        {fact(t('tx.dateTime'), when(record.occurredAt))}
        {record.note !== null && fact(t('tx.note'), record.note)}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: auditOpen }}
          testID="tx-audit-toggle"
          onPress={() => setAuditOpen(!auditOpen)}
          style={styles.auditToggle}
        >
          <Text style={{ color: colors.text, fontWeight: '700' }}>{t('tx.audit')}</Text>
          <Text style={{ color: colors.text }}>{auditOpen ? '▾' : '▸'}</Text>
        </Pressable>
        {auditOpen && (
          <>
            {fact(t('tx.created'), when(record.createdAt))}
            {detail.edited && fact(t('tx.updated'), when(record.updatedAt))}
            {fact(t('tx.sync'), t('tx.localOnly'))}
          </>
        )}
      </Card>

      {receipt && (
        <Card>
          <View testID="receipt-card" style={styles.receipt}>
            <Text style={{ color: colors.text, fontWeight: '700' }} accessibilityRole="header">
              {t('receipt.title')}
            </Text>
            <Text style={{ color: colors.text }}>
              {receipt.merchantName !== null ? `${receipt.merchantName} · ` : ''}
              {t('receipt.items', { n: String(receipt.itemCount) })}
            </Text>
            <Text
              style={{ color: receipt.state === 'needsReview' ? colors.expense : colors.textMuted }}
              testID="receipt-card-state"
            >
              {t(`receipt.state.${receipt.state}`)}
            </Text>
            {receipt.state === 'needsReview' && (
              <Text style={[styles.caption, { color: colors.textMuted }]}>
                {t('receipt.needsReviewHint')}
              </Text>
            )}
            <Button
              kind="secondary"
              size="compact"
              label={t('receipt.open')}
              testID="receipt-open"
              onPress={() => router.push(receiptRoute(record.id))}
            />
          </View>
        </Card>
      )}

      {purchase && detail.type === 'transaction' && (
        <Card>
          <View testID="purchase-section" style={styles.receipt}>
            <Text style={{ color: colors.text, fontWeight: '700' }} accessibilityRole="header">
              {t('purchase.section', {
                n: String(purchase.position),
                count: String(purchase.payments.length),
              })}
            </Text>
            {purchase.payments.map((p) => {
              const own = p.transaction.id === record.id;
              const label = `${p.walletName}${own ? ` (${t('purchase.thisPayment')})` : ''}${
                p.transaction.status === 'void' ? ` · ${t('tx.voided')}` : ''
              }`;
              return (
                <View key={p.transaction.id} style={styles.splitRow} testID="purchase-payment">
                  {own ? (
                    <Text style={[styles.splitName, { color: colors.text }]}>{label}</Text>
                  ) : (
                    <Button
                      kind="secondary"
                      size="compact"
                      label={label}
                      onPress={() =>
                        router.push(detailRoute({ type: 'transaction', id: p.transaction.id }))
                      }
                    />
                  )}
                  <AmountText
                    money={{
                      currency: p.transaction.currency,
                      amountMinor: p.transaction.amountMinor,
                    }}
                  />
                </View>
              );
            })}
            {purchase.deleted && (
              <View testID="purchase-deleted">
                <Text style={{ color: colors.text, fontWeight: '700' }}>
                  {t('purchase.deleted')}
                </Text>
                <Text style={{ color: colors.textMuted }}>{t('purchase.deletedHint')}</Text>
              </View>
            )}
            {purchase.deleted
              ? fact(
                  t('purchase.deletedOriginal'),
                  <AmountText
                    money={{
                      currency: detail.transaction.currency,
                      amountMinor: purchase.deletedOriginalMinor,
                    }}
                  />,
                  'purchase-deleted-original',
                )
              : fact(
                  t('purchase.original'),
                  <AmountText
                    money={{
                      currency: detail.transaction.currency,
                      amountMinor: purchase.originalMinor,
                    }}
                  />,
                  'purchase-original',
                )}
            {!purchase.deleted &&
              purchase.refundedMinor > 0 &&
              fact(
                t('purchase.refunded'),
                <AmountText
                  money={{
                    currency: detail.transaction.currency,
                    amountMinor: purchase.refundedMinor,
                  }}
                />,
              )}
            {!purchase.deleted &&
              purchase.refundedMinor > 0 &&
              fact(
                t('purchase.net'),
                <AmountText
                  money={{ currency: detail.transaction.currency, amountMinor: purchase.netMinor }}
                />,
                'purchase-net',
              )}
          </View>
        </Card>
      )}

      <PhotosSection subject={{ kind: detail.type, id: record.id }} />

      {refunds && refunds.refunds.length > 0 && (
        <View testID="refund-summary">
          <Card>
            <Text style={{ color: colors.text, fontWeight: '700' }}>{t('refund.section')}</Text>
            {fact(
              t('refund.refunded'),
              <AmountText
                money={{ currency: refunds.currency, amountMinor: refunds.refundedMinor }}
              />,
              'refunded',
            )}
            {fact(
              t('refund.refundable'),
              <AmountText
                money={{ currency: refunds.currency, amountMinor: refunds.refundableMinor }}
              />,
              'refundable',
            )}
            {refunds.refunds.map((r) => (
              <Pressable
                key={r.id}
                accessibilityRole="link"
                testID="refund-row"
                onPress={() => router.push(detailRoute({ type: 'refund', id: r.id }))}
                style={styles.auditToggle}
              >
                <Text style={{ color: colors.text }}>
                  {`${t('tx.type.refund')} · ${formatLocalDate(r.occurredLocalDate, language, dates)}${
                    r.againstDebtId !== undefined ? ` · ${t('refund.offDebt')}` : ''
                  }${r.status === 'void' ? ` · ${t('tx.voided')}` : ''}`}
                </Text>
                <AmountText money={{ currency: r.currency, amountMinor: r.amountMinor }} />
              </Pressable>
            ))}
          </Card>
        </View>
      )}

      {incomeReturns && incomeReturns.returns.length > 0 && (
        <View testID="income-return-summary">
          <Card>
            <Text style={{ color: colors.text, fontWeight: '700' }}>
              {t('incomeReturn.section')}
            </Text>
            {fact(
              t('incomeReturn.returned'),
              <AmountText
                money={{
                  currency: incomeReturns.currency,
                  amountMinor: incomeReturns.returnedMinor,
                }}
              />,
              'income-returned',
            )}
            {fact(
              t('incomeReturn.returnable'),
              <AmountText
                money={{
                  currency: incomeReturns.currency,
                  amountMinor: incomeReturns.returnableMinor,
                }}
              />,
              'income-returnable',
            )}
            {incomeReturns.returns.map((r) => (
              <Pressable
                key={r.id}
                accessibilityRole="link"
                testID="income-return-row"
                onPress={() => router.push(detailRoute({ type: 'refund', id: r.id }))}
                style={styles.auditToggle}
              >
                <Text style={{ color: colors.text }}>
                  {`${t('history.incomeTxReturn')} · ${formatLocalDate(r.occurredLocalDate, language, dates)}${
                    r.status === 'void' ? ` · ${t('tx.voided')}` : ''
                  }`}
                </Text>
                <AmountText money={{ currency: r.currency, amountMinor: r.amountMinor }} />
              </Pressable>
            ))}
          </Card>
        </View>
      )}

      {isFee && detail.type === 'transaction' && detail.feeOfTransferId && (
        <View style={styles.actions}>
          <Text style={{ color: colors.textMuted }}>{t('tx.feeOf')}</Text>
          <Button
            kind="secondary"
            size="compact"
            label={t('tx.openTransfer')}
            onPress={() =>
              router.push(detailRoute({ type: 'transfer', id: detail.feeOfTransferId! }))
            }
          />
        </View>
      )}

      {(financedDebtId ?? chargeDebtId) !== null && (
        <View
          style={styles.actions}
          testID={financedDebtId ? 'financed-by-debt' : 'charge-of-debt'}
        >
          <Text style={{ color: colors.textMuted }}>
            {financedDebtId ? t('inst.financedBadge') : t('inst.chargeBadge')}
          </Text>
          <Button
            kind="secondary"
            size="compact"
            label={t('inst.openDebt')}
            testID="tx-open-debt"
            onPress={() => router.push(debtRoute((financedDebtId ?? chargeDebtId)!))}
          />
        </View>
      )}

      {interestDebtId !== null && (
        <View style={styles.actions} testID="interest-of-debt">
          <Text style={{ color: colors.textMuted }}>{t('tx.interestOf')}</Text>
          <Button
            kind="secondary"
            size="compact"
            label={t('debt.open')}
            onPress={() => router.push(debtRoute(interestDebtId))}
          />
        </View>
      )}

      {problem === 'conflict' ? (
        <Card>
          <ErrorText text={t('tx.error.conflict')} />
          <Button
            kind="secondary"
            size="compact"
            label={t('startup.reloadAction')}
            onPress={() => {
              setProblem(null);
              void queryClient.invalidateQueries({ queryKey: ['transactions'] });
            }}
          />
        </Card>
      ) : (
        problem !== null && <ErrorText text={t(TX_MESSAGES[problem])} />
      )}

      <View style={styles.actions}>
        {changeable && (
          <Button
            kind="secondary"
            size="compact"
            label={t('tx.edit')}
            onPress={() => router.push(editorRoute({ action: 'edit', ref: entry }))}
          />
        )}
        {/* EP-017 (D9): a payment of a purchase is not duplicated as a purchase. */}
        {!purchase && (
          <Button
            kind="secondary"
            size="compact"
            label={t('tx.duplicate')}
            onPress={() => router.push(editorRoute({ action: 'duplicate', ref: entry }))}
          />
        )}
        {isExpense && !receipt && !detail.voided && (
          <Button
            kind="secondary"
            size="compact"
            label={t('receipt.add')}
            testID="receipt-add"
            onPress={() => router.push(receiptRoute(record.id))}
          />
        )}
        {/* EP-048 (D6): a split cannot become a recurring rule, which keeps one category. */}
        {!(
          detail.type === 'transaction' &&
          (detail.feeOfTransferId || detail.split || detail.purchase)
        ) &&
          interestDebtId === null &&
          financedDebtId === null &&
          chargeDebtId === null && (
            <Button
              kind="secondary"
              size="compact"
              label={t('rec.make')}
              testID="tx-make-recurring"
              onPress={() => router.push(ruleEditorRoute({ entry }))}
            />
          )}
        {/* ADR-048: a financed purchase is refunded only through its Return (D2). */}
        {refunds &&
          !detail.voided &&
          refunds.refundableMinor > 0 &&
          (financedDebtId !== null ? (
            <Button
              kind="secondary"
              size="compact"
              label={t('return.action')}
              testID="tx-return"
              onPress={() => router.push(returnRoute(record.id))}
            />
          ) : (
            <Button
              kind="secondary"
              size="compact"
              label={t('refund.add')}
              testID="tx-refund"
              onPress={() => router.push(refundRoute(record.id))}
            />
          ))}
        {/* ADR-050 (EP-116): a payment's charge income is returned from its debt (P2). */}
        {incomeReturns &&
          incomeReturns.returnable &&
          !detail.voided &&
          incomeReturns.returnableMinor > 0 && (
            <Button
              kind="secondary"
              size="compact"
              label={t('incomeReturn.action')}
              testID="tx-income-return"
              onPress={() => router.push(incomeReturnRoute(record.id))}
            />
          )}
        {deletable && (
          <Button kind="secondary" size="compact" label={t('tx.delete')} onPress={confirmDelete} />
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  factLink: { minHeight: 48, justifyContent: 'center' },
  // The lines wrap below the label and take the full width.
  splitLines: { gap: 8, flexBasis: '100%' },
  splitLine: { gap: 2 },
  splitRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    columnGap: 12,
  },
  splitName: { flexShrink: 1 },
  receipt: { gap: 8 },
  auditToggle: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  // A long value (a date at large text) moves under its label instead of running off the card.
  fact: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    columnGap: SPACE.md,
  },
  badges: { flexDirection: 'row', gap: SPACE.sm },
  hero: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  heroText: { flex: 1, minWidth: 0, gap: SPACE.xs },
  subtitle: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight, fontWeight: '600' },
  badge: {
    paddingHorizontal: SPACE.sm,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    fontSize: TYPE.caption.size,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACE.sm,
    marginTop: SPACE.lg,
  },
});
