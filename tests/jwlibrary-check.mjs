import fs from 'fs';
import path from 'path';
import vm from 'vm';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
let failed = 0;
function check(name, condition, detail = '') {
  if (condition) console.log('PASS', name);
  else { failed++; console.error('FAIL', name, detail); }
}

const I18N = { en: {}, ja: {}, ko: {} };
const window = {};
const context = vm.createContext({
  window,
  I18N,
  TextEncoder,
  Date,
  Math,
  Number,
  String,
  Error,
  console,
  setTimeout,
  async sha256Digest(bytes) {
    return new Uint8Array(crypto.createHash('sha256').update(Buffer.from(bytes)).digest());
  },
  pubSizeMb: n => `${n}`,
  keySymbolFor: book => String((book && book.symbol) || ''),
  seriesKeyFor: book => String((book && book.symbol) || '') + '#' + String((book && book.issue) || 0),
  t: s => s,
  logDiag: () => {},
  findDocsByMeps: async () => [],
  loadBook: async () => null,
});
const manifest = JSON.parse(read('project.json'));
const officialModules = [...manifest.modules]
  .sort((a, b) => Number(a.order) - Number(b.order))
  .map(m => m.file)
  .filter(file => file.startsWith('07-jwlibrary'));
vm.runInContext(
  officialModules.map(file => read(`src/modules/${file}`)).join('\n'),
  context,
  { filename: '07-jwlibrary.js' },
);
const sync = window.__offlineLibrarySync;
check('sync helpers exposed', !!sync);
check('uuid format', /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(sync.jwlUuidBytes(new Uint8Array(16))));
const guid1 = await sync.jwlStableGuid('note:abc');
const guid2 = await sync.jwlStableGuid('note:abc');
check('stable guid is deterministic', guid1 === guid2, `${guid1} / ${guid2}`);
check('stable guid is a v4 uuid', /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(guid1), guid1);

const text = 'One two three four five.';
const tok = sync.jwlTokenRange(text, 4, 13);
check('token range keeps words', tok.startToken === 1 && tok.endToken === 3 && tok.quote === 'two three', JSON.stringify(tok));
check('token range clamps end', sync.jwlTokenRange('a b', 0, 99).endToken === 2);
const zhWords = sync.jwlWordSpans('他赐下头饰代替灰烬、欢欣的膏油代替悲痛。', 'zh');
check('Chinese text is split into words without spaces', zhWords.length > 5, String(zhWords.length));
const wholeVerse = sync.jwlTokensToRange('One two three four five.', 0, 5);
check('exclusive end token covers the whole verse', wholeVerse.quote.startsWith('One two three four five'), JSON.stringify(wholeVerse));
const back = sync.jwlTokensToRange(text, 1, 3);
check('token indexes map back to characters', back.quote === 'two three' && back.startOffset === 4 && back.endOffset === 13, JSON.stringify(back));
check('date round trip seconds', sync.jwlIsoDate(Date.parse('2026-03-13T19:26:05Z')) === '2026-03-13T19:26:05Z');
check('date parser accepts official text', sync.jwlParseTime('2026-03-13T19:26:05Z') === Date.parse('2026-03-13T19:26:05Z'));
check('date parser accepts milliseconds', sync.jwlParseTime(1773439565000) === 1773439565000);

const loc = { KeySymbol: 'w', IssueTagNumber: 20200600, MepsLanguage: 3, DocumentId: 2020441, Type: 0, Title: 'ignored' };
const loc2 = { ...loc, Title: 'different' };
check('location key ignores title', sync.jwlLocationKey(loc) === sync.jwlLocationKey(loc2));
check('location key distinguishes document', sync.jwlLocationKey(loc) !== sync.jwlLocationKey({ ...loc, DocumentId: 2020442 }));
check('location key distinguishes null', sync.jwlLocationKey({ ...loc, DocumentId: null }) !== sync.jwlLocationKey({ ...loc, DocumentId: 0 }));
check('color index mapping', sync.jwlColorIndex('#b4d9ff') === 3 && sync.jwlColorFromIndex(3) === '#b4d9ff');
check('orange and purple colors map to official indexes', sync.jwlColorIndex('#ffcba3') === 5 && sync.jwlColorIndex('#edbdff') === 6 && sync.jwlColorFromIndex(6) === '#edbdff');
check('pink-red color maps to official red index', sync.jwlColorIndex('#ffadc6') === 4 && sync.jwlColorFromIndex(4) === '#ffadc6');
check('previous palette colors still map to their index', sync.jwlColorIndex('#ffe066') === 1 && sync.jwlColorIndex('#d7a6ff') === 6);
check('old highlight colors still map to their index', sync.jwlColorIndex('#ffe58a') === 1 && sync.jwlColorIndex('#b7e4c7') === 2);
check('unknown color falls back to yellow', sync.jwlColorIndex('#000000') === 1);

