# EP-094 plan: bill photos on a transaction

Date: 2026-11-18. Status: **approved by the product owner on 2026-11-18, with D1 to D9 as recommended.**

EP-094 (P1, R2) is next in the approved order (DECISIONS.md, 2026-11-15, R1): after the redesign, before reminders (EP-033) and savings goals (EP-095). It is the photo part of EP-017 (R6). EP-017 keeps receipts with line items, quantities, unit prices and duplicate warnings.

Follows ADR-008 (privacy, local first), ADR-018 (forward compatibility), ADR-020 (metadata posts nothing), ADR-022 (no change), ADR-040 (look) and the owner's R7 (photos in backups, format 3, size shown first) and R8 (device only at first). ADR-033 is proposed, and its attachment rules are settled for photos by a new ADR-042 (D1).

**Nothing here touches money.** Adding or removing a photo posts no ledger entry, changes no balance, report, budget or record version, and is not synced.

## 1. Scope

### What the user can do
- **Attach photos** to an income, expense, refund or transfer (D2), up to **5 per record** (D3):
  - Android: take a photo with the camera, or pick one or more from the gallery (the system photo picker).
  - Web: choose image files. On a phone browser the same button offers the camera, through `<input type="file" accept="image/*" capture>`.
- **Where:**
  - On S04, a "Photos" row under More details, for a new or an edited record. Photos save with the record.
  - On S05, a "Photos" section with thumbnails, Add photo and Remove. Adding or removing there saves at once, as a metadata change does.
- **View** a photo full screen from S05. Zoom in and out, pan, and swipe or step between photos, with Close. Android has buttons and double-tap zoom, with no new gesture library (D6). Web has buttons, the mouse wheel and pinch, written by hand.
- **Remove** a photo after a confirmation. The file is deleted at once.
- **S03:** a row with photos shows a small camera mark beside its other marks, with a spoken label such as "Has 2 photos".

### What is stored
- **A new device-only `attachments` table** with the normal record fields (id, owner, created and updated times, `schemaVersion`, deletion tombstone). Each row also holds:
  - the subject (record kind and id);
  - the media type (always `image/jpeg` after processing), byte size, width and height;
  - a SHA-256 of the file, for checks only (duplicate warnings stay in EP-017);
  - the order on the record.
- **The image bytes are kept outside the table:**
  - Android: files in the app's private folder `attachments/<id>.jpg`, with a small thumbnail `<id>.thumb.jpg`. Android backup is already off (`allowBackup` false).
  - Web: a new IndexedDB store, `attachment_files`, holding the image and thumbnail blobs by id.
- **Processing before saving:**
  - Every image is resized so its long side is at most 2048 px and re-encoded as JPEG at quality 0.8. A thumbnail of 320 px is made as well.
  - Re-encoding drops all EXIF data, so no location or camera details are kept (ADR-033).
  - A source file over 25 MB, or one that cannot be decoded, is refused with a clear message. On web this includes HEIC in browsers that cannot read it.
  - A typical photo becomes about 300 to 700 KB.
- **Encryption at rest (D5):**
  - Android encrypts each file with AES-256-GCM, using native `react-native-quick-crypto` (already approved, EP-028). The key is kept in the Keystore through `expo-secure-store`, beside the database key. A photo is decrypted only in memory, to show it.
  - Web stores the blobs as they are, like the rest of web data. S16 Storage and Privacy say so (ADR-008).
- **Migrations:** SQLite migration 15 and IndexedDB version 15 create the table and the blob store, both empty. Existing rows are untouched, and `DATA_FORMAT` does not change.

### Keeping files and rows in step (no orphans)
- **Adding:** files are written first, into a pending area. Then the rows commit in one transaction, with the record when it is saved from S04. Finally the files move into place. A crash between the steps leaves only pending files, which the next start deletes.
- **Removing:** the row gets its tombstone and the file is deleted. If the delete fails, the next start removes it.
- **On start, a sweep** deletes any file with no live row. A row whose file is missing shows "Photo not available on this device" with Remove; it is never hidden in silence.
- **Voiding a transaction keeps its photos** (D4). The voided record stays visible on S03 and S05, so its bill stays with it.
- **Photos are deleted with their record when:**
  - a never-synced record refused by the server is discarded (EP-022);
  - Reset data runs (EP-024);
  - a restore replaces the device's data (EP-028 D6).

