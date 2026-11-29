# EP-067 plan: automatic backup to the user's own Google Drive

- Backlog: EP-067 (P2, R2), F-16.16 (OD-29: "an ADR for backup to the user's own cloud drive, written when planning EP-067"). Next in the approved order after EP-033 (DECISIONS.md, 2026-11-15, R1).
- ADR-044 (backup to the user's own drive, accepted with this plan) holds the rules; this plan holds the work.
- Builds on EP-028 (encrypted backup, format 4 since EP-095) and EP-094 (photos in backups). No change to the backup format.
- Status: approved by the owner on 2026-11-29 with D1 to D10 as recommended; ADR-044 accepted. Spike S1 comes before any app code.

## 1. The main choice: how the file reaches Google Drive (D2)

| | A. Android's file picker (recommended) | B. Google Drive API with Google sign-in |
|---|---|---|
| How | Once, the user picks a folder in the system picker, where the Google Drive app shows the user's Drive. The app keeps permission to that folder and writes the encrypted file there; the Drive app uploads it. | The app signs in to Google (OAuth) and uploads the encrypted file itself, to the app's hidden Drive folder (`drive.appdata`) or a visible file (`drive.file`). |
| Our setup | None. No cloud project, no Google sign-in in our app, no consent screen. | A Google Cloud project with OAuth clients (Android and web), a consent screen with a privacy policy, and Google's app verification before release. Creating it needs the owner's approval (AGENTS.md). |
| Web | Not covered (browsers cannot write to Drive without option B). | Covered, while a tab is open. |
| Other drives | Also works with OneDrive, Dropbox or a local folder, if their app offers a folder. | Google Drive only. |
| Restore on a new phone | The existing "Restore from a backup" (S01, S16) opens the file from Drive in the picker. Nothing new. | A new "Restore from Google Drive" flow, with sign-in. |
| Upload timing | The Drive app uploads when it can. The app knows the file was written, not when it reached the cloud. | The app knows when the upload finished. |
| New dependency | None (`expo-file-system` 58.0.13 already picks a folder and keeps the permission). | A Google sign-in library, to be approved. |
| Unknown | Whether the Google Drive app offers its folders in Android's folder picker on current Android. Spike S1 settles it before any code. | Verification time and the privacy-policy wording (ADR-008 legal review is still open). |

Recommendation: **A**, after spike S1 passes. If S1 fails, stop and bring B back to the owner with a request to create the Google Cloud project.

## 2. Scope (with A)

### What the user can do
- **S16, Data and privacy, Backup:** a new "Automatic backup" section under the manual backup.
  - Turn it on: choose a folder (the picker opens on Drive when the Drive app is installed), set a backup passphrase twice (the same rules as a manual backup: at least 10 characters, the loss warning, EP-028), choose how often (D4) and whether to include photos (D7).
  - See the folder's name, the last automatic backup (date and time, size), and the last problem if any.
  - Back up now.
  - Turn it off.
- **Restore:** no change. The automatic file is a normal backup file and opens with "Restore from a backup" and its passphrase, on Android or web.

### When a backup runs (D4)
- When the app opens or comes back to the foreground, and every 5 minutes while open (the same moments as the recurring catch-up and sync), after the app lock is unlocked.
- Only when the last automatic backup is older than the chosen interval (daily, the default, or weekly) **and** the data changed since then. A change is detected with the record digest EP-020 uses for its backup check, so a day with no change writes nothing.
- It never runs in the background with the app closed (no background-task dependency). The setting says so: "Backs up when you open the app, at most once a day."

### What is written (D5, D6)
- One file per backup, named by its date like a manual backup, in the chosen folder. The app keeps the newest 3 automatic files there and deletes older automatic ones it made itself, never any other file.
- Each file is checked after writing, by reading its header back and opening its first segment with the stored key. A file that fails the check is deleted and counts as a failure.
- The file is the same format 4 file a manual backup makes: encrypted on the device before it is written (AES-256-GCM, PBKDF2-SHA256 600,000 iterations), with the file names and sizes the only things Google sees.

### The passphrase (D5)
- Automatic backup cannot ask for the passphrase each time. When it is turned on, the key derived from the passphrase is stored, with its salt, in the Android Keystore (`expo-secure-store`, as the database key is), never the passphrase itself. Each automatic file uses that salt and key with a fresh nonce, so the header still records the salt and iteration count and the file opens with the passphrase anywhere.
- Changing the passphrase means turning automatic backup off and on again. Turning it off deletes the stored key.

### What never happens
- Nothing reaches our servers: there is no server in this path, and sync is not involved.
- Nothing unencrypted leaves the device.
- No change to records, balances, reports or the ledger.
- The automatic backup never overwrites or deletes a file it did not make, and never restores anything by itself.

### Where it is kept
- The folder permission, the stored key reference, the settings and the last result are device settings in the app registry (like the theme and the reminders switch). They are left out of backups, CSV and sync, so a restore on a new phone starts with automatic backup off.
- Reset data turns it off and deletes the stored key. It does not delete the files in Drive, which are the user's.

### Failures (D8)
- The folder was removed or permission was lost, the drive is full, or the write or check failed: the attempt stops, nothing is retried until the next due moment, and S16 shows the problem with "Choose the folder again" where that applies.
- After 7 days with automatic backup on and no successful backup, Home shows a notice linking to the Backup page, until a backup succeeds or it is turned off.

## 3. Decisions for the owner

- **D1:** ADR-044 (backup to the user's own drive) accepted as written.
- **D2:** the Android file picker (A), not the Google Drive API (B); spike S1 first, and a failed S1 comes back to the owner before any code.
- **D3:** Android only in this item. iCloud needs iOS, which waits for EP-086 (no Mac). Web keeps its manual backup and export reminder (EP-005); web automatic backup would need B, and stays out.
- **D4:** backups run when the app is open (open, return, every 5 minutes), daily by default or weekly, only after a change. No background backup with the app closed.
- **D5:** the derived key, not the passphrase, is kept in the Keystore; same passphrase rules and warning as EP-028.
- **D6:** keep the newest 3 automatic files in the folder; each file is checked after it is written.
- **D7:** "Include photos" for automatic backups, on by default, as for manual backups (EP-094, D7). The Drive app's own Wi-Fi setting decides when it uploads.
- **D8:** problems show on S16; Home shows a notice after 7 days without a successful backup.
- **D9:** no new dependency. If S1 shows `expo-file-system` cannot keep write access to a Drive folder, stop and report rather than add a native module.
- **D10:** one PR, committed in steps; F-16.16's requirement changes (Android only, iCloud with EP-086, web out) raise the catalog version.

## 4. Spike S1 (before any app code)

On the `ep-spike` emulator with the Google Drive app signed in to an account the owner chooses (the owner signs in; nothing is created for us):
1. A throwaway build calls `Directory.pickDirectoryAsync()`. Does the picker list Drive folders? Pick one.
2. Write a 5 MB file and a 60 MB file there; restart the app and the emulator; write again with the stored permission.
3. List the folder, delete one file the app made.
4. Check in Drive (web or app, by the owner) that the files arrived, and open one with "Restore from a backup" on web.
5. Airplane mode: write a file; turn the network on; does the Drive app upload it later?

The result goes in docs/ep-067/spike.md. Pass: steps 1 to 4 work. Step 5 is recorded, not required. The throwaway build is not committed.

## 5. Affected modules and files

- `packages/application`: `autoBackup.ts` (new): when a backup is due, the change check, retention, the after-write check, the failure state; ports for the folder and the key store. `backup.ts`: create a file from a stored key and salt (no format change).
- `packages/data-access`: the registry fields for the device settings; the record digest moved from the EP-020 check into a shared function if needed.
- `apps/mobile`: `services/driveFolder.ts` (the folder port over `expo-file-system`), `services/backupKey.ts` (Keystore), the Automatic backup section in `BackupCard.tsx`, the trigger in the app shell beside the recurring catch-up, the Home notice.
- `packages/ui`: English and Arabic messages.
- Docs: ADR-044, DECISIONS.md, BACKLOG.md, CHANGELOG.md, the catalog (F-16.16, OD-29 settled, version raised), the screen inventories (S16), docs/ep-067/.
- No migration, no cloud change, no web change apart from shared messages.

## 6. Risks

1. **The Drive app may not offer folders in the picker** (S1). Then D2 falls back to the owner (option B or stop).
2. **Upload is out of our hands.** The app can only say "Saved to <folder>", not "Uploaded to Google Drive". The text says that.
3. **Large backups with photos** are written in pieces (EP-094), but a slow provider may make a backup take long; it runs after unlock without blocking the screen, and a second one never starts while one runs.
4. **A stored key** means anyone who can unlock the phone and the app can make backups, not read them: a backup still needs the passphrase to open. The key is in the Keystore, as the database key is.
5. **Forgetting the passphrase** makes every automatic file useless. The loss warning is shown when it is turned on, as for manual backups.

## 7. Tests

- Application (Vitest): due or not due (interval, no change, first run); a file made from the stored key opens with the passphrase and equals a manual backup's contents; retention keeps 3 and touches only the app's own files; a failed after-write check deletes the file and records the failure; turning it off clears the key and settings; Reset data does the same; restore leaves it off; the 7-day notice.
- Android (Jest): the S16 section in English and Arabic, on and off, the problem states.
- Maestro (`auto-backup.yaml`, `auto-backup-ar.yaml`): turn it on with a folder on the device's local storage (automated tests cannot sign in to Drive), make a record, come back to the app, see the backup, restore it into a fresh install. Google Drive itself is checked by hand in S1 and in the owner's hands-on test.
- Existing backup, restore, settings and app lock tests unchanged.

## 8. Commands

- `pnpm -s format:check`
- `pnpm -s turbo run lint typecheck test --force`
- `node scripts/build-catalog.mjs --pdf`, then `--check`
- Android release build, then `~/.maestro/bin/maestro test` on the new flows and the backup, restore, settings and app lock flows (owner, 2026-11-04: affected flows only, as no shared navigation changes)
- No web E2E run beyond the settings specs, as web does not change apart from messages
