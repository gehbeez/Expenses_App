import {
  CategoryError,
  archiveCategory,
  categoryMoveNeedsConfirmation,
  categoryOverview,
  createCategory,
  deleteCategory,
  moveCategory,
  searchCategoryGroups,
  unarchiveCategory,
  updateCategory,
  type CategoryEntry,
  type CategoryForm,
  type CategoryGroup,
  type CategoryProblem,
} from '@expense-planner/application';
import type { Category, CategoryKind } from '@expense-planner/contracts';
import {
  CATEGORY_COLORS,
  CATEGORY_ICONS,
  categoryIconOf,
  RADIUS,
  SPACE,
  TYPE,
  type MessageKey,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';

const PROBLEM_MESSAGES: Record<CategoryProblem, MessageKey> = {
  name: 'cat.error.name',
  parent: 'cat.error.parent',
  duplicate: 'cat.error.duplicate',
  depth: 'cat.error.depth',
  archivedParent: 'cat.error.archivedParent',
  inUse: 'cat.error.inUse',
  conflict: 'cat.error.conflict',
  notFound: 'cat.error.notFound',
  upgradeRequired: 'error.upgradeRequired',
};

type Problem = CategoryProblem | 'generic';
const problemOf = (error: unknown): Problem =>
  error instanceof CategoryError ? error.problem : 'generic';

type Editing =
  { mode: 'create'; parentId: string | null } | { mode: 'edit'; category: Category; name: string };

/** S11 category management (EP-015, ADR-017) on mobile; same use cases as the web. */
export function CategoriesScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const [kind, setKind] = useState<CategoryKind>('expense');
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [menu, setMenu] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const overview = useQuery({
    queryKey: ['categories', 'overview'],
    queryFn: () => categoryOverview(active),
  });

  const run = (work: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setProblem(null);
    setMenu(null);
    work()
      .then(() => after?.())
      .catch((error: unknown) => setProblem(problemOf(error)))
      .finally(() => setBusy(false));
  };
  const problemText = (p: Problem) =>
    p === 'generic' ? t('error.generic') : t(PROBLEM_MESSAGES[p]);
  const groups = overview.data ? searchCategoryGroups(overview.data[kind], query) : [];
  const searching = query.trim() !== '';

  const row = (entry: CategoryEntry, siblings: number, index: number, group?: CategoryGroup) => {
    const { category, name, archived } = entry;
    const open = group !== undefined && (searching || !collapsed.has(category.id));
    return (
      <View
        key={category.id}
        testID={`category-${name}`}
        style={[
          styles.row,
          { backgroundColor: colors.surface, borderColor: colors.border },
          category.parentId !== null && styles.child,
        ]}
      >
        <View style={styles.inline}>
          <Text style={[styles.name, { color: archived ? colors.textMuted : colors.text }]}>
            {categoryIconOf(category.icon) ? `${category.icon} ` : ''}
            {name}
            {archived ? ` · ${t('cat.archived')}` : ''}
          </Text>
          {group !== undefined && group.children.length > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: open }}
              accessibilityLabel={t(open ? 'cat.collapse' : 'cat.expand', { name })}
              testID={`category-toggle-${name}`}
              onPress={() => {
                const next = new Set(collapsed);
                if (next.has(category.id)) next.delete(category.id);
                else next.add(category.id);
                setCollapsed(next);
              }}
              style={styles.toggle}
            >
              <Text style={{ color: colors.text, fontSize: TYPE.title.size }}>
                {open ? '▾' : '▸'}
              </Text>
            </Pressable>
          )}
        </View>
        {group !== undefined && (
          <Text style={{ color: colors.textMuted }}>
            {t('cat.subCount', { count: String(group.children.length) })}
          </Text>
        )}
        {category.parentId === null && !archived && (
          <Button
            kind="secondary"
            label={t('cat.addSub')}
            accessibilityLabel={t('cat.addSubTo', { name })}
            testID={`category-add-sub-${name}`}
            onPress={() => {
              setMenu(null);
              setProblem(null);
              setEditing({ mode: 'create', parentId: category.id });
            }}
          />
        )}
        <Button
          kind="secondary"
          label={t('cat.actionsFor', { name })}
          onPress={() => setMenu(menu === category.id ? null : category.id)}
          testID={`category-actions-${name}`}
        />
        {menu === category.id && (
          <View style={styles.actions}>
            <Button
              kind="secondary"
              label={t('cat.edit')}
              testID="category-edit"
              onPress={() => {
                setMenu(null);
                setProblem(null);
                setEditing({ mode: 'edit', category, name });
              }}
            />
            <Button
              kind="secondary"
              label={t('cat.moveUp')}
              disabled={index === 0 || busy}
              testID="category-up"
              onPress={() => run(() => moveCategory(deps, active, category.id, 'up'))}
            />
            <Button
              kind="secondary"
              label={t('cat.moveDown')}
              disabled={index === siblings - 1 || busy}
              testID="category-down"
              onPress={() => run(() => moveCategory(deps, active, category.id, 'down'))}
            />
            <Button
              kind="secondary"
              label={archived ? t('cat.restore') : t('cat.archive')}
              disabled={busy}
              testID="category-archive"
              onPress={() =>
                run(() =>
                  archived
                    ? unarchiveCategory(deps, active, category)
                    : archiveCategory(deps, active, category),
                )
              }
            />
            <Button
              kind="secondary"
              label={t('cat.delete')}
              disabled={busy}
              testID="category-delete"
              onPress={() =>
                Alert.alert(t('cat.deleteConfirm', { name }), undefined, [
                  { text: t('common.cancel'), style: 'cancel' },
                  {
                    text: t('cat.delete'),
                    style: 'destructive',
                    onPress: () => run(() => deleteCategory(deps, active, category)),
                  },
                ])
              }
            />
          </View>
        )}
      </View>
    );
  };

  return (
    // A new key when the form opens or closes starts the screen at the top.
    <Screen key={editing ? 'editing' : 'list'} title={t('screen.S11')} testID="screen-S11">
      {editing === null && (
        <View style={styles.actions}>
          {(['expense', 'income'] as const).map((k) => (
            <Button
              key={k}
              kind={kind === k ? 'primary' : 'secondary'}
              label={t(`cat.kind.${k}`)}
              testID={`category-kind-${k}`}
              onPress={() => {
                setKind(k);
                setEditing(null);
              }}
            />
          ))}
          <Button
            label={t('cat.addMain')}
            testID="category-add"
            onPress={() => {
              setProblem(null);
              setEditing({ mode: 'create', parentId: null });
            }}
          />
        </View>
      )}
      {editing === null && (
        <Field
          label={t('cat.search')}
          value={query}
          onChangeText={setQuery}
          testID="category-search"
        />
      )}
      {problem !== null && editing === null && (
        <Text accessibilityRole="alert" style={{ color: colors.expense }}>
          {problemText(problem)}
        </Text>
      )}
      {editing && overview.data && (
        <CategoryEditor
          key={editing.mode === 'edit' ? editing.category.id : `new-${editing.parentId ?? ''}`}
          kind={kind}
          editing={editing}
          mains={overview.data[kind].filter((g) => !g.archived)}
          busy={busy}
          error={problem === null ? null : problemText(problem)}
          onCancel={() => {
            setEditing(null);
            setProblem(null);
          }}
          onSave={(form) =>
            run(
              () =>
                editing.mode === 'create'
                  ? createCategory(deps, active, form)
                  : updateCategory(deps, active, editing.category, form),
              () => {
                if (form.parentId) {
                  setCollapsed(new Set([...collapsed].filter((id) => id !== form.parentId)));
                }
                setEditing(null);
              },
            )
          }
        />
      )}
      {/* While the form is open it stands alone, so it is never off screen above a long list. */}
      {editing ? null : overview.isPending ? (
        <Text style={{ color: colors.textMuted }}>{t('common.loading')}</Text>
      ) : groups.length === 0 ? (
        <Text style={{ color: colors.textMuted }}>{t('cat.noResults')}</Text>
      ) : (
        groups.map((group, i) => (
          <View key={group.category.id}>
            {row(group, groups.length, i, group)}
            {(searching || !collapsed.has(group.category.id)) &&
              group.children.map((child, j) => row(child, group.children.length, j))}
          </View>
        ))
      )}
    </Screen>
  );
}

