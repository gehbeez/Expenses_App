// Phase 2 PR 2A for Android (docs/design/PREMIUM_FINTECH_PHASE2_PLAN.md): the sheet, the
// category tree picker, the compact category and wallet selectors, the wallet card and quick
// actions; the same contracts as the web components (PREMIUM_FINTECH_COMPONENTS.md). They show
// and pick; they never compute money (ADR-024).
import type { Money } from '@expense-planner/contracts';
import {
  RADIUS,
  SPACE,
  TYPE,
  branchIds,
  filterTree,
  pathTo,
  walletIconName,
  type CategoryLook,
  type IconName,
  type TreeNode,
} from '@expense-planner/ui';
import { useMemo, useState, type ReactNode } from 'react';
import {
  Animated,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useEntrance, useReducedMotion } from './motion.ts';
import { useTheme } from '../theme/useTheme.ts';
import { AmountText } from './AmountText.tsx';
import { Icon } from './Icon.tsx';
import { CategoryIcon } from './premium.tsx';
import { Text, TextInput } from './Text.tsx';

/** 48 dp target around a smaller drawing (ADR-040, point 4). */
const TARGET = 48;

/**
 * A modal for pickers (P2-1): a bottom sheet on phones, a centred dialog on wide screens. The
 * system back button and a tap outside close it; the keyboard never covers its search field.
 * Taps reach a choice even while the keyboard is open (one tap selects, not two); the choice
 * closes the keyboard itself.
 */
