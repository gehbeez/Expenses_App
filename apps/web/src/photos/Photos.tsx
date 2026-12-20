'use client';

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
import type { ActionBinding } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { Icon } from '../components/Icon.tsx';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { runBound, useRecordAction } from '../navigation/recordIdentity.tsx';
import { photoUrl, prepareImage } from './webImage.ts';

type Translate = ReturnType<typeof useLanguage>['t'];

export const photoProblemOf = (error: unknown): PhotoProblem =>
  error instanceof PhotoError ? error.problem : 'saveFailed';

export const photoMessage = (t: Translate, problem: PhotoProblem): string =>
  t(`photo.error.${problem}`, { max: String(MAX_PHOTOS_PER_RECORD) });

/** An object URL for bytes, revoked when they change or the component goes. */
function useObjectUrl(bytes: Uint8Array | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!bytes) {
      setUrl(null);
      return;
    }
    const next = photoUrl(bytes);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [bytes]);
  return url;
}

function StoredImage({
  id,
  size,
  alt,
  className,
  style,
}: {
  id: string;
  size: 'full' | 'thumb';
  alt: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  const { active } = useServices();
  const { t } = useLanguage();
  const bytes = useQuery({
    queryKey: ['photos', 'bytes', id, size],
    queryFn: () => readPhoto(active, id, size),
    staleTime: Infinity,
  });
  const url = useObjectUrl(bytes.data);
  if (bytes.isPending) return <span className={`photo-placeholder ${className ?? ''}`} />;
  if (!url) {
    return (
      <span
        className={`photo-placeholder photo-missing ${className ?? ''}`}
        data-testid="photo-missing"
      >
        <Icon name="image" size={20} />
        <span>{t('photo.missing')}</span>
      </span>
    );
  }
  return <img className={className} style={style} src={url} alt={alt} draggable={false} />;
}

/** A file input behind a button; one or more images. */
function ChooseImages({
  label,
  disabled,
  onChosen,
  testId,
}: {
  label: string;
  disabled?: boolean;
  onChosen: (files: File[]) => void;
  testId: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  return (
    <>
      <input
        ref={input}
        id={id}
        type="file"
        // `capture` is left out: on a phone the browser then offers the camera and the gallery.
        accept="image/*"
        multiple
        // Not shown: the button below opens it, and is what people and tools use.
        hidden
        aria-label={label}
        data-testid={`${testId}-input`}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length > 0) onChosen(files);
        }}
      />
      <button
        type="button"
        className="button-secondary button-compact"
        disabled={disabled}
        data-testid={testId}
        onClick={() => input.current?.click()}
      >
        <Icon name="camera" size={18} />
        <span>{label}</span>
      </button>
    </>
  );
}

/** Prepares chosen files in turn; stops at the first one that cannot be used. */
async function prepareAll(files: readonly File[]): Promise<PreparedPhoto[]> {
  const out: PreparedPhoto[] = [];
  for (const file of files) out.push(await prepareImage(file));
  return out;
}

/**
 * S04 (EP-094): photos chosen before the record is saved. They are added right after the save
 * succeeds; photos already on an edited record are managed on S05.
 */
