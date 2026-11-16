import {
  TemplateError,
  deleteTemplate,
  duplicateTemplate,
  templateList,
  type TemplateSort,
  type TemplateSummary,
} from '@expense-planner/application';
import type { HistoryType } from '@expense-planner/contracts';
import { RADIUS, SPACE, TYPE, formatDateTime } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
import { ruleEditorRoute } from '../recurring/parts.ts';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { editorRoute } from '../transactions/parts.ts';
import { AlertText } from '../components/AlertText.tsx';

/** S12 template list (EP-015); "Use" opens S04 filled in, nothing posts until Save. */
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
  const searching = text.trim() !== '' || type !== '';
  return (
    <Screen title={t('screen.S12')} testID="screen-S12">
      <Text style={{ color: colors.textMuted }}>{t('tpl.hint')}</Text>
      <View style={styles.actions}>
        <Button label={t('tpl.add')} onPress={() => router.push('/template')} testID="tpl-add" />
      </View>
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
        <Text testID="templates-empty" style={[styles.empty, { color: colors.textMuted }]}>
          {searching ? t('tpl.noResults') : t('tpl.empty')}
        </Text>
      ) : (
        list.data?.map((summary) => <TemplateRow key={summary.template.id} summary={summary} />)
      )}
    </Screen>
  );
}

function TemplateRow({ summary }: { summary: TemplateSummary }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [problem, setProblem] = useState<string | null>(null);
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
  const details = [t(`tx.type.${template.type}`), walletName, categoryName].filter(Boolean);
  return (
    <View
      testID={`template-${template.title}`}
      style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <View style={styles.inline}>
        <Text style={[styles.title, { color: colors.text }]}>{template.title}</Text>
        {template.amountMinor !== null && currency !== null && (
          <AmountText
            money={{ currency, amountMinor: template.amountMinor }}
            {...(template.type === 'transfer' ? {} : { kind: template.type })}
          />
        )}
      </View>
      <Text style={[styles.caption, { color: colors.textMuted }]}>{details.join(' · ')}</Text>
      <Text style={[styles.caption, { color: colors.textMuted }]}>
        {template.lastUsedAt
          ? t('tpl.lastUsed', {
              date: formatDateTime(template.lastUsedAt, active.profile.timeZone, language),
            })
          : t('tpl.never')}
      </Text>
      <View style={styles.actions}>
        <Button
          label={t('tpl.use')}
          testID={`tpl-use-${template.title}`}
          onPress={() => router.push(editorRoute({ action: 'create', templateId: template.id }))}
        />
        <Button
          kind="secondary"
          label={t('tpl.edit')}
          testID={`tpl-edit-${template.title}`}
          onPress={() => router.push({ pathname: '/template', params: { id: template.id } })}
        />
        <Button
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
          kind="secondary"
          label={t('rec.make')}
          testID={`tpl-recurring-${template.title}`}
          onPress={() => router.push(ruleEditorRoute({ templateId: template.id }))}
        />
        <Button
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
      </View>
      {problem && <AlertText style={{ color: colors.expense }}>{problem}</AlertText>}
    </View>
  );
}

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
});
