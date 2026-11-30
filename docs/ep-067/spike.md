# EP-067 spike S1: a Google Drive folder through Android's folder picker

Plan: docs/architecture/ep-067-plan.md, section 4 (approved 2026-11-29, D1 to D10). Run on 2026-11-30 on the `ep-spike` emulator (API 35, Google Play image).
- The Google Drive app (com.google.android.apps.docs) was installed, and the owner signed in to one Google account.
- A throwaway release build was used, with a spike screen at `expenseplanner://spike`. It is not committed.
- Network on, airplane mode off.

## Result: fails at step 1

| Step | What happened |
|---|---|
| 1. `Directory.pickDirectoryAsync()` (expo-file-system 58.0.13, `ACTION_OPEN_DOCUMENT_TREE`) | The system folder picker opens on the phone's own storage only. It has no list of other locations (no "Show roots" button; its menu offers only "Show hidden files"), and Drive is not offered. Screenshots: `android-folder-picker-no-drive.png`, `android-folder-picker-menu.png` |
| For comparison: the single-file picker (`ACTION_OPEN_DOCUMENT`) | Drive is listed, under "Browse files in other apps". Drive is installed and signed in, and it registers as a document provider, but not for choosing a folder. Screenshot: `android-file-picker-drive.png` |
| 2 to 5 | Not run: they need a Drive folder picked in step 1 |

The plan says to stop here and bring the alternative back to the owner (section 4, "stop on failure"). Nothing else was tried in the app, and no native module was added (D9).

## Options for the owner

| | How it would work | What it needs | Limits |
|---|---|---|---|
| **C. One backup file in Drive, chosen once** | The user saves one backup to Drive once (from the existing backup screen, through the share sheet), then picks that file in the app with Android's file picker (`File.pickFileAsync`, already in expo-file-system 58.0.13). The app keeps write access and overwrites that one file on each automatic backup | No new dependency, no Google sign-in in the app, no cloud project. A short spike S1b first: does Drive keep write access after a restart, and upload an overwritten file? | One file, not the newest 3 (changes the plan's D-choice on keeping 3). If S1b fails, C is out |
| **B. Google Drive API** | The app signs in to Google and writes to its own app folder in the user's Drive (`drive.file` scope: it sees only the files it made) | A Google Cloud project with an OAuth client (owner's account), Google sign-in in the app (a new dependency to approve), Google's app verification for release, and an update to ADR-044 and the privacy review | More work and outside services; network calls from the app to Google |
| **Keep the folder picker for local folders only** | Automatic backups go to a folder on the phone (or a provider that does offer folders); Drive is not covered | Nothing new | Does not meet "your own Google Drive" |

Recommended: spike **C** first (about an hour, nothing to approve but this choice). Then B only if C fails.
