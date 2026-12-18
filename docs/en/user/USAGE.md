# Usage

[简体中文](../../user/USAGE.md) · [Installation](INSTALL.md)

## 1. First run

1. Open `offline_library.html`.
2. Go to **More → Import PUB** (or use the main import button).
3. Select one or more `.jwpub` / `.pub` files. Batch import is supported.
4. In the confirmation dialog you can tick files individually, use Select all, or Select all new; ticking an already imported file overwrites and re-parses it.
5. After importing, open material from the Bible / Publications / Daily Text / Meetings sections. With “full import / keep original package”, the package is saved first and the contents are indexed in a background queue; the book appears in the library immediately and becomes openable when its turn finishes. Parsing starts as soon as that book's package is saved instead of waiting for the whole batch; a low-memory device indexes one book at a time, a roomy one may index small books in parallel, and a large book or Bible always takes one slot. Organising uses several cores when the device has them, so a single large book also finishes sooner.
6. Opening a Bible chapter caches it on demand and prefetches the previous/next chapter; startup does not pre-cache the whole Bible. Upgrading to a new version automatically clears the previous version's chapter cache.

After opening the selection dialog from **More → Import PUB**, cancelling or closing it returns to the More menu instead of dismissing the menu too.

Import happens entirely locally: ZIP read (with repair for a missing central directory) → manifest → SQLite → decryption → document/asset extraction → saved on device. Large imports show "item X of N", the current publication and stage; failures, confirmations and completions play a short alert sound. A large non-index book with its original package kept reads bodies from the package on demand while images and fonts stay local; Bible chapters are also read on demand and cached in the background. A single failing document is isolated and only a high failure rate aborts the run.

## 2. The five sections

| Section | Content |
|---|---|
| Bible | JWPUB files with detected Bible data; book/chapter TOC. The current translation bar fills the available width, with the translation list on its arrow, then search and the three-dot menu |
| Publications | Keeps the category cards and browse-by-category layout; search filters by category, language and favourites; favourite, recategorise and delete |
| Daily Text | Date-based documents generated from `DatedText`; content comes from the publication |
| Meetings | Meeting workbooks, programs and convention material |
| More | Import PUB, backup & restore, help, settings & diagnostics |

The Bible home three-dot menu can re-import or share the currently selected translation and adjust text size and pinyin. Text size changes the book/chapter text immediately; pinyin applies to the article text. Switching and reordering translations is under the arrow in the translation bar and never pushes the page content down.

Reading & storage settings and system diagnostics open as dialogs; closing them returns you to the page you were on and reopens the same menu level. About shows the version and update notes, and Help is split into short sections by topic. System diagnostics uses cards for overview, storage, runtime memory, browser capabilities, import memory (page reader vs whole database, whole-DB allocation and JS heap peak), caches, publications, events and performance records.

Categories are derived from `src/categories.json` rules matching publication symbols, types and titles. Source-code fallbacks apply when no rule matches. Users can also set custom categories from a card menu.

The Media Library keeps its category cards and browse-by-category layout, so publications stay grouped instead of filling the first screen as one flat list. Language and favourites are filters inside the search window; you can browse the filtered publications without typing a keyword.

The Meetings section shows the current week using each publication's own date wording: the Watchtower Study uses the study article's date, and the Meeting Workbook uses the workbook week title. No extra “Today” marker is added.

The Daily Text reader stays minimal: no bottom action bar; paging is labelled previous/next day, and reading settings live in the three-dot header menu. To write a note, tap a paragraph or verse and use its toolbar.

## 3. Reader

