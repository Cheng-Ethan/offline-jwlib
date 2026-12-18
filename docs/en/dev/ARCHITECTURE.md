# Architecture

[简体中文](../../dev/ARCHITECTURE.md) · [Usage](../user/USAGE.md)

## 1. Architecture in one sentence

> At build time, all JS modules are concatenated into **one shared-scope IIFE** and inlined into a single HTML. At runtime the browser performs the whole chain JWPUB → ZIP → SQLite → decryption → DOM → IndexedDB, and all data stays on the device.

```text
src/index.template.html
  ├── src/styles.css
  ├── src/categories.json  → window.__CATEGORY_CONFIG__
  ├── src/vendor/{jszip,pako,sql-wasm}.js
  └── src/modules/00..07  ──concat──▶ one <script> IIFE
                                      │
                                      ▼
                      offline_library.html (single-file artifact)
                                      │
         JWPUB import → ZIP → SQLite → decrypt → sanitise → IndexedDB → reader/notes/backup
```

## 2. Module responsibilities

| File | Responsibility |
|---|---|
| `00-core-db.js` | Global state, version constants, modal/scroll-lock basics |
| `00-highlights.js` | Highlight palette, colour normalisation and tag/highlight accessors |
| `00-books.js` | Book metadata, split document/asset storage and persistence |
| `00-book-load.js` | Load a publication, Bible index, aux data and single documents |
| `00-book-cleanup.js` | Metadata patch, orphan cleanup, deletion and old-generation purge |
| `00-migrations.js` | Lazy v2→v3 migration, stable IDs and canonical note anchors |
| `00-pinyin.js` | Pinyin display capability detection and DOM rewriting |
| `00-db.js` | IndexedDB open/reconnect, transactions, user-data access and book-ID normalisation |
| `00-ui.js` | Focus handling, viewport fitting, confirm/choice dialogs and reading scroll restore |
| `00-i18n-data.js` | Interface language names, translation tables and SVG icon paths (data only) |
| `00-i18n.js` | Language state, `t()`/label localisation, language filter and language-pack registration |
| `00-crypto.js` | Pure crypto layer: base64, XOR, AES-CBC, SHA-256, zlib inflate, `decryptContent*` |
| `00-html.js` | HTML sanitising (`cleanHtml`), asset lookup and CSS URL rewriting, `safeText`, byte/ID helpers |
| `00-vault.js` | App lock: PBKDF2, DEK wrapping/unwrapping, user-record sealing, one-time plaintext migration, plaintext audit |
| `00-bible.js` | Per-chapter Bible cache: chapter assets, 8-chapter memory cache, split/repair migration |
| `00-bible-cache.js` | On-demand chapter HTML cache, cache-version cleanup and per-book cleanup on re-import |
| `00-bible-source.js` | Read Bible chapter/range HTML directly from the stored original package |
| `00-source-store.js` | Original JWPUB storage: open the source database, save/count/delete packages and source flags |
| `00-source-read.js` | On-demand source reads: documents, extracts, dated text, commentary and assets, with chapter/asset caches |
| `00-source-strip.js` | `strip*` cleanup: remove parsed bodies and assets once the original package is the source of truth |
| `00-diagnostics.js` | Event log, timings, long-task observer, import memory sampling and `buildDiagnostics()` |
| `00-memory.js` | Adaptive memory budget: derives working memory, lane count, decode worker count, stream caches and document batch size from heap headroom, `deviceMemory` and core count; exposes trim and checkpoint hooks |
| `00-decode.js` | Body decode worker pool: AES decrypt, zlib/raw inflate and UTF-8 decode run in parallel background threads, sized from memory and remaining queue items |
| `00-daily.js` | Daily-text date keys, labels and series detection |
| `01-importer-archive.js` | JWPUB size limits, ZIP magic checks, damaged-ZIP repair, streaming ZIP member reads and archive identity |
| `01-sqlite-stream.js` | Page-by-page reads for large SQLite databases: Blob/IndexedDB chunks, record decoding and a small SQL subset, so the whole DB never enters memory |
| `01-importer-security.js` | JWPUB/SQLite parsing, document decoding and import tolerance; large databases use the streaming reader |
| `02-publication-catalog.js` | Category rules, paths, custom categories and category management |
| `02-book-actions.js` | Library cards, covers and per-book action/export/share menus |
| `02-navigation.js` | Section switching, return positions, UI/content language menus, Bible book/chapter helpers |
| `02-settings.js` | Reading & storage settings, card-based diagnostics panel, Escape handling for settings dialogs |
| `02-home.js` | Home, media library, Bible home, book/chapter lists and section rendering |
| `02-meetings.js` | Meeting workbook weeks and Watchtower study articles |
| `02-study-notes.js` | Personal study: note list, tags and reading history |
| `02-study-editor.js` | Note editor: dock, snapshot/undo, draft persistence and open/close |
| `02-study.js` | Personal study: playlists and the study pane |
| `02-shell.js` | Small shell bindings shared by reader and personal study |
| `02-help-menu.js` | Help, the top-right More menu, publication delete and reading history |
| `03-reader-core.js` | Opening publications, reading positions and back stack, language switching, section view restore |
| `03-reader-view.js` | Per-section view restore and per-document asset URL mapping |
| `03-reader-link-panel.js` | Link popover/side panel: open, close, title, position and snapshots |
| `03-reader-panels.js` | Footnote/concordance markers, footnote bodies and reader heading |
| `03-publication-layout.js` | Publication `du-*` layout classes and scoped `<style>` |
| `03-image-viewer.js` | Full-screen image viewer (zoom/pan/rotate) |
| `03-reader-doc.js` | `showDoc()` article rendering, Bible chapter reading and `jwpub://b/` link parsing |
| `03-reader-annotations.js` | Highlight and note rendering/application, cross-language notes, gutter markers |
| `03-reader-search.js` | Reader search UI: recent queries, scope/filters, open/close and result list |
| `03-reader-search-index.js` | Search index: publication records, library/Bible search and chapter verse index |
| `03-reader-toolbar.js` | Selection toolbar, context action bars and highlight outline |
| `03-reader-annotation-editor.js` | Note editor: open/close, save/delete, dirty checks, notes panel and answer fields |
| `03-reader-link-target.js` | Resolve a link to a document, extract or Bible chapter |
| `03-reader-link-route.js` | Open resolved links in the reader or a popover |
| `03-reader-links.js` | Reader/popover link click event wiring |
| `03-reader-previews.js` | Link previews: local Bible ranges, publication extracts and language hint |
| `03-reader-selection.js` | Tap-to-verse/paragraph hit testing, region geometry and small action bars |
| `03-reader-references.js` | Block info, Bible reference lists and verse/paragraph actions |
| `03-reader-dig.js` | Index extract lookup and the verse/paragraph dig panel |
| `04-bible-toc.js` | Bible table of contents: book/chapter numbers, names and TOC rendering |
| `04-import-dialog.js` | Import dialog: file staging, overwrite selection, import progress and button |
| `04-import-queue.js` | Background indexing queue: package/parse pipeline, memory-adaptive 1–2 lanes, small-first ordering, resume and re-index |
| `04-reader-up.js` | Reader up stack: section snapshots, TOC levels and exit-to-section |
| `04-navigation-history.js` | Sidebar, page turning/swipe, font size, bookmarks and the reader tools menu |
| `06-theme.js` | Automatic day/night theme, time-zone coordinates, sunrise/sunset approximation, Appearance settings group, automatic text/background contrast correction |
| `07-jwlibrary-text.js` | Text/date/locale and Location-key helpers for official backups, plus size/colour constants |
| `07-jwlibrary-zip.js` | ZIP central-directory copying, CRC table, member reads and a streaming ZIP writer; official `.jwlibrary` members are read and copied through Blob slices |
| `07-jwlibrary-sqlite.js` | Small sql.js helpers: open a database, run statements and write Locations |
| `07-jwlibrary-mapping.js` | Map app books/notes to official Location/Note/UserMark rows |
| `07-jwlibrary-import.js` | Read an official backup and import notes, tags and highlights |
| `07-jwlibrary-export.js` | Overlay export onto an official base and write `userData.db` back |
| `07-jwlibrary.js` | Official import/export flows, file pickers and dialogs |
| `05-backup-io.js` | Streaming JSON/Base64 writers, packed-value codec and restore ID remapping |
| `05-backup-package.js` | v3 streamed package: per-entry gzip, chunked AES-GCM and an encrypted index |
| `05-backup.js` | Personal data and hybrid library backups (original packages first) |
| `05-restore.js` | v3 restore/merge, legacy backup reading and per-book restore checkpoints |
| `05-backup-ui.js` | Unified backup/restore panel, content selection and background task entry |
| `05-jobs.js` | Background backup/restore task status, home progress and interruption notice |
| `05-export.js` | Export panels and original JWPUB downloads; legacy sources reuse the inner ZIP instead of rebuilding it |
| `05-about.js` | Download helper, update notes and the About dialog |
| `05-lock-ui.js` | App-lock screens: keypad, unlock, plaintext audit, enable/change password |
| `05-backup-startup.js` | Startup, page-hide locking and the final boot (must run last) |