const book = { id: 'b1', symbol: 'w', issue: 20261100, lang: 3 };
const ctx = { booksById: new Map([[book.id, book]]) };
const paragraph = sync.jwlLocationForNote({ bookId: 'b1', kind: 'paragraph', pid: '5', mepsDocId: '202026404' }, ctx);
check('paragraph note maps to a document location', paragraph.Type === 0 && paragraph.DocumentId === 202026404 && paragraph.IssueTagNumber === 20261100, JSON.stringify(paragraph));
const verse = sync.jwlLocationForNote({ bookId: 'b1', kind: 'verse', verseId: '16', bibleBook: 60, bibleChapter: 3 }, ctx);
check('verse note maps to book and chapter', verse.Type === 0 && verse.BookNumber === 60 && verse.ChapterNumber === 3 && verse.DocumentId === null, JSON.stringify(verse));
const rootLoc = sync.jwlLocationForNote({ bookId: 'b1', kind: 'independent' }, ctx);
check('unanchored note maps to the publication root', rootLoc && rootLoc.Type === 1 && rootLoc.DocumentId === null, JSON.stringify(rootLoc));
check('missing book produces no location', sync.jwlLocationForNote({ bookId: 'nope' }, ctx) === null);
const workbook = { id: 'b2', symbol: '《聚会手册》26', undatedSymbol: '《聚会手册》', uniqueEnglishSymbol: 'mwb26', publicationType: 'Meeting Workbook', issue: 20261100, lang: 279 };
const workbookCtx = { booksById: new Map([[workbook.id, workbook]]) };
check('periodical uses the root key symbol', sync.jwlOfficialKeySymbol(workbook) === 'mwb');
check('periodical location uses the root key symbol', sync.jwlLocationForNote({ bookId: 'b2', kind: 'paragraph', pid: '3', mepsDocId: '202026404' }, workbookCtx).KeySymbol === 'mwb');
const watchtower = { id: 'b3', symbol: '《守望台》26', uniqueEnglishSymbol: 'w26', publicationType: 'Watchtower', issue: 20261100, lang: 279 };
check('watchtower uses w', sync.jwlOfficialKeySymbol(watchtower) === 'w');
const study = { id: 'b4', symbol: '《守望台》研读版', uniqueEnglishSymbol: 'w26', publicationType: 'Watchtower Study', lang: 279 };
check('watchtower study edition also uses w', sync.jwlOfficialKeySymbol(study) === 'w');
const bookPub = { id: 'b5', symbol: '享受生活', uniqueEnglishSymbol: 'lff', publicationType: 'Book', lang: 279 };
check('book uses its English symbol', sync.jwlOfficialKeySymbol(bookPub) === 'lff');
check('book symbols include the localized name and English key', sync.jwlBookSymbols(workbook).includes('mwb') && sync.jwlBookSymbols(workbook).includes('《聚会手册》26'));
check('paragraph block uses pid', JSON.stringify(sync.jwlNoteBlock({ kind: 'paragraph', pid: '7' })) === '{"type":1,"id":7}');
check('verse block uses verse id', JSON.stringify(sync.jwlNoteBlock({ kind: 'verse', verseId: '16' })) === '{"type":2,"id":16}');
check('independent note has no block', sync.jwlNoteBlock({ kind: 'independent' }) === null);
const bible = { id: 'bible', symbol: '《精读本》', uniqueEnglishSymbol: 'nwtsty', undatedSymbol: '《精读本》', lang: 279, year: 2026, issue: 0, hasBible: true };
const bibleCtx = { books: [bible], docByMeps: new Map(), bookFull: new Map() };
const verseLoc = await sync.jwlResolveLocation({ KeySymbol: 'nwtsty', MepsLanguage: 279, BookNumber: 20, ChapterNumber: 27, Type: 0 }, bibleCtx);
check('Bible chapter resolves to the synthetic chapter doc', verseLoc.doc && verseLoc.doc.id === 'bible-20-27', JSON.stringify(verseLoc.doc));

const modules = [...manifest.modules].sort((a, b) => Number(a.order) - Number(b.order)).map(m => m.file);
check('official module is before boot module', modules.indexOf('07-jwlibrary.js') >= 0 && modules.indexOf('07-jwlibrary.js') < modules.indexOf('05-backup-startup.js'));
check('theme module is inside boot closure', modules.indexOf('06-theme.js') >= 0 && modules.indexOf('06-theme.js') < modules.indexOf('05-backup-startup.js'));

if (failed) { console.error(`\n${failed} check(s) failed.`); process.exit(1); }
console.log('\nAll official-format checks passed.');