### Sync, backup and CSV
- **Sync (R8):** `attachments` is not in `SYNC_TABLES`, and the outbox recorder leaves it out. Another device sees the record without its photos, and S05 there shows nothing extra. Upload to private storage is a later item, inside the ADR-008 legal review.
- **Backup (R7), format 3:**
  - The encrypted backup holds the attachment rows and the image bytes. Thumbnails are not included; they are rebuilt on restore.
  - Before the backup is made, S16 shows the photo count and the expected size, with a "Include photos" checkbox that is on by default (D7).
  - A format 2 file restores with no photos. An app older than this one refuses a format 3 file from its header, before any key work (ADR-018).
  - The restore writes the rows in the same transaction as every other table, then the files. If writing the files fails, the restore is undone.
  - The size is checked on a test backup with 100 photos (about 50 MB) on the Android emulator and in the three browsers. If memory runs out at that size, the plan stops and I report back rather than shipping it (risk 1).
- **CSV never includes photos** (R7). A CSV row gains no column.

### Permissions and privacy
- **Camera:** Android asks for camera permission only when the camera is first used. A refusal shows a short note and leaves the gallery and saving working.
- **Gallery:** Android uses the system photo picker, so it needs no storage permission.
- **App lock:** the photo viewer is covered by the app lock like any other screen (EP-029). FLAG_SECURE already keeps photos out of the Recents preview and screenshots while the lock is on.
- **Web storage:** the Storage page adds a "Photos: n, about X MB" line, and the storage-health check counts photo usage.

### Screens (web and Android, English and Arabic, light and dark, phone and desktop)
S04, S05, the new photo viewer (inside S05, with no screen id of its own, as S19 sits inside S03), S03 rows, S16 Backup and S16 Storage. All of them use the existing shared components (sheet, list rows, buttons, toast). Removing a photo uses the existing confirmation dialog. "Saved" shows after adding photos on S05, as after any form save (B2-4).

## 2. Decisions for the owner

- **D1: ADR-042, "Transaction photos (device-only attachments)"**, written with this plan and proposed for acceptance. It holds the photo rules above:
  - device only;
  - resized and re-encoded with EXIF dropped;
  - encrypted on Android;
  - tombstones;
  - format 3 backups;
  - never in CSV.

  ADR-033 stays proposed for receipts, events, merchants and products. Its attachment section points to ADR-042, which answers its open question on backups. Recommended: accept ADR-042.
- **D2: Which records take photos:** income, expense, refund and transfer, which is everything S05 shows. Movements and debts wait. Recommended.
- **D3: At most 5 photos per record,** at most 2048 px on the long side. Recommended.
- **D4: Voiding keeps the photos;** only removing a photo, discarding an unsynced record, Reset data or a restore deletes them. Recommended.
- **D5: Encrypt photo files on Android** with the existing native AES-GCM and a Keystore key. The alternative, files in app-private storage without encryption, is simpler, but a rooted phone could read them while the database stays encrypted. Recommended: encrypt.
- **D6: Zoom on Android with buttons and double-tap**, with no gesture library. Pinch zoom would need `react-native-gesture-handler` and `react-native-reanimated`, which are kept out of autolinking today (DECISIONS.md, 2026-11-03). Recommended: buttons and double-tap now; pinch only if you ask for it, as a separate dependency approval.
- **D7: The "Include photos" checkbox** on the backup screen, on by default, with the size shown. R7 says photos are included, and this lets a user make a small backup when the full one is large. Recommended.
- **D8: New Android dependencies,** with Expo SDK 58 versions pinned at install by `npx expo install`, exact versions reported in the PR:
  - `expo-image-picker`, for the camera and the system photo picker;
  - `expo-image-manipulator`, to resize, re-encode and make thumbnails.

  Web needs no new dependency: it uses the file input, `createImageBitmap` and a canvas. Recommended: approve.
- **D9: One PR,** committed in steps: storage and backup core; then web; then Android; then screenshots and docs. Recommended.

## 3. Affected modules and files

- `packages/contracts`: `Attachment` schema and type, and the backup format 3 header and payload types. `SYNC_TABLES` is unchanged.
- `packages/application`:
  - use cases `attachment.add`, `attachment.remove`, `attachment.list` and the start-up sweep;
  - the S04 save that adds photos with the record;
  - backup format 3, keeping format 2 restore;
  - Reset data, restore and the EP-022 discard deleting photos;
  - ports for an `AttachmentFileStore` (write, read, delete, list) and an `ImageProcessor` (resize, thumbnail, hash).
- `packages/data-access`:
  - SQLite migration 15 and IndexedDB version 15;
  - `AttachmentRepository`;
  - the web blob store;
  - the outbox recorder skipping `attachments`.
