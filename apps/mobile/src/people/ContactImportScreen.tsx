// EP-087 (Release 2 plan, D9): S14 "Import from contacts", Android. The contacts permission is
// asked only here, when the user starts an import. The address book is read into memory for
// this screen only; the people the user ticks are created with a name and one phone number.
import {
  contactImportRows,
  defaultContactSelection,
  importContacts,
  peopleView,
  type ContactImportRow,
  type DeviceContact,
} from '@expense-planner/application';
import type { Uuid } from '@expense-planner/contracts';
import { SPACE } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import * as Contacts from 'expo-contacts/legacy';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Linking, StyleSheet, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { Button } from '../components/Button.tsx';
import { CheckList } from '../components/CheckList.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
import { Text } from '../components/Text.tsx';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';

type Phase =
  | { kind: 'loading' }
  | { kind: 'denied' }
  | { kind: 'error' }
  | { kind: 'ready'; contacts: DeviceContact[] };

const todayOf = (timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());

/** Asks for the permission (only when needed) and reads names and phone numbers only. */
async function readContacts(): Promise<Phase> {
  const permission = await Contacts.requestPermissionsAsync();
  if (permission.status !== Contacts.PermissionStatus.GRANTED) return { kind: 'denied' };
  const { data } = await Contacts.getContactsAsync({
    fields: [Contacts.Fields.Name, Contacts.Fields.PhoneNumbers],
  });
  return {
    kind: 'ready',
    contacts: data.map((c) => ({
      id: c.id ?? '',
      name: c.name ?? '',
      phones: (c.phoneNumbers ?? []).flatMap((p) => (p.number ? [p.number] : [])),
    })),
  };
}

export function ContactImportScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const toast = useToast();
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [selected, setSelected] = useState<string[] | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<'none' | 'import' | null>(null);
  // Each contact keeps the id it got when the list opened, so a second tap adds nobody twice.
  const ids = useRef(new Map<string, Uuid>());
  const people = useQuery({
    queryKey: ['people', 'list'],
    queryFn: () => peopleView(active, todayOf(active.profile.timeZone)),
  });

  const load = useCallback(() => {
    setPhase({ kind: 'loading' });
    readContacts().then(setPhase, () => setPhase({ kind: 'error' }));
  }, []);
  useEffect(load, [load]);

  const rows: ContactImportRow[] = useMemo(
    () =>
      phase.kind === 'ready' && people.data
        ? contactImportRows(
            phase.contacts,
            people.data.rows.map((r) => r.person),
          )
        : [],
    [phase, people.data],
  );
  const ready = phase.kind === 'ready' && people.data !== undefined;
  // The default selection is set once, when the list first opens.
  useEffect(() => {
    if (ready && selected === null) setSelected(defaultContactSelection(rows));
  }, [ready, rows, selected]);
  const chosen = selected ?? [];

  const query = text.trim().toLocaleLowerCase();
  const shown = rows.filter(
    (r) =>
      query === '' ||
      r.name.toLocaleLowerCase().includes(query) ||
      (r.phone ?? '').replace(/\s/g, '').includes(query.replace(/\s/g, '')),
  );
  const toggle = (id: string) =>
    setSelected(chosen.includes(id) ? chosen.filter((v) => v !== id) : [...chosen, id]);
  const idOf = (contactId: string): Uuid => {
    let id = ids.current.get(contactId);
    if (id === undefined) {
      id = deps.ids.newId();
      ids.current.set(contactId, id);
    }
    return id;
  };
  const submit = () => {
    const picked = rows.filter((r) => chosen.includes(r.contactId));
    if (picked.length === 0) {
      setProblem('none');
      return;
    }
    setBusy(true);
    setProblem(null);
    importContacts(deps, active, picked, idOf)
      .then((created) => {
        AccessibilityInfo.announceForAccessibility(
          t('contacts.done', { count: String(created.length) }),
        );
        toast.saved();
        router.back();
      })
      .catch(() => setProblem('import'))
      .finally(() => setBusy(false));
  };

  return (
    <Screen title={t('contacts.title')} testID="screen-S14-import">
      <Text style={{ color: colors.textMuted }}>{t('contacts.hint')}</Text>
      {phase.kind === 'denied' ? (
        <View style={styles.stack} testID="contacts-denied">
          <AlertText style={{ color: colors.text }}>{t('contacts.denied')}</AlertText>
          <View style={styles.actions}>
            <Button
              label={t('contacts.openSettings')}
              onPress={() => void Linking.openSettings()}
              testID="contacts-settings"
            />
            <Button
              kind="secondary"
              label={t('people.add')}
              onPress={() => router.replace({ pathname: '/person-edit', params: {} })}
              testID="contacts-add-manually"
            />
          </View>
        </View>
      ) : phase.kind === 'error' || people.isError ? (
        <View style={styles.stack} testID="contacts-error">
          <AlertText style={{ color: colors.text }}>{t('contacts.error')}</AlertText>
          <Button label={t('contacts.retry')} onPress={load} testID="contacts-retry" />
        </View>
      ) : !ready ? (
        <Text style={{ color: colors.text }} testID="contacts-loading">
          {t('contacts.loading')}
        </Text>
      ) : rows.length === 0 ? (
        <Text style={{ color: colors.text }} testID="contacts-empty">
          {t('contacts.empty')}
        </Text>
      ) : (
        <>
          <Field
            label={t('contacts.search')}
            value={text}
            onChangeText={setText}
            testID="contacts-search"
          />
          {shown.length === 0 ? (
            <Text style={{ color: colors.text }}>{t('contacts.noResults')}</Text>
          ) : (
            <CheckList
              label={t('contacts.list')}
              items={shown.map((r) => ({
                value: r.contactId,
                label: [
                  r.name,
                  r.phone ?? t('contacts.noPhone'),
                  r.existing ? t('contacts.existing') : null,
                ]
                  .filter(Boolean)
                  .join(' · '),
              }))}
              selected={chosen}
              onToggle={toggle}
              testID="contact"
            />
          )}
          <Text style={{ color: colors.text }} testID="contacts-count">
            {t('contacts.selected', { count: String(chosen.length) })}
          </Text>
          {problem && (
            <AlertText style={{ color: colors.expense }} testID="contacts-problem">
              {t(problem === 'none' ? 'contacts.noneSelected' : 'contacts.importError')}
            </AlertText>
          )}
          <Button
            label={t('contacts.importSelected')}
            onPress={submit}
            disabled={busy}
            testID="contacts-import"
          />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  stack: { gap: SPACE.md, marginTop: SPACE.md },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
});
