import {
  BackupError,
  checkNewPassphrase,
  createBackup,
  openBackup,
  type BackupProblem,
  type BackupSource,
  type OpenedBackup,
} from '@expense-planner/application';
import { SPACE, TYPE, formatDateTime } from '@expense-planner/ui';
import { getRandomBytes } from 'expo-crypto';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useApp, useServices } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { CheckList } from '../components/CheckList.tsx';
import { Field } from '../components/Field.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { pickSource, saveAndSharePieces } from '../services/files.ts';
import { nativeCipher, nativePbkdf2 } from '../services/pbkdf2.ts';
import { useTheme } from '../theme/useTheme.ts';
import { photoMegabytes, usePhotoStorage } from '../photos/Photos.tsx';

type Problem = BackupProblem | 'generic';
const problemOf = (error: unknown): Problem =>
  error instanceof BackupError ? error.problem : 'generic';

/** S16 encrypted backup on Android (EP-028, ADR-008): the same use cases as web. */
export function BackupCard() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const [passphrase, setPassphrase] = useState('');
  const [repeated, setRepeated] = useState('');
  const [understood, setUnderstood] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // EP-094, D7: photos are in the backup unless left out; the size is shown first.
  const photos = usePhotoStorage();
  const [includePhotos, setIncludePhotos] = useState(true);
  const message = (p: Problem) => (p === 'generic' ? t('error.generic') : t(`backup.problem.${p}`));
  return (
    <Card title={t('backup.title')}>
      <Text style={[styles.caption, { color: colors.textMuted }]}>{t('backup.hint')}</Text>
      <Field
        label={t('backup.passphrase')}
        hint={t('backup.passphrase.hint')}
        value={passphrase}
        onChangeText={setPassphrase}
        secureTextEntry
        autoComplete="new-password"
        testID="backup-passphrase"
      />
      <Field
        label={t('backup.repeat')}
        value={repeated}
        onChangeText={setRepeated}
        secureTextEntry
        autoComplete="new-password"
        testID="backup-repeat"
      />
      <CheckList
        label={t('backup.title')}
        items={[{ value: 'understood', label: t('backup.understand') }]}
        selected={understood ? ['understood'] : []}
        onToggle={() => setUnderstood((u) => !u)}
        testID="backup-understand"
      />
      {photos && photos.count > 0 && (
        <View testID="backup-photos">
          <CheckList
            label={t('photo.backup.include')}
            items={[{ value: 'photos', label: t('photo.backup.include') }]}
            selected={includePhotos ? ['photos'] : []}
            onToggle={() => setIncludePhotos((v) => !v)}
            testID="backup-include-photos"
          />
          <Text style={[styles.caption, { color: colors.textMuted }]}>
            {t('photo.backup.size', {
              count: String(photos.count),
              size: t('unit.megabytes', { n: photoMegabytes(photos.bytes, true) }),
            })}
          </Text>
        </View>
      )}
      {problem && <AlertText style={{ color: colors.expense }}>{message(problem)}</AlertText>}
      {busy && <Text style={[styles.body, { color: colors.text }]}>{t('backup.working')}</Text>}
      {saved && (
        <Text style={[styles.body, { color: colors.text }]} testID="backup-done">
          {t('backup.done', { file: saved })}
        </Text>
      )}
      <Button
        kind="primary"
        label={t('backup.create')}
        disabled={busy}
        testID="backup-create"
        onPress={() => {
          setSaved(null);
          const invalid = checkNewPassphrase(passphrase, repeated, understood);
          setProblem(invalid);
          if (invalid) return;
          setBusy(true);
          createBackup(
            deps,
            active,
            passphrase,
            { randomBytes: getRandomBytes, pbkdf2: nativePbkdf2, cipher: nativeCipher },
            { includePhotos },
          )
            .then(async (file) => {
              await saveAndSharePieces(file.fileName, file.parts, 'application/octet-stream');
              setSaved(file.fileName);
              setPassphrase('');
              setRepeated('');
              setUnderstood(false);
            })
            .catch((error: unknown) => setProblem(problemOf(error)))
            .finally(() => setBusy(false));
        }}
      />
    </Card>
  );
}