- `packages/ui`: messages (English and Arabic), a `camera` icon if Lucide's is not mapped yet, and the S03 mark text.
- `apps/web`:
  - S04 Photos row, S05 Photos section, photo viewer, S03 mark;
  - S16 Backup (count, size, checkbox) and S16 Storage line;
  - a canvas-based `ImageProcessor` and an IndexedDB `AttachmentFileStore`.
- `apps/mobile`:
  - the same screens;
  - an `ImageProcessor` on `expo-image-manipulator`;
  - an `AttachmentFileStore` on `expo-file-system` with quick-crypto AES-GCM;
  - camera and picker through `expo-image-picker`;
  - the camera permission in `app.json`.
- Docs:
  - ADR-042, and a pointer in ADR-033;
  - DECISIONS.md, BACKLOG.md and `backlog.csv`, CHANGELOG;
  - the screen inventory (S04 and S05; S18 stays EP-017);
  - the catalog (F-12.01, F-12.02 and F-12.07 rows) and `docs/architecture/csv-format.md` (no change, stated);
  - the backup format notes.

## 4. Risks

1. **Backup size on Hermes:** a backup is one encrypted JSON body. With many photos, the base64 text and the encryption buffer may use too much memory on a phone. Mitigation: test at 100 photos, about 50 MB. If it fails, I stop and propose a format 3 that stores photos as separate encrypted chunks in the same file, before building further.
2. **Files and rows out of step after a crash:** covered by the pending area and the start-up sweep, with tests that cut the process between the steps.
3. **Web storage:** photos can use a lot of browser storage. Without the persistence grant the browser may erase them with everything else. The Storage line and the export reminders already cover this, and the reminder text adds photos.
4. **The Android system photo picker is a system screen** that Maestro must drive. Emulator images vary, so the flow pushes a test image to the emulator's media with `adb push` and a media scan. The camera is tested with the emulator's virtual scene. If the picker cannot be driven reliably, the gallery path is covered by a unit test, and the gap is reported.
5. **HEIC and other formats:** a browser that cannot decode an image refuses it with a message; nothing is saved half-way.

## 5. Tests

- **Application (Node, SQLite in memory, both adapters):**
  - add, remove, list and ordering;
  - the 5-photo limit;
  - adding a photo posts nothing and changes no record version, balance or report;
  - sweep of orphan files and rows;
  - crash between file write and commit;
  - void keeps photos;
  - discard, Reset data and restore delete them;
  - format 3 backup round trip with photos;
  - the "Include photos" option;
  - format 2 restore;
  - an older app refusing format 3;
  - the outbox records nothing for photos;
  - photos never appear in CSV export.
- **Data-access:** migration 15 and IndexedDB 15 keep existing data; the web blob store reads and writes; on Android, AES-GCM encryption round trip, and a wrong key fails.
- **Web E2E** (Chromium, Firefox, WebKit, English and Arabic):
  - attach on S04 and on S05 (`setInputFiles`);
  - view, zoom and step between photos, then remove;
  - the S03 mark;
  - offline add and view;
  - the limit message;
  - a refused file;
  - backup with and without photos, then restore;
  - Reset data;
  - axe on S05 and the viewer;
  - keyboard: open, zoom and close with keys, with focus returning;
  - 200% text.
- **Android Jest:** the screens, the viewer and the permission refusal path.
- **Maestro:**
  - gallery pick (pushed image) and camera (virtual scene);
  - view and zoom, then remove;
  - backup and restore with photos;
  - Arabic;
  - a screenshot flow and 200% text.
- **Full web E2E in three browsers and the full Maestro suite once at the end**, as for a batch.
- **Screenshots** for the look review, in English and Arabic, light and dark, phone and desktop, plus 200% text, in `docs/design/screenshots/ep-094/`.

## 6. Commands

```
npx expo install expo-image-picker expo-image-manipulator      # apps/mobile, after D8
pnpm -s format:check
pnpm -s turbo run lint typecheck test
pnpm build || pnpm build                                        # apps/web
npx playwright test                                             # apps/web, 3 browsers
pnpm run android:release && git checkout apps/mobile/tsconfig.json
~/.maestro/bin/maestro test apps/mobile/e2e/<flow>.yaml         # affected flows, then the full suite
adb shell settings put system font_scale 2.0                    # 200% text, reset to 1.0 after
node scripts/build-catalog.mjs --pdf
```

## 7. Not in EP-094

- Receipts with line items, quantities, unit prices and duplicate warnings (EP-017).
- PDFs and other files.
- Photos on movements, debts or assets.
- Upload to cloud storage and sync of photos.
- Text extraction from bills (EP-046).
- iOS (EP-086).
