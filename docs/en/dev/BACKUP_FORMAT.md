# Backup format

[简体中文](../../dev/BACKUP_FORMAT.md) · [Usage](../user/USAGE.md)

## 1. Format identifiers

| Identifier | Direction | Notes |
|---|---|---|
| `offline-library-library-v2` | export + restore | Current full backup, each book may carry its original package |
| `offline-library-library-v1` | restore only | Legacy full backup without original packages |
| `offline-library-notes-v1` | export + restore | Current notes backup |
| `offline-library-vault-v1` | export + restore | Encrypted `.olvault` envelope when app lock is enabled |
| `offline-library-backup-v1` | restore only | Legacy full backup |
| `offline-library-backup-v2` | restore only | Legacy full backup with binary packing |
| `offline-library-backup-v3` | restore only | Legacy full backup |

Exports are `application/json`. The full backup filename is fixed to `offline-library-library-v2.json`; the notes backup uses `offline-library-notes-v1.json`.

## 2. Notes backup

```json
{
  "format": "offline-library-notes-v1",
  "appVersion": "3.2.0",
  "createdAt": "2026-11-24T00:00:00.000Z",
  "notes": [],
  "tags": [],
  "highlights": []
}
```

Restore accepts only this format, writes back to `notes` / `tags` / `highlights`, then refreshes canonical anchors.

## 3. Full backup

Top-level structure (streamed by `backupLibrary()`):

```json
{
  "format": "offline-library-library-v2",
  "appVersion": "3.2.0",
  "createdAt": "2026-11-24T00:00:00.000Z",
  "books": [ "<packed book>" ],
  "notes": [ "<packed notes>" ],
  "tags": [],
  "highlights": [],
  "bookmarks": [],
  "history": [],
  "categories": [],
  "system": [],
  "localStorage": {}
}
```

Each `book` comes from `loadBook(id, { assets: true, skipExtractAssets: true })`, including metadata, documents, assets and the import report. For index publications (the Research Guide), the `extract/` excerpt packs are excluded by default: text and the verse index still restore, and excerpt bodies can be restored by re-importing the original PUB.

`system` stores non-derived system records (mainly `readerPanelCache`: per-section current article, back history and paragraph position); derived records such as `canonicalAnchorsV1` and migration flags are omitted and rebuilt after restore. `localStorage` stores every `offlineLibrary*` key: UI language, content language, pronunciation, sidebar/TOC state, language packs, search history/selected books, Bible order, source retention and source-first settings. Restore writes them back and applies them immediately.

### Original packages (optional)

v2 adds an optional `__source` field to each `book`, holding the `OfflineJwLibrarySources` record for that book (`name`, `size`, `jwpub` Blob or the legacy `innerZip` / `manifestBytes` / `db` / `files`). On export:

- books with a stored package include the complete original `.jwpub`, so the backup can approach twice the library size;
- books without one simply omit `__source`;
- restoring v2 calls `persistBook()` and then `saveBookSource()`; restoring v1 leaves any package already on the device untouched.

### 3.1 Binary packing

`writePackedValue()` encodes non-native JSON types as tagged objects:

```json
{ "__offlineType": "Blob", "mime": "image/png", "data": "<base64>" }
{ "__offlineType": "ArrayBuffer", "data": "<base64>" }
{ "__offlineType": "Uint8Array", "data": "<base64>" }
```

`unpackValue()` restores them to `Blob` / `ArrayBuffer` / TypedArray by `__offlineType`. `undefined`, functions and symbols are skipped; non-finite numbers become `null`.

Export is not one `JSON.stringify`: `createJsonSink()` emits Blob parts in ~1 MB text chunks, so mobile devices do not hold hundreds of MB of Base64 strings in memory.

### 3.2 Encrypted backups with app lock

When the app lock is enabled, full and notes backups are written as `.olvault` files:

```text
"OLVAULT1\n" + 4-byte header length + JSON header + AES-GCM ciphertext
```

The header holds `format: "offline-library-vault-v1"`, `appVersion`, `createdAt` and `lock` (the same salt / iterations / wrapped DEK / recovery data as `offlineLibraryLock`). The ciphertext uses the current data key. Restore asks for the password or recovery code; a new device installs the same lock after a successful restore. The whole file is encrypted, so large backups need more memory on low-memory devices.

## 4. Restore flow

```text
pick file
  → detect format from head / stream
  → whitelist validation
  → unpackValue() per book
  → buildRestoreIdMap() remaps legacy IDs
  → persistBook()
  → if __source exists, saveBookSource()
  → unpack tail notes/tags/highlights/bookmarks/history/categories
  → remapUserDataIds()
  → write stores
  → invalidate and rebuild canonicalAnchors
  → renderBooks()
```

Notes:

- full restore uses `file.stream()`; unsupported browsers error out;
- restore merges/overwrites by ID, it does not clear first;
- restore is not atomic — a failure can leave partial data;
- canonical anchors are refreshed after every restore for cross-language highlights.

## 5. ID remapping

Legacy book IDs may be `lang_symbol_year[_issue]`. During restore:

1. `buildRestoreIdMap()` computes `idFor()` per book and builds `old ID → stable ID`;
2. `remapUserDataIds()` remaps:
   - `notes.bookId`, and `notes.id` prefixes like `answer:<bookId>:` or `<bookId>:`;
   - `highlights.bookId`, `highlights.noteId`;
   - `bookmarks.id`, `bookmarks.bookId`;
   - `history.id`, `history.bookId`.
