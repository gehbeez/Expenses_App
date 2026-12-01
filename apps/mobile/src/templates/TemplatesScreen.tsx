import {
  TemplateError,
  archivedTemplateList,
  deleteTemplate,
  duplicateTemplate,
  isTemplateArchived,
  setTemplateArchived,
  setTemplateFavourite,
  templateList,
  type TemplateSort,
  type TemplateSummary,
} from '@expense-planner/application';
import type { HistoryType } from '@expense-planner/contracts';
import { RADIUS, SPACE, TYPE, formatDateTime } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { Icon } from '../components/Icon.tsx';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { useCategoryLooks } from '../components/categoryLooks.ts';
import { RecordActions, RecordRow } from '../components/ListRows.tsx';
import { CategoryIcon, EmptyState } from '../components/premium.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
import { ruleEditorRoute } from '../recurring/parts.ts';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useTheme } from '../theme/useTheme.ts';
import { editorRoute } from '../transactions/parts.ts';
import { AlertText } from '../components/AlertText.tsx';

/**
 * S12 template list (EP-015); "Use" opens S04 filled in, nothing posts until Save. Favourites
 * come first; archived templates sit in a closed section at the end (EP-065, D3 to D6).
 */
export function TemplatesScreen() {
  const { active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [text, setText] = useState('');
  const [sort, setSort] = useState<TemplateSort>('recent');
  const [type, setType] = useState<HistoryType | ''>('');
  const list = useQuery({
    queryKey: ['templates', 'list', text, sort, type],
    queryFn: () => templateList(active, { text, sort, type: type === '' ? null : type }),
  });
  const archived = useQuery({
    queryKey: ['templates', 'archived', text, sort, type],
    queryFn: () => archivedTemplateList(active, { text, sort, type: type === '' ? null : type }),
  });
  const [showArchived, setShowArchived] = useState(false);
  const searching = text.trim() !== '' || type !== '';
  // An empty list offers its one action in the empty state (EP-093), not twice.
  const empty = !searching && list.data?.length === 0;
  return (
    <Screen title={t('screen.S12')} testID="screen-S12">
      <Text style={{ color: colors.textMuted }}>{t('tpl.hint')}</Text>
      {!empty && (
        <View style={styles.actions}>
          <Button label={t('tpl.add')} onPress={() => router.push('/template')} testID="tpl-add" />
        </View>
      )}
      <Field label={t('tpl.search')} value={text} onChangeText={setText} testID="tpl-search" />
      <ChoiceList
        label={t('tpl.sort')}
        choices={[
          { value: 'recent', label: t('tpl.sort.recent') },
          { value: 'name', label: t('tpl.sort.name') },
        ]}
        value={sort}
        onChange={(v) => setSort(v as TemplateSort)}
        testID="tpl-sort"
      />
      <ChoiceList
        label={t('tx.type')}
        choices={[
          { value: '', label: t('tpl.type.all') },
          { value: 'expense', label: t('tx.type.expense') },
          { value: 'income', label: t('tx.type.income') },
          { value: 'transfer', label: t('tx.type.transfer') },
        ]}
        value={type}
        onChange={(v) => setType(v as HistoryType | '')}
        testID="tpl-type"
      />
      {list.isPending ? (
        <Text style={{ color: colors.textMuted }}>{t('common.loading')}</Text>
      ) : list.data?.length === 0 ? (
        <View testID="templates-empty">
          {searching ? (
            <EmptyState icon="search" title={t('tpl.noResults')} />
          ) : (
            <EmptyState
              icon="template"
              title={t(archived.data?.length ? 'tpl.allArchived' : 'tpl.empty')}
              action={
                <Button
                  label={t('tpl.add')}
                  onPress={() => router.push('/template')}
                  testID="tpl-add"
                />
              }
            />
          )}
        </View>
      ) : (
        list.data?.map((summary) => <TemplateRow key={summary.template.id} summary={summary} />)
      )}
      {archived.data && archived.data.length > 0 && (
        <>
          <Button
            kind="secondary"
            label={`${showArchived ? '▾' : '▸'} ${t('tpl.archivedSection', {
              count: String(archived.data.length),
            })}`}
            onPress={() => setShowArchived(!showArchived)}
            testID="templates-archived"
          />
          {showArchived && (
            <>
              <Text style={{ color: colors.textMuted }}>{t('tpl.archivedHint')}</Text>
              {archived.data.map((summary) => (
                <TemplateRow key={summary.template.id} summary={summary} />
              ))}
            </>
          )}
        </>
      )}
    </Screen>
  );
}

function TemplateRow({ summary }: { summary: TemplateSummary }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const [problem, setProblem] = useState<string | null>(null);
  const looks = useCategoryLooks();
  const { template, walletName, categoryName, currency } = summary;
  const run = (work: () => Promise<unknown>) => {
    setProblem(null);
    work().catch((error: unknown) =>
      setProblem(
        error instanceof TemplateError &&
          (error.problem === 'conflict' || error.problem === 'notFound')
          ? t(`tpl.error.${error.problem}`)
          : t('error.generic'),
      ),
    );
  };
  const details = [t(`tx.type.${template.type}`), walletName, categoryName].filter(
    (d): d is string => Boolean(d),
  );
  const look = template.categoryId ? looks.get(template.categoryId) : undefined;
  const archived = isTemplateArchived(template);
  const favourite = template.favourite === true;
  return (
    <RecordRow
      testID={`template-${template.title}`}
      titleAccessory={
        archived ? undefined : (
          <Pressable
            accessibilityRole="togglebutton"
            accessibilityLabel={t('tpl.favouriteFor', { title: template.title })}
            accessibilityState={{ checked: favourite }}
            testID={`tpl-star-${template.title}`}
            hitSlop={8}
            style={styles.star}
            onPress={() => run(() => setTemplateFavourite(deps, active, template, !favourite))}
          >
            <Icon
              name="star"
              filled={favourite}
              color={favourite ? colors.accentText : colors.textMuted}
            />
          </Pressable>
        )
      }
      icon={<CategoryIcon icon={look?.icon ?? TYPE_ICONS[template.type]} colorKey={look?.key} />}
      title={template.title}
      amount={
        template.amountMinor !== null && currency !== null ? (
          <AmountText
            size="body"
            money={{ currency, amountMinor: template.amountMinor }}
            {...(template.type === 'transfer' ? {} : { kind: template.type })}
          />
        ) : undefined
      }
      meta={[
        details.join(' · '),
        template.lastUsedAt
          ? t('tpl.lastUsed', {
              date: formatDateTime(template.lastUsedAt, active.profile.timeZone, language, dates),
            })
          : t('tpl.never'),
      ]}
    >
      <RecordActions>
        {archived ? (
          <Button
            size="compact"
            label={t('tpl.restore')}
            testID={`tpl-restore-${template.title}`}
            onPress={() => run(() => setTemplateArchived(deps, active, template, false))}
          />
        ) : (
          <>
            <Button
              size="compact"
              label={t('tpl.use')}
              testID={`tpl-use-${template.title}`}
              onPress={() =>
                router.push(editorRoute({ action: 'create', templateId: template.id }))
              }
            />
            <Button
              size="compact"
              kind="secondary"
              label={t('tpl.edit')}
              testID={`tpl-edit-${template.title}`}
              onPress={() => router.push({ pathname: '/template', params: { id: template.id } })}
            />
            <Button
              size="compact"
              kind="secondary"
              label={t('tpl.duplicate')}
              testID={`tpl-duplicate-${template.title}`}
              onPress={() =>
                run(() =>
                  duplicateTemplate(
                    deps,
                    active,
                    template,
                    t('tpl.copyTitle', { title: template.title }),
                  ),
                )
              }
            />
            <Button
              size="compact"
              kind="secondary"
              label={t('rec.make')}
              testID={`tpl-recurring-${template.title}`}
              onPress={() => router.push(ruleEditorRoute({ templateId: template.id }))}
            />
            <Button
              size="compact"
              kind="secondary"
              label={t('tpl.archive')}
              testID={`tpl-archive-${template.title}`}
              onPress={() => run(() => setTemplateArchived(deps, active, template, true))}
            />
          </>
        )}
        <Button
          size="compact"
          kind="secondary"
          label={t('tpl.delete')}
          testID={`tpl-delete-${template.title}`}
          onPress={() =>
            Alert.alert(t('tpl.deleteConfirm', { title: template.title }), undefined, [
              { text: t('common.cancel'), style: 'cancel' },
              {
                text: t('tpl.delete'),
                style: 'destructive',
                onPress: () => run(() => deleteTemplate(deps, active, template)),
              },
            ])
          }
        />
      </RecordActions>
      {problem && <AlertText style={{ color: colors.expense }}>{problem}</AlertText>}
    </RecordRow>
  );
}

/** The icon of a record type with no category (a transfer, or a category not found). */
const TYPE_ICONS = { expense: 'expense', income: 'income', transfer: 'transfer' } as const;

const styles = StyleSheet.create({
  row: {
    marginTop: SPACE.sm,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.md,
    gap: 2,
  },
  inline: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  title: { flexShrink: 1, fontSize: TYPE.label.size, fontWeight: '600' },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  empty: { marginTop: SPACE.lg, fontSize: TYPE.body.size },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.sm },
  // A 40 dp drawing; hitSlop takes the target to 56 dp (P2-7).
  star: { minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
});