export function Sheet({
  open,
  title,
  onClose,
  children,
  footer,
  testID,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Actions kept in view below the scrolling body (S19's Reset and Apply). */
  footer?: ReactNode;
  testID?: string;
}) {
  const colors = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { t } = useLanguage();
  const wide = width >= 768;
  // EP-099: the panel rises (phones) or grows in (wide screens), off under reduced motion.
  const reduced = useReducedMotion();
  const enter = useEntrance(open);
  const motion = reduced
    ? null
    : {
        opacity: enter,
        transform: wide
          ? [{ scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }]
          : [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }],
      };
  return (
    <Modal
      visible={open}
      transparent
      animationType={reduced ? 'none' : 'fade'}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView behavior="padding" style={styles.flex}>
        <View style={[styles.backdrop, wide ? styles.centered : styles.bottom]}>
          <Pressable
            accessibilityLabel={t('ds.close')}
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />
          <Animated.View
            accessibilityViewIsModal
            {...(testID ? { testID } : {})}
            style={[
              motion,
              styles.panel,
              {
                backgroundColor: colors.surface,
                maxHeight: height * (wide ? 0.8 : 0.85),
                paddingBottom: Math.max(insets.bottom, SPACE.md),
              },
              wide ? styles.panelWide : styles.panelSheet,
            ]}
          >
            <View style={styles.head}>
              <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
                {title}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('ds.close')}
                onPress={onClose}
                style={styles.iconTarget}
              >
                <Icon name="close" size={20} color={colors.textMuted} />
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="always" contentContainerStyle={styles.sheetBody}>
              {children}
            </ScrollView>
            {footer ? (
              <View style={[styles.sheetFooter, { borderColor: colors.border }]}>{footer}</View>
            ) : null}
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/**
 * A searchable tree of any depth (P2-3). Each row selects; a row with children has its own
 * toggle. While searching, matches show with their ancestors, all open. With `multiple`, rows
 * toggle their selection.
 */
export function CategoryTreeSelector<T>({
  nodes,
  selected,
  onSelect,
  lookOf,
  recentIds = [],
  multiple = false,
  normalize = (q: string) => q.trim().toLowerCase(),
}: {
  nodes: readonly TreeNode<T>[];
  selected: readonly string[];
  onSelect: (id: string) => void;
  lookOf: (node: TreeNode<T>) => CategoryLook;
  recentIds?: readonly string[];
  multiple?: boolean;
  normalize?: (query: string) => string;
}) {
  const colors = useTheme();
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        selected.flatMap((id) =>
          pathTo(nodes, id)
            .slice(0, -1)
            .map((n) => n.id),
        ),
      ),
  );
  const q = normalize(query);
  const shown = useMemo(() => filterTree(nodes, q), [nodes, q]);
  const expanded = q === '' ? open : new Set(branchIds(shown));
  const recent = recentIds
    .map((id) => pathTo(nodes, id).at(-1))
    .filter((n): n is TreeNode<T> => n !== undefined && !n.disabled);

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const row = (node: TreeNode<T>, depth: number): ReactNode => {
    const look = lookOf(node);
    const isOpen = expanded.has(node.id);
    const isSelected = selected.includes(node.id);
    const disabled = node.disabled === true;
    return (
      <View key={node.id}>
        <View style={[styles.treeRow, { paddingStart: depth * 28 }]}>
          <Pressable
            accessibilityRole={multiple ? 'checkbox' : 'button'}
            accessibilityState={{
              selected: isSelected,
              disabled,
              ...(multiple ? { checked: isSelected } : {}),
            }}
            disabled={disabled}
            onPress={() => {
              Keyboard.dismiss();
              onSelect(node.id);
            }}
            testID={`tree-${node.id}`}
            style={[styles.treeOption, isSelected && { backgroundColor: colors.accentSoft }]}
          >
            <CategoryIcon icon={look.icon} colorKey={look.key} size={28} />
            <Text
              style={[
                styles.body,
                styles.flex,
                { color: disabled ? colors.disabled : colors.text },
                isSelected && styles.bold,
              ]}
            >
              {node.label}
            </Text>
            {disabled && (
              <Text style={[styles.caption, { color: colors.textMuted }]}>{t('ds.archived')}</Text>
            )}
            {isSelected && <Icon name="check" size={18} color={colors.accentText} />}
          </Pressable>
          {node.children.length > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t(isOpen ? 'ds.hideSub' : 'ds.showSub', { name: node.label })}
              accessibilityState={{ expanded: isOpen, disabled: q !== '' }}
              disabled={q !== ''}
              onPress={() => toggle(node.id)}
              testID={`tree-toggle-${node.id}`}
              style={styles.iconTarget}
            >
              <View style={isOpen ? styles.flip : undefined}>
                <Icon name="chevronDown" size={18} color={colors.textMuted} />
              </View>
            </Pressable>
          )}
        </View>
        {node.children.length > 0 && isOpen && node.children.map((c) => row(c, depth + 1))}
      </View>
    );
  };

  return (
    <View style={styles.gap}>
      <View style={[styles.search, { borderColor: colors.border }]}>
        <Icon name="search" size={18} color={colors.textMuted} />
        <TextInput
          accessibilityLabel={t('ds.search')}
          placeholder={t('ds.search')}
          placeholderTextColor={colors.textMuted}
          value={query}
          onChangeText={setQuery}
          testID="tree-search"
          style={[styles.body, styles.flex, { color: colors.text }]}
        />
      </View>
      {q === '' && recent.length > 0 && (
        <View style={styles.gapSm}>
          <Text style={[styles.caption, styles.bold, { color: colors.textMuted }]}>
            {t('ds.recent')}
          </Text>
          <View style={styles.chips}>
            {recent.map((node) => {
              const look = lookOf(node);
              const on = selected.includes(node.id);
              return (
                <Pressable
                  key={node.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => {
                    Keyboard.dismiss();
                    onSelect(node.id);
                  }}
                  testID={`recent-${node.id}`}
                  style={[
                    styles.chip,
                    {
                      borderColor: on ? colors.accent : colors.border,
                      backgroundColor: on ? colors.accentSoft : colors.surface,
                    },
                  ]}
                >
                  <CategoryIcon icon={look.icon} colorKey={look.key} size={24} />
                  <Text style={[styles.label, { color: colors.text }]}>{node.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}
      {shown.length === 0 ? (
        <Text accessibilityLiveRegion="polite" style={[styles.body, { color: colors.textMuted }]}>
          {t('ds.noMatches')}
        </Text>
      ) : (
        <View>{shown.map((n) => row(n, 0))}</View>
      )}
    </View>
  );
}

export function PickerField({
  label,
  value,
  placeholder,
  onOpen,
  error,
  hint,
  testID,
}: {
  label: string;
  value: ReactNode | null;
  placeholder: string;
  onOpen: () => void;
  error?: string | undefined;
  hint?: string | undefined;
  testID?: string | undefined;
}) {
  const colors = useTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, styles.bold, { color: colors.text }]}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={placeholder}
        onPress={onOpen}
        hitSlop={{ top: 4, bottom: 4 }}
        {...(testID ? { testID } : {})}
        style={[
          styles.trigger,
          {
            borderColor: error ? colors.expense : colors.border,
            backgroundColor: colors.surface,
          },
        ]}
      >
        <View style={[styles.flex, styles.row]}>
          {value ?? <Text style={[styles.body, { color: colors.textMuted }]}>{placeholder}</Text>}
        </View>
        <Icon name="chevronDown" size={18} color={colors.textMuted} />
      </Pressable>
      {hint && <Text style={[styles.caption, { color: colors.textMuted }]}>{hint}</Text>}
      {error && (
        <Text accessibilityRole="alert" style={[styles.label, { color: colors.expense }]}>
          {error}
        </Text>
      )}
    </View>
  );
}

/** A compact category field (P2-1): shows the chosen path and opens the tree in a sheet. */
export function CategorySelector<T>({
  label,
  nodes,
  value,
  onChange,
  lookOf,
  recentIds,
  error,
  hint,
  normalize,
  testID,
  noneLabel,
}: {
  label: string;
  nodes: readonly TreeNode<T>[];
  value: string | null;
  onChange: (id: string) => void;
  lookOf: (node: TreeNode<T>) => CategoryLook;
  recentIds?: readonly string[];
  error?: string;
  hint?: string;
  normalize?: (query: string) => string;
  testID?: string;
  /** For an optional field (S13, S20 defaults): the empty choice, first in the sheet. */
  noneLabel?: string;
}) {
  const colors = useTheme();
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const path = value ? pathTo(nodes, value) : [];
  const leaf = path.at(-1);
  const look = leaf ? lookOf(leaf) : null;
  return (
    <>
      <PickerField
        label={label}
        placeholder={noneLabel ?? t('ds.chooseCategory')}
        onOpen={() => setOpen(true)}
        error={error}
        hint={hint}
        testID={testID}
        value={
          leaf && look ? (
            <>
              <CategoryIcon icon={look.icon} colorKey={look.key} size={28} />
              <Text numberOfLines={1} style={[styles.body, styles.flex, { color: colors.text }]}>
                {path.map((n) => n.label).join(' › ')}
              </Text>
            </>
          ) : null
        }
      />
      <Sheet open={open} title={label} onClose={() => setOpen(false)} testID="category-sheet">
        {noneLabel !== undefined && (
          <NoneChoice
            label={noneLabel}
            current={!value}
            onPick={() => {
              onChange('');
              setOpen(false);
            }}
          />
        )}
        <CategoryTreeSelector
          nodes={nodes}
          selected={value ? [value] : []}
          lookOf={lookOf}
          recentIds={recentIds ?? []}
          {...(normalize ? { normalize } : {})}
          onSelect={(picked) => {
            onChange(picked);
            setOpen(false);
          }}
        />
      </Sheet>
    </>
  );
}

/** The empty choice of an optional picker, as a row above the list. */
export function NoneChoice({
  label,
  current,
  onPick,
}: {
  label: string;
  current: boolean;
  onPick: () => void;
}) {
  const colors = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: current }}
      onPress={onPick}
      testID="picker-none"
      style={[styles.choice, current && { backgroundColor: colors.accentSoft }]}
    >
      <Text style={[styles.body, styles.flex, { color: colors.text }]}>{label}</Text>
      {current && <Icon name="check" size={18} color={colors.accentText} />}
    </Pressable>
  );
}