- Header: back, a two-line title (publication name + current chapter/article) and a three-dot menu.
- Back: the top-left back follows the reading cache page by page. The round bottom-right button goes back one level to where you came from: a link returns to the source article or source popup, a book opened from a list returns to that list, an article opened from Contents returns to Contents, and a Bible chapter returns to that book's chapter list. Double-tap a bottom tab to return to that section's home.
- Contents: a permanent Contents button sits in the header to the left of the three-dot menu; on phones it opens the contents drawer, and on desktop it toggles the right-hand contents pane. The three-dot menu keeps search, previous/next chapter, bookmark, notes, language edition, pronunciation, font size, re-import and share.
- Immersive reading: on phones, scrolling down through the text hides the header and the bottom tab bar so the article uses the whole screen; scrolling back up restores both. Both bars float above the article, so hiding or restoring them only covers or reveals the text underneath and the current line never shifts. Returning to the top of an article also brings the header back.
- Three-dot menu: search, previous/next chapter (previous/next day for the Daily Text), bookmark, notes, language version, pronunciation and font size.
- TOC: drawer on mobile; three-pane layout at ≥1100px (nav / TOC / article). While reading a Bible chapter, the TOC first shows that book's introduction, outline and every chapter. Choose “All books” to go up to the full Bible book list; picking a book expands its chapters there instead of jumping away immediately.
- Tapping a verse or paragraph gives that verse/paragraph a clear blue block highlight; if a verse is laid out on several lines, tapping any line still selects the whole verse. Tap it again or tap beside it to clear it. Page margins and gaps between blocks do not select anything.
- Answer boxes: fields such as “How would you answer?” use one full-width, one-line-high light input placed close to the question above, and grow to fit the text as you type.
- The “information” button (open book) lists this verse/paragraph's footnotes, cross-references and cited articles in Bible order with visible numbers; every reference shows its book, chapter and verse, and external links state that they are unavailable offline. Paragraph information and verse information share the same section, count and numbering style.
- A link popover is titled with the link name. Clicking the title opens the target article at the referenced paragraph and records the jump in the current tab's back history, so back returns to the publication you came from. Previews cover the whole box or paragraph range, keeping its heading, frame and typography.
- If a link inside the popover needs the internet, the warning appears above every panel; its X closes only the warning and leaves the main popover open.
- Choose a search scope (current publication, selected publications or all publications). In the Media Library, search also filters by category, language and Favorites only; with no keyword it lists the matching publications. Results are grouped by publication, five per group by default with the rest expandable; matched keywords are highlighted in the results, and opening a result scrolls to the matching paragraph or verse, marks it with the same blue block highlight used when tapping text in the reader and opens the same action menu. Recent searches and "return to results" are supported.
- Dialogs and panels: opening reading history, system diagnostics, import, search, contents, images, link popovers or notes freezes the page behind them, so a swipe only scrolls inside the dialog instead of moving the home page or article underneath. Tapping outside an overlay only closes it and does not activate the link or button underneath; a second tap is needed. Reading history keeps the latest 100 entries.
- Internal links: `jwpub://p/` (publication), `jwpub://b/` (Bible) and `jwpub://c/` (commentary) resolve locally; unresolved links explain the reason and **never go online**.
- External links show a "will not open online" notice.
- Images: tap an image in the article to view it full screen. The overlay re-fits when the device rotates and supports pinch zoom, drag panning and double-tap zoom; on desktop you can also use the wheel and the zoom out / fit / zoom in buttons. Close with the top-right button, Esc, or a tap on the dark area outside the picture.
- Layout: boxes, the end-of-article “How would you answer?” review box, study questions above paragraphs, indents and the Research Guide's collapsible entries display with their own background, border and heading. Meeting Workbook section colours and spacing are restored too. The reader supplies this layout from the class names in the publication, so existing books need no re-import.
- Remote images/CSS are stripped when sanitising article HTML.
- Tabs are independent: each bottom tab keeps its own article, back history and paragraph-level reading position. Reopening the HTML file or importing publications resumes each tab where it was.

## 4. Notes, highlights and bookmarks

