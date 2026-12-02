# Development plan

[简体中文](../../dev/DEVELOPMENT_PLAN.md) · [Architecture](ARCHITECTURE.md) · [Testing](TESTING.md) · [official backup compatibility research](../../../reference_cases/RESEARCH_NOTES.md)

> Current baseline: **3.0.0**. Only two milestones are planned next:
>
> - **Milestone A**: personal notes import/export with official backup compatibility (target `3.0.0`)
> - **Milestone B**: audio and video import (target `4.0.0`)
>
> Everything else waits for the sub-releases after these two milestones. These numbers are a product decision: `3.0.0` is the notes-compatibility milestone and `4.0.0` the media milestone. They mark product milestones, not breaking changes; old data and backups must still work.

---

## 0. Baseline

- 3.0.0 already provides: JWPUB import, five sections, reader, annotations, backup/restore, app lock, settings/help dialogs, official note exchange and the automatic day/night theme. Device acceptance of a restored official backup is still the release gate.
- Data layer: IndexedDB `OfflineJwLibrary` v5; backup format `offline-library-library-v2`; notes backup `offline-library-notes-v1`.
- Build: single-file `offline_library.html` + `dist/`, produced by `npm run build`, checked by `npm test`.
- Prior research: database structure, merge strategies and backup reconstruction in the three reference projects are documented in [official backup compatibility research](../../../reference_cases/RESEARCH_NOTES.md).

**Standing constraints**

- Offline, single-file, no server, no telemetry; no external scripts or business network requests.
- Do not break existing backup formats; when a format must change, follow the version rules and keep importing the old one.
- No `getAll()` on large stores (`sources`, `bookDocs`, `bookAssets`, `bookAux`, `bookMeta`); use `getAllKeys()` + single `get()` or cursors.
- Every user-visible change updates the Chinese and English user docs, the developer docs and `CHANGELOG.md`.
- Never commit real JWPUB files, personal backups, tokens or keys.

---

## 1. Release rhythm

| Version | Content | Exit condition |
|---|---|---|
| `3.0.0` | Milestone A: official notes import, merge, official-format export | Single-base import/export passes an on-device restore |
| `3.0.x` | A fixes and small improvements; multi-base merge if it does not land in 3.0.0 | No new data format |
| `4.0.0` | Milestone B: audio/video import, playback, management | On-device import → play → reopen → backup/restore loop passes |
| `4.0.x` | B fixes and small improvements | Same |
| `4.1+` | Regular work after the two milestones | Minor only for new capabilities, otherwise patch |

**Bump once per milestone.** Fixes accumulated during the work stay in the working tree or in patch commits until release. Pure fixes do not bump; docs/build-only changes do not bump either.

Every milestone follows the same path:

```
design → read-only probe/prototype → implementation → automated tests → device test → docs → release
```

Do not start B's storage migration until A's export has passed an on-device restore; two unstable data layers must not move at once.

---

## 2. Milestone A: personal notes and official backup compatibility (3.0.0)

### Goals

1. Read an official `.jwlibrary` backup and merge notes, highlights, tags, bookmarks and study answers into this app.
2. Keep official data this app does not support (playlists, independent notes, media, unknown columns) **exactly as it is**.
3. Export official format as a base backup plus an overlay: no rebuilt schema, no deleted official rows, a restorable `.jwlibrary`.
4. Write our plain-text notes back to official data: anchored notes return to their original position; unanchored notes become official independent notes.

### Data scope

- **O (official scope)**: `Location`, `Note`, `UserMark`, `BlockRange`, `Tag`, `TagMap`, `InputField`, `Bookmark`, `Playlist*`, user media, manifest.
- **A (app scope)**: publications, raw JWPUB files, reading history, categories, UI/reading settings, language packs, diagnostics.
- Official-format export = projection of O; full archive = O ∪ A. Never put A into `userData.db` custom tables or a custom member of the official ZIP.

### Work items