export interface WalletChoice {
  id: string;
  name: string;
  type: string;
  currency: string;
  balance?: Money;
  disabled?: boolean;
}

/** A compact wallet field (P2-1): name, type icon and currency; a sheet lists the wallets. */
export function WalletSelector({
  label,
  wallets,
  value,
  onChange,
  error,
  hint,
  testID,
  noneLabel,
}: {
  label: string;
  wallets: readonly WalletChoice[];
  value: string | null;
  onChange: (id: string) => void;
  error?: string;
  hint?: string;
  testID?: string;
  /** For an optional field (S13, S20 defaults): the empty choice, first in the sheet. */
  noneLabel?: string;
}) {
  const colors = useTheme();
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const current = wallets.find((w) => w.id === value) ?? null;
  const typeLabel = (type: string) => t(`walletType.${type}` as Parameters<typeof t>[0]);
  return (
    <>
      <PickerField
        label={label}
        placeholder={noneLabel ?? t('ds.chooseWallet')}
        onOpen={() => setOpen(true)}
        error={error}
        hint={hint}
        testID={testID}
        value={
          current ? (
            <>
              <View style={[styles.walletIcon, { backgroundColor: colors.accentSoft }]}>
                <Icon name={walletIconName(current.type)} size={18} color={colors.accentText} />
              </View>
              <Text numberOfLines={1} style={[styles.body, styles.flex, { color: colors.text }]}>
                {current.name}
              </Text>
              <Text style={[styles.label, { color: colors.textMuted }]}>{current.currency}</Text>
            </>
          ) : null
        }
      />
      <Sheet open={open} title={label} onClose={() => setOpen(false)} testID="wallet-sheet">
        {noneLabel !== undefined && (
          <NoneChoice
            label={noneLabel}
            current={!value}
            onPick={() => {
              onChange('');
              setOpen(false);
            }}
          />
        )}
        {wallets.map((w) => {
          const on = w.id === value;
          const disabled = w.disabled === true;
          return (
            <Pressable
              key={w.id}
              accessibilityRole="button"
              accessibilityState={{ selected: on, disabled }}
              disabled={disabled}
              onPress={() => {
                onChange(w.id);
                setOpen(false);
              }}
              testID={`wallet-choice-${w.id}`}
              style={[styles.choice, on && { backgroundColor: colors.accentSoft }]}
            >
              <View style={[styles.walletIcon, { backgroundColor: colors.accentSoft }]}>
                <Icon name={walletIconName(w.type)} size={18} color={colors.accentText} />
              </View>
              <View style={styles.flex}>
                <Text
                  style={[
                    styles.body,
                    styles.bold,
                    { color: disabled ? colors.disabled : colors.text },
                  ]}
                >
                  {w.name}
                </Text>
                <Text style={[styles.caption, { color: colors.textMuted }]}>
                  {typeLabel(w.type)} · {w.currency}
                </Text>
              </View>
              {w.balance && <AmountText money={w.balance} size="label" />}
              {on && <Icon name="check" size={18} color={colors.accentText} />}
            </Pressable>
          );
        })}
      </Sheet>
    </>
  );
}

