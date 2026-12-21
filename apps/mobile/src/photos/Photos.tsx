import {
  PhotoError,
  addPhotos,
  listPhotos,
  photoCounts,
  photoStorage,
  readPhoto,
  removePhoto,
  type PhotoProblem,
  type PhotoSubject,
  type PreparedPhoto,
} from '@expense-planner/application';
import { MAX_PHOTOS_PER_RECORD, type Attachment } from '@expense-planner/contracts';
import { RADIUS, SPACE, translate } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState, type ReactNode } from 'react';
import {
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useServices } from '../app-state/AppProvider.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { Icon } from '../components/Icon.tsx';
import { Text } from '../components/Text.tsx';
import { useToast } from '../components/Toast.tsx';
import { useReducedMotion } from '../components/motion.ts';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { ErrorText } from '../wallets/parts.tsx';
import {
  chooseFromGallery,
  photoDataUri,
  prepareImage,
  takePhoto,
  type PickResult,
} from './nativeImage.ts';

type Translate = ReturnType<typeof useLanguage>['t'];

export const photoProblemOf = (error: unknown): PhotoProblem =>
  error instanceof PhotoError ? error.problem : 'saveFailed';

export const photoMessage = (t: Translate, problem: PhotoProblem): string =>
  t(`photo.error.${problem}`, { max: String(MAX_PHOTOS_PER_RECORD) });

type Outcome = { photos: PreparedPhoto[] } | { problem: PhotoProblem } | { denied: true } | null;

/** Camera or gallery, then each image processed in turn; null when the user cancels. */
async function pickAndPrepare(from: 'camera' | 'gallery', room: number): Promise<Outcome> {
  const picked: PickResult = from === 'camera' ? await takePhoto() : await chooseFromGallery(room);
  if (picked.status === 'cancelled') return null;
  if (picked.status === 'denied') return { denied: true };
  if (picked.images.length > room) return { problem: 'tooMany' };
  try {
    const photos: PreparedPhoto[] = [];
    for (const image of picked.images) photos.push(await prepareImage(image));
    return { photos };
  } catch (error) {
    return { problem: photoProblemOf(error) };
  }
}

/** Camera and gallery buttons with their messages; `onPhotos` stores what was chosen. */
function AddButtons({
  room,
  onPhotos,
  testID,
  onBusy,
}: {
  room: number;
  onPhotos: (photos: PreparedPhoto[]) => Promise<PhotoProblem | null>;
  testID: string;
  /** Told when photos are being picked and prepared, and when that ends (EP-111). */
  onBusy?: (busy: boolean) => void;
}) {
  const { t } = useLanguage();
  const [busy, setOwnBusy] = useState(false);
  const setBusy = (value: boolean) => {
    setOwnBusy(value);
    onBusy?.(value);
  };
  const [message, setMessage] = useState<string | null>(null);
  const run = (from: 'camera' | 'gallery') => {
    setMessage(null);
    setBusy(true);
    pickAndPrepare(from, room)
      .then(async (outcome) => {
        if (outcome === null) return;
        if ('denied' in outcome) setMessage(t('photo.cameraDenied'));
        else if ('problem' in outcome) setMessage(photoMessage(t, outcome.problem));
        else {
          const problem = await onPhotos(outcome.photos);
          if (problem) setMessage(photoMessage(t, problem));
        }
      })
      .catch(() => setMessage(photoMessage(t, 'saveFailed')))
      .finally(() => setBusy(false));
  };
  return (
    <>
      <View style={styles.buttons}>
        <Button
          kind="secondary"
          size="compact"
          label={busy ? t('photo.adding') : t('photo.camera')}
          disabled={busy || room <= 0}
          testID={`${testID}-camera`}
          onPress={() => run('camera')}
        />
        <Button
          kind="secondary"
          size="compact"
          label={t('photo.gallery')}
          disabled={busy || room <= 0}
          testID={`${testID}-gallery`}
          onPress={() => run('gallery')}
        />
      </View>
      <ErrorText text={message} />
    </>
  );
}