| # | Work | Key decisions | Acceptance |
|---|---|---|---|
| A0 | Read-only probe | Read an official backup plus the current library; report hit rates for `DocumentId → document`, `data-pid → paragraph`, `verseId → verse`, `TextTag → input`. Write nothing. | Coverage report; fix mappings before A1 if below threshold |
| A1 | Official backup reader | Extract only `manifest.json` + `userData.db`; support schema 14/15/16; detect an empty WAL-only library; ZIP member/size/path allowlist | Invalid archives, zip bombs, path traversal and empty libraries fail with clear messages |
| A2 | Field mapping | `KeySymbol=official key symbol` (periodicals `w`/`g`/`mwb`, otherwise `uniqueEnglishSymbol`), `IssueTagNumber=book.issue`, `MepsLanguage=book.lang`, `DocumentId=doc.mepsId`; `BlockType=1/2`, `BlockIdentifier`; `StartToken/EndToken` are word indices; `ColorIndex` 1..6 | Mapping table in developer docs; unmatched items listed |
| A3 | Import and merge | Ledger in the existing `system` store (no new store, keep v5); GUID-based idempotence; three-way state for local/official/both changed | Re-import adds nothing; conflicts previewed and selectable |
| A4 | Official-format export | Base copy + overlay; resolve/create `Location` by natural key; stable GUIDs; manifest/hash/media streamed; `foreign_key_check`, `integrity_check`, GUID set checks before download | No-op round trip matches table by table; one new note round-trips |
| A5 | Multi-base and conflict UI | With several devices, structurally merge official bases first, then overlay; show both sides, keep local by default | Official notes from both devices survive; unsupported official data is not lost |
| A6 | Device test and docs | Restore on a spare device → inspect → export again → compare; update user/dev docs and English mirrors | Notes/highlights/tags/bookmarks/answers behave as expected |

### Implementation principles

- **Base first**: export always starts from the user's official backup copy; never synthesise the DDL.
- **Add/update only our rows**: never delete official rows; deletions do not propagate. Deleting requires explicit confirmation.
- **Unmapped is visible**: official rows that cannot be mapped stay in the base, are exported unchanged, and appear in the report.
- **Text compatibility**: official `Title/Content` are plain UTF-8 text and may contain newlines; never write HTML; do not let our auto-title overwrite an empty official title.
- **Fallback for weak anchors**: never invent a `Location`; write an official independent note (`BlockType=0`) so the text survives.
- **Privacy**: the base contains plaintext notes. With the app lock on it must be encrypted, or kept only in session memory and re-selected at export; it must not enter our own backups.
- **Format boundary**: the official file contains O only; unknown ZIP members or custom tables are not a compatibility contract.

### Risks

- Whether `pid` equals the official paragraph number, the tokenizer behind `StartToken/EndToken`, and the mapping from `ColorIndex` to our four colours all need calibration against real samples and a device.
- Official restore replaces data: the exported file must be a union; a single-device base cannot cover official data from other devices.
- Whether the official app validates the manifest `hash`, and whether the WAL header/journal mode must be normalised, still needs a device test.

### Not in A

- No reverse engineering of private official UI behaviour; no official-unknown tables/columns.
- No cloud sync, account or server-side merge.
- No change to the publication import pipeline.

---

## 3. Milestone B: audio and video import (4.0.0)

### Goals

Import local audio/video into the offline library and browse, play, resume, back up and clean it up; no network, no transcoding, no service beyond the browser's own media stack.

### Work items