3. The note-ID map is then applied to highlight `noteId` references.

## 6. Compatibility rules for future changes

- Adding fields: allowed; restore must ignore unknown fields.
- Changing field semantics: bump the format version, e.g. `offline-library-library-v2`.
- Changing binary packing: add a new `__offlineType`; never reuse an old value with new meaning.
- Changing the stable-ID algorithm: always ship old → new mapping or history notes will drift.
- Update this file and [CHANGELOG.md](../../../CHANGELOG.md) for every format change.

## 7. Official `.jwlibrary` exchange

`07-jwlibrary.js` reads and writes the official backup format and never changes the `offline-library-*` formats.

### Structure

A `.jwlibrary` file is a ZIP containing at least:

- `manifest.json`; in the Android sample `userDataBackup.hash` is the SHA-256 of `userData.db` (64 lowercase hex digits), and `schemaVersion` is the user-data schema. The iOS sample writes 60 hex digits that do not match the exported file, so restore cannot rely on it. This app always writes SHA-256.
- `userData.db`, the SQLite user database.

Export keeps every other ZIP member (media, playlist assets, and so on) intact and replaces only `manifest.json` and `userData.db`. Members are copied in compressed form from the central directory, so base resources are not recompressed. Database versions 14–16 are supported; encrypted members, ZIP64 and `userData.db-wal`/`-shm` are rejected.

### Import mapping

| Official app | This app |
|---|---|
| `Note.Guid` | `notes.jwlGuid` (the newer copy wins when the GUID already exists) |
| `Note.Title` / `Content` | `notes.title` / `notes.text` |
| `Note.BlockType=1` + `BlockIdentifier` | Paragraph note, `pid` |
| `Note.BlockType=2` + `BlockIdentifier` | Verse note, `verseId` |
| `Note.BlockType=0` | Independent note |
| `Location.KeySymbol` / `IssueTagNumber` / `DocumentId` | Publication and MEPS document ID |
| `Location.BookNumber` / `ChapterNumber` | Bible book and chapter |
| `UserMark` + `BlockRange` | `highlights` (`jwlGuid`, colour, word-index range) |
| `Tag.Type=1` + `TagMap.NoteId` | Note tags; identical names are reused |
| `InputField` | Study-answer note, written back as a field on export |

For `BlockType=1`, `Note.BlockIdentifier` equals the body's `data-pid`. `BlockRange.StartToken/EndToken` are **0-based word indexes**, not character offsets; `EndToken` is exclusive (`0..13` covers the first 13 words). Languages without spaces, such as Chinese and Japanese, are segmented into words; the app uses `Intl.Segmenter` for the same word-level split. Import converts the indexes to character ranges against the current text and export converts them back.

On export, `Location.KeySymbol` must be the official key symbol: periodicals use the root `w` / `g` / `mwb`, everything else uses `uniqueEnglishSymbol` (for example `nwtsty`, `lfb`, `es25`). The app's displayed `symbol` is a localised name and must not be written into an official location.

Import also keeps the natural key of the original `Location` (`jwlLocation`, `jwlLocationType`), including media locations (`Type=2/3`) and locations whose publication is missing on this device. Export prefers this stored location and writes the note back where it came from; only when it is absent does it recompute from `bookId`/`docId`. Media, publication, independent and unmatched official notes are never dropped: they appear in Personal Study with an “Official · media / publication / independent / source not found” label and use the normal note editor, so edits are written back.

Import is additive: it inserts or updates by GUID and never deletes local notes. When a location cannot be mapped to a local publication, the note is kept as an independent note (`jwlUnmatched`). `Tag.Type=0` (favourites) and `Tag.Type=2` (playlists) are read-only.

Playlists (`PlaylistItem*`, `IndependentMedia`, `PlaylistItemLocationMap`, and so on) and favourites are not imported as app entries. Neither a normal export nor the notes-only wipe modifies or deletes those tables or their media; they stay exactly as supplied in the base.

### Export semantics

- A complete official backup must be supplied as the base; the app never invents a `userData.db` and never rebuilds DDL.
- It overlays only this app's notes, tags, highlights (optionally bookmarks and study answers): locations are matched by their natural key or inserted, marks are reused by `UserMarkGuid`, and tags by name with `Tag.Type=1`.
- A normal export deletes no official row. Only the explicit **Keep only the notes from this export** option clears notes/highlights/bookmarks/study answers, after a second confirmation.
- Export rewrites `userDataBackup.hash`, `lastModifiedDate` and `schemaVersion`. With no app data, every official table stays byte-identical apart from the `LastModified` timestamp.

## 8. User notes

- Without the app lock, backup JSON is **not encrypted**; it contains book titles, notes, possibly import reports and (v2) the original PUB packages. With the lock on, full and notes backups are encrypted `.olvault` files.
- v2 backups restore into 2.0 and later; 1.0.0 can only restore v1 backups and ignores `__source`.
- Large exports show progress; above 150 MB a confirmation is required. Backups with original packages approach twice the library size.
- Base64 makes the file roughly one third larger than the stored data.
- Always export before upgrading or switching Sitecase projects, and keep the old project until verification succeeds.