function Thumb({
  bytes,
  label,
  onPress,
  onRemove,
  testID,
}: {
  bytes: Uint8Array | null | undefined;
  label: string;
  onPress?: () => void;
  onRemove: () => void;
  testID: string;
}) {
  const colors = useTheme();
  const { t } = useLanguage();
  return (
    <View style={styles.item} testID={testID}>
      <Pressable
        accessibilityRole={onPress ? 'button' : 'image'}
        accessibilityLabel={label}
        onPress={onPress}
        disabled={!onPress}
        style={[styles.thumb, { borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
      >
        {bytes ? (
          <Image source={{ uri: photoDataUri(bytes) }} style={styles.thumbImage} />
        ) : bytes === null ? (
          <View style={styles.missing} testID="photo-missing">
            <Icon name="image" size={20} color={colors.textMuted} />
            <Text style={[styles.missingText, { color: colors.textMuted }]}>
              {t('photo.missing')}
            </Text>
          </View>
        ) : null}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('photo.remove')}: ${label}`}
        testID={`${testID}-remove`}
        hitSlop={8}
        onPress={onRemove}
        style={[styles.remove, { backgroundColor: colors.surface, borderColor: colors.border }]}
      >
        <Icon name={onPress ? 'trash' : 'close'} size={18} color={colors.text} />
      </Pressable>
    </View>
  );
}

function StoredThumb(props: {
  id: string;
  label: string;
  onPress: () => void;
  onRemove: () => void;
}) {
  const { active } = useServices();
  const bytes = useQuery({
    queryKey: ['photos', 'bytes', props.id, 'thumb'],
    queryFn: () => readPhoto(active, props.id, 'thumb'),
    staleTime: Infinity,
  });
  return (
    <Thumb
      bytes={bytes.isPending ? undefined : bytes.data}
      label={props.label}
      onPress={props.onPress}
      onRemove={props.onRemove}
      testID="photo-item"
    />
  );
}

/** S04 and the refund form (EP-094): photos chosen before saving, added after the save. */
export function PhotoField({
  pending,
  onChange,
  existing,
  onBusy,
}: {
  pending: PreparedPhoto[];
  onChange: (photos: PreparedPhoto[]) => void;
  existing: number;
  /** Photos still being prepared: the form keeps Save unavailable meanwhile (EP-111). */
  onBusy: (busy: boolean) => void;
}) {
  const { t } = useLanguage();
  const colors = useTheme();
  const room = MAX_PHOTOS_PER_RECORD - existing - pending.length;
  return (
    <View style={styles.field} testID="photo-field">
      <Text style={[styles.label, { color: colors.text }]}>{t('photo.field')}</Text>
      <Text style={[styles.hint, { color: colors.textMuted }]}>
        {t('photo.hint', { max: String(MAX_PHOTOS_PER_RECORD) })}
        {existing > 0 ? ` ${t('photo.count', { count: String(existing) })}` : ''}
      </Text>
      {pending.length > 0 && (
        <View style={styles.grid}>
          {pending.map((photo, index) => (
            <Thumb
              key={index}
              bytes={photo.thumb}
              label={t('photo.open', { n: String(index + 1), total: String(pending.length) })}
              onRemove={() => onChange(pending.filter((_, i) => i !== index))}
              testID="photo-pending"
            />
          ))}
        </View>
      )}
      <AddButtons
        room={room}
        testID="photo-add"
        onBusy={onBusy}
        onPhotos={(photos) => {
          onChange([...pending, ...photos]);
          return Promise.resolve(null);
        }}
      />
    </View>
  );
}

/** S05 and the refund detail (EP-094): a record's photos, with Add, Remove and the viewer. */
/**
 * A record's photos. `nested` draws them inside another card, under a small heading, as on a
 * damage record of S33 (EP-042 part 2).
 */
export function PhotosSection({
  subject,
  nested = false,
}: {
  subject: PhotoSubject;
  nested?: boolean;
}) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const colors = useTheme();
  const toast = useToast();
  const photos = useQuery({
    queryKey: ['photos', 'list', subject.id],
    queryFn: () => listPhotos(active, subject.id),
  });
  const [viewing, setViewing] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const list = photos.data ?? [];
  const label = (index: number) =>
    t('photo.open', { n: String(index + 1), total: String(list.length) });
  const confirmRemove = (photo: Attachment) =>
    Alert.alert(translate(language, 'photo.remove'), translate(language, 'photo.removeConfirm'), [
      { text: translate(language, 'common.cancel'), style: 'cancel' },
      {
        text: translate(language, 'photo.remove'),
        style: 'destructive',
        onPress: () => {
          setProblem(null);
          removePhoto(deps, active, photo.id).catch((e: unknown) =>
            setProblem(photoMessage(t, photoProblemOf(e))),
          );
        },
      },
    ]);
  return (
    <View testID="photos-section">
      <Frame nested={nested} title={t('photo.section')}>
        {list.length === 0 && (
          <Text style={[styles.hint, { color: colors.textMuted }]}>
            {t('photo.hint', { max: String(MAX_PHOTOS_PER_RECORD) })}
          </Text>
        )}
        {list.length > 0 && (
          <View style={styles.grid}>
            {list.map((photo, index) => (
              <StoredThumb
                key={photo.id}
                id={photo.id}
                label={label(index)}
                onPress={() => setViewing(index)}
                onRemove={() => confirmRemove(photo)}
              />
            ))}
          </View>
        )}
        <AddButtons
          room={MAX_PHOTOS_PER_RECORD - list.length}
          testID="photo-add"
          onPhotos={async (prepared) => {
            try {
              await addPhotos(deps, active, subject, prepared);
              toast.saved();
              return null;
            } catch (e) {
              return photoProblemOf(e);
            }
          }}
        />
        <ErrorText text={problem} />
      </Frame>
      {viewing !== null && list.length > 0 && (
        <PhotoViewer
          photos={list}
          start={Math.min(viewing, list.length - 1)}
          onClose={() => setViewing(null)}
        />
      )}
    </View>
  );
}

function Frame({
  nested,
  title,
  children,
}: {
  nested: boolean;
  title: string;
  children: ReactNode;
}) {
  const colors = useTheme();
  if (!nested) return <Card title={title}>{children}</Card>;
  return (
    <View style={styles.nested}>
      <Text accessibilityRole="header" style={[styles.nestedTitle, { color: colors.text }]}>
        {title}
      </Text>
      {children}
    </View>
  );
}

const ZOOMS = [1, 1.5, 2, 3, 4] as const;

/**
 * The photo viewer (EP-094, D6): a full-screen modal. Zoom with the buttons or a double tap, pan
 * by scrolling, step with Previous and Next. No gesture library; the system Back closes it.
 */
export function PhotoViewer({
  photos,
  start,
  onClose,
}: {
  photos: Attachment[];
  start: number;
  onClose: () => void;
}) {
  const { active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const window = useWindowDimensions();
  const [index, setIndex] = useState(start);
  const [zoom, setZoom] = useState(1);
  const lastTap = useRef(0);
  const photo = photos[index]!;
  const bytes = useQuery({
    queryKey: ['photos', 'bytes', photo.id, 'full'],
    queryFn: () => readPhoto(active, photo.id, 'full'),
    staleTime: Infinity,
  });
  const step = (by: 1 | -1) => {
    setIndex((i) => (i + by + photos.length) % photos.length);
    setZoom(1);
  };
  const zoomBy = (by: 1 | -1) =>
    setZoom((z) => {
      const at = ZOOMS.findIndex((v) => v >= z);
      return ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, at + by))]!;
    });
  const title = t('photo.open', { n: String(index + 1), total: String(photos.length) });
  const fitWidth = window.width;
  const width = fitWidth * zoom;
  const height = (width * photo.height) / photo.width;
  return (
    <Modal
      visible
      onRequestClose={onClose}
      animationType={reduced ? 'none' : 'fade'}
      statusBarTranslucent
    >
      <View
        style={[styles.viewer, { backgroundColor: colors.background, paddingTop: insets.top }]}
        testID="photo-viewer"
      >
        <View style={[styles.bar, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          <Text
            style={[styles.barTitle, { color: colors.text }]}
            accessibilityLiveRegion="polite"
            testID="photo-viewer-title"
          >
            {title}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('photo.zoomOut')}
            accessibilityState={{ disabled: zoom <= 1 }}
            disabled={zoom <= 1}
            onPress={() => zoomBy(-1)}
            style={styles.iconButton}
          >
            <Icon name="zoomOut" size={22} color={zoom <= 1 ? colors.disabled : colors.text} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('photo.zoomIn')}
            accessibilityState={{ disabled: zoom >= 4 }}
            disabled={zoom >= 4}
            testID="photo-zoom-in"
            onPress={() => zoomBy(1)}
            style={styles.iconButton}
          >
            <Icon name="zoomIn" size={22} color={zoom >= 4 ? colors.disabled : colors.text} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('photo.close')}
            testID="photo-close"
            onPress={onClose}
            style={styles.iconButton}
          >
            <Icon name="close" size={22} color={colors.text} />
          </Pressable>
        </View>
        <ScrollView
          style={styles.stage}
          contentContainerStyle={zoom === 1 ? styles.centered : undefined}
          testID="photo-viewer-stage"
        >
          <ScrollView
            horizontal
            contentContainerStyle={zoom === 1 ? styles.centered : undefined}
            showsHorizontalScrollIndicator={zoom > 1}
          >
            <Pressable
              accessibilityRole="image"
              accessibilityLabel={title}
              accessibilityHint={t('photo.zoomIn')}
              onPress={() => {
                const now = Date.now();
                if (now - lastTap.current < 300) setZoom((z) => (z > 1 ? 1 : 2));
                lastTap.current = now;
              }}
            >
              {bytes.data ? (
                <Image
                  source={{ uri: photoDataUri(bytes.data) }}
                  style={{ width, height }}
                  resizeMode="contain"
                  testID="photo-viewer-image"
                />
              ) : bytes.data === null ? (
                <Text style={{ color: colors.textMuted }}>{t('photo.missing')}</Text>
              ) : null}
            </Pressable>
          </ScrollView>
        </ScrollView>
        {photos.length > 1 && (
          <View
            style={[
              styles.steps,
              { borderColor: colors.border, paddingBottom: SPACE.sm + insets.bottom },
            ]}
          >
            <Button
              kind="secondary"
              size="compact"
              label={t('photo.previous')}
              testID="photo-previous"
              onPress={() => step(-1)}
            />
            <Button
              kind="secondary"
              size="compact"
              label={t('photo.next')}
              testID="photo-next"
              onPress={() => step(1)}
            />
          </View>
        )}
      </View>
    </Modal>
  );
}

/** Said when the record saved but its photos did not (EP-094). */
export function photosNotSaved(language: Parameters<typeof translate>[0], problem: PhotoProblem) {
  const reason = translate(language, `photo.error.${problem}`, {
    max: String(MAX_PHOTOS_PER_RECORD),
  });
  Alert.alert(
    translate(language, 'photo.section'),
    translate(language, 'photo.savedWithout', { reason }),
  );
}

/**
 * S04 and the refund form: chosen photos, added once the record is saved. While chosen photos
 * are still being prepared (`preparing`), the form keeps Save unavailable: a save then would
 * leave them out without a word (EP-111).
 */
export function usePendingPhotos(editingId: string | null) {
  const { deps, active } = useServices();
  const [pending, setPending] = useState<PreparedPhoto[]>([]);
  const [preparing, setPreparing] = useState(false);
  const existing = useQuery({
    queryKey: ['photos', 'list', editingId],
    queryFn: () => listPhotos(active, editingId ?? ''),
    enabled: editingId !== null,
  });
  const attach = async (subject: PhotoSubject): Promise<PhotoProblem | null> => {
    if (pending.length === 0) return null;
    try {
      await addPhotos(deps, active, subject, pending);
      setPending([]);
      return null;
    } catch (e) {
      return photoProblemOf(e);
    }
  };
  return {
    pending,
    setPending,
    preparing,
    setPreparing,
    existing: existing.data?.length ?? 0,
    attach,
  };
}

/** How many photos each record has, for the S03 mark. */
export function usePhotoCounts(): ReadonlyMap<string, number> {
  const { active } = useServices();
  const counts = useQuery({ queryKey: ['photos', 'counts'], queryFn: () => photoCounts(active) });
  return counts.data ?? new Map<string, number>();
}

/** The S03 mark: a camera and the count, with a spoken label. */
export function PhotoMark({ count }: { count: number }) {
  const { t } = useLanguage();
  const colors = useTheme();
  return (
    <View
      style={styles.mark}
      accessible
      accessibilityLabel={t('photo.has', { count: String(count) })}
      testID="photo-mark"
    >
      <Icon name="camera" size={12} color={colors.textMuted} />
      <Text style={[styles.markText, { color: colors.textMuted }]}>{count}</Text>
    </View>
  );
}

/** About how many MB, one decimal; in a backup the bytes are base64 with their thumbnails. */
export function photoMegabytes(bytes: number, inBackup = false): string {
  const mb = (inBackup ? bytes * 1.4 : bytes) / (1024 * 1024);
  return mb < 0.1 && bytes > 0 ? '0.1' : mb.toFixed(1);
}

export function usePhotoStorage() {
  const { active } = useServices();
  return useQuery({ queryKey: ['photos', 'storage'], queryFn: () => photoStorage(active) }).data;
}

const styles = StyleSheet.create({
  nested: { marginTop: SPACE.sm, gap: SPACE.xs },
  nestedTitle: { fontWeight: '600' },
  field: { marginTop: SPACE.md, gap: SPACE.xs },
  label: { fontWeight: '600' },
  hint: { fontSize: 13 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.md, marginVertical: SPACE.sm },
  item: { width: 96, height: 96 },
  thumb: {
    width: 96,
    height: 96,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    overflow: 'hidden',
  },
  thumbImage: { width: '100%', height: '100%' },
  missing: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 4, gap: 2 },
  missingText: { fontSize: 11, textAlign: 'center' },
  remove: {
    position: 'absolute',
    top: -8,
    end: -8,
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.sm },
  viewer: { flex: 1 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACE.md,
    borderBottomWidth: 1,
    gap: SPACE.xs,
  },
  barTitle: { flex: 1, fontWeight: '600' },
  iconButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  stage: { flex: 1 },
  centered: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
  steps: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: SPACE.md,
    paddingTop: SPACE.sm,
    borderTopWidth: 1,
  },
  mark: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  markText: { fontSize: 12 },
});