- Highlights: after you have chosen a colour once, selecting text in the article highlights it automatically with that colour; no further tap is needed. While selecting or adjusting the range, boundaries can stop between characters, words and around punctuation instead of snapping across a whole pinyin-annotated group; while you drag, the selected text immediately shows the colour that will be used, and on release it stays that colour as the highlight instead of flashing back to the system blue first. If the range overlaps text that is already highlighted, the coloured part stays as it is and the remaining uncoloured text is painted too, instead of the whole selection being rejected. To change colour, tap the highlighted text, tap the colour icon on the toolbar to expand yellow, green, blue, purple, red and orange, then pick another; the new colour becomes the default next time. Selections may span several lines or several paragraphs of the same verse; they are no longer limited to one paragraph. Each visual block stores its own block index + offsets so highlights stay aligned across language/year changes via stable IDs.
- A paragraph with a note shows a pencil marker in the left gutter.
- Selecting highlighted text draws one merged rounded outline per line instead of boxing every character.
- The collapsible note editor supports undo/redo; verse notes can be saved per verse.
- Tags organise notes and highlights.
- Bookmarks save reading positions.
- History keeps recent reads and scroll positions.

> This data is stored unencrypted by default. With the **app lock** on, notes, tags, highlights, bookmarks, history, categories, original file names and original packages are encrypted; titles, table of contents and annotation positions remain plaintext. Exported backups can use a separate backup password and do not need the app-lock password. See sections 5 and 6.

## 5. App lock and recovery code

Enable it in **More → Settings & diagnostics → Reading & storage settings → App lock**:

- Set a password of at least 6 characters; a one-time **recovery code** is shown once. Keep it offline.
- Startup/reload requires the password; after the configured background time (5/15/30/60 minutes) the app locks again.
- The unlock screen places the caret in the password field and shows a 3×3 number pad; numeric passwords can be tapped in with clear and backspace keys. Tap **Use keyboard** to switch to the normal keyboard for letter passwords or a recovery code.
- If you forget the password, unlock with the recovery code, then change the password in Settings.
- If both are lost, the only option is **Erase all data**; there is no remote admin backdoor.
- Books without an original package do not block enabling the lock: they stay plaintext and readable, and a yellow `!` on the home screen shows how many there are. Open the list to re-import them one by one; each is encrypted automatically and disappears from the list.
- Original packages, notes/tags/highlights/bookmarks/history/categories, original file names and backups are encrypted; titles, table of contents and annotation positions remain plaintext.
- Each library card shows its state: **Encrypted**, **Not encrypted**, **Legacy package**, **Package missing** or **No package**; books imported by an older build show **Unconfirmed** until you open **App lock → Unencrypted publications** and tap **Encrypt stored packages** once. Only missing/no/legacy packages need a re-import; a plaintext package can be encrypted in place with **Encrypt stored packages** under **App lock → Unencrypted publications**, without re-importing.
- While the lock is on, **Keep original package for sharing** and **source-first** stay forced on so new imports cannot write plaintext bodies; an import without a storable package, or whose package fails to save, is cancelled. Recent search terms stay in memory and are no longer stored locally.
- Changing the password or regenerating the recovery code requires the current password; the background auto-lock time can be changed at any time.
- An interrupted encryption does not leave a half-locked state: the next unlock finishes the remaining records. If enabling fails or you choose **Not now**, the home screen keeps warning that data is still plaintext.
- The lock cannot be disabled; you can change the password or regenerate the recovery code.

## 6. Backup and restore

### Export

In **More → Backup & restore**, everything is in one screen. Use the **Backup / Restore** switch at the top; the X in the corner closes it and returns to the More menu.

**Backup**:

