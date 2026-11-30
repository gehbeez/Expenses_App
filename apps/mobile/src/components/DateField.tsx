import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { SPACE, TYPE, formatLocalDate } from '@expense-planner/ui';
import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Text } from './Text.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { HijriHint } from '../language/HijriHint.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { Button } from './Button.tsx';

const pad = (n: number) => String(n).padStart(2, '0');

/** Wall-clock fields only, so the device zone never shifts the date (as in DateTimeField). */
function toDate(local: string): Date {
  if (local === '') return new Date();
  const [y = 2000, m = 1, d = 1] = local.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0);
}

const toLocal = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** S19 optional date ("YYYY-MM-DD" or ""): native dialog on Android, inline on iOS. */
export function DateField({
  label,
  value,
  onChange,
  testID,
  hijri = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  testID: string;
  /** EP-096: a record's date, which also shows its Hijri date when the setting is on. */
  hijri?: boolean;
}) {
  const { language, t } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const [iosOpen, setIosOpen] = useState(false);
  const change = () => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: toDate(value),
        mode: 'date',
        onChange: (event, picked) => {
          if (event.type === 'set' && picked) onChange(toLocal(picked));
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
        <Text style={[styles.value, { color: colors.text }]} testID={testID}>
          {value === '' ? '—' : formatLocalDate(value, language, dates)}
        </Text>
        <Button
          kind="secondary"
          label={t('tx.edit')}
          onPress={change}
          testID={`${testID}-change`}
        />
        {value !== '' && (
          <Button
            kind="secondary"
            label={t('filter.reset')}
            onPress={() => onChange('')}
            testID={`${testID}-clear`}
          />
        )}
      </View>
      {hijri && <HijriHint value={value} testID={`${testID}-hijri`} />}
      {iosOpen && Platform.OS === 'ios' && (
        <DateTimePicker
          value={toDate(value)}
          mode="date"
          display="inline"
          onChange={(_, picked) => picked && onChange(toLocal(picked))}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { marginTop: SPACE.lg, gap: SPACE.xs },
  label: { fontSize: TYPE.label.size, lineHeight: TYPE.label.lineHeight, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  value: { flex: 1, fontSize: TYPE.body.size },
});
