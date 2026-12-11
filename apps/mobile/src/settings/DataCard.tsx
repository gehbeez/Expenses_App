import type { CurrencyCode } from '@expense-planner/contracts';
import {
  ImportFileError,
  applyImport,
  XLSX_MIME,
  exportCsv,
  exportXlsx,
  planImport,
  type ImportLine,
  type ImportPlan,
  type ImportResult,
} from '@expense-planner/application';
import { SPACE, TYPE, formatAmount, type MessageKey } from '@expense-planner/ui';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { CheckList } from '../components/CheckList.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { pickText, saveAndShare, saveAndSharePieces } from '../services/files.ts';
import { useTheme } from '../theme/useTheme.ts';
import { xlsxLabels } from './xlsxLabels.ts';

/** Exports the CSV and opens the share sheet; resolves to the number of rows. */
export function useExportCsv(): () => Promise<number> {
  const { deps, active } = useServices();
  return async () => {
    const file = await exportCsv(deps, active);
    await saveAndShare(file.fileName, file.text, 'text/csv');
    return file.rows;
  };
}

/** Exports the Excel workbook and opens the share sheet (EP-066); resolves to the row count. */
function useExportXlsx(): () => Promise<number> {
  const { deps, active } = useServices();
  return async () => {
    const book = await exportXlsx(deps, active, xlsxLabels);
    await saveAndSharePieces(book.fileName, book.parts, XLSX_MIME);
    return book.rows;
  };
}

function outcomeKey(line: ImportLine): MessageKey {
  const o = line.outcome;
  if (o.kind === 'new') return 'import.outcome.new';
  if (o.kind === 'duplicate') return `import.outcome.${o.reason}`;
  if (o.kind === 'skipped') return `import.outcome.${o.reason}`;
  return `import.problem.${o.problem}`;
}