- Choose what to include: personal data, publications and original PUB packages. Uncheck publications to back up notes only.
- Personal data covers notes, tags, highlights, bookmarks, history, categories, study answers, playlists and UI settings, bundled into one compressed entry.
- Books with an original package store the original JWPUB and navigation metadata; restore no longer re-parses them, and their bodies are read from the package when opened. Books without one store the parsed text and images.
- Set a **backup password** separately from the app-lock password. When sharing a backup, give only the backup password, never the app-lock password.
- The backup is compressed with gzip as it is written, then encrypted in chunks of about 1 MB. The result is one file, usually `.olvault` (encrypted) or `.olbak` (unencrypted).
- The backup runs in the background; you can close the backup panel and keep reading. The home-header exclamation mark shows progress. Data is written in chunks to a temporary device file as it runs, not collected in memory first, so a very large library does not crash the phone.
- The progress card shows the current book, stage and bytes written. The **×** hides the card without stopping the backup; tap the home-header exclamation mark to bring it back. **Stop and discard** cancels the job and deletes the temporary file.
- Backups checkpoint after each book. If the app is closed or the system interrupts it, the next launch offers **Continue** or **Discard**. Continuing resumes at the next unfinished book; discarding deletes the unfinished file.
- When it finishes, a **Share / Save** panel opens. On Android you can save to Files or share it; on desktop you can choose a location. Backups over 200 MB only offer **Save to Files**: save first, then share manually from the Files app, so the share sheet does not run out of memory.
- **Export as official format** stays in the **Exchange with the official app** section on the same screen.

**Restore**:

- After choosing a backup, the app reads its index and shows what the file actually contains before you select personal data and/or publications. Restore runs in the background book by book; the home-header exclamation mark shows progress, and the progress card can also be hidden or stopped and discarded.
- Original packages are streamed in chunks to a temporary device file before import, instead of being read into memory whole. If interrupted, choose the same backup and password again; completed books are skipped. The next launch also offers to resume an unfinished restore.
- Encrypted backups ask for the backup password. A wrong password changes nothing on this device.
- Books with an original package store the package and navigation metadata; their bodies are read from the package when opened. Scripture links locate the target chapter and cache only that chapter, so opening the same chapter again hits the cache. The first chapter opened from a Bible, or any new chapter, still needs the source database decompressed and may take a few seconds.
- Restore merges or overwrites records by ID and does not clear other books. Failed books are listed in the result while the rest continue.

### Exchange notes with the official app

Under **More → Backup & restore**:

The file picker does not restrict the extension. If the backup is greyed out or missing, choose **Browse** and pick any file; the app checks whether it is a valid official backup during import or export.

- **Import official notes**: choose a `.jwlibrary` file exported by the official app. The app imports its notes, tags, highlights and study answers and merges them with the notes already on this device; importing the same file again does not duplicate them.
  - Notes that map to a publication and paragraph on this device appear in place. Notes whose publication is missing are kept as independent notes, so the text is never dropped.
  - Official media, publication and independent notes are kept too. They appear in **Personal Study** with an “Official · media / publication / independent / source not found” label and can be edited, tagged or deleted like any other note.
  - Study answers return to the publication’s answer boxes and are not listed under Personal Study. If the publication is not installed, they stay in the backup and appear when the article is opened after installation.
  - Bookmarks are saved but not listed in the UI yet. Official favourites mark the matching publication as a favourite when it is imported, so it appears under Favourites on the home screen; when the publication is missing, only its name is shown and tapping does nothing. Imported publications show their cover in Favourites and the library, with the name beside it; missing favourites show a grey name only. The **Favourites** and **Recently imported** headers carry a » control right after the title; tap the header to open it full screen and tap again to collapse: Favourites stays at about two or three rows and Recently imported starts collapsed; tap the header to expand. Personal Study renders only two cards per area until you tap **More** or the header.
  - Personal Study uses a two-pane layout: notes and tags on top, playlists below. Tap a pane header or **Expand** to view it full screen.
  - Playlists are imported in the lower pane with their official name and items, keeping each item’s audio/video/document location links. Media files or linked publications cannot be opened yet; only their names and links are shown and tapping does nothing. Favourites and media files themselves are not modelled. On export those official rows stay exactly as they were in the base and are never deleted; if you choose a different base, its playlists are the ones that are kept.
  - Import only adds; it never deletes existing notes.
