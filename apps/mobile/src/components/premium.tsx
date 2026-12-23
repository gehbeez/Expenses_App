// Premium Fintech components for Android (EP-088, ADR-040; contracts in
// docs/design/PREMIUM_FINTECH_COMPONENTS.md). The same contracts as the web components, built
// natively (ADR-035). Presentational only: every figure comes from the caller; chart shares
// are display-only.
import type { Money } from '@expense-planner/contracts';
import {
  CHART_COLORS,
  ELEVATION,
  MIN_TOUCH_TARGET,
  RADIUS,
  SPACE,
  TYPE,
  categoryColorStyle,
  categoryTintIndex,
  type CategoryStyleKey,
  type IconName,
} from '@expense-planner/ui';
import type { ReactNode } from 'react';
import {
  Animated,
  I18nManager,
  Pressable,
  StyleSheet,
  useColorScheme,
  useWindowDimensions,
  View,
  type TextInputProps,
} from 'react-native';
import { useEntrance } from './motion.ts';
import Svg, { Circle } from 'react-native-svg';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { AmountText } from './AmountText.tsx';
import { Icon } from './Icon.tsx';
import { Text, TextInput } from './Text.tsx';
import { useAnnounce } from './useAnnounce.ts';

function useScheme(): 'light' | 'dark' {
  return useColorScheme() === 'dark' ? 'dark' : 'light';
}

/** Whole-percent shares of a total that add up to 100 (largest remainder), for display. */
export function sharesOf(values: readonly number[]): number[] {
  const total = values.reduce((sum, v) => sum + Math.max(0, v), 0);
  if (total === 0) return values.map(() => 0);
  const raw = values.map((v) => (Math.max(0, v) * 100) / total);
  const floors = raw.map(Math.floor);
  let left = 100 - floors.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (left <= 0) break;
    floors[i] = (floors[i] ?? 0) + 1;
    left -= 1;
  }
  return floors;
}

/**
 * A category badge: its icon in its colour (ADR-040, point 5). `colorKey` comes from
 * `categoryLook` (the S11 colour, the main category's, or the icon tint).
 */
export function CategoryIcon({
  icon,
  colorKey,
  size = 40,
  label,
}: {
  icon: IconName;
  colorKey?: CategoryStyleKey | undefined;
  size?: number;
  label?: string | undefined;
}) {
  const tint = categoryColorStyle(colorKey ?? `t${categoryTintIndex(icon)}`, useScheme());
  return (
    <View
      style={[
        styles.badge,
        { width: size, height: size, backgroundColor: tint.bg, borderRadius: RADIUS.pill },
      ]}
    >
      <Icon name={icon} size={Math.round(size / 2)} color={tint.fg} label={label} />
    </View>
  );
}

export function PremiumBalanceCard({
  label,
  money,
  period,
  icon = 'wallet',
  compact = false,
  amountTestID,
  labelTestID,
  children,
}: {
  label: string;
  money: Money;
  period?: string;
  icon?: IconName;
  labelTestID?: string;
  /** A smaller figure, for large text sizes (EP-025). */
  compact?: boolean;
  amountTestID?: string | undefined;
  children?: ReactNode;
}) {
  const colors = useTheme();
  return (
    <View style={[styles.hero, { backgroundColor: colors.hero, shadowColor: colors.shadow }]}>
      <View style={styles.heroHead}>
        <View style={styles.flex}>
          <Text
            style={[styles.heroLabel, { color: colors.onHeroMuted }]}
            {...(labelTestID ? { testID: labelTestID } : {})}
          >
            {label}
          </Text>
          <View {...(amountTestID ? { testID: amountTestID } : {})}>
            <AmountText money={money} size={compact ? 'cardTitle' : 'hero'} color={colors.onHero} />
          </View>
          {period && (
            <Text style={[styles.heroLabel, { color: colors.onHeroMuted }]}>{period}</Text>
          )}
        </View>
        <View style={[styles.heroIcon, { borderColor: colors.heroAccent }]}>
          <Icon name={icon} size={22} color={colors.heroAccent} />
        </View>
      </View>
      {children && <View style={styles.heroFacts}>{children}</View>}
    </View>
  );
}

