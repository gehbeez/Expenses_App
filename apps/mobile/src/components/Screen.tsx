import { SPACE, TYPE } from '@expense-planner/ui';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../theme/useTheme.ts';

/** Screen frame with a title; start/end paddings only, so it mirrors in Arabic. */
export function Screen({
  title,
  testID,
  children,
}: {
  title: string;
  testID?: string;
  children: React.ReactNode;
}) {
  const colors = useTheme();
  return (
    <SafeAreaView edges={['top']} style={[styles.safe, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content} testID={testID}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {title}
        </Text>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { paddingHorizontal: SPACE.lg, paddingVertical: SPACE.lg, gap: SPACE.sm },
  title: { fontSize: TYPE.title.size, lineHeight: TYPE.title.lineHeight, fontWeight: '700' },
});
