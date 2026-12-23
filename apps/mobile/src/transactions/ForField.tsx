// EP-040 (ADR-028; Batch 11 D4, D5, D7) and EP-041 (D10) on Android: who an expense is for, and
// the card an income or expense was paid with, on S04. Both are links saved after the record;
// nothing posts. As on web.
import {
  forOnePerson,
  forRemainder,
  orderForPeople,
  sharePercentText,
  type CardChoice,
  type ForForm,
  type ForMode,
} from '@expense-planner/application';
import type { CurrencyCode, Person } from '@expense-planner/contracts';
import { cardLabel, formatAmount, toIsolatedText, personDisplayName } from '@expense-planner/ui';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { Field } from '../components/Field.tsx';
import { CurrencyAmountInput } from '../components/premium.tsx';
import { Text } from '../components/Text.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';

const SPLIT = '__split__';

/** A person's name in pickers: "Me" for the marked person, and "Archived" when archived. */
export function usePersonLabel(selfId: string | null) {
  const { language, t } = useLanguage();
  return (p: Pick<Person, 'id' | 'name' | 'archivedAt'>) => {
    const name = personDisplayName(p.name, p.id === selfId, language);
    return p.archivedAt !== null ? `${name} (${t('family.archived')})` : name;
  };
}

export function ForField({
  people,
  selfId,
  value,
  onChange,
  amountMinor,
  currency,
  error,
}: {
  people: readonly Person[];
  selfId: string | null;
  value: ForForm;
  onChange: (next: ForForm) => void;
  amountMinor: number | null;
  currency: CurrencyCode;
  error: string | null;
}) {
  const { t, language } = useLanguage();
  const colors = useTheme();
  const label = usePersonLabel(selfId);
  const ordered = orderForPeople(people, selfId);
  const single =
    value.lines.length === 1 && value.mode === 'percent' && value.lines[0]?.share === '100';
  const [splitting, setSplitting] = useState(value.lines.length > 0 && !single);
  const remainder = forRemainder(value, amountMinor, currency);
  const choose = (choice: string) => {
    if (choice === SPLIT) {
      setSplitting(true);
      const first = value.lines[0]?.personId ?? '';
      onChange({
        mode: 'percent',
        lines: [
          { personId: first, share: '' },
          { personId: '', share: '' },
        ],
      });
      return;
    }
    setSplitting(false);
    onChange(choice === '' ? { mode: 'percent', lines: [] } : forOnePerson(choice));
  };
  const setLine = (index: number, patch: Partial<ForForm['lines'][number]>) =>
    onChange({
      ...value,
      lines: value.lines.map((l, i) => (i === index ? { ...l, ...patch } : l)),
    });
  const remainderText =
    remainder === null
      ? ''
      : remainder === 0
        ? t('for.allShared')
        : value.mode === 'percent'
          ? t(remainder > 0 ? 'for.leftPercent' : 'for.overPercent', {
              n: sharePercentText(Math.abs(remainder)),
            })
          : `${t(remainder > 0 ? 'for.leftAmount' : 'for.overAmount')} ${toIsolatedText(
              formatAmount({ currency, amountMinor: Math.abs(remainder) }, language),
            )}`;
  return (
    <View style={styles.block} testID="for-field">
      <ChoiceList
        label={t('for.label')}
        choices={[
          { value: '', label: t('for.nobody') },
          ...ordered.map((p) => ({ value: p.id, label: label(p) })),
          { value: SPLIT, label: t('for.split') },
        ]}
        value={splitting ? SPLIT : (value.lines[0]?.personId ?? '')}
        onChange={choose}
        error={splitting ? null : error}
        testID="tx-for"
      />
      <Text style={{ color: colors.textMuted }}>{t('for.hint')}</Text>
      {splitting && (
        <View style={styles.block} testID="for-lines">
          <ChoiceList
            label={t('for.mode')}
            choices={[
              { value: 'percent', label: t('for.mode.percent') },
              { value: 'amount', label: t('for.mode.amount') },
            ]}
            value={value.mode}
            onChange={(mode) =>
              onChange({
                mode: mode as ForMode,
                lines: value.lines.map((l) => ({ ...l, share: '' })),
              })
            }
            testID="for-mode"
          />
          {value.lines.map((line, index) => {
            const n = String(index + 1);
            return (
              <Card key={index}>
                <View style={styles.block} testID={`for-line-${index}`}>
                  <ChoiceList
                    label={t('for.person', { n })}
                    choices={[
                      { value: '', label: t('for.choosePerson') },
                      ...ordered
                        .filter(
                          (p) =>
                            p.id === line.personId || !value.lines.some((l) => l.personId === p.id),
                        )
                        .map((p) => ({ value: p.id, label: label(p) })),
                    ]}
                    value={line.personId}
                    onChange={(personId) => setLine(index, { personId })}
                    testID={`for-person-${index}`}
                  />
                  {value.mode === 'percent' ? (
                    <Field
                      label={t('for.share.percent', { n, currency })}
                      value={line.share}
                      onChangeText={(share) => setLine(index, { share })}
                      keyboardType="numbers-and-punctuation"
                      ltr
                      testID={`for-share-${index}`}
                    />
                  ) : (
                    <CurrencyAmountInput
                      compact
                      currency={currency}
                      label={t('for.share.amount', { n, currency })}
                      value={line.share}
                      onChange={(share) => setLine(index, { share })}
                      keyboardType="numbers-and-punctuation"
                      testID={`for-share-${index}`}
                    />
                  )}
                  {value.lines.length > 2 && (
                    <Button
                      kind="secondary"
                      size="compact"
                      label={t('for.remove', { n })}
                      onPress={() =>
                        onChange({ ...value, lines: value.lines.filter((_, i) => i !== index) })
                      }
                      testID={`for-remove-${index}`}
                    />
                  )}
                </View>
              </Card>
            );
          })}
          {value.lines.length < ordered.length && (
            <Button
              kind="secondary"
              size="compact"
              label={t('for.addPerson')}
              onPress={() =>
                onChange({ ...value, lines: [...value.lines, { personId: '', share: '' }] })
              }
              testID="for-add"
            />
          )}
          <Text
            accessibilityLiveRegion="polite"
            style={{
              color: remainder !== null && remainder < 0 ? colors.expense : colors.textMuted,
            }}
            testID="for-remainder"
          >
            {remainderText}
          </Text>
          {error && (
            <Text accessibilityRole="alert" style={{ color: colors.expense }}>
              {error}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

/** The card of the chosen wallet (D10); an expired card warns when newly chosen. */
export function CardField({
  cards,
  walletId,
  value,
  initial,
  onChange,
  error,
}: {
  cards: readonly CardChoice[];
  walletId: string;
  value: string;
  initial: string;
  onChange: (cardId: string) => void;
  error: string | null;
}) {
  const { t, language } = useLanguage();
  const colors = useTheme();
  const own = cards.filter((c) => c.card.walletId === walletId);
  useEffect(() => {
    if (value !== '' && !own.some((c) => c.card.id === value)) onChange('');
  }, [value, own, onChange]);
  if (own.length === 0) return null;
  const chosen = own.find((c) => c.card.id === value);
  return (
    <View style={styles.block}>
      <ChoiceList
        label={t('card.paidWith')}
        choices={[
          { value: '', label: t('card.noCard') },
          ...own.map(({ card }) => ({ value: card.id, label: cardLabel(card, language) })),
        ]}
        value={value}
        onChange={onChange}
        error={error}
        testID="tx-card"
      />
      {chosen?.expired && value !== initial && chosen.card.expiryMonth !== null && (
        <Text style={{ color: colors.warning }} testID="card-expired">
          {t('card.expiredWarning', {
            date: `${String(chosen.card.expiryMonth).padStart(2, '0')}/${String(chosen.card.expiryYear)}`,
          })}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: 8, marginBottom: 12 },
});
