import type { ReminderDays } from '@expense-planner/contracts';
import { REMINDER_CHOICES, SPACE, TYPE, reminderChoiceLabel } from '@expense-planner/ui';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Button } from '../components/Button.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { Text } from '../components/Text.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { useReminders } from './RemindersProvider.tsx';

export const REMINDERS_ROUTE = '/more/settings-reminders' as const;

/** EP-033: the reminder choice on S20 and S15. Turning one on asks for permission once. */
export function ReminderField({
  value,
  onChange,
  testID,
}: {
  value: ReminderDays | null;
  onChange: (days: ReminderDays | null) => void;
  testID: string;
}) {
  const { language, t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const { on, permission, allow } = useReminders();
  return (
    <View style={styles.gap}>
      <ChoiceList
        label={t('reminder.label')}
        value={value === null ? 'off' : String(value)}
        choices={[
          { value: 'off', label: reminderChoiceLabel(null, language) },
          ...REMINDER_CHOICES.map((d) => ({
            value: String(d),
            label: reminderChoiceLabel(d, language),
          })),
        ]}
        onChange={(v) => {
          const days = v === 'off' ? null : (Number(v) as ReminderDays);
          onChange(days);
          if (days !== null) void allow();
        }}
        testID={testID}
      />
      <Text style={[styles.caption, { color: colors.textMuted }]}>{t('reminder.hint')}</Text>
      {value !== null && !on && (
        <Button
          kind="secondary"
          size="compact"
          label={t('reminder.deviceOff')}
          testID={`${testID}-device-off`}
          onPress={() => router.push(REMINDERS_ROUTE)}
        />
      )}
      {value !== null && on && permission === 'denied' && (
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          {t('settings.reminders.permission', {
            state: t('settings.reminders.permission.denied'),
          })}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: SPACE.xs },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
});