/** Small labelled figures under a balance card's main figure (Batch 1: S06, S07, S08). */
export function BalanceLines({
  lines,
}: {
  lines: readonly { label: string; money: Money; testID?: string }[];
}) {
  const colors = useTheme();
  const large = useWindowDimensions().fontScale >= 1.3;
  return (
    <View style={[styles.balanceLines, { borderTopColor: 'rgba(255,255,255,0.12)' }]}>
      {lines.map((line) => (
        <View
          key={line.label}
          style={[styles.balanceLine, large && styles.balanceLineFull]}
          {...(line.testID ? { testID: line.testID } : {})}
        >
          <Text style={[styles.caption, { color: colors.onHeroMuted }]}>{line.label}</Text>
          <AmountText money={line.money} size="label" color={colors.onHero} fill />
        </View>
      ))}
    </View>
  );
}

export function FinancialSummaryCard({
  label,
  money,
  tone = 'neutral',
  onHero = false,
}: {
  label: string;
  money: Money;
  tone?: 'income' | 'expense' | 'neutral';
  /** Drawn on the navy balance card. */
  onHero?: boolean;
}) {
  const colors = useTheme();
  const icon: IconName = tone === 'income' ? 'income' : tone === 'expense' ? 'expense' : 'money';
  const iconBg =
    tone === 'income'
      ? colors.incomeSoft
      : tone === 'expense'
        ? colors.expenseSoft
        : colors.accentSoft;
  const iconFg =
    tone === 'income' ? colors.income : tone === 'expense' ? colors.expense : colors.accentText;
  return (
    <View
      style={[
        styles.summary,
        onHero
          ? { backgroundColor: 'rgba(255,255,255,0.08)', borderColor: 'rgba(255,255,255,0.12)' }
          : { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      {/* Icon beside the label and the amount on its own line, so the amount has the
          card's full width (an Arabic amount wrapped beside the icon, Phase 2C). */}
      <View style={styles.summaryHead}>
        <View style={[styles.summaryIcon, { backgroundColor: iconBg }]}>
          <Icon name={icon} size={14} color={iconFg} />
        </View>
        <Text
          style={[
            styles.caption,
            styles.flex,
            { color: onHero ? colors.onHeroMuted : colors.textMuted },
          ]}
        >
          {label}
        </Text>
      </View>
      <View>
        <AmountText
          money={money}
          size="cardTitle"
          color={onHero ? colors.onHero : undefined}
          fill
        />
      </View>
    </View>
  );
}

export function TransactionListItem({
  icon,
  colorKey,
  title,
  meta,
  money,
  kind,
  onPress,
  recurring = false,
  transfer = false,
  voided = false,
  status,
  marks,
  note,
  role = 'button',
  children,
  testID,
}: {
  icon: IconName;
  colorKey?: CategoryStyleKey | undefined;
  title: string;
  meta?: string;
  /** Written marks (S03, PR 2E), each with its own test id; never colour alone. */
  marks?: readonly { label: string; testID?: string; tone?: 'expense' | 'warning' }[];
  /** One line of the record's note. */
  note?: string | null;
  /** S07 rows open a record: they are links (EP-009 tests); others act as buttons. */
  role?: 'button' | 'link';
  /** More lines under the meta line, such as S07's "Balance after". */
  children?: ReactNode;
  money: Money;
  kind?: 'income' | 'expense';
  onPress?: () => void;
  recurring?: boolean;
  transfer?: boolean;
  voided?: boolean;
  status?: string;
  testID?: string;
}) {
  const colors = useTheme();
  const { t } = useLanguage();
  // Large text (Batch 1): the amount moves under the title and takes the text column's width.
  // Beside the title, capped at half the row, a long amount broke inside its currency.
  const large = useWindowDimensions().fontScale >= 1.3;
  const amount = (
    <AmountText
      money={money}
      kind={transfer ? undefined : kind}
      size="body"
      showKind={false}
      color={voided ? colors.textMuted : undefined}
      fill={large}
    />
  );
  const body = (
    <>
      {transfer ? (
        <CategoryIcon icon="transfer" colorKey="t7" />
      ) : (
        <CategoryIcon icon={icon} colorKey={colorKey} />
      )}
      <View style={styles.flex}>
        <Text
          style={[
            styles.rowTitle,
            { color: voided ? colors.textMuted : colors.text },
            voided && styles.struck,
          ]}
        >
          {title}
        </Text>
        <View style={styles.metaRow}>
          {status && (
            <Text style={[styles.caption, styles.bold, { color: colors.text }]}>{status}</Text>
          )}
          {recurring && (
            <View style={styles.flag}>
              <Icon name="recurring" size={12} color={colors.textMuted} />
              <Text style={[styles.caption, styles.bold, { color: colors.textMuted }]}>
                {t('ds.recurring')}
              </Text>
            </View>
          )}
          {marks?.map((mark) => (
            <Text
              key={mark.label}
              {...(mark.testID ? { testID: mark.testID } : {})}
              style={[
                styles.caption,
                styles.bold,
                {
                  color: mark.tone === 'expense' ? colors.expense : colors.text,
                  ...(mark.tone === 'warning'
                    ? { borderStartWidth: 3, borderColor: colors.warning, paddingStart: SPACE.xs }
                    : {}),
                },
              ]}
            >
              {mark.label}
            </Text>
          ))}
          {meta && <Text style={[styles.caption, { color: colors.textMuted }]}>{meta}</Text>}
        </View>
        {note ? (
          <Text numberOfLines={1} style={[styles.caption, { color: colors.textMuted }]}>
            {note}
          </Text>
        ) : null}
        {children}
        {large && amount}
      </View>
      {!large && <View style={styles.rowAmount}>{amount}</View>}
    </>
  );
  return onPress ? (
    <Pressable
      accessibilityRole={role}
      onPress={onPress}
      style={styles.row}
      {...(testID ? { testID } : {})}
    >
      {body}
    </Pressable>
  ) : (
    <View style={styles.row} {...(testID ? { testID } : {})}>
      {body}
    </View>
  );
}

export type BudgetState = 'onTrack' | 'approaching' | 'exceeded';

export function BudgetProgressCard({
  name,
  icon = 'budgets',
  colorKey,
  spent,
  limit,
  remaining,
  percent,
  state,
}: {
  name: string;
  icon?: IconName;
  colorKey?: CategoryStyleKey | undefined;
  spent: Money;
  limit: Money;
  remaining: Money;
  percent: number;
  state: BudgetState;
}) {
  const colors = useTheme();
  const { t } = useLanguage();
  const width = Math.max(0, Math.min(100, percent));
  const fill = useEntrance();
  const tone =
    state === 'exceeded'
      ? colors.expense
      : state === 'approaching'
        ? colors.warning
        : colors.income;
  const used = t('bud.used', { percent: String(percent) });
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.border, shadowColor: colors.shadow },
      ]}
    >
      <View style={styles.headRow}>
        <CategoryIcon icon={icon} colorKey={colorKey} />
        <Text style={[styles.rowTitle, styles.flex, { color: colors.text }]}>{name}</Text>
        <Text style={[styles.caption, { color: colors.textMuted }]}>{used}</Text>
      </View>
      <View
        accessibilityRole="progressbar"
        accessibilityValue={{
          min: 0,
          max: 100,
          now: width,
          text: `${used}, ${t(`bud.status.${state}`)}`,
        }}
        style={[styles.track, { backgroundColor: colors.surfaceAlt }]}
      >
        {/* EP-099: the bar fills from the start of the line, off under reduced motion. */}
        <Animated.View
          style={[
            styles.fill,
            {
              width: `${width}%`,
              backgroundColor: tone,
              transformOrigin: I18nManager.isRTL ? 'right' : 'left',
              transform: [{ scaleX: fill }],
            },
          ]}
        />
      </View>
      <View style={styles.facts}>
        {(
          [
            ['bud.spent', spent],
            ['bud.limit', limit],
            ['bud.remaining', remaining],
          ] as const
        ).map(([key, value]) => (
          <View key={key} style={styles.flex}>
            <Text style={[styles.caption, { color: colors.textMuted }]}>{t(key)}</Text>
            <AmountText money={value} size="label" />
          </View>
        ))}
      </View>
      <View style={styles.flag}>
        <Icon name={state === 'onTrack' ? 'check' : 'alert'} size={14} color={tone} />
        <Text style={[styles.caption, styles.bold, { color: tone }]}>
          {t(`bud.status.${state}`)}
        </Text>
      </View>
    </View>
  );
}

