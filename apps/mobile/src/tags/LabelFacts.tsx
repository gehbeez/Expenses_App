// EP-039 (PR B): a record's tags and event on S05, only when set. A refund shows its original's
// (D3), marked as coming from it. A tag opens S03 filtered to it; the event opens S29.
import type { Event, Tag } from '@expense-planner/contracts';
import { RADIUS, SPACE, TYPE } from '@expense-planner/ui';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { eventRoute, tagHistoryRoute } from '../events/parts.ts';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';

export function LabelFacts({
  tags,
  event,
  fromOriginal = false,
}: {
  tags: readonly Tag[];
  event: Event | null;
  fromOriginal?: boolean;
}) {
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const label = (text: string) => (
    <Text style={[styles.caption, { color: colors.textMuted }]}>
      {fromOriginal ? `${text} · ${t('detail.fromOriginal')}` : text}
    </Text>
  );
  return (
    <>
      {tags.length > 0 && (
        <View style={styles.fact} testID="detail-tags">
          {label(t('detail.tags'))}
          <View style={styles.chips}>
            {tags.map((tag) => (
              <Pressable
                key={tag.id}
                accessibilityRole="link"
                onPress={() => router.push(tagHistoryRoute(tag.id))}
                style={[styles.chip, { borderColor: colors.border }]}
              >
                <Text style={{ color: colors.link }}>{tag.name}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}
      {event && (
        <View style={styles.fact} testID="detail-event">
          {label(t('detail.event'))}
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push(eventRoute(event.id))}
            style={styles.link}
          >
            <Text style={{ color: colors.link }}>{event.name}</Text>
          </Pressable>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  fact: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    columnGap: SPACE.md,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.xs },
  chip: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: SPACE.md,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
  },
  link: { minHeight: 48, justifyContent: 'center' },
});