/** A wallet (spec 5.5), with its balance as the application labels it (ADR-026). */
export function WalletCard({
  name,
  type,
  currency,
  view,
  archived = false,
  onPress,
  testID,
  labelTestID,
}: {
  name: string;
  type: string;
  currency: string;
  /** A test id on the "Amount owed" label, so S06 keeps its selectors. */
  labelTestID?: string;
  view: {
    label: 'balance' | 'amountOwed' | 'creditBalance';
    amountMinor: number;
    warnNegative: boolean;
  };
  archived?: boolean;
  onPress?: () => void;
  testID?: string;
}) {
  const colors = useTheme();
  const { t } = useLanguage();
  const body = (
    <>
      <View style={styles.row}>
        <View style={[styles.walletIcon, { backgroundColor: colors.accentSoft }]}>
          <Icon name={walletIconName(type)} size={18} color={colors.accentText} />
        </View>
        <Text style={[styles.body, styles.bold, styles.flex, { color: colors.text }]}>{name}</Text>
      </View>
      <Text style={[styles.caption, { color: colors.textMuted }]}>
        {t(`walletType.${type}` as Parameters<typeof t>[0])} · {currency}
        {archived ? ` · ${t('ds.archived')}` : ''}
      </Text>
      {view.label !== 'balance' && (
        <Text
          style={[styles.caption, { color: colors.textMuted }]}
          {...(labelTestID ? { testID: labelTestID } : {})}
        >
          {t(view.label === 'amountOwed' ? 'wallet.amountOwed' : 'wallet.creditBalance')}
        </Text>
      )}
      <AmountText
        money={{ currency: currency as Money['currency'], amountMinor: view.amountMinor }}
        size="cardTitle"
        fill
      />
      {view.warnNegative && (
        <Text style={[styles.caption, { color: colors.warning }]}>{t('wallets.negative')}</Text>
      )}
    </>
  );
  const style = [
    styles.tile,
    { backgroundColor: colors.surface, borderColor: colors.border, shadowColor: colors.shadow },
  ];
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={style}
      {...(testID ? { testID } : {})}
    >
      {body}
    </Pressable>
  ) : (
    <View style={style} {...(testID ? { testID } : {})}>
      {body}
    </View>
  );
}