These files are **not ES modules**. They are concatenated into one `<script>` and share top-level variables and functions (global state at the start of `00-core-db.js`; startup IIFE at the end of `05-backup-startup.js`). The order comes from `project.json` → `modules.order` and must not be changed casually. `05-backup-startup.js` closes the outer IIFE, so its `order` is the last one, after `06-theme.js` and `07-jwlibrary.js`; the filename prefix is only a label and does not decide execution order. The `00-*`, `01-*`, `02-*`, `03-*`, `04-*`, `05-*` and `07-*` splits only move adjacent code or same-purpose functions into separate files, preserving the old order or keeping calls safe (`00-*` runs core → highlights → books → book load → book cleanup → migrations → pinyin → database → UI → language data → language logic → crypto → sanitising → lock → Bible → Bible source → source store → source read → strip → diagnostics → daily; `01-*` runs archive → parse; `02-*` runs categories → book actions → navigation → settings → home → meetings → study notes → study editor → study → shell → help menu; `03-*` runs core → view restore → link panel → panels → layout → image → document → highlights → search → search index → toolbar → annotation editor → link target → link route → link wiring → previews → selection → references → dig; `04-*` runs Bible TOC → import dialog → reader up → navigation; `05-*` runs backup IO → stream target → package → backup → restore → backup panel → export → About → lock UI → startup; `07-*` runs text helpers → ZIP → SQLite → mapping → import → export → flow); runtime behaviour is unchanged.

