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
  categoryTreeMarks,
  SPACE,
  TYPE,
  type MessageKey,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { AlertText } from '../components/AlertText.tsx';
import { AwaitingDataNotice } from '../sync/CloudScreen.tsx';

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
  syncPending: 'cat.error.syncPending',
};

type Problem = CategoryProblem | 'generic';
const problemOf = (error: unknown): Problem =>
  error instanceof CategoryError ? error.problem : 'generic';

type Editing =
  | { mode: 'create'; parentId: string | null }
  | { mode: 'edit'; category: Category; name: string; moving?: boolean };

/** S11 category management (EP-015, ADR-017) on mobile; same use cases as the web. */
/** The row whose action menu is open, with what its Move up and Move down need. */
type MenuTarget = { entry: CategoryEntry; first: boolean; last: boolean };

/** Drawn with views, as the app has no icon set yet (EP-073). */
function FolderIcon({ color }: { color: string }) {
  return (
    <View style={styles.folder} importantForAccessibility="no">
      <View style={[styles.folderTab, { borderColor: color }]} />
      <View style={[styles.folderBody, { borderColor: color }]} />
    </View>
  );
}

export function CategoriesScreen() {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const colors = useTheme();
  const [kind, setKind] = useState<CategoryKind>('expense');
  const [query, setQuery] = useState('');
  // Groups start closed (EP-083); search opens every match.
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [menu, setMenu] = useState<MenuTarget | null>(null);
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

  const marks = categoryTreeMarks(language);
  const row = (entry: CategoryEntry, siblings: number, index: number, group?: CategoryGroup) => {
    const { category, name, archived } = entry;
    const isMain = category.parentId === null;
    const expandable = group !== undefined && group.children.length > 0;
    const open = expandable && (searching || expanded.has(category.id));
    const icon = categoryIconOf(category.icon);
    const content = (
      <>
        <Text style={[styles.mark, { color: colors.textMuted }]}>
          {isMain ? (expandable ? (open ? marks.open : marks.closed) : '') : marks.branch}
        </Text>
        {icon ? <Text>{icon}</Text> : isMain && <FolderIcon color={colors.textMuted} />}
        {/* Sized to its text, Android can cut off the last word of a name, so it takes the row. */}
        <Text
          style={[
            styles.name,
            styles.rowName,
            { color: archived ? colors.textMuted : colors.text },
          ]}
        >
          {name}
          {archived ? ` · ${t('cat.archived')}` : ''}
        </Text>
        {group !== undefined && (
          <Text style={{ color: colors.textMuted }}>({group.children.length})</Text>
        )}
      </>
    );
    return (
      <View
        key={category.id}
        testID={`category-${name}`}
        style={[styles.row, { borderBottomColor: colors.border }, !isMain && styles.child]}
      >
        {expandable ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            accessibilityLabel={t(open ? 'cat.collapse' : 'cat.expand', { name })}
            accessibilityHint={t('cat.subCount', { count: String(group.children.length) })}
            testID={`category-toggle-${name}`}
            onPress={() => {
              const next = new Set(expanded);
              if (next.has(category.id)) next.delete(category.id);
              else next.add(category.id);
              setExpanded(next);
            }}
            style={styles.main}
          >
            {content}
          </Pressable>
        ) : (
          <View style={styles.main}>{content}</View>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('cat.actionsFor', { name })}
          testID={`category-actions-${name}`}
          onPress={() => setMenu({ entry, first: index === 0, last: index === siblings - 1 })}
          style={styles.menuButton}
        >
          <Text style={{ color: colors.textMuted, fontSize: TYPE.title.size }}>⋯</Text>
        </Pressable>
      </View>
    );
  };

  const menuFor = (target: MenuTarget) => {
    const { category, name, archived } = target.entry;
    const edit = (moving: boolean) => {
      setMenu(null);
      setProblem(null);
      setEditing({ mode: 'edit', category, name, moving });
    };
    const act = (work: () => Promise<unknown>) => {
      setMenu(null);
      run(work);
    };
    return (
      <Modal transparent animationType="fade" onRequestClose={() => setMenu(null)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.cancel')}
          testID="category-menu-backdrop"
          style={styles.backdrop}
          onPress={() => setMenu(null)}
        />
        <View style={[styles.sheet, { backgroundColor: colors.surface }]}>
          <Text style={[styles.name, { color: colors.text }]}>{name}</Text>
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
            label={t('cat.edit')}
            testID="category-edit"
            onPress={() => edit(false)}
          />
          <Button
            kind="secondary"
            label={t('cat.moveUp')}
            disabled={target.first || busy}
            testID="category-up"
            onPress={() => act(() => moveCategory(deps, active, category.id, 'up'))}
          />
          <Button
            kind="secondary"
            label={t('cat.moveDown')}
            disabled={target.last || busy}
            testID="category-down"
            onPress={() => act(() => moveCategory(deps, active, category.id, 'down'))}
          />
          <Button
            kind="secondary"
            label={t('cat.moveTo')}
            testID="category-move-to"
            onPress={() => edit(true)}
          />
          <Button
            kind="secondary"
            label={archived ? t('cat.restore') : t('cat.archive')}
            disabled={busy}
            testID="category-archive"
            onPress={() =>
              act(() =>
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
            onPress={() => {
              setMenu(null);
              Alert.alert(t('cat.deleteConfirm', { name }), undefined, [
                { text: t('common.cancel'), style: 'cancel' },
                {
                  text: t('cat.delete'),
                  style: 'destructive',
                  onPress: () => run(() => deleteCategory(deps, active, category)),
                },
              ]);
            }}
          />
        </View>
      </Modal>
    );
  };

  return (
    // A new key when the form opens or closes starts the screen at the top.
    <Screen key={editing ? 'editing' : 'list'} title={t('screen.S11')} testID="screen-S11">
      <AwaitingDataNotice />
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
        <AlertText style={{ color: colors.expense }}>{problemText(problem)}</AlertText>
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
                  setExpanded(new Set([...expanded, form.parentId]));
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
            {(searching || expanded.has(group.category.id)) &&
              group.children.map((child, j) => row(child, group.children.length, j))}
          </View>
        ))
      )}
      {menu && menuFor(menu)}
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
        onChange={setParentId}
        testID="category-parent"
      />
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
      {error && <AlertText style={{ color: colors.expense }}>{error}</AlertText>}
      <View style={styles.actions}>
        <Button
          label={t('common.save')}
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
            if (original && moving) {
              setChecking(true);
              void categoryMoveNeedsConfirmation(active, original)
                .then((ask) => {
                  if (!ask) save();
                  else {
                    Alert.alert(t('cat.confirmMove'), t('cat.moveWarning'), [
                      { text: t('common.cancel'), style: 'cancel' },
                      { text: t('cat.confirmMove'), onPress: save },
                    ]);
                  }
                })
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
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  child: { paddingStart: SPACE.lg },
  main: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    minHeight: 48,
  },
  mark: { width: 20, textAlign: 'center' },
  name: { flexShrink: 1, fontSize: TYPE.label.size, fontWeight: '600' },
  rowName: { flex: 1 },
  menuButton: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { gap: SPACE.sm, padding: SPACE.lg },
  folder: { width: 16, height: 14 },
  folderTab: {
    width: 7,
    height: 3,
    borderTopWidth: 1,
    borderStartWidth: 1,
    borderEndWidth: 1,
    borderTopStartRadius: 2,
    borderTopEndRadius: 2,
  },
  folderBody: { flex: 1, borderWidth: 1, borderRadius: 2, borderTopStartRadius: 0 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.sm },
});
