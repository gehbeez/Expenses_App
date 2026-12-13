import { useState, useSyncExternalStore } from 'react';
import { View } from 'react-native';
import { retryTransactionLinks, type UnsavedLinks } from '@expense-planner/application';
import { useServices } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { ErrorText } from '../wallets/parts.tsx';

// EP-115 (F2): links S04 could not save after its record was saved, kept in memory for this
// session so S05 can name them and try them again. After a restart, Edit still sets them.
const pending = new Map<string, UnsavedLinks>();
const listeners = new Set<() => void>();
const slot = (profileId: string, transactionId: string) => `${profileId}:${transactionId}`;

function put(key: string, unsaved: UnsavedLinks | null) {
  if (unsaved) pending.set(key, unsaved);
  else pending.delete(key);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function keepUnsavedLinks(profileId: string, transactionId: string, unsaved: UnsavedLinks) {
  put(slot(profileId, transactionId), unsaved);
}

/** S05: says which details of the saved transaction were not saved, with Try again. */
export function UnsavedLinksNotice({ transactionId }: { transactionId: string }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const toast = useToast();
  const key = slot(active.profile.id, transactionId);
  const unsaved = useSyncExternalStore(subscribe, () => pending.get(key) ?? null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!unsaved) return null;
  const parts = unsaved.parts.map((p) => t(`tx.unsaved.part.${p}`)).join(t('tx.unsaved.separator'));
  return (
    <Card>
      <AlertText testID="unsaved-links">{t('tx.unsaved.text', { parts })}</AlertText>
      {failed && <ErrorText text={t('tx.unsaved.stillFailed')} />}
      <View>
        <Button
          kind="secondary"
          label={t('common.retry')}
          disabled={busy}
          testID="unsaved-links-retry"
          onPress={() => {
            setBusy(true);
            setFailed(false);
            retryTransactionLinks(deps, active, transactionId, unsaved)
              .then(
                (left) => {
                  put(key, left);
                  if (left) setFailed(true);
                  else toast.saved();
                },
                () => setFailed(true),
              )
              .finally(() => setBusy(false));
          }}
        />
      </View>
    </Card>
  );
}