Split conventions:

- New files contain function declarations only; shared state stays in `00-core-db.js` so there is never a second `currentBook`, `idb`, `vaultKey` or cache instance.
- Pure modules (`00-crypto.js`, `00-html.js`) must not touch the DOM or IndexedDB.
- Modules that need storage go through `tx`/`reqP` and never open their own database.
- After adding a module, update `project.json` → `modules.order` and run `node build.mjs`, `npm test`, plus manual checks for scripture links, import and app lock.

### Caches

| Cache | Content | Policy |
|---|---|---|
| `bookMeta.bibleIndex` | Book names and chapter numbers | Always resident, tens of KB; generated once from old aux data and saved |
| `sourceDocCache` (`ContentCache`) | Decoded chapter/article HTML | 2Q: first read goes to probation, second to protected; byte-budgeted, 32MB on phones / 64MB on desktop |
| `bookLoadCache` | Whole publications (including a Bible's aux index) | Byte-budgeted; under source-first a large non-Bible book keeps only its metadata shell and reads one body at a time; a stripped Bible aux is read once |
| `sourceDbCache` | Original SQLite | At most one; the old package is closed before a new one opens |
| `bibleChapterMemCache` / `bibleTextCache` | Decrypted chapter HTML and single verses | Up to 8 chapters/items each; the same chapter or verse is not decrypted twice; cleared on lock or reload |

The body cache holds decoded HTML only, never writes to IndexedDB, and is cleared on lock or page close. Diagnostics exposes hits, misses, evictions and bytes under `cache`.

## 3. Startup

At the end of `05-backup-startup.js`:

```text
applyI18n()
  → openDB()
  → ensureMigrated()
  → ensureCategoryIds()
  → renderBooks()
```

Failure shows "local storage unavailable". DB name/version come from `project.json`: `OfflineJwLibrary` v5.

## 4. Data layer

### 4.1 Stores

`openDB()` creates 12 object stores:

| Store | Purpose |
|---|---|
| `books` | Lightweight book index |
| `bookMeta` | Book metadata including generation |
| `bookDocs` | Document bodies |
| `bookAssets` | Images/fonts/assets |
| `bookAux` | Auxiliary data and import reports |
| `notes` | Notes |
| `bookmarks` | Bookmarks |
| `history` | Reading history |
| `system` | Migration flags, canonical anchor cache |
| `categories` | Categories |
| `tags` | Tags |
| `highlights` | Highlights |

> Optional original packages live in a separate `OfflineJwLibrarySources` database (`sources` store). The main library stays at v5, so older HTML builds can still open it.

### 4.1b Experimental original-package read path

When `sourceReadEnabled()` is on, `showDoc()` calls `sourceDocHtml()`: it opens the original JWPUB from `OfflineJwLibrarySources`, extracts the inner ZIP and SQLite, queries the current document by `DocumentId`, and decrypts it. Bible chapters use `sourceBibleChapterHtml()` against `BibleChapter` / `BibleVerse`. On failure both fall back to parsed data in `bookDocs` / `bibleData`. `sourceDbCache` / `sourceDocCache` are LRU caches; `closeSourceDbs()` releases them on `pagehide`.

When `sourceFirstEnabled()` is on, a successful import with a saved original package calls `stripBookDocHtml()`, `stripBookAuxHtml()`, `stripBibleContent()` and `stripAssets()`: ordinary body HTML, extract/commentary/daily-text HTML, Bible `verseRows/chapterRows` ciphertext plus key/iv, and `bookAssets` image/font records are cleared while TOC, indexes and structure remain. `showDoc()`, `ensureDocHtml()`, `loadAssetsForHtml()` (via `sourceAssetBlob()`), search, meetings, link previews, note popovers, daily text and Bible chapter/range text all read from the original package on demand. Existing books are unchanged; the diagnostics action **Clean existing books from original packages** runs the same cleanup for books that already have a package.

When the background queue organises a large book whose source is kept, `parseJwpub` receives `discardBodies` and `skipAssets`: decrypted bodies are dropped immediately, images and fonts are not read at all, and the streaming reader skips allocating BLOB columns in `Document`, Bible, extract and commentary tables; reading still fetches bodies and images from the package on demand. A 200–300 MB book therefore never holds all text and all images at once while parsing. Plaintext packages over 32 MB are stored as 8 MB chunks in `sources.jwpubChunks`; locked packages go through `encryptedSourceReader()`, which decrypts slices on demand, so import and backup never rebuild one whole-package Blob first.


### 4.1c App lock and encryption layer

The optional app lock derives a KEK from the password with PBKDF2-SHA256 (310k iterations) and uses AES-GCM to wrap a random DEK; the recovery code derives a separate KEK that wraps the same DEK. Lock metadata is stored both in `localStorage` and in the `system` `lockMeta` record, so either copy can restore the lock screen at startup. Enabling the lock writes the lock metadata first, then `finishVaultEncryption()` seals packages and user-data records and only then strips parsed bodies of books whose package can be encrypted. Encryption is idempotent; `system.vaultMigrationFlag` marks completion, so an interrupted run resumes automatically on the next unlock without rollback. Books without an original package, with a legacy package, or with a missing package stay plaintext and readable; `auditPlaintextBooks()` feeds the home warning badge and the settings list, and a re-import encrypts the package and removes the book from the list. Afterwards `saveBookSource()`/`getBookSource()` and `saveOne()`/`getOne()`/`getAllUser()` encrypt/decrypt automatically. Backups are whole-file `.olvault` envelopes; restore unwraps the DEK from the header `lock`. The original JWPUB bytes are never modified and are decrypted back unchanged for export.

Additional scope:

- `USER_ENC_FIELDS` also covers `bookMeta.originalFilename`/`manifestName`/`sourceName`, and the `sources` record `name` is sealed separately with the `source:<id>` AAD. `allBooks()`/`getBookMeta()`/`saveBookMeta()` go through `openUserRecord()`/`sealUserRecord()`; do not read or write those stores directly.
- Libraries that were already locked run `sealLockedNames()` once after unlock (marked by `system.lockedNamesSealedV1`) to seal leftover plaintext names; a failure skips the marker and retries on the next start.
- While the lock is on, `sourceFirstEnabled()` and `keepSourceEnabled()` are always true and `setSourceFirst()`/`setKeepSource()` force `'1'`, so new imports cannot write parsed bodies back as plaintext; the two settings buttons explain this and do nothing.
- Recent search terms (`offlineLibraryRecentSearches`) live in memory only once the lock exists; startup, locking and enabling the lock all remove the key, and it is never written again.
- `lockNow()` zeroes the in-memory DEK buffer and calls `clearRecentReaderSearches()`.
- While the app lock is on, index publications can only use **Full import** (keep the original package); the lean mode is rejected because it does not meet the lock's encryption requirement.
- `importBusy` prevents a background lock from interrupting an import; if the lock timeout really elapsed, the screen locks after the import finishes.
- `stripAssets()` skips `extract/` packs and `stripBookDocHtml()` skips cipher documents, so a full index import keeps the verse index, cipher documents and excerpt packs intact and the gem lookup still works.
- Gem reference titles are shown without ruby pinyin. If a target book is source-first (only the sealed original package), the gem popover shows the packaged excerpt instead of opening the target book's source database from a popover.
- Known gaps: titles, table of contents, reading positions and annotation timestamps remain plaintext; the AES-GCM AAD binds only the store (user data) or record ID (sources), so ciphertexts inside one store are theoretically swappable — an integrity, not confidentiality, issue. Index cipher documents and `extract/` packs also use the publication key rather than the app lock DEK; the app lock encrypts the original JWPUB.

### 4.1d Index publications (Research Guide)

Publications with `PublicationType = Index` use the lean path:

- `bookDocs` stores only `Document.Content` ciphertext (about 5.6MB); `ensureDocHtml()` / `showDoc()` decrypt with `contentKey` on demand;
- `bookAux.verseIndex` maps `book:chapter:verse` to `[DocumentId, startParagraph, nextVerseParagraph]` (about 0.4MB), built from the `jwpub://b/...` links in `VerseCommentary.Label`;
- `bookAux.extractIndex` maps `Extract.Link` to `[pack, offset, length]`; extract ciphertext is packed into 4MB `extract/NNNN` assets and only one excerpt is decrypted when a reference is opened;
- large tables such as `VerseCommentary.Content`, `DocumentExtract`, `Hyperlink` and `BibleCitation` are not imported;
- the book is marked `derived` and cannot be exported as a JWPUB; the Share menu offers **Add original package…**, which stores the official file and re-enables export without rebuilding the database;
- backups exclude `extract/` packs by default; re-import restores the excerpt bodies.


### 4.2 Metadata + split stores + generations

- `buildBookMeta()` builds light metadata;
- `persistBook()` splits documents, assets and auxiliary data into separate stores;
- `loadBook()` reassembles a book by `gen`;
- after a successful re-import, `purgeOldGenerations()` deletes the old `gen` data.

This preserves the previous version on failure while preventing unbounded asset accumulation.

### 4.3 Stable IDs

Legacy IDs looked like `lang_symbol_year[_issue]`, so notes drifted when a publication got a new year. `legacyIdFor()` / `keySymbolFor()` / `idFor()` now create stable IDs. Restoring old backups uses `buildRestoreIdMap()` and `remapUserDataIds()` to remap notes, highlights, bookmarks and history.

`ensureCanonicalAnchors()` provides cross-language highlight anchors; the cache is invalidated and rebuilt after restore.

## 5. Import pipeline

1. `fileToBytes()` reads bytes; `zipHasEocd()` / `zipHasLocalHeader()` validate; `rebuildZipFromLocalHeaders()` repairs ZIPs missing a central directory.
2. JSZip opens the archive, reads `manifest.json` and any inner `contents` ZIP.
3. sql-wasm reads SQLite and parses `Document`, `BibleVerse`, `Hyperlink`, `Extract`, `Commentary`, `DatedText`, etc.
4. `keyIv()` derives key/iv from `lang_symbol_year[issue]`; `decryptContentAny()` tries `aes+zlib`, `aes+raw`, `plain+zlib`, `plain+raw`, `plain-text`.
5. TOC, `bibleStructure`, dated-text documents and assets are generated.
6. `persistBook()` writes IndexedDB and produces an import report.

Limits at the top of `01-importer-security.js`: 380 MB per file, 8000 internal files, 48 MB per document, failure ratio 0.6. Database entries above 48 MB use the page-by-page reader in `01-sqlite-stream.js`; the decompressed DB limit is 512 MB, and the reader checks available quota before writing temporary chunks.

### 5.1 Large-file memory boundaries

- JWPUB outer/inner ZIP: only the central directory and the requested member are read; STORED `contents` is addressed by offset without copying the whole package.
- Large databases: read page by page. The decompressed DB stays as chunked Blobs when it fits the adaptive budget; otherwise it is written to temporary IndexedDB chunks. Cache sizes come from `00-memory.js` (roughly 1–4 MB of pages and 1–3×8 MB of chunks per lane) instead of a fixed 512 pages / 4 chunks, and a page under memory pressure keeps only one chunk. All caches are cleared on success or failure, and the queue can trim every open stream cache at a checkpoint. The source-reading cache keeps recently opened databases up to a 256 MB total, so two ~100 MB books can be switched without decompressing again.
- A Bible imported with its original package kept stores only the book/chapter index and each chapter's `chapterId`; chapter bodies are read from the package on demand and cached per chapter on first open (encrypted while the app lock is on). Startup/unlock only warms the most recently used source database; chapters are cached on demand and the previous/next chapters are prefetched. Full pre-caching is manual from Diagnostics. Only lean/no-source Bibles get split chapter caches. Lookups use `chapterId` (`BibleChapterId`, the rowid) to seek directly in the source SQLite B-tree, and verse ranges seek to the first `BibleVerseId`, so only that chapter/range is decrypted instead of scanning the whole table. Decrypted text is cached per chapter; the whole Bible is never held as one JS text array. The database chunk cache is capped at 4×8 MB.
- A standard PUB import writes only a placeholder record in the foreground and hands the file handle to the queue. The queue writes the original package to the device (chunk-encrypted under app lock; plaintext above 32 MB in 8 MB chunks) and starts parsing that book as soon as its package is on disk, while the remaining packages keep saving. The book appears first and is openable only after the `indexing` flag is cleared. Concurrency comes from `00-memory.js`: a low-memory device runs one parse lane, a roomy one may run two, and a large book or Bible always occupies one. Every few documents or assets the parser checks memory and yields at a safe point. The queue supports per-book and cancel-all actions; `importCancelRequested` is checked during source saving, parsing and storage writes. Cancelling removes the placeholder and restores the previous book record when overwriting. The picked file handle is released once its package is saved, and parsing reads the stored package, so a failed parse can be retried from the library menu with **Re-index** without picking the file again. After each book the queue closes only that book's source database (`closeBookSourceDb()`), keeping a Bible the user is reading warm; orphan cleanup closes source caches only when it actually removed records, so a later scripture link does not re-inflate the whole Bible.
- A non-index publication with its original package kept and a source file over 50 MB uses `sourceBacked`: only book/TOC/document metadata is written; bodies, extracts, images and fonts are read from the package on demand, so no second media copy is stored. A publication that kept its original package reads article images and fonts directly from the package's inner ZIP by the `jwpub-media://` file name and no longer stores a second `bookAssets` copy; only publications without a package use the images stored in `bookAssets` at import time.
- Save documents, images and Bible chapters in batches, yielding between batches; this avoids one huge readwrite transaction freezing the interface.
- Parsed-book backups: split into book, document blocks, image/extract packs and an aux entry; restore writes them one at a time instead of `JSON.parse`-ing the whole book.
- Legacy JWPUB sharing: reuse the inner ZIP and write the outer ZIP as a stream; CRC is computed per chunk.
- Official `.jwlibrary`: read and copy Blob members; only `userData.db` still enters sql.js as a whole database (260 MB cap).
- Compatibility paths that remain: old `parsed` whole-book backups and old `jwpubEnc` whole-package encrypted sources; they are only used when reading old data and use more memory than the new formats.

### 5.2 Adaptive memory budget

`00-memory.js` is the single budget source for background jobs; it samples on every call instead of caching:

```
reserve  = clamp(heap limit × 15%, 64 MB, 128 MB)
headroom = max(0, heap limit − used − reserve)
working  = clamp(headroom × 0.5, 48 MB, 512 MB)
```

The tier comes from `navigator.deviceMemory` and `hardwareConcurrency` (Chrome caps `deviceMemory` at 8):

| Tier | Condition | Parse lanes | Decode workers | Total stream cache | DB streaming threshold | Document batch |
|---|---|---|---|---|---|---|
| constrained | ≤2 GB or ≤4 cores | 1 | 1 | 8 MB | 64 MB | 2–3 MB |
| balanced | 3–4 GB | 2 | 2 (capped by cores) | 16 MB | `clamp(working×0.4, 64, 160 MB)` | 4–6 MB |
| roomy | ≥6 GB and ≥8 cores | 2 | 3 (capped by cores) | 32 MB | `min(192 MB, working×0.4)` | 8–12 MB |

- `memoryBudget()` returns `maxLanes`, `decodeWorkers`, `streamPageCacheBytes`, `streamChunkCache`, `dbStreamBytes`, `docBatchBytes` and `tight`. Without `performance.memory` (Safari/Firefox) it falls back to tier defaults, which are still bounded.
- Above 0.78 pressure (`used/limit`) no new lane starts and caches are halved; above 0.88 only one chunk is kept and `memoryCheckpoint()` yields once. Checkpoints run every 16 documents/assets, never in the middle of one item.
- Streaming readers register `trimCaches` through `memoryRegisterTrimmer()`; the queue calls `memoryTrimAll()` when memory is tight or a lane finishes, and closes unregister.
- Restore uses the same `dbStreamBytes` to decide whether a package stays in memory or streams into a temporary device file.

### 5.3 Body decode workers

`00-decode.js` moves AES-CBC decrypt, zlib/raw inflate and UTF-8 decode of document bodies into a Worker pool; SQLite page reads and IndexedDB writes stay on the main thread. One large book can therefore use several cores instead of a single serial decode chain.

- The pool size starts at `memoryBudget().decodeWorkers` and the queue bounds it by the remaining items: `min(budget, max(2, queue length))`. It drops to one under memory pressure, shuts down when the queue is empty, and mutates after 15 seconds idle.
- The document loop keeps 2–4 decodes in flight and collects results in order. Cancelling does not wait for in-flight jobs; their rejections are silenced.
- Workers receive only a `Blob`, the key and the IV, and return the HTML string plus the decode mode. A failed or crashed worker falls back to the main-thread `decryptContentAny()` with the same behaviour as before.
- Without `Worker`, `DecompressionStream` or `crypto.subtle` the main-thread path is used, so compatibility does not regress. Diagnostics show the current worker count, decoded documents and fallback count.

## 6. Reader and security boundary

### 6.1 Reader state and interface

- The header is now back button, a two-line title (publication + current chapter/article) and a three-dot menu; TOC, search, paging, bookmark, notes, language version, pronunciation and font size live in that menu, and the old bottom action bar is gone.
- Child flows remember the menu level that opened them: `menuReturnState` and `reopenMenuAfterDialog()` restore that level after a confirmation, cancelled file picker, result notice, import dialog, export panel or official-notes panel closes. `showSystemMenu()` / `openExportMenu()` clear the old menu first, so levels never stack. Settings, diagnostics, about, help and backup/restore share this mechanism.
- `sectionViews` and `sectionPageHistory` are stored in the `readerPanelCache` record of the IndexedDB `system` store, isolated per tab. Startup calls `loadReaderCache()` before rendering and resumes the last tab and paragraph.
- A link popover title is clickable and calls `openPublicationDocument()` to open the target paragraph; `openDocInBook()` pushes the current article into the current tab's back history.
- Offline warnings inside a popover use `#modal`, layered above the link popover; dismissing a warning does not trigger the popover's outside-click close.
- Gutter pencil markers and the active verse/paragraph block highlight are CSS-only. `verseElementsForContext()` groups the several `.v` lines that may make up one verse, so tapping any line highlights, copies and reads the whole verse. When a selection crosses blocks, `highlightTextRunsForRange()` wraps every text node actually covered by the selection, and `highlightSegmentsFromRuns()` stores one offset range per block in the highlight's `segments` field; `applyHighlightsForDoc()` restores each one. While a range is being dragged, `syncSelectionTint()` writes the default highlight colour explicitly into the injected `#hlSelectionStyle` rule (using `background-color`, because WebKit ignores the `background` shorthand and may not resolve `var()` in `::selection`), so `::selection` shows the colour that will be used before release; `createHighlightFromRange()` wraps the selection in `.hl` and clears the native selection immediately, then saves asynchronously and rolls those wraps back if saving fails, avoiding a flash back to the system selection colour. With pinyin off, `html:not(.pinyin-on) ruby` uses `display:contents` (with `rb`/`rtc` inline) so WebKit does not create an atomic ruby layout box at all and selection boundaries can stop between characters, words and punctuation; the ruby layout is restored only when pinyin is on. When a selection overlaps existing highlights, `highlightTextRunsForRange()` skips the already-coloured text nodes and `highlightSegmentsFromRuns()` keeps the uncoloured islands separated by those nodes as distinct offset segments, so only the new text is painted and the selection is never rejected. `showHighlightOutline()` merges the active highlight into one absolutely positioned rounded box per visual line. Highlight colours are defined once in `HL_PALETTE` / `HL_COLORS` (`00-core-db.js`), and the last colour picked is stored in `localStorage` under `offlineLibraryHighlightColor`. Before a default exists, selecting text shows the collapsed colour icon so a colour can be chosen; afterwards `scheduleHighlightToolbar()` creates the highlight with the default colour as soon as the selection settles, with no selection bar. To recolour, tap an existing highlight; the colour icon expands with that highlight's colour marked. `JWL_COLOR_TO_INDEX` / `JWL_INDEX_TO_COLOR` convert to and from the official colour indexes 1–6, and the previous palette values keep their mappings and are shown in the new shades.
- Reader search scope is controlled by `readerSearchScope`: `publication` / `selected` / `all`. In the Media Library, category, language and favourites are separate search filters (`readerSearchFilterCategory` / `readerSearchFilterLang` / `readerSearchFilterFavorite`) applied and sorted by `searchScopeMetas()`. `renderReaderSearchHits()` groups by `groupKey`, shows five hits per group and collapses the rest; with no keyword, `renderReaderSearchFilteredBooks()` lists the filtered publications directly. Selected publication IDs live in `localStorage` under `offlineLibrarySearchSelectedBooks`. Pinyin ruby in Chinese publications inserts zero-width spaces (U+200B) between word groups; both the search index and the query pass through `normalizeText()`, which removes zero-width characters before collapsing whitespace so a phrase is not split into spaced pieces. Result snippets are built by `appendReaderSearchHighlight()` as `mark.reader-search-mark`; after a result is opened, `revealReaderSearchTargets()` adds `search-reveal-active` (the same blue style as tapping a paragraph or verse) to the matching block or verse and scrolls it into view; once scrolling settles it calls `showBlockActions()` / `showVerseActions()` so the same action menu opens. `showDoc()`, another target and a tap in the article clear it.
- Publication layout: official JWPUBs carry class names but no stylesheet. `applyPublicationDesignClasses()` generates one spacing/font/colour/border/width/float rule per `du-*` class actually used and caches it for the session, while `src/styles.css` supplies boxes, the end-of-article review box, study questions, indents, songs, footnote groups and collapsible entries. Answer fields share one full-width, one-line-high box and `setupAnswerFields()` grows them to fit the text; `sortBibleRefItems()` and `xrefNumberHtml()` order and number the references in the verse-information panel. A publication's own `<style>` is passed through `applyPublicationStyles()` and wrapped in `@scope`, so it reaches only its own article/panel; older engines without `@scope` drop that custom CSS instead of letting it restyle the whole app.

`cleanHtml()` (`00-html.js`) sanitises article HTML before insertion:

- removes `script`, `iframe`, `object`, `embed`, `base`, `meta[http-equiv]`, remote `<link>` and remote images;
- replaces `video` / `audio` with an offline notice;
- strips `on*` attributes, `srcdoc` and `javascript:` URLs;
- rewrites inline CSS `url()`, turning remote addresses into `none`;
- converts `jwpub://...` to `data.jwlink` and external links to `data.externalLink`;
- removes `src` / `href` from unmapped resources.

`cleanHtml()` is currently a **blacklist** and the codebase uses `innerHTML` widely. Known priority issues: `titleRich` / `subtitleRich` inserted directly in `03-reader-doc.js`, and highlight colours inserted into a `style` attribute. See [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md), P0.

## 7. Diagnostics API

`window.__offlineLibrary` exposes:

| Member | Purpose |
|---|---|
| `version` | App version |
| `cryptoMode` | `webcrypto` or `js-fallback` |
| `diagnostics()` | Version, storage usage, book summaries, import reports, recent events |
| `cleanOldGenerations()` | Clean old generations |
| `pinyinDebug()` | Pronunciation debug info |
| `registerLanguagePack()` | Register a language pack |
| `setUiLanguage()` | Switch UI language |
| `events()` | Recent diagnostic events |

This is a diagnostics interface, **not a plugin API** — no permissions, subscriptions or sandbox. See [PLUGINS.md](PLUGINS.md).

## 8. Explicit non-goals

- No server, account or sync;
- No Service Worker / PWA cache;
- No business `fetch` / XHR / WebSocket;
- No runtime plugin loading;
- Audio/video are not stored — an offline notice is shown;
- JWPUB origin/signature is not verified; key derivation is for format compatibility, not confidentiality.
