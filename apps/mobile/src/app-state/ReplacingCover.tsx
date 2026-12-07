import { RADIUS, SPACE, TYPE } from '@expense-planner/ui';
import { StyleSheet, View } from 'react-native';
import { useAnnounce } from '../components/useAnnounce.ts';
import { Text } from '../components/Text.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';

/** What is replacing this device's data (EP-108 on web, EP-112 on Android). */
export type Replacing = 'restore' | 'reset' | 'adopt';

/**
 * EP-112: covers the app while its data is replaced and its screens start again, so a touch never
 * lands on a screen that is about to be replaced. It takes every touch (it is drawn above the app
 * and is not `pointerEvents="none"`); the content under it is hidden from TalkBack, and the
 * message is announced once when it appears.
 */
export function ReplacingCover({ replacing }: { replacing: Replacing | null }) {
  const { t } = useLanguage();
  const colors = useTheme();
  const message = replacing ? t(`replacing.${replacing}`) : null;
  useAnnounce(message);
  if (!replacing) return null;
  return (
    <View testID="replacing-cover" style={styles.cover} accessibilityViewIsModal>
      <View
        style={[styles.box, { backgroundColor: colors.surface, borderColor: colors.border }]}
        accessibilityRole="progressbar"
        accessibilityLabel={message ?? undefined}
        accessibilityState={{ busy: true }}
      >
        <Text style={[styles.message, { color: colors.text }]}>{message}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cover: {
    ...StyleSheet.absoluteFill,
    zIndex: 40,
    elevation: 40,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACE.lg,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  box: {
    maxWidth: 448,
    paddingVertical: SPACE.lg,
    paddingHorizontal: SPACE.xl,
    borderWidth: 1,
    borderRadius: RADIUS.lg,
  },
  message: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight, fontWeight: '600' },
});
