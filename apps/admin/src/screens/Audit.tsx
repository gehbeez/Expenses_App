'use client';
// D8: the audit log, newest first, 50 at a time. Read only; reading it is not logged.
import type { AdminAuditEvent } from '@expense-planner/contracts';
import { useCallback, useEffect, useState } from 'react';
import { auditLog } from '../api.ts';
import { useLanguage } from '../language.tsx';
import { CallFailed, NotAllowed } from '../Shell.tsx';

type State = { kind: 'loading' } | { kind: 'ready' } | { kind: 'forbidden' } | { kind: 'failed' };

export function Audit() {
  const { t, when } = useLanguage();
  const [events, setEvents] = useState<AdminAuditEvent[]>([]);
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [more, setMore] = useState(false);

  const load = useCallback(async (before: number | null) => {
    const answer = await auditLog(before);
    if (!answer.ok)
      return setState({ kind: answer.error === 'FORBIDDEN' ? 'forbidden' : 'failed' });
    setEvents((current) =>
      before === null ? answer.value.events : [...current, ...answer.value.events],
    );
    setMore(answer.value.events.length === 50);
    setState({ kind: 'ready' });
  }, []);
  const first = useCallback(() => {
    setState({ kind: 'loading' });
    void load(null);
  }, [load]);
  useEffect(first, [first]);

  return (
    <section aria-labelledby="audit-title">
      <h1 id="audit-title">{t('admin.audit.title')}</h1>
      <p className="muted">{t('admin.audit.hint')}</p>
      {state.kind === 'loading' ? (
        <p role="status">{t('common.loading')}</p>
      ) : state.kind === 'forbidden' ? (
        <NotAllowed />
      ) : state.kind === 'failed' ? (
        <CallFailed onRetry={first} />
      ) : events.length === 0 ? (
        <p className="card">{t('admin.audit.empty')}</p>
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table data-testid="audit-table">
              <thead>
                <tr>
                  <th scope="col">{t('admin.audit.at')}</th>
                  <th scope="col">{t('admin.audit.action')}</th>
                  <th scope="col">{t('admin.audit.actor')}</th>
                  <th scope="col">{t('admin.audit.target')}</th>
                  <th scope="col">{t('admin.audit.details')}</th>
                </tr>
              </thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id} data-testid="audit-row">
                    <td>{when(e.at)}</td>
                    <td dir="ltr">
                      <code>{e.action}</code>
                    </td>
                    <td dir="ltr">
                      {e.actorId ? <code>{e.actorId}</code> : t('admin.audit.server')}
                    </td>
                    <td dir="ltr">{e.targetId ? <code>{e.targetId}</code> : ''}</td>
                    <td dir="ltr">
                      <code>
                        {Object.keys(e.details).length > 0 ? JSON.stringify(e.details) : ''}
                      </code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {more && (
            <button
              type="button"
              className="button"
              onClick={() => void load(events.at(-1)?.id ?? null)}
            >
              {t('admin.audit.more')}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