export interface QuickAction {
  id: string;
  icon: IconName;
  label: string;
  onPress: () => void;
}

/** Shortcuts into existing screens (spec 5.1, P2-8), e.g. S04 with a type preselected. */
export function QuickActions({ actions }: { actions: readonly QuickAction[] }) {
  const colors = useTheme();
  // At large text two per row, so no label breaks mid-word (EP-025, font scale 1.3 and up).
  const large = useWindowDimensions().fontScale >= 1.3;
  return (
    <View style={[styles.quick, large && styles.quickWrap]}>
      {actions.map((a) => (
        <Pressable
          key={a.id}
          accessibilityRole="button"
          accessibilityLabel={a.label}
          onPress={a.onPress}
          testID={`quick-${a.id}`}
          style={[styles.quickItem, large && styles.quickHalf]}
        >
          <View style={[styles.quickIcon, { backgroundColor: colors.accentSoft }]}>
            <Icon name={a.icon} size={20} color={colors.accentText} />
          </View>
          <Text style={[styles.caption, styles.center, { color: colors.text }]}>{a.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  gap: { gap: SPACE.md },
  gapSm: { gap: SPACE.xs },
  bold: { fontWeight: '600' },
  center: { textAlign: 'center' },
  flip: { transform: [{ rotate: '180deg' }] },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  label: { fontSize: TYPE.label.size, lineHeight: TYPE.label.lineHeight },
  body: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
  title: {
    flex: 1,
    fontSize: TYPE.section.size,
    lineHeight: TYPE.section.lineHeight,
    fontWeight: '600',
  },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
  bottom: { justifyContent: 'flex-end' },
  centered: { justifyContent: 'center', alignItems: 'center' },
  panel: { overflow: 'hidden' },
  panelSheet: { borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl },
  panelWide: { width: 520, maxWidth: '92%', borderRadius: RADIUS.xl },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingStart: SPACE.lg,
    paddingEnd: SPACE.xs,
    paddingTop: SPACE.xs,
  },
  sheetFooter: {
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  sheetBody: { paddingHorizontal: SPACE.lg, paddingBottom: SPACE.lg, gap: SPACE.sm },
  iconTarget: { width: TARGET, height: TARGET, alignItems: 'center', justifyContent: 'center' },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    minHeight: TARGET,
    paddingHorizontal: SPACE.md,
    borderWidth: 1,
    borderRadius: RADIUS.md,
  },
  treeRow: { flexDirection: 'row', alignItems: 'center' },
  treeOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    minHeight: TARGET,
    paddingHorizontal: SPACE.sm,
    borderRadius: RADIUS.md,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.xs,
    minHeight: 40,
    paddingStart: 4,
    paddingEnd: SPACE.md,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
  },
  field: { marginTop: SPACE.md, gap: SPACE.xs },
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    minHeight: 40,
    paddingHorizontal: SPACE.md,
    borderWidth: 1,
    borderRadius: RADIUS.md,
  },
  walletIcon: {
    width: 28,
    height: 28,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    minHeight: 56,
    paddingHorizontal: SPACE.sm,
    borderRadius: RADIUS.md,
  },
  tile: {
    flexGrow: 1,
    flexBasis: 150,
    gap: 2,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.lg,
    elevation: 1,
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  quick: { flexDirection: 'row', gap: SPACE.sm, marginTop: SPACE.lg },
  quickWrap: { flexWrap: 'wrap', rowGap: SPACE.md },
  quickHalf: { flex: 0, flexBasis: '45%', flexGrow: 1 },
  quickItem: {
    flex: 1,
    alignItems: 'center',
    gap: SPACE.xs,
    minHeight: TARGET,
    paddingVertical: SPACE.xs,
  },
  quickIcon: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