- **Export as official format**: first choose a complete backup exported by the official app as the base. The app only overlays this app's notes, tags, highlights and bookmarks onto the base. Publications, reading progress, favourites, playlists and other data in the base stay unchanged.
  - Existing notes in the base are not deleted; tags with the same name are reused.
  - **Keep only the notes from this export** clears the notes, highlights, bookmarks and study answers already in the base. Restoring such a file removes the other notes on the device, so it is high risk and unchecked by default.
  - The exported file is a complete backup and must be restored with the official app. Restoring replaces user data on that device; test on a spare device first and never overwrite your only backup.
  - The exported `.jwlibrary` uses the official plain-text format and is not protected by this app’s lock. The base is only read into memory during export and is not stored by this app.

Database versions 14–16 are supported. Folder archives with `userData.db-wal`, encrypted ZIPs and ZIP64 are not supported; in those cases, export a complete backup from the official app again.

Export reads the base and its database into memory. For a large base with lots of media, use a desktop browser and close other memory-hungry tabs first.

### Re-import a publication

On a publication card or in the reader top-right menu choose **Re-import**, then select the new JWPUB for the same publication. The app first reads its publication name and ID:

- a different publication is rejected, so the wrong file cannot silently replace a book;
- if the name differs but the publication ID matches, the app asks for confirmation;
- notes, tags, highlights, bookmarks and reading history are kept.

### Share the original JWPUB

1. **More → Settings & diagnostics → Reading & storage settings → Keep original package for sharing** is on by default; you can turn it off, except while the app lock is on (it stays on).
2. New imports then keep a complete copy of the original file inside the app; the external `.jwpub` file can be deleted after import.
3. On a publication card or in the reader top-right menu choose **Share → Export / share original JWPUB…** and pick **original filename** or **readable name**. The exported file is byte-for-byte identical to the imported JWPUB.

On mobile the system share sheet opens first. If the official app is not listed, choose **Save to Files**, then share/open it to the official app from the Files app. Desktop browsers save to Downloads. Closing the share/save panel or cancelling the system share sheet returns to the share menu instead of dismissing it.

Books imported before this feature lack the package; the share menu asks for one re-import. The original file can be deleted again afterwards. The package uses extra space and is included in full backups; the new hybrid backup stores only the original package and metadata for those books, so the backup usually stays close to the package total.

### Restore

See section 6, **Backup and restore**. Legacy `offline-library-*` backups can still be chosen in the new panel and are read in compatibility mode; current backups use the v3 streamed package and show their index before restoring.

See [../dev/BACKUP_FORMAT.md](../dev/BACKUP_FORMAT.md).

### Clean up old data

Imports automatically remove old generations and leftovers from failed imports. You can also run **More → Settings & diagnostics → Reading & storage settings → Clean old versions and leftovers**. Only records no current book references are removed; current books and notes are kept.

## 7. Language and categories

### UI language

The language button switches built-in UI languages (Chinese/English/Japanese/Korean, etc.). UI language is separate from content language.

### Import a language pack

Open the language menu in the top-right corner and choose **+** to import a local JSON file:

```json
{
  "code": "fr",
  "name": "Français",
  "locale": "fr-FR",
  "button": "FR",
  "messages": {
    "导入 PUB": "Importer PUB",
    "备份图书馆": "Sauvegarder la bibliothèque"
  }
}
```

- `code` or `lang`: required 2–8 letter lowercase language code;
- `messages` or `strings`: required dictionary keyed by original UI strings;
- `name` / `locale` / `button`: optional display metadata.

Packs persist in localStorage. You can also call `window.__offlineLibrary.registerLanguagePack(code, meta, messages)` from the console.

### Custom categories

Use a publication card's ⋯ menu to move or create categories. Custom categories stay on your device and do not alter built-in rules.

Rule format: [../dev/PLUGINS.md](../dev/PLUGINS.md).

## 8. Common issues