/**
 * Amount entry: left-to-right digits, the currency beside them. Large on the forms that open on
 * their amount; `compact` (EP-074, G2) draws it as an ordinary field (Field's label, height,
 * border, hint and error) for the other amount fields, keeping the keyboard the field had.
 */
export function CurrencyAmountInput({
  label,
  value,
  currency,
  onChange,
  error,
  testID,
  compact = false,
  keyboardType = 'numbers-and-punctuation',
  hint,
  editable,
}: {
  label: string;
  value: string;
  currency: string;
  onChange: (value: string) => void;
  error?: string | null | undefined;
  testID?: string | undefined;
  compact?: boolean;
  keyboardType?: TextInputProps['keyboardType'];
  hint?: string | undefined;
  editable?: boolean | undefined;
}) {
  const colors = useTheme();
  useAnnounce(compact ? error : null);
  const input = (
    <TextInput
      accessibilityLabel={label}
      {...(hint !== undefined ? { accessibilityHint: hint } : {})}
      // Android ignores writingDirection on TextInput: a leading LRM keeps the digits
      // left to right in Arabic, as Field's `ltr` does; it never reaches the caller.
      value={`\u200E${value}`}
      onChangeText={(text) => onChange(text.replaceAll('\u200E', ''))}
      // S04's keyboard by default: its Enter key closes it (Maestro relies on it).
      keyboardType={keyboardType}
      {...(editable !== undefined ? { editable } : {})}
      style={
        compact
          ? [styles.compactField, { color: colors.text }]
          : [styles.amountField, { color: colors.text }]
      }
      {...(testID ? { testID } : {})}
    />
  );
  if (compact) {
    return (
      <View style={styles.compact}>
        <Text style={[styles.compactLabel, { color: colors.text }]}>{label}</Text>
        <View
          style={[
            styles.compactRow,
            {
              backgroundColor: colors.surface,
              borderColor: error ? colors.expense : colors.border,
            },
          ]}
        >
          {input}
          <Text style={[styles.body, { color: colors.textMuted }]}>{currency}</Text>
        </View>
        {hint && <Text style={[styles.compactHint, { color: colors.textMuted }]}>{hint}</Text>}
        {error && (
          <Text accessibilityRole="alert" style={[styles.compactHint, { color: colors.expense }]}>
            {error}
          </Text>
        )}
      </View>
    );
  }
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text style={[styles.label, { color: colors.textMuted }]}>{label}</Text>
      <View style={styles.amountRow}>
        {input}
        <Text style={[styles.body, { color: colors.textMuted }]}>{currency}</Text>
      </View>
      {error && (
        <Text accessibilityRole="alert" style={[styles.label, { color: colors.expense }]}>
          {error}
        </Text>
      )}
    </View>
  );
}