/** S16 "Export and import" on Android (EP-027): the same use cases as web. */
export function DataCard() {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  // ADR-048 (D7): Return totals per currency, for the import summary.
  const amountsText = (amounts: readonly { currency: CurrencyCode; amountMinor: number }[]) =>
    amounts.map((a) => formatAmount(a, language).text).join(', ');
  const colors = useTheme();
  const exportCsvNow = useExportCsv();
  const exportXlsxNow = useExportXlsx();
  const [exported, setExported] = useState<number | null>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [anyway, setAnyway] = useState<string[]>([]);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const fail = (error: unknown) =>
    setProblem(
      error instanceof ImportFileError
        ? t(`import.file.${error.problem}`, { line: String(error.line ?? '') })
        : t('error.generic'),
    );
  const muted = [styles.caption, { color: colors.textMuted }];
  const body = [styles.body, { color: colors.text }];
  const flagged = plan
    ? plan.lines.filter((l) => l.outcome.kind !== 'new' || l.notice !== undefined)
    : [];

  return (
    <Card>
      <Text style={muted}>{t('export.hint')}</Text>
      {(['csv', 'xlsx'] as const).map((format) => (
        <Button
          key={format}
          kind={format === 'csv' ? 'primary' : 'secondary'}
          label={t(format === 'csv' ? 'export.csv' : 'export.xlsx')}
          disabled={busy}
          testID={`export-${format}`}
          onPress={() => {
            setBusy(true);
            setProblem(null);
            setExported(null);
            (format === 'csv' ? exportCsvNow : exportXlsxNow)()
              .then(setExported)
              .catch(() => setProblem(t('error.generic')))
              .finally(() => setBusy(false));
          }}
        />
      ))}
      {exported !== null && (
        <Text style={body} accessibilityLiveRegion="polite" testID="export-done">
          {t('export.done', { count: String(exported) })}
        </Text>
      )}
      <Text style={muted}>{t('import.hint')}</Text>
      <Button
        label={t('import.choose')}
        disabled={busy}
        testID="import-choose"
        onPress={() => {
          setPlan(null);
          setResult(null);
          setProblem(null);
          setAnyway([]);
          pickText(['text/csv', 'text/comma-separated-values', 'text/plain'])
            .then((text) => (text === null ? null : planImport(active, text)))
            .then(setPlan)
            .catch(fail);
        }}
      />
      {problem && <AlertText style={{ color: colors.expense }}>{problem}</AlertText>}
      {plan && (
        <View style={styles.section} testID="import-preview">
          <Text style={[styles.body, { color: colors.text, fontWeight: '700' }]}>
            {t('import.preview')}
          </Text>
          <Text style={body}>{t('import.count.new', { count: String(plan.counts.new) })}</Text>
          <Text style={body}>
            {t('import.count.duplicate', { count: String(plan.counts.duplicate) })}
          </Text>
          <Text style={body}>
            {t('import.count.skipped', { count: String(plan.counts.skipped) })}
          </Text>
          <Text style={body}>{t('import.count.error', { count: String(plan.counts.error) })}</Text>
          {plan.newWallets.length > 0 && (
            <Text style={body}>
              {t('import.newWallets', {
                names: plan.newWallets.map((w) => `${w.name} (${w.currency})`).join(', '),
              })}
            </Text>
          )}
          {plan.newCategories.length > 0 && (
            <Text style={body}>
              {t('import.newCategories', {
                names: plan.newCategories.map((c) => c.path).join(', '),
              })}
            </Text>
          )}
          {plan.returns.cashImported.length > 0 && (
            <Text style={body} testID="import-returns-cash">
              {t('import.returns.cashImported', {
                amounts: amountsText(plan.returns.cashImported),
              })}
            </Text>
          )}
          {plan.returns.debtSkipped.length > 0 && (
            <Text style={body} testID="import-returns-skipped">
              {t('import.returns.debtSkipped', { amounts: amountsText(plan.returns.debtSkipped) })}
            </Text>
          )}
          {plan.debtMovements > 0 && (
            <Text style={body} testID="import-debt-movements">
              {t('import.debtMovements', { count: String(plan.debtMovements) })}
            </Text>
          )}
          {flagged.map((l) => (
            <View key={l.line} style={styles.line}>
              <Text style={body}>
                {t('import.line', { line: String(l.line) })} · {l.type} · {l.localDate} · {l.amount}{' '}
                {l.currency}
              </Text>
              <Text style={muted}>{t(outcomeKey(l))}</Text>
              {l.notice && (
                <Text style={muted} testID="import-notice">
                  {t(`import.notice.${l.notice}`)}
                </Text>
              )}
            </View>
          ))}
          {flagged.some((l) => l.outcome.kind === 'duplicate') && (
            <CheckList
              label={t('import.anyway')}
              items={flagged
                .filter((l) => l.outcome.kind === 'duplicate')
                .map((l) => ({
                  value: String(l.line),
                  label: t('import.line', { line: String(l.line) }),
                }))}
              selected={anyway}
              onToggle={(v) =>
                setAnyway((a) => (a.includes(v) ? a.filter((x) => x !== v) : [...a, v]))
              }
              testID="import-anyway"
            />
          )}
          <Button label={t('common.cancel')} onPress={() => setPlan(null)} />
          <Button
            kind="primary"
            label={t('import.confirm')}
            disabled={busy || plan.counts.new + anyway.length === 0}
            testID="import-confirm"
            onPress={() => {
              setBusy(true);
              applyImport(deps, active, plan, new Set(anyway.map(Number)))
                .then((r) => {
                  setResult(r);
                  setPlan(null);
                })
                .catch(fail)
                .finally(() => setBusy(false));
            }}
          />
        </View>
      )}
      {result && (
        <View accessibilityLiveRegion="polite" testID="import-result">
          <Text style={body}>{t('import.result', { count: String(result.imported) })}</Text>
          {result.failed.length > 0 && (
            <AlertText style={{ color: colors.expense }}>
              {t('import.failed', { lines: result.failed.map((f) => f.line).join(', ') })}
            </AlertText>
          )}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  section: { gap: SPACE.sm, marginTop: SPACE.md },
  line: { gap: SPACE.xs },
  body: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
});
