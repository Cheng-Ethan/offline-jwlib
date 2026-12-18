# Testing

[简体中文](../../dev/TESTING.md) · [Architecture](ARCHITECTURE.md)

## 1. Current state

`npm test` runs four Node checks:

- `tests/build-check.mjs`: version, module concatenation, template placeholders and main/`dist` hash equality;
- `tests/module-check.mjs`: sequential module order, opening/closing IIFE, duplicate top-level names and empty modules;
- `tests/theme-check.mjs`: theme defaults, solar approximation, polar day/night, automatic-mode cache, contrast maths and automatic colour correction;
- `tests/jwlibrary-check.mjs`: stable GUIDs, word-index/character-offset conversion, location keys, colour mapping and module order.

**There is no browser E2E suite yet**, and no real `.jwlibrary` fixture is committed; [`验证记录.md`](../../../验证记录.md) is a one-off 0.4.0-era record, not a repeatable suite.

## 2. Existing validation (historical record)

- concatenated modules pass `node --check`;
- no unresolved template placeholders;
- section navigation works in Chromium;
- real samples `g_CHS_202611.jwpub` and `S-401_CHS.jwpub` imported successfully;
- opening an Awake! article, images, TOC and desktop layout passed;
- no failed external requests observed in the test environment.

Not yet verified: Windows PowerShell build, Sitecase on a real device, `jwpub://c/` links, complex magazine layout, fonts, multimedia, low-memory devices.

## 3. Test matrix

| Layer | Environment | Required coverage |
|---|---|---|
| Static | Node.js | `node --check` on concatenated output; placeholder scan; version consistency across `project.json` and docs |
| Build | Windows PowerShell + Node | identical outputs; `build.ps1` produces a rollback copy |
| Desktop browser | Chromium (primary), Firefox/Safari (compat) | five sections, import, reading, search, annotations, backup/restore |
| Mobile | iPhone Sitecase on device | local HTML import, IndexedDB persistence, file picker, memory, image layout |
| Security | Malicious samples | XSS, remote resources, external links, damaged ZIP, oversized files |

## 4. Sample set

Prepare at least:

- Bible JWPUB (with `BibleVerse`);
- book JWPUB;
- magazine JWPUB (complex layout, images, fonts);
- daily text JWPUB (with `DatedText`);
- meeting workbook;
- a publication with `ParagraphCommentary` / `VerseCommentary` and `jwpub://c/` links;
- multilingual publications (cross-language notes/highlights);
- damaged ZIP (missing central directory), empty file, oversized file.

## 5. Key regression cases

### Import

1. Single and batch import;
2. re-import same publication, confirm overwrite keeps notes;
3. isolated document decode failures do not break the rest;
4. old generation remains usable if import fails;
5. import report is accurate.

### Reading

1. TOC navigation, back stack, return-to-search-results;
2. local routing for `jwpub://p/`, `jwpub://b/`, `jwpub://c/`;
3. unresolved links explain the reason and never go online;
4. external link clicks are intercepted; the warning sits above the link popover and closes independently;
5. remote images/CSS produce no network requests;
6. desktop three-pane and mobile full-screen transitions;
7. TOC, search, paging, bookmark, notes, language, pronunciation and font size in the three-dot menu; Chinese phrases separated by pinyin ruby word groups (for example "不计较" or "信赖耶和华") match in both articles and Bible verses; matched keywords are highlighted in search results; opening a result scrolls to the matching paragraph or verse, marks it with the same blue block highlight used when tapping text and opens the same action menu, clearing on another tap or article switch;
8. switching tabs resumes the same paragraph, and reload/reopen/import preserves position and history;
9. link-preview titles navigate to the target article and back returns to the source publication;
10. pencil note markers, active block highlight, and one merged outline per highlighted line; a verse laid out on several lines is highlighted, copied and read as a whole from any line; a selection across several lines or paragraphs of one verse colours every selected character and is restored per block after reload; while dragging, the selection already shows the highlight colour that will be used, stays visible before release and becomes the highlight in the same colour on release without flashing back; with pinyin off, Chinese selection boundaries can stop between characters, words and punctuation instead of snapping across a whole pinyin-annotated group; when a selection overlaps already-highlighted text, the uncoloured part is still painted and both old and new highlights stay aligned after reload.
11. article images open full screen; pinch, drag, double-tap, wheel and button zoom; portrait/landscape rotation re-fits; closing keeps the reading position; small icons do not open.
12. boxes, the end-of-article review box, `p.qu` study questions, `details` entries and `du-*` spacing/colour/border/width render as expected; `du-listStyleType--source` lists show only the publication's own "1., 2." markers without a second browser marker; a publication's own `<style>` does not affect anything outside its article.
13. answer fields are full width, one line high and close to the question above; they grow to fit all typed text.
14. the verse-information panel (open book) lists references in Bible order with numbers, and every entry shows book, chapter and verse; paragraph footnotes, concordance markers, paragraph information and related-link popovers use the same section, count and numbering style.
15. imports clean old generations/orphans; manual cleanup removes only unreferenced records and current books still open with notes intact.