export function SearchBar({
  value,
  onChange,
  placeholder,
  label,
  testID,
  onSubmit,
  submitTestID,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: string;
  testID?: string;
  /** When set, the search runs on the keyboard's search key or a button, not while typing. */
  onSubmit?: () => void;
  submitTestID?: string;
}) {
  const colors = useTheme();
  const { t } = useLanguage();
  return (
    <View style={[styles.search, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Icon name="search" size={18} color={colors.textMuted} />
      <TextInput
        accessibilityLabel={label ?? t('ds.search')}
        placeholder={placeholder ?? t('ds.search')}
        placeholderTextColor={colors.textMuted}
        value={value}
        onChangeText={onChange}
        {...(testID ? { testID } : {})}
        {...(onSubmit ? { onSubmitEditing: onSubmit, returnKeyType: 'search' as const } : {})}
        style={[styles.body, styles.flex, { color: colors.text }]}
      />
      {onSubmit && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label ?? t('ds.search')}
          onPress={onSubmit}
          {...(submitTestID ? { testID: submitTestID } : {})}
          style={styles.searchGo}
        >
          <Icon name="forward" size={20} color={colors.text} />
        </Pressable>
      )}
    </View>
  );
}

export function FilterChip({
  selected,
  onToggle,
  label,
  disabled = false,
}: {
  selected: boolean;
  onToggle: () => void;
  label: string;
  disabled?: boolean;
}) {
  const colors = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      onPress={onToggle}
      disabled={disabled}
      style={[
        styles.chip,
        {
          borderColor: disabled ? colors.disabled : selected ? colors.accent : colors.border,
          backgroundColor: selected ? colors.accentSoft : colors.surface,
          borderStyle: disabled ? 'dashed' : 'solid',
        },
      ]}
    >
      {selected && <Icon name="check" size={14} color={colors.text} />}
      <Text
        style={[
          styles.label,
          { color: disabled ? colors.disabled : colors.text },
          selected && styles.bold,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function EmptyState({
  icon = 'empty',
  title,
  text,
  action,
}: {
  icon?: IconName;
  title: string;
  text?: string;
  action?: ReactNode;
}) {
  const colors = useTheme();
  return (
    <View style={styles.empty}>
      <View style={[styles.emptyIcon, { backgroundColor: colors.accentSoft }]}>
        <Icon name={icon} size={28} color={colors.accentText} />
      </View>
      <Text accessibilityRole="header" style={[styles.section, { color: colors.text }]}>
        {title}
      </Text>
      {text && (
        <Text style={[styles.body, styles.center, { color: colors.textMuted }]}>{text}</Text>
      )}
      {action}
    </View>
  );
}

export function LoadingSkeleton({ lines = 3 }: { lines?: number }) {
  const colors = useTheme();
  const { t } = useLanguage();
  return (
    <View accessible accessibilityLabel={t('ds.loading')} style={styles.skeleton}>
      {Array.from({ length: lines }, (_, i) => (
        <View
          key={i}
          style={[
            styles.skeletonLine,
            { backgroundColor: colors.surfaceAlt, width: i % 3 === 0 ? '70%' : '100%' },
          ]}
        />
      ))}
    </View>
  );
}

export interface ChartSlice {
  key: string;
  label: string;
  money: Money;
  /** The category's colour (ADR-040, point 5); without it the chart series is used. */
  colorKey?: CategoryStyleKey | undefined;
  /** Opens the figures behind the slice (a drill-down). */
  onPress?: () => void;
  testID?: string;
  /** More rows under this one, such as subcategories. */
  detail?: ReactNode;
}

export function SpendingDonutChart({
  title,
  slices,
  total,
}: {
  title: string;
  slices: readonly ChartSlice[];
  total: Money;
}) {
  const colors = useTheme();
  const series = CHART_COLORS[useScheme()];
  const { t } = useLanguage();
  const shares = sharesOf(slices.map((s) => s.money.amountMinor));
  const scheme = useScheme();
  const large = useWindowDimensions().fontScale >= 1.3;
  const colorOf = (slice: ChartSlice, i: number) =>
    slice.colorKey
      ? categoryColorStyle(slice.colorKey, scheme).chart
      : (series[i % series.length] ?? colors.textMuted);
  const r = 15.9155;
  let offset = 0;
  return (
    <View style={styles.gap}>
      <Text accessibilityRole="header" style={[styles.cardTitle, { color: colors.text }]}>
        {title}
      </Text>
      <View style={styles.donutRow}>
        <View
          style={styles.donut}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Svg width={136} height={136} viewBox="0 0 42 42">
            <Circle cx={21} cy={21} r={r} fill="none" stroke={colors.surfaceAlt} strokeWidth={5} />
            {slices.map((slice, i) => {
              const share = shares[i] ?? 0;
              const el = (
                <Circle
                  key={slice.key}
                  cx={21}
                  cy={21}
                  r={r}
                  fill="none"
                  stroke={colorOf(slice, i)}
                  strokeWidth={5}
                  strokeDasharray={`${share} ${100 - share}`}
                  strokeDashoffset={25 - offset}
                />
              );
              offset += share;
              return el;
            })}
          </Svg>
          {!large && (
            <View style={styles.donutCenter}>
              <AmountText money={total} size="label" />
              <Text style={[styles.caption, { color: colors.textMuted }]}>
                {t('ds.chart.total')}
              </Text>
            </View>
          )}
        </View>
        {/* At large text the total does not fit inside the ring; it gets its own line. */}
        {large && (
          <View style={[styles.legend, styles.gap]}>
            <Text style={[styles.caption, { color: colors.textMuted }]}>{t('ds.chart.total')}</Text>
            <AmountText money={total} size="label" />
          </View>
        )}
        <View style={[styles.legend, styles.gap]}>
          {slices.map((slice, i) => {
            const row = (
              <>
                <View style={[styles.dot, { backgroundColor: colorOf(slice, i) }]} />
                <Text style={[styles.label, styles.flex, { color: colors.text }]}>
                  {slice.label}
                </Text>
                <AmountText money={slice.money} size="label" />
                <Text style={[styles.caption, styles.share, { color: colors.textMuted }]}>
                  {/* A negative amount (refunds above spending, ADR-025) has no share. */}
                  {slice.money.amountMinor > 0
                    ? t('ds.chart.share', { percent: String(shares[i] ?? 0) })
                    : ''}
                </Text>
              </>
            );
            return (
              <View key={slice.key}>
                {slice.onPress ? (
                  <Pressable
                    accessibilityRole="link"
                    onPress={slice.onPress}
                    style={[styles.legendRow, styles.legendTarget]}
                    {...(slice.testID ? { testID: slice.testID } : {})}
                  >
                    {row}
                  </Pressable>
                ) : (
                  <View style={styles.legendRow}>{row}</View>
                )}
                {slice.detail}
              </View>
            );
          })}
        </View>
      </View>
    </View>
  );
}

export interface TrendPoint {
  key: string;
  label: string;
  money: Money;
}

export function FinancialTrendChart({
  title,
  points,
}: {
  title: string;
  points: readonly TrendPoint[];
}) {
  const colors = useTheme();
  // A negative value (refunds above spending, ADR-025) draws no bar.
  const max = Math.max(1, ...points.map((p) => p.money.amountMinor));
  // Many bars (a month by day) sit closer, labelled at the first and last only.
  const dense = points.length > 12;
  return (
    <View style={styles.gap}>
      <Text accessibilityRole="header" style={[styles.cardTitle, { color: colors.text }]}>
        {title}
      </Text>
      <View style={[styles.bars, dense && styles.barsDense]}>
        {points.map((p, i) => (
          <View key={p.key} style={styles.barCol} accessible accessibilityLabel={p.label}>
            <View style={styles.barSlot}>
              <View
                style={[
                  styles.bar,
                  {
                    height: `${Math.round((Math.max(0, p.money.amountMinor) / max) * 100)}%`,
                    backgroundColor: colors.accent,
                    opacity: i === points.length - 1 ? 1 : 0.38,
                  },
                ]}
              />
            </View>
            <Text
              numberOfLines={1}
              style={[
                styles.caption,
                { color: colors.textMuted },
                dense && (i === 0 ? styles.labelStart : styles.labelEnd),
              ]}
            >
              {!dense || i === 0 || i === points.length - 1 ? p.label : ''}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  compact: { marginTop: SPACE.lg, gap: SPACE.xs },
  compactLabel: { fontSize: TYPE.label.size, lineHeight: TYPE.label.lineHeight, fontWeight: '600' },
  compactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: SPACE.md,
    borderWidth: 1,
    borderRadius: RADIUS.md,
  },
  compactField: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    padding: 0,
    fontSize: TYPE.body.size,
    writingDirection: 'ltr',
    textAlign: 'left',
  },
  compactHint: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  flex: { flex: 1, minWidth: 0 },
  gap: { gap: SPACE.sm },
  center: { textAlign: 'center' },
  bold: { fontWeight: '600' },
  struck: { textDecorationLine: 'line-through' },
  badge: { alignItems: 'center', justifyContent: 'center' },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  label: { fontSize: TYPE.label.size, lineHeight: TYPE.label.lineHeight },
  body: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
  cardTitle: {
    fontSize: TYPE.cardTitle.size,
    lineHeight: TYPE.cardTitle.lineHeight,
    fontWeight: '600',
  },
  section: { fontSize: TYPE.section.size, lineHeight: TYPE.section.lineHeight, fontWeight: '600' },
  hero: {
    marginTop: SPACE.lg,
    padding: SPACE.lg,
    borderRadius: RADIUS.xl,
    gap: SPACE.md,
    elevation: 2,
    shadowOpacity: ELEVATION.cardOpacity * 2,
    shadowRadius: ELEVATION.cardBlur / 2,
    shadowOffset: { width: 0, height: ELEVATION.cardOffsetY },
  },
  heroHead: { flexDirection: 'row', gap: SPACE.md, alignItems: 'flex-start' },
  heroLabel: { fontSize: TYPE.label.size, lineHeight: TYPE.label.lineHeight },
  heroIcon: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroFacts: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  balanceLines: {
    flexBasis: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: SPACE.xs,
    paddingTop: SPACE.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  balanceLine: { flexBasis: '50%', minWidth: 0, paddingEnd: SPACE.sm },
  balanceLineFull: { flexBasis: '100%' },
  summary: {
    flexGrow: 1,
    flexBasis: 140,
    gap: SPACE.xs,
    paddingVertical: SPACE.sm,
    paddingHorizontal: SPACE.md,
    borderWidth: 1,
    borderRadius: RADIUS.lg,
  },
  summaryHead: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  summaryIcon: {
    width: 24,
    height: 24,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    minHeight: 56,
    paddingVertical: SPACE.sm,
  },
  rowTitle: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight, fontWeight: '600' },
  rowAmount: { maxWidth: '50%', alignItems: 'flex-end' },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: SPACE.sm },
  flag: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  card: {
    marginTop: SPACE.md,
    padding: SPACE.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.lg,
    gap: SPACE.sm,
    elevation: 1,
    shadowOpacity: ELEVATION.cardOpacity,
    shadowRadius: ELEVATION.cardBlur / 2,
    shadowOffset: { width: 0, height: ELEVATION.cardOffsetY },
  },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  track: { height: 8, borderRadius: RADIUS.pill, overflow: 'hidden' },
  fill: { height: 8, borderRadius: RADIUS.pill },
  facts: { flexDirection: 'row', gap: SPACE.md },
  amountRow: { flexDirection: 'row', alignItems: 'baseline', gap: SPACE.sm },
  amountField: {
    flex: 1,
    padding: 0,
    fontSize: TYPE.hero.size,
    lineHeight: TYPE.hero.lineHeight,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    writingDirection: 'ltr',
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    minHeight: 48,
    paddingHorizontal: SPACE.md,
    borderWidth: 1,
    borderRadius: RADIUS.md,
  },
  searchGo: {
    width: 48,
    height: 48,
    marginEnd: -SPACE.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.xs,
    minHeight: 40,
    paddingHorizontal: SPACE.md,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
  },
  empty: {
    alignItems: 'center',
    gap: SPACE.sm,
    paddingVertical: SPACE.xxl,
    paddingHorizontal: SPACE.lg,
  },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skeleton: { gap: SPACE.sm },
  skeletonLine: { height: 14, borderRadius: RADIUS.sm },
  donutRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACE.lg },
  donut: { width: 136, height: 136, alignItems: 'center', justifyContent: 'center' },
  // The legend takes the row beside the ring when there is room, else its own row below.
  legend: { flexGrow: 1, flexBasis: 220, minWidth: 0 },
  donutCenter: { position: 'absolute', alignItems: 'center' },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  legendTarget: { minHeight: 48 },
  labelStart: { alignSelf: 'flex-start', width: 80, overflow: 'visible' },
  labelEnd: { alignSelf: 'flex-end', width: 80, overflow: 'visible' },
  barsDense: { gap: 2 },
  dot: { width: 10, height: 10, borderRadius: RADIUS.pill },
  share: { minWidth: 32, textAlign: 'right' },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: SPACE.sm, height: 140 },
  barCol: { flex: 1, height: '100%', alignItems: 'center', gap: SPACE.xs },
  barSlot: { flex: 1, width: '100%', justifyContent: 'flex-end', alignItems: 'center' },
  bar: {
    width: '70%',
    maxWidth: 36,
    minHeight: 2,
    borderTopLeftRadius: RADIUS.sm,
    borderTopRightRadius: RADIUS.sm,
  },
});

/** The app's mark in the accent colour, above S01's steps and the lock screen (Batch 2). */
export function BrandMark({ icon }: { icon: IconName }) {
  const colors = useTheme();
  return (
    <View style={[brandStyles.mark, { backgroundColor: colors.accent }]}>
      <Icon name={icon} size={28} color={colors.onAccent} />
    </View>
  );
}

const brandStyles = StyleSheet.create({
  mark: {
    width: 56,
    height: 56,
    borderRadius: RADIUS.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACE.md,
  },
});
