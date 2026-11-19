import { SPACE, TYPE } from '@expense-planner/ui';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from './Text.tsx';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../theme/useTheme.ts';

/**
 * Screen frame with a title; start/end paddings only, so it mirrors in Arabic. `avoidKeyboard` is
 * for forms: with edge-to-edge on, Android no longer resizes the window for the keyboard, so the
 * screen makes room itself, and a tap on a button works the first time with the keyboard open.
 */
export function Screen({
  title,
  testID,
  avoidKeyboard = false,
  footer,
  footerNote,
  children,
}: {
  title: string;
  testID?: string;
  avoidKeyboard?: boolean;
  /** Fixed below the scrolling content, above the keyboard (S04's Cancel and Save, Phase 2D). */
  footer?: React.ReactNode;
  /** Above the footer's buttons, so a refused save is said next to Save, never off screen. */
  footerNote?: React.ReactNode;
  children: React.ReactNode;
}) {
  const colors = useTheme();
  const frame = (
    <SafeAreaView edges={['top']} style={[styles.safe, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        testID={testID}
        // 'handled' on every screen (Phase 2A): a tap on a control works the first time with
        // the keyboard open. React Native routes a picker sheet's touches through this
        // ScrollView too, so 'never' made the first tap in a sheet only close the keyboard.
        keyboardShouldPersistTaps="handled"
      >
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {title}
        </Text>
        {children}
      </ScrollView>
      {footer && (
        <View
          style={[
            styles.footer,
            { backgroundColor: colors.background, borderTopColor: colors.border },
          ]}
        >
          {footerNote}
          <View style={styles.footerRow}>{footer}</View>
        </View>
      )}
    </SafeAreaView>
  );
  // Outermost, so its measured bottom edge is the real one (below the top inset).
  return avoidKeyboard ? (
    <KeyboardAvoidingView behavior="padding" style={styles.safe}>
      {frame}
    </KeyboardAvoidingView>
  ) : (
    frame
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  footer: {
    gap: SPACE.xs,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerRow: { flexDirection: 'row', gap: SPACE.sm },
  content: { paddingHorizontal: SPACE.lg, paddingVertical: SPACE.lg, gap: SPACE.sm },
  title: { fontSize: TYPE.title.size, lineHeight: TYPE.title.lineHeight, fontWeight: '700' },
});