| Symptom | Action |
|---|---|
| "Local storage unavailable" | Use a modern browser with local storage; verify Sitecase container permissions |
| Import stalls/fails | Insufficient space is reported before the import starts; large index publications write the decompressed database to temporary storage, so leave about as much free space as the database size. Check the "stage" at the end of a failed item, and try desktop Chrome if it still fails |
| Images missing | Verify the source JWPUB contains assets; complex fonts/layouts need device testing |
| Books missing after upgrade | Export from the old project and restore in the new one |
| One action is slow (tab switch, opening a book, import) | Open **More → Settings & diagnostics → System diagnostics** from the top-right menu, tap "Reset timings" in the dialog, reproduce the slow action once, then check the slowest steps in the performance list |
| Storage numbers in diagnostics look different | "Browser total" is what the browser reports for the whole site; "App content" breaks out parsed text/media, original packages and notes. The difference is mostly database indexes, old-generation leftovers and compression overhead; run "Clean old versions and leftovers" and check again |
| A dialog is half hidden, or its buttons sit under the keyboard or screen edge | Update to 2.7.0 or later: import, confirm, app-lock and share dialogs are positioned inside the visible area, move up when the keyboard opens and keep their buttons tappable |
| External links do not open | By design: the offline app never goes online |
| Large restore fails | Backups made with 3.5.0 restore entry by entry with low memory; older backups may still read a whole book, so use desktop Chrome or split backups |

See [FAQ.md](FAQ.md) and [../dev/TESTING.md](../dev/TESTING.md).

## 9. Dig for gems and the Research Guide

While reading the Bible, tap a verse to open the verse toolbar. The diamond button on the left is **Dig for gems**:

- If the Research Guide is not imported, the app asks you to import it first.
- After import, the diamond lists the Research Guide references for that verse (article title + source line).
- Tap a reference: if the target publication is imported it opens at the paragraph; otherwise the app shows the excerpt body packaged in the Research Guide.
- The panel title opens the matching book page in the Research Guide and scrolls to that verse.

The Research Guide can be imported in two ways:

| Mode | Size | What works |
|---|---|---|
| Lean import | about 123MB | Reading, A–Z topics, book index, gem lookup |
| Full import | about 273MB | Lean data plus the original JWPUB, exportable for sharing |

A lean book is marked "Offline rebuild" and cannot be exported as a JWPUB. To share it, choose **Add original package…** in the book's Share menu and select the official file; export then works normally. **Remove original package** frees about 150MB without affecting reading or lookup.

Files over 50 MB ask whether to keep the original package, and index publications ask between full and lean import; everything else follows **Keep original package for sharing** in Settings (forced on while app lock is enabled). Once those choices are made the foreground returns immediately and both saving the package and organising run in the background. The home-header exclamation mark opens the import queue, showing “X of N” and whether it is saving a package or organising; use **Cancel/Stop** on one book or **Cancel all** to abandon queued or running work, and unfinished placeholder records are removed. If organising fails after the package was saved, the library menu offers **Re-index**, so the file does not have to be picked again.

## 10. Appearance: automatic day/night theme

By default the app follows the system light/dark setting. If the system itself is set to automatic or sunset-based switching, the app changes with it; the app only reads the appearance preference the system exposes.

Under **More → Settings & diagnostics → Reading & storage settings → Appearance** you can choose:

- **System**: follow the system light/dark setting (default);
- **Sunrise/sunset**: switch at sunrise and sunset estimated from this device's time zone;
- **Light**: always light;
- **Dark**: always dark.

After a theme switch or when new content opens, the app checks text against its background. Some imported publications carry their own colours, and older content may hard-code a colour that is nearly invisible in the new theme; the app automatically moves that text to a readable lightness while keeping its hue, so you do not have to fix it by hand.

The app never uses an IP address to guess a location, never asks for location permission and never goes online. Sunrise/sunset mode only approximates from the system time zone. The last decision is restored immediately when the file is reopened. The choice stays on this device.
