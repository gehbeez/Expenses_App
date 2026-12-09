'use client';
import type { CurrencyCode } from '@expense-planner/contracts';

import {
  ImportFileError,
  applyImport,
  XLSX_MIME,
  exportCsv,
  exportXlsx,
  exportStatusOf,
  planImport,
  type ImportLine,
  type ImportPlan,
  type ImportResult,
} from '@expense-planner/application';
import { exportReminder } from '@expense-planner/data-access';
import { storageStatus } from '@expense-planner/data-access/indexeddb';
import { formatAmount, type MessageKey } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { Button } from '../components/Button.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { xlsxLabels } from './xlsxLabels.ts';

/** Hands a file to the browser as a download (EP-027, EP-066). */
function download(fileName: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Exports and downloads the CSV; resolves to the number of rows. */
export function useExportCsv(): () => Promise<number> {
  const { deps, active } = useServices();
  return async () => {
    const file = await exportCsv(deps, active);
    download(file.fileName, new Blob([file.text], { type: 'text/csv;charset=utf-8' }));
    return file.rows;
  };
}

/** Exports and downloads the Excel workbook (EP-066); resolves to the number of rows. */
function useExportXlsx(): () => Promise<number> {
  const { deps, active } = useServices();
  return async () => {
    const book = await exportXlsx(deps, active, xlsxLabels);
    download(book.fileName, new Blob(book.parts as BlobPart[], { type: XLSX_MIME }));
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

/** S16 "Export and import" (EP-027): export, then import with a preview before saving. */
export function DataCard() {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  // ADR-048 (D7): Return totals per currency, for the import summary.
  const amountsText = (amounts: readonly { currency: CurrencyCode; amountMinor: number }[]) =>
    amounts.map((a) => formatAmount(a, language).text).join(', ');
  const exportCsvNow = useExportCsv();
  const exportXlsxNow = useExportXlsx();
  const [exported, setExported] = useState<number | null>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [anyway, setAnyway] = useState<Set<number>>(new Set());
  const [result, setResult] = useState<ImportResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState<'csv' | 'xlsx' | null>(null);

  const fail = (error: unknown) => {
    if (error instanceof ImportFileError) {
      setProblem(t(`import.file.${error.problem}`, { line: String(error.line ?? '') }));
    } else {
      setProblem(t('error.generic'));
    }
  };

  return (
    <div className="card" data-testid="data">
      <p className="hint">{t('export.hint')}</p>
      <div className="actions">
        {(['csv', 'xlsx'] as const).map((format) => (
          <Button
            key={format}
            kind={format === 'csv' ? 'primary' : 'secondary'}
            busy={exporting === format}
            disabled={exporting !== null && exporting !== format}
            data-testid={`export-${format}`}
            onClick={() => {
              setExporting(format);
              setProblem(null);
              setExported(null);
              (format === 'csv' ? exportCsvNow : exportXlsxNow)()
                .then(setExported)
                .catch(() => setProblem(t('error.generic')))
                .finally(() => setExporting(null));
            }}
          >
            {t(format === 'csv' ? 'export.csv' : 'export.xlsx')}
          </Button>
        ))}
      </div>
      {exported !== null && (
        <p role="status" data-testid="export-done">
          {t('export.done', { count: String(exported) })}
        </p>
      )}
      <div className="field">
        <label className="label" htmlFor="import-file">
          {t('import.csv')}
        </label>
        <input
          id="import-file"
          className="input"
          type="file"
          accept=".csv,text/csv"
          aria-describedby="import-hint"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) return;
            setPlan(null);
            setResult(null);
            setProblem(null);
            setAnyway(new Set());
            file
              .text()
              .then((text) => planImport(active, text))
              .then(setPlan)
              .catch(fail);
          }}
        />
        <p className="hint" id="import-hint">
          {t('import.hint')}
        </p>
      </div>
      {problem && (
        <p className="field-error" role="alert">
          {problem}
        </p>
      )}
      {plan && (
        <section aria-labelledby="import-preview" data-testid="import-preview">
          <h2 id="import-preview" className="card-title">
            {t('import.preview')}
          </h2>
          <ul className="amount-list">
            <li>{t('import.count.new', { count: String(plan.counts.new) })}</li>
            <li>{t('import.count.duplicate', { count: String(plan.counts.duplicate) })}</li>
            <li>{t('import.count.skipped', { count: String(plan.counts.skipped) })}</li>
            <li>{t('import.count.error', { count: String(plan.counts.error) })}</li>
          </ul>
          {plan.newWallets.length > 0 && (
            <p>
              {t('import.newWallets', {
                names: plan.newWallets.map((w) => `${w.name} (${w.currency})`).join(', '),
              })}
            </p>
          )}
          {plan.newCategories.length > 0 && (
            <p>
              {t('import.newCategories', {
                names: plan.newCategories.map((c) => c.path).join(', '),
              })}
            </p>
          )}
          {plan.returns.cashImported.length > 0 && (
            <p data-testid="import-returns-cash">
              {t('import.returns.cashImported', {
                amounts: amountsText(plan.returns.cashImported),
              })}
            </p>
          )}
          {plan.returns.debtSkipped.length > 0 && (
            <p className="notice" data-testid="import-returns-skipped">
              {t('import.returns.debtSkipped', { amounts: amountsText(plan.returns.debtSkipped) })}
            </p>
          )}
          {plan.debtMovements > 0 && (
            <p data-testid="import-debt-movements">
              {t('import.debtMovements', { count: String(plan.debtMovements) })}
            </p>
          )}
          <ul className="import-lines">
            {plan.lines
              .filter((l) => l.outcome.kind !== 'new' || l.notice !== undefined)
              .map((l) => (
                <li key={l.line} data-line={l.line}>
                  <span>
                    {t('import.line', { line: String(l.line) })} · {l.type} · {l.localDate} ·{' '}
                    <bdi dir="ltr">
                      {l.amount} {l.currency}
                    </bdi>
                  </span>
                  <span className="hint">{t(outcomeKey(l))}</span>
                  {l.notice && (
                    <span className="hint" data-testid="import-notice">
                      {t(`import.notice.${l.notice}`)}
                    </span>
                  )}
                  {l.outcome.kind === 'duplicate' && (
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={anyway.has(l.line)}
                        onChange={(e) => {
                          const next = new Set(anyway);
                          if (e.target.checked) next.add(l.line);
                          else next.delete(l.line);
                          setAnyway(next);
                        }}
                      />
                      <span>{t('import.anyway')}</span>
                    </label>
                  )}
                </li>
              ))}
          </ul>
          <div className="actions">
            <Button onClick={() => setPlan(null)}>{t('common.cancel')}</Button>
            <Button
              kind="primary"
              busy={busy}
              disabled={plan.counts.new + anyway.size === 0}
              onClick={() => {
                setBusy(true);
                applyImport(deps, active, plan, anyway)
                  .then((r) => {
                    setResult(r);
                    setPlan(null);
                  })
                  .catch(fail)
                  .finally(() => setBusy(false));
              }}
            >
              {t('import.confirm')}
            </Button>
          </div>
        </section>
      )}
      {result && (
        <div role="status" data-testid="import-result">
          <p>{t('import.result', { count: String(result.imported) })}</p>
          {result.failed.length > 0 && (
            <p className="field-error">
              {t('import.failed', { lines: result.failed.map((f) => f.line).join(', ') })}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Web export reminder on S02 (EP-005 policy, EP-027). "Not now" hides it until the next visit. */
export function ExportReminder() {
  const { active } = useServices();
  const { t } = useLanguage();
  const exportNow = useExportCsv();
  const [hidden, setHidden] = useState(false);
  const due = useQuery({
    queryKey: ['settings', 'exportReminder'],
    // Time passes without a change event: check again on each visit to S02.
    staleTime: 0,
    queryFn: async () => {
      const [status, storage] = await Promise.all([exportStatusOf(active), storageStatus()]);
      return {
        reminder: exportReminder({
          ...status,
          persisted: storage.persisted,
          now: new Date().toISOString(),
        }),
        never: status.lastExportAt === null,
      };
    },
  });
  if (hidden || !due.data?.reminder.due) return null;
  const { reminder, never } = due.data;
  return (
    <div className="card reminder" role="status" data-testid="export-reminder">
      <h2 className="card-title">{t('reminder.title')}</h2>
      <p>
        {never
          ? t('reminder.never')
          : reminder.reason === 'transactions'
            ? t('reminder.transactions')
            : t('reminder.days', { days: String(reminder.daysSinceExport) })}
      </p>
      <div className="actions">
        <Button onClick={() => setHidden(true)}>{t('reminder.later')}</Button>
        <Button kind="primary" onClick={() => void exportNow()}>
          {t('reminder.action')}
        </Button>
      </div>
    </div>
  );
}