### Data

1. Stable IDs do not drift across years/languages;
2. highlights stay aligned after restore;
3. note undo/redo;
4. backup → clear → restore produces identical data;
5. legacy v1/v2/v3 backups restore correctly;
6. large streaming restore does not crash;
7. v3 streamed package: mixed source/parsed books, an independent backup password, a wrong password writes nothing, and restoring only personal data or only publications both work;
8. Android/iPad system pickers do not filter by `.jwpub`, and all three PUB entry points can select a file.

### Official backup exchange

1. after importing an official backup, note/highlight/tag/study-answer counts match the report;
2. importing the same file again creates no duplicate GUIDs;
3. exporting with no app data leaves every official table identical to the base (only the `LastModified` timestamp changes);
4. after exporting one new note, `userData.db` passes `PRAGMA integrity_check` and `foreign_key_check`;
5. the manifest `hash` equals the SHA-256 of the exported `userData.db`;
6. files with `userData.db-wal`, encrypted members, ZIP64 or schema < 14 are rejected with a clear message;
7. media, publication, independent and unmatched notes show their source label in Personal Study, and edits are saved and written back to the original location;
8. official backup → restore in the official app → export again keeps notes and highlights in place (device acceptance).

### Security

1. `<script>`, `onerror` and `javascript:` URLs in article HTML are removed;
2. remote `<img>` / `<link>` / CSS `url()` are stripped;
3. `titleRich` / `subtitleRich` injection test (known risk, needs regression);
4. highlight-colour style injection test;
5. damaged ZIP does not hang or crash.

### App lock

1. Enable with books that have no original package: the dialog lists them; after confirming, the books stay readable, a yellow `!` on the home screen shows the count, and the list allows re-importing one by one.
2. Choosing **Not now**, or a failed enable: the home banner says the app lock is off and data is still plaintext; the setup prompt returns on the next launch unless explicitly skipped.
3. Reload or kill the app mid-encryption: the next unlock resumes encryption; no half-locked state or unreadable book.
4. Change password: a wrong current password is rejected; after a correct one the old password stops working and no data is re-encrypted.
5. Regenerate recovery code: requires the current password; the old code stops working.
6. Changing the auto-lock time takes effect after the new interval.
7. Backups export as `.olvault`; restoring on a device without the lock asks for the password or recovery code and installs the same lock.

## 6. Acceptance criteria

- The built artifact works offline end-to-end: import → read → annotate → backup → restore;
- no business requests in the network panel;
- one full pass on desktop and one on Sitecase hardware;
- every known security issue has a passing regression test;
- version, CHANGELOG, README and release artifacts agree.

## 7. Suggested next steps

`tests/` now covers the build, the theme helpers and official-backup helpers. Add, in order:

1. `tests/sanitizer.spec.*`: verify `cleanHtml()` with jsdom/happy-dom;
2. `tests/backup-format.spec.*`: packing/unpacking, ID remapping, v1/v2 compatibility;
3. official-backup fixtures (kept out of the repository) with mapping coverage and S→O round-trip tests;
4. browser E2E via Playwright in a later release.

See [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md).
