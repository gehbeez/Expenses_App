import { TYPE, formatHijri } from '@expense-planner/ui';
import { StyleSheet } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { useLanguage } from './LanguageProvider.tsx';
import { useDates } from './useDates.ts';

/**
 * EP-096 (D4): under a record's date field, its Hijri date when the setting is on. The field
 * itself stays a Gregorian date. `value` is "YYYY-MM-DD" or "YYYY-MM-DDTHH:mm".
 */
export function HijriHint({ value, testID }: { value: string; testID?: string }) {
  const { language } = useLanguage();
  const colors = useTheme();
  const dates = useDates();
  if (!dates.hijri || value === '') return null;
  const hijri = formatHijri(value.slice(0, 10), language);
  if (hijri === null) return null;
  return (
    <Text style={[styles.hint, { color: colors.textMuted }]} testID={testID}>
      {hijri}
    </Text>
  );
}

const styles = StyleSheet.create({
  hint: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
});
