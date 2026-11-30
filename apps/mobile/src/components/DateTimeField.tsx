import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { SPACE, TYPE } from '@expense-planner/ui';
import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Text } from './Text.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { HijriHint } from '../language/HijriHint.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { Button } from './Button.tsx';
import { AlertText } from './AlertText.tsx';

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * The picker works with Date objects in the device's zone; the form holds a wall-clock
 * "YYYY-MM-DDTHH:mm" in the profile's zone. Converting through the wall-clock fields only
 * means the device zone never shifts the value.
 */
function toDate(local: string): Date {
  const [date = '', time = ''] = local.split('T');
  const [y = 2000, m = 1, d = 1] = date.split('-').map(Number);
  const [h = 0, mi = 0] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, mi);
}

function toLocal(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** S04 date and time: native dialogs on Android (date, then time), inline picker on iOS. */
export function DateTimeField({
  label,
  value,
  onChange,
  display,
  error,
  hijri = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Formatted value shown to the user. */
  display: string;
  error?: string | null;
  /** EP-096: a record's date, which also shows its Hijri date when the setting is on. */
  hijri?: boolean;
}) {
  const { t } = useLanguage();
  const colors = useTheme();
  const [iosOpen, setIosOpen] = useState(false);

  const change = () => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: toDate(value),
        mode: 'date',
        onChange: (event, picked) => {
          if (event.type !== 'set' || !picked) return;
          DateTimePickerAndroid.open({
            value: picked,
            mode: 'time',
            onChange: (timeEvent, time) => {
              if (timeEvent.type === 'set' && time) onChange(toLocal(time));
            },
          });
        },
      });
    } else {
      setIosOpen(!iosOpen);
    }
  };

  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
      <View style={styles.row}>
        <Text style={[styles.value, { color: colors.text }]} testID="tx-date">
          {display}
        </Text>
        <Button kind="secondary" label={t('tx.edit')} onPress={change} testID="tx-date-change" />
      </View>
      {iosOpen && Platform.OS === 'ios' && (
        <DateTimePicker
          value={toDate(value)}
          mode="datetime"
          display="inline"
          onChange={(_, picked) => picked && onChange(toLocal(picked))}
        />
      )}
      {hijri && <HijriHint value={value} testID="date-hijri" />}
      {error && <AlertText style={{ color: colors.expense }}>{error}</AlertText>}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { marginTop: SPACE.lg, gap: SPACE.xs },
  label: { fontSize: TYPE.label.size, lineHeight: TYPE.label.lineHeight, fontWeight: '600' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.md,
  },
  value: { flex: 1, fontSize: TYPE.body.size },
});