| # | Work | Key decisions | Acceptance |
|---|---|---|---|
| B0 | Scope | Decide first: local personal media, official audio/video publications (`Location.Type=2/3`), or both; they can share the media layer but not the item model. Supported containers/codecs follow actual browser support; no transcoding; decide on subtitles, covers, chapters | Support matrix and target scope in user docs |
| B1 | Storage and migration | Two new stores, `media` (Blob) and `mediaMeta` (metadata); IndexedDB v5→v6 only adds stores; media does not go into `bookAssets` | Existing publications/notes intact after upgrade; rollback path |
| B2 | Import pipeline | Multi-select; SHA-256 dedupe; duration/dimensions/MIME; video frame or cover; progress/cancel; size and quota checks | A 100 MB video imports on a phone; duplicates do not double storage |
| B3 | Player | `<audio>`/`<video>`; position, speed, captions, fullscreen, PiP where available; object URLs released | Reopen resumes; no leaked Blobs |
| B4 | Organisation | "My media" entry; tags/favourites/search; playlists; optional publication links | Lists survive reload; sorting/filtering works |
| B5 | Backup and export | Full archive can include media with a size warning; official-format export leaves personal media alone for now | Media plays after restore; no large files inside JSON |
| B6 | Security and performance | Untrusted media is never executed; MIME sniffing; CSP `media-src blob:`; no retained ArrayBuffer; read on demand | Malicious files cannot run script; memory stable during long playback |
| B7 | Device test | iOS/Android/desktop; background playback, lock screen, rotation, low memory | Capability differences documented |

### Implementation principles

- Media lives as Blobs, never Base64; lists read metadata only, playback fetches the Blob.
- No `getAll()` on large stores: `getAllKeys()` + single `get()`, cursors or indexes.
- Check quota before import; offer "clean unused media".
- Unsupported codecs fail with a clear message, not silently.
- If the backup format gains a media section, bump minor per the rules; older versions ignore the unknown section.

### Risks

- iOS Safari limits on background playback, autoplay, fullscreen and PiP.
- Large files, IndexedDB quota, Blob lifetime and memory.
- Codec differences (especially MKV/AVI/HEVC).
- Backup size; offer "metadata only" and "with media" modes.

### Not in B

- No transcoding, trimming or re-encoding.
- No DRM, online streaming or YouTube downloading.
- No promise that every container/codec plays.

---

## 4. Sub-releases and later work

- `3.0.x`: A mapping fixes, conflict UI, performance, docs; no backup-format change.
- `4.0.x`: B codec support, player details, quota and cleanup.
- `4.1+`, after both milestones:
  - note search and bulk tidy-up;
  - Markdown / CSV / XLSX export;
  - plugin API (classifiers, themes, language packs);
  - accessibility and mobile polish.

Small work goes into the current milestone when it fits; otherwise it waits for the matching sub-release, not a new major.

---

## 5. Quality gates

Every milestone release must pass:

1. Reproducible `npm run build`; all of `npm test` green.
2. Main HTML and `dist/` hashes match; `SHA256SUMS.txt` updated.
3. Markdown links have zero failures; Chinese and English docs correspond.
4. New tests:
   - A: official backup fixtures, mapping coverage, no-op round trip, one-note round trip, conflict state machine.
   - B: media import, dedupe, quota, player state, backup/restore.
5. Security: ZIP/media as untrusted input; size limits, path checks, MIME checks, read-only SQL allowlist.
6. Performance: no new full-store reads; stream large files; cursors for long lists.
7. Docs: user docs explain usage; developer docs explain formats/APIs/limits; `CHANGELOG.md` carries upgrade notes only.

---

## 6. Open decisions

### Milestone A

1. Official base: encrypted persistence, or re-select the file at every export? (privacy vs disk use)
2. Unanchored notes: export them as official independent notes — acceptable?
3. Deletion policy: additive by default — acceptable?
4. Multi-device: must A5 land in `3.0.0`, or may `3.0.x` finish it?

### Milestone B

1. First batch of supported containers/codecs.
2. Subtitles (VTT/SRT) and covers: in or out?
3. Media playlists, or tags/favourites first?
4. Should full archives include media by default?

---

## 7. Explicit non-goals

- No server, account, cloud sync or telemetry.
- No app-specific tables/columns inside the official `userData.db`.
- No claim of "fully official-compatible" before an on-device test.
- No B storage migration before A's export is stable.
- No DRM, transcoding or online streaming.
