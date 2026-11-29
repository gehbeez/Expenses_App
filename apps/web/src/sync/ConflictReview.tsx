'use client';

import {
  categoryName,
  listConflicts,
  resolveConflict,
  type ConflictChoice,
  type ConflictView,
} from '@expense-planner/application';
import { conflictRecordLabel, conflictRows } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { Button, LinkButton } from '../components/Button.tsx';
import { BackLink } from '../components/ListRows.tsx';
import { CategoryIcon, EmptyState } from '../components/premium.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { editorHref } from '../transactions/parts.ts';

export const REVIEW_PATH = '/more/sync/review/';

/**
 * Changes waiting for review (EP-022). Keyed under `ledger`, so every commit and every sync that
 * changes what screens show reads them again.
 */
export function useConflicts() {
  const { active } = useServices();
  return useQuery({ queryKey: ['ledger', 'conflicts'], queryFn: () => listConflicts(active) });
}

/** Ids of records with a change waiting for review, for the S03 mark and S05 (D10). */
export function useConflictedIds(): ReadonlySet<string> {
  const conflicts = useConflicts();
  return new Set((conflicts.data ?? []).flatMap((v) => v.records.map((r) => r.id)));
}

/**
 * S02, S03, S07, S08 and S10 while any change waits for review (D10): figures use the synced
 * version. Not dismissible.
 */
export function ConflictBanner() {
  const { t } = useLanguage();
  const conflicts = useConflicts();
  if ((conflicts.data?.length ?? 0) === 0) return null;
  return (
    <p className="card notice" role="status" data-testid="conflict-banner">
      {t('conflict.banner')} <Link href={REVIEW_PATH}>{t('conflict.banner.link')}</Link>
    </p>
  );
}

function useLookups() {
  const { active } = useServices();
  const wallets = useQuery({
    queryKey: ['wallets', 'conflict-names'],
    queryFn: async () => [
      ...(await active.session.wallets.list({ includeArchived: true })),
      ...(await active.session.wallets.listDeleted()),
    ],
  });
  const categories = useQuery({
    queryKey: ['categories', 'conflict-names'],
    queryFn: () => active.session.categories.list({ includeArchived: true }),
  });
  return {
    walletName: (id: string) => wallets.data?.find((w) => w.id === id)?.name ?? null,
    categoryName: (id: string) => {
      const found = categories.data?.find((c) => c.id === id);
      return found ? categoryName(found, active.profile.locale) : null;
    },
    timeZone: active.profile.timeZone,
  };
}

/** S04 address for "Add as a new transaction" (D4): a duplicate of this device's version. */
function addNewHref(view: ConflictView): string {
  const type = view.primary.table === 'transfers' ? 'transfer' : 'transaction';
  return editorHref({
    action: 'duplicate',
    ref: { type, id: view.primary.id },
    conflictKey: view.key,
  });
}

/** One change waiting for review: both versions field by field, and the choices (D4). */
export function ConflictCard({ view }: { view: ConflictView }) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const lookups = useLookups();
  const dates = useDates();
  const [busy, setBusy] = useState<ConflictChoice | null>(null);
  const [failed, setFailed] = useState(false);
  const rows = view.records.flatMap((r) =>
    conflictRows(r.synced ?? r.mine, r.fields, language, {
      ...lookups,
      hijri: dates.hijri === true,
    }),
  );
  const choose = (choice: ConflictChoice) => {
    setBusy(choice);
    setFailed(false);
    resolveConflict(deps, active, view.key, choice)
      .catch(() => setFailed(true))
      .finally(() => setBusy(null));
  };
  const addable =
    view.syncedVoided &&
    (view.primary.table === 'transactions' || view.primary.table === 'transfers');
  return (
    <article className="card conflict" data-testid="conflict-card" data-kind={view.kind}>
      <div className="card-head">
        <CategoryIcon icon="alert" size="md" />
        <h2 className="card-title">{conflictRecordLabel(view.primary.table, language)}</h2>
      </div>
      <p>{t(`conflict.reason.${view.reason}`)}</p>
      <p className="hint">
        {view.syncedVoided ? t('conflict.syncedVoided') : t(`conflict.kind.${view.kind}`)}
      </p>
      {rows.length > 0 && view.kind !== 'created' && (
        <dl className="conflict-rows">
          {rows.map((row) => (
            <div key={row.field} className="conflict-row" data-field={row.field}>
              <dt>{row.label}</dt>
              <dd data-testid="conflict-synced">
                <span className="hint">{t('conflict.col.synced')}: </span>
                {row.synced}
              </dd>
              <dd data-testid="conflict-mine">
                <span className="hint">{t('conflict.col.mine')}: </span>
                {row.mine}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {failed && (
        <p className="field-error" role="alert">
          {t('conflict.error')}
        </p>
      )}
      <div className="actions">
        {view.canUseMine && (
          <Button
            kind="primary"
            busy={busy === 'useMine'}
            disabled={busy !== null}
            onClick={() => choose('useMine')}
            data-testid="conflict-use-mine"
          >
            {t('conflict.useMine')}
          </Button>
        )}
        {addable && (
          <LinkButton kind="primary" href={addNewHref(view)} data-testid="conflict-add-new">
            {t('conflict.addNew')}
          </LinkButton>
        )}
        <Button
          busy={busy === 'keepSynced'}
          disabled={busy !== null}
          onClick={() => choose('keepSynced')}
          data-testid="conflict-keep"
        >
          {view.kind === 'created' || view.reason === 'failed'
            ? t('conflict.discard')
            : t('conflict.keep')}
        </Button>
      </div>
    </article>
  );
}

/** S05: the changes waiting for review on this record, with both versions and the choices (D10). */
export function RecordConflicts({ id }: { id: string }) {
  const conflicts = useConflicts();
  const views = (conflicts.data ?? []).filter((v) => v.records.some((r) => r.id === id));
  return (
    <>
      {views.map((view) => (
        <ConflictCard key={view.key} view={view} />
      ))}
    </>
  );
}

/** Inside S17: every change waiting for review on this device (D3, D10). */
export function ConflictReviewScreen() {
  const { t } = useLanguage();
  const conflicts = useConflicts();
  return (
    <section className="screen" data-screen-id="S17">
      <BackLink href="/more/sync/" label={t('screen.S17')} />
      <h1 className="screen-title">{t('conflict.title')}</h1>
      {conflicts.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : conflicts.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void conflicts.refetch()} />
      ) : conflicts.data.length === 0 ? (
        // Nothing to review: no action to offer (Batch 2).
        <div className="card" data-testid="conflict-empty">
          <EmptyState icon="check" title={t('conflict.empty')} />
        </div>
      ) : (
        <>
          <p>{t('conflict.intro')}</p>
          {conflicts.data.map((view) => (
            <ConflictCard key={view.key} view={view} />
          ))}
        </>
      )}
    </section>
  );
}