function CategoryEditor({
  kind,
  editing,
  mains,
  busy,
  error,
  onCancel,
  onSave,
}: {
  kind: CategoryKind;
  editing: Editing;
  mains: readonly CategoryGroup[];
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onSave: (form: CategoryForm) => void;
}) {
  const { t } = useLanguage();
  const colors = useTheme();
  const { active } = useServices();
  const [checking, setChecking] = useState(false);
  const original = editing.mode === 'edit' ? editing.category : null;
  const [name, setName] = useState(editing.mode === 'edit' ? editing.name : '');
  const [parentId, setParentId] = useState(
    editing.mode === 'edit' ? (editing.category.parentId ?? '') : (editing.parentId ?? ''),
  );
  const [icon, setIcon] = useState(original?.icon ?? '');
  const [color, setColor] = useState(original?.color ?? '');
  // ADR-036: a move that regroups reports or budgets asks once more; any other just saves.
  const moving = original !== null && (original.parentId ?? '') !== parentId;
  const [confirming, setConfirming] = useState(false);
  const title =
    editing.mode === 'edit'
      ? t('cat.edit')
      : editing.parentId
        ? t('cat.addSubTo', {
            name: mains.find((g) => g.category.id === editing.parentId)?.name ?? '',
          })
        : t('cat.addMain');
  return (
    <Card title={title}>
      <Field label={t('cat.name')} value={name} onChangeText={setName} testID="category-name" />
      <ChoiceList
        label={t('cat.parent')}
        choices={[
          { value: '', label: t('cat.parent.none') },
          ...mains
            .filter((g) => g.category.id !== original?.id)
            .map((g) => ({ value: g.category.id, label: g.name })),
        ]}
        value={parentId}
        onChange={(next) => {
          setParentId(next);
          setConfirming(false);
        }}
        testID="category-parent"
      />
      {moving && confirming && (
        <Text accessibilityRole="alert" style={{ color: colors.expense }}>
          {t('cat.moveWarning')}
        </Text>
      )}
      <ChoiceList
        label={t('cat.icon')}
        choices={[
          { value: '', label: t('cat.icon.none') },
          ...CATEGORY_ICONS.map((c) => ({ value: c.value, label: `${c.value} ${t(c.labelKey)}` })),
        ]}
        value={icon}
        onChange={setIcon}
        testID="category-icon"
      />
      <ChoiceList
        label={t('cat.color')}
        choices={[
          { value: '', label: t('cat.color.none') },
          ...CATEGORY_COLORS.map((c) => ({ value: c.value, label: t(c.labelKey) })),
        ]}
        value={color}
        onChange={setColor}
        testID="category-color"
      />
      {error && (
        <Text accessibilityRole="alert" style={{ color: colors.expense }}>
          {error}
        </Text>
      )}
      <View style={styles.actions}>
        <Button
          label={moving && confirming ? t('cat.confirmMove') : t('common.save')}
          disabled={busy || checking}
          testID="category-save"
          onPress={() => {
            const save = () =>
              onSave({
                kind,
                name,
                parentId: parentId === '' ? null : parentId,
                icon: icon === '' ? null : icon,
                color: color === '' ? null : color,
              });
            if (original && moving && !confirming) {
              setChecking(true);
              void categoryMoveNeedsConfirmation(active, original)
                .then((ask) => (ask ? setConfirming(true) : save()))
                .finally(() => setChecking(false));
              return;
            }
            save();
          }}
        />
        <Button
          kind="secondary"
          label={t('common.cancel')}
          onPress={onCancel}
          testID="category-cancel"
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: {
    marginTop: SPACE.sm,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.md,
    gap: SPACE.sm,
  },
  child: { marginStart: SPACE.xl },
  inline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.sm,
  },
  name: { flexShrink: 1, fontSize: TYPE.label.size, fontWeight: '600' },
  toggle: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.sm },
});