export function PhotoField({
  pending,
  onChange,
  existing,
  busy,
  setBusy,
}: {
  pending: PreparedPhoto[];
  onChange: (photos: PreparedPhoto[]) => void;
  existing: number;
  /** Photos still being prepared: the form keeps Save unavailable meanwhile (EP-111). */
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const { t } = useLanguage();
  const [problem, setProblem] = useState<PhotoProblem | null>(null);
  const room = MAX_PHOTOS_PER_RECORD - existing - pending.length;
  const hintId = useId();
  return (
    <div className="field" data-testid="photo-field">
      <span className="label">{t('photo.field')}</span>
      <p className="hint" id={hintId}>
        {t('photo.hint', { max: String(MAX_PHOTOS_PER_RECORD) })}
        {existing > 0 && <> {t('photo.count', { count: String(existing) })}</>}
      </p>
      {pending.length > 0 && (
        <ul className="photo-grid" aria-label={t('photo.section')}>
          {pending.map((photo, index) => (
            <PendingThumb
              key={index}
              photo={photo}
              label={t('photo.open', { n: String(index + 1), total: String(pending.length) })}
              onRemove={() => onChange(pending.filter((_, i) => i !== index))}
            />
          ))}
        </ul>
      )}
      <div className="actions actions-start">
        <ChooseImages
          label={busy ? t('photo.adding') : t('photo.add')}
          disabled={busy || room <= 0}
          testId="photo-add"
          onChosen={(files) => {
            setProblem(null);
            if (files.length > room) {
              setProblem('tooMany');
              return;
            }
            setBusy(true);
            prepareAll(files)
              .then((photos) => onChange([...pending, ...photos]))
              .catch((e: unknown) => setProblem(photoProblemOf(e)))
              .finally(() => setBusy(false));
          }}
        />
      </div>
      {problem && (
        <p className="field-error" role="alert">
          {photoMessage(t, problem)}
        </p>
      )}
    </div>
  );
}

function PendingThumb({
  photo,
  label,
  onRemove,
}: {
  photo: PreparedPhoto;
  label: string;
  onRemove: () => void;
}) {
  const { t } = useLanguage();
  const url = useObjectUrl(photo.thumb);
  return (
    <li className="photo-item" data-testid="photo-pending">
      {url && <img className="photo-thumb-image" src={url} alt={label} />}
      <button
        type="button"
        className="icon-button photo-remove"
        aria-label={`${t('photo.remove')}: ${label}`}
        onClick={onRemove}
      >
        <Icon name="close" size={18} />
      </button>
    </li>
  );
}

/** S05 (EP-094): a record's photos, with Add, Remove and the viewer. */
/**
 * A record's photos. `nested` draws them inside another card with a level-3 heading, as on a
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
  const { t } = useLanguage();
  const toast = useToast();
  const photos = useQuery({
    queryKey: ['photos', 'list', subject.id],
    queryFn: () => listPhotos(active, subject.id),
  });
  const [problem, setProblem] = useState<PhotoProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  const [removing, setRemoving] = useState<Attachment | null>(null);
  // EP-107 remediation: removing a photo is bound to this record when the dialog opens.
  const action = useRecordAction(subject.id);
  const [bound, setBound] = useState<ActionBinding | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const list = photos.data ?? [];
  const room = MAX_PHOTOS_PER_RECORD - list.length;
  const label = (index: number) =>
    t('photo.open', { n: String(index + 1), total: String(list.length) });

  return (
    <div className={nested ? 'photos-nested' : 'card'} data-testid="photos-section">
      {nested ? (
        <h3 className="card-subtitle">{t('photo.section')}</h3>
      ) : (
        <h2 className="card-title">{t('photo.section')}</h2>
      )}
      {list.length === 0 && (
        <p className="hint">{t('photo.hint', { max: String(MAX_PHOTOS_PER_RECORD) })}</p>
      )}
      {list.length > 0 && (
        <ul className="photo-grid">
          {list.map((photo, index) => (
            <li key={photo.id} className="photo-item" data-testid="photo-item">
              <button
                type="button"
                className="photo-open"
                aria-label={label(index)}
                onClick={() => setViewing(index)}
              >
                <StoredImage id={photo.id} size="thumb" alt="" className="photo-thumb-image" />
              </button>
              <button
                type="button"
                className="icon-button photo-remove"
                aria-label={`${t('photo.remove')}: ${label(index)}`}
                data-testid="photo-remove"
                onClick={() => {
                  setRemoving(photo);
                  setBound(action.bind());
                  setCancelled(false);
                }}
              >
                <Icon name="trash" size={18} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="actions actions-start">
        <ChooseImages
          label={busy ? t('photo.adding') : t('photo.add')}
          disabled={busy || room <= 0}
          testId="photo-add"
          onChosen={(files) => {
            setProblem(null);
            if (files.length > room) {
              setProblem('tooMany');
              return;
            }
            setBusy(true);
            prepareAll(files)
              .then((prepared) => addPhotos(deps, active, subject, prepared))
              .then(() => toast.saved())
              .catch((e: unknown) => setProblem(photoProblemOf(e)))
              .finally(() => setBusy(false));
          }}
        />
      </div>
      {problem && (
        <p className="field-error" role="alert">
          {photoMessage(t, problem)}
        </p>
      )}
      {cancelled && (
        <p className="field-error" role="alert">
          {t('record.actionCancelled')}
        </p>
      )}
      {cancelled && (
        <p className="field-error" role="alert">
          {t('record.actionCancelled')}
        </p>
      )}
      {viewing !== null && list.length > 0 && (
        <PhotoViewer
          photos={list}
          start={Math.min(viewing, list.length - 1)}
          onClose={() => setViewing(null)}
        />
      )}
      {removing && (
        <ConfirmDialog
          message={t('photo.removeConfirm')}
          confirmLabel={t('photo.remove')}
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            const target = removing;
            setRemoving(null);
            // The photo's own record must be the one bound, or nothing is removed.
            runBound(action, bound, target.subjectId, () => removePhoto(deps, active, target.id), {
              busy: () => undefined,
              done: () => undefined,
              failed: (e) => setProblem(photoProblemOf(e)),
              cancelled: () => setCancelled(true),
            });
          }}
        />
      )}
    </div>
  );
}

const ZOOMS = [1, 1.5, 2, 3, 4] as const;

/**
 * The photo viewer (EP-094): a modal <dialog> over S05, so focus stays inside and Escape closes
 * it. Zoom with the buttons, + and -, the mouse wheel with Ctrl, or two fingers; pan by
 * scrolling. Arrow keys and the buttons step between photos (mirrored in Arabic).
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
  const { t, language } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const [index, setIndex] = useState(start);
  const [zoom, setZoom] = useState(1);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);
  const photo = photos[index]!;
  const rtl = language === 'ar';
  const zoomBy = (step: 1 | -1) =>
    setZoom((z) => {
      const at = ZOOMS.findIndex((v) => v >= z - 0.01);
      return ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (at < 0 ? 0 : at) + step))]!;
    });
  const go = (step: 1 | -1) => {
    setIndex((i) => (i + step + photos.length) % photos.length);
    setZoom(1);
  };

  useEffect(() => {
    const node = dialog.current;
    const opener = document.activeElement as HTMLElement | null;
    if (node && !node.open) node.showModal();
    // Focus starts on Close, as Escape does the same.
    close.current?.focus();
    return () => {
      if (node?.open) node.close();
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  const distance = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  return (
    <dialog
      ref={dialog}
      className="photo-viewer"
      aria-label={t('photo.viewer')}
      data-testid="photo-viewer"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === '+' || e.key === '=') zoomBy(1);
        else if (e.key === '-') zoomBy(-1);
        else if (e.key === '0') setZoom(1);
        else if (photos.length > 1 && e.key === 'ArrowRight') go(rtl ? -1 : 1);
        else if (photos.length > 1 && e.key === 'ArrowLeft') go(rtl ? 1 : -1);
        else return;
        e.preventDefault();
      }}
    >
      <div className="photo-viewer-bar">
        <p className="photo-viewer-title" aria-live="polite">
          {t('photo.open', { n: String(index + 1), total: String(photos.length) })}
        </p>
        <button
          type="button"
          className="icon-button"
          aria-label={t('photo.zoomOut')}
          disabled={zoom <= 1}
          onClick={() => zoomBy(-1)}
        >
          <Icon name="zoomOut" size={20} />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={t('photo.zoomIn')}
          disabled={zoom >= ZOOMS[ZOOMS.length - 1]!}
          data-testid="photo-zoom-in"
          onClick={() => zoomBy(1)}
        >
          <Icon name="zoomIn" size={20} />
        </button>
        <button
          type="button"
          className="button-secondary button-compact"
          disabled={zoom === 1}
          onClick={() => setZoom(1)}
        >
          {t('photo.fit')}
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={t('photo.close')}
          data-testid="photo-close"
          ref={close}
          onClick={onClose}
        >
          <Icon name="close" size={20} />
        </button>
      </div>
      <div
        className="photo-viewer-stage"
        data-zoom={zoom}
        // Focusable, so the keyboard can scroll a zoomed photo (arrows stay for stepping).
        tabIndex={0}
        role="group"
        aria-label={t('photo.open', { n: String(index + 1), total: String(photos.length) })}
        onWheel={(e) => {
          if (!e.ctrlKey) return;
          e.preventDefault();
          zoomBy(e.deltaY < 0 ? 1 : -1);
        }}
        onDoubleClick={() => setZoom((z) => (z > 1 ? 1 : 2))}
        onPointerDown={(e) => {
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (pointers.current.size === 2) pinch.current = { distance: distance(), zoom };
        }}
        onPointerMove={(e) => {
          if (!pointers.current.has(e.pointerId)) return;
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          const start = pinch.current;
          if (start && start.distance > 0) {
            const next = (start.zoom * distance()) / start.distance;
            setZoom(Math.min(4, Math.max(1, Math.round(next * 10) / 10)));
          }
        }}
        onPointerUp={(e) => {
          pointers.current.delete(e.pointerId);
          if (pointers.current.size < 2) pinch.current = null;
        }}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          pinch.current = null;
        }}
      >
        <StoredImage
          key={photo.id}
          id={photo.id}
          size="full"
          alt={t('photo.open', { n: String(index + 1), total: String(photos.length) })}
          className="photo-viewer-image"
          {...(zoom > 1 ? { style: { width: `${zoom * 100}%` } } : {})}
        />
      </div>
      {photos.length > 1 && (
        <div className="photo-viewer-steps">
          <button
            type="button"
            className="button-secondary button-compact"
            data-testid="photo-previous"
            onClick={() => go(-1)}
          >
            <Icon name="back" size={18} />
            <span>{t('photo.previous')}</span>
          </button>
          <button
            type="button"
            className="button-secondary button-compact"
            data-testid="photo-next"
            onClick={() => go(1)}
          >
            <span>{t('photo.next')}</span>
            <Icon name="forward" size={18} />
          </button>
        </div>
      )}
    </dialog>
  );
}

/**
 * S04 and the refund form (EP-094): photos chosen before saving, added once the record is saved.
 * `attach` returns the problem when the record saved but its photos did not. While chosen photos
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

/** Shown when the record saved but its photos did not, with the way to its detail. */
export function PhotosNotSaved({ problem, href }: { problem: PhotoProblem; href: string }) {
  const { t } = useLanguage();
  return (
    <div className="card notice" role="alert" data-testid="photos-not-saved">
      <p>{t('photo.savedWithout', { reason: photoMessage(t, problem) })}</p>
      <Link className="button-secondary button-compact link-button" href={href}>
        {t('photo.openEntry')}
      </Link>
    </div>
  );
}

/** How many photos each record has, for the S03 mark (one query for the whole list). */
export function usePhotoCounts(): ReadonlyMap<string, number> {
  const { active } = useServices();
  const counts = useQuery({ queryKey: ['photos', 'counts'], queryFn: () => photoCounts(active) });
  return counts.data ?? new Map<string, number>();
}

/** The S03 mark: a camera and the count, with a spoken label. */
export function PhotoMark({ count }: { count: number }) {
  const { t } = useLanguage();
  return (
    <span
      className="tx-item-flag photo-mark"
      data-testid="photo-mark"
      role="img"
      aria-label={t('photo.has', { count: String(count) })}
    >
      <Icon name="camera" size={12} />
      <span aria-hidden="true">{count}</span>
    </span>
  );
}

/**
 * About how many MB photos take, one decimal (EP-094, R7). In a backup the bytes are base64
 * text with their thumbnails, about 1.4 times their stored size.
 */
export function photoMegabytes(bytes: number, inBackup = false): string {
  const mb = (inBackup ? bytes * 1.4 : bytes) / (1024 * 1024);
  return mb < 0.1 && bytes > 0 ? '0.1' : mb.toFixed(1);
}

/** Photo count and size on this device; null while loading. */
export function usePhotoStorage() {
  const { active } = useServices();
  return useQuery({ queryKey: ['photos', 'storage'], queryFn: () => photoStorage(active) }).data;
}