/**
 * Restore (EP-028, D6): pick the file, enter its passphrase, then restore. With data on the
 * device (S16) the replacement needs a checkbox, like Reset data.
 */
export function RestoreForm({ replacing }: { replacing: boolean }) {
  const { restoreApp } = useApp();
  const { t, language } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const [text, setText] = useState<BackupSource | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [opened, setOpened] = useState<OpenedBackup | null>(null);
  const [understood, setUnderstood] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const fail = (error: unknown) => {
    setProblem(problemOf(error));
    setBusy(false);
  };
  const body = [styles.body, { color: colors.text }];
  return (
    <View testID="restore">
      <Text style={[styles.caption, { color: colors.textMuted }]}>{t('restore.hint')}</Text>
      <Button
        label={text === null ? t('restore.file') : `${t('restore.file')} ✓`}
        testID="restore-pick"
        onPress={() => {
          setProblem(null);
          setOpened(null);
          pickSource(['application/octet-stream', 'application/json', '*/*']).then((picked) => {
            if (picked !== null) setText(picked);
          }, fail);
        }}
      />
      <Field
        label={t('backup.passphrase')}
        value={passphrase}
        onChangeText={(v) => {
          setPassphrase(v);
          setOpened(null);
        }}
        secureTextEntry
        autoComplete="current-password"
        testID="restore-passphrase"
      />
      {problem && (
        <AlertText style={{ color: colors.expense }}>
          {problem === 'generic' ? t('error.generic') : t(`backup.problem.${problem}`)}
        </AlertText>
      )}
      {busy && <Text style={body}>{t('backup.working')}</Text>}
      {!opened ? (
        <Button
          kind="primary"
          label={t('restore.open')}
          disabled={busy || text === null || passphrase === ''}
          testID="restore-open"
          onPress={() => {
            if (text === null) return;
            setBusy(true);
            setProblem(null);
            openBackup(text, passphrase, nativePbkdf2, nativeCipher).then((backup) => {
              setOpened(backup);
              setBusy(false);
            }, fail);
          }}
        />
      ) : (
        <View style={styles.danger}>
          <Text style={body} testID="restore-summary">
            {t('restore.summary', {
              date: formatDateTime(
                opened.createdAt,
                Intl.DateTimeFormat().resolvedOptions().timeZone,
                language,
                dates,
              ),
              wallets: String(opened.wallets),
              entries: String(opened.ledgerEntries),
            })}
          </Text>
          {opened.photos > 0 && (
            <Text style={body} testID="restore-photos">
              {t('photo.backup.restoreCount', { count: String(opened.photos) })}
            </Text>
          )}
          {replacing && (
            <>
              <Text style={body}>{t('restore.replaceWarning')}</Text>
              <CheckList
                label={t('restore.title')}
                items={[{ value: 'understood', label: t('restore.understand') }]}
                selected={understood ? ['understood'] : []}
                onToggle={() => setUnderstood((u) => !u)}
                testID="restore-understand"
              />
            </>
          )}
          <Button
            label={t('common.cancel')}
            testID="restore-cancel"
            onPress={() => setOpened(null)}
          />
          <Button
            kind="primary"
            label={t('restore.confirm')}
            disabled={busy || (replacing && !understood)}
            testID="restore-confirm"
            onPress={() => {
              setBusy(true);
              setProblem(null);
              restoreApp(opened).catch(fail);
            }}
          />
        </View>
      )}
    </View>
  );
}

export function RestoreCard() {
  const { t } = useLanguage();
  return (
    <Card title={t('restore.title')}>
      <RestoreForm replacing />
    </Card>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  danger: { gap: SPACE.sm, marginTop: SPACE.md },
});
