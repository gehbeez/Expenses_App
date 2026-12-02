import {
  createTag,
  deleteTag,
  renameTag,
  tagIssueOf,
  tagList,
  type TagIssue,
  type TagRow,
} from '@expense-planner/application';
import { normalizeSearchText } from '@expense-planner/domain';
import { SPACE } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { Button } from '../components/Button.tsx';
import { Field } from '../components/Field.tsx';
import { RecordActions, RecordRow } from '../components/ListRows.tsx';
import { Screen } from '../components/Screen.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { Text } from '../components/Text.tsx';
import { useToast } from '../components/Toast.tsx';
import { CategoryIcon, EmptyState, SearchBar } from '../components/premium.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { tagHistoryRoute, tagMessageOf } from '../events/parts.ts';

const SEARCH_FROM = 10;

/** A one-field form: the new tag's name, or a tag's new name. */
function NameForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  testID,
}: {
  initial: string;
  submitLabel: string;
  onSubmit: (name: string) => Promise<void>;
  onCancel: () => void;
  testID: string;
}) {
  const { t } = useLanguage();
  const [name, setName] = useState(initial);
  const [issue, setIssue] = useState<TagIssue | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <View style={styles.form} testID={testID}>
      <Field
        label={t('tag.name')}
        value={name}
        onChangeText={setName}
        maxLength={60}
        error={issue !== null ? t(tagMessageOf(issue)) : null}
        testID={`${testID}-name`}
      />
      <View style={styles.actions}>
        <Button
          label={submitLabel}
          disabled={busy}
          testID={`${testID}-save`}
          onPress={() => {
            setBusy(true);
            setIssue(null);
            onSubmit(name)
              .catch((error: unknown) => setIssue(tagIssueOf(error)))
              .finally(() => setBusy(false));
          }}
        />
        <Button kind="secondary" label={t('common.cancel')} onPress={onCancel} />
      </View>
    </View>
  );
}

function TagRowView({ row }: { row: TagRow }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const toast = useToast();
  const [renaming, setRenaming] = useState(false);
  const [problem, setProblem] = useState<TagIssue | null>(null);
  const { tag, transactionCount } = row;
  if (renaming) {
    return (
      <NameForm
        initial={tag.name}
        submitLabel={t('common.save')}
        onCancel={() => setRenaming(false)}
        onSubmit={async (name) => {
          await renameTag(deps, active, tag.id, name, tag.version);
          setRenaming(false);
          toast.saved();
        }}
        testID="tag-rename"
      />
    );
  }
  return (
    <RecordRow
      icon={<CategoryIcon icon="tag" />}
      title={tag.name}
      meta={[t('tag.count', { n: String(transactionCount) })]}
      onPress={() => router.push(tagHistoryRoute(tag.id))}
      testID={`tag-row-${tag.name}`}
    >
      {problem !== null && (
        <AlertText style={{ color: colors.expense }}>{t(tagMessageOf(problem))}</AlertText>
      )}
      <RecordActions>
        <Button
          kind="secondary"
          size="compact"
          label={t('tag.rename')}
          onPress={() => setRenaming(true)}
          testID={`tag-rename-${tag.name}`}
        />
        <Button
          kind="secondary"
          size="compact"
          label={t('tag.delete')}
          testID={`tag-delete-${tag.name}`}
          onPress={() =>
            Alert.alert(
              t('tag.deleteConfirm', { name: tag.name, n: String(transactionCount) }),
              undefined,
              [
                { text: t('common.cancel'), style: 'cancel' },
                {
                  text: t('tag.delete'),
                  style: 'destructive',
                  onPress: () => {
                    setProblem(null);
                    deleteTag(deps, active, tag.id, tag.version).catch((error: unknown) =>
                      setProblem(tagIssueOf(error)),
                    );
                  },
                },
              ],
            )
          }
        />
      </RecordActions>
    </RecordRow>
  );
}

/** S30 (EP-039) on the More stack: every tag by name, with how many transactions carry it. */
export function TagsScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const view = useQuery({ queryKey: ['tags', 'list'], queryFn: () => tagList(active) });
  const rows = view.data ?? [];
  const q = normalizeSearchText(query);
  const shown = q === '' ? rows : rows.filter((r) => normalizeSearchText(r.tag.name).includes(q));
  const addForm = adding ? (
    <NameForm
      initial=""
      submitLabel={t('tag.add')}
      onCancel={() => setAdding(false)}
      onSubmit={async (name) => {
        await createTag(deps, active, name);
        setAdding(false);
        toast.saved();
      }}
      testID="tag-new"
    />
  ) : null;
  return (
    <Screen title={t('screen.S30')} testID="screen-S30" avoidKeyboard>
      <Text style={{ color: colors.textMuted }}>{t('tag.hint')}</Text>
      {rows.length > 0 && !adding && (
        <View style={styles.actions}>
          <Button label={t('tag.add')} onPress={() => setAdding(true)} testID="tag-add" />
        </View>
      )}
      {view.isPending ? (
        <Text style={{ color: colors.text }}>{t('common.loading')}</Text>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : rows.length === 0 ? (
        (addForm ?? (
          <View testID="tags-empty">
            <EmptyState
              icon="tag"
              title={t('tag.empty')}
              action={
                <Button
                  label={t('tag.emptyAction')}
                  onPress={() => setAdding(true)}
                  testID="tag-add"
                />
              }
            />
          </View>
        ))
      ) : (
        <>
          {addForm}
          {rows.length > SEARCH_FROM && (
            <SearchBar
              value={query}
              onChange={setQuery}
              label={t('tag.search')}
              placeholder={t('tag.search')}
              testID="tag-search"
            />
          )}
          {shown.length === 0 ? (
            <Text style={{ color: colors.textMuted }}>{t('ds.noMatches')}</Text>
          ) : (
            shown.map((row) => <TagRowView key={row.tag.id} row={row} />)
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  form: { gap: SPACE.sm, marginTop: SPACE.md },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.md },
});
