// Language state, translation lookup and label helpers.
let uiLang='zh';try{if(UI_LANGS[localStorage.getItem('offlineLibraryUiLang')])uiLang=localStorage.getItem('offlineLibraryUiLang')}catch(e){}
// Content language is independent from the interface language. 'all' means
// show every imported language; otherwise it holds a MepsLanguageIndex.
let contentLangFilter='all';
try{const v=localStorage.getItem('offlineLibraryContentLang');if(v)contentLangFilter=v}catch(e){}
function contentLangName(n){const k=Number(n);return CONTENT_LANG_NAMES[k]||(t('语言')+' '+k)}
function seriesKeyFor(b){
  if(!b)return '';
  const mp=(()=>{try{return b.manifestRaw&&b.manifestRaw.publication||{}}catch(e){return {}}})();
  const symbol=String(b.uniqueEnglishSymbol||b.englishSymbol||b.uniqueSymbol||b.undatedSymbol||mp.uniqueEnglishSymbol||mp.englishSymbol||mp.uniqueSymbol||mp.undatedSymbol||b.symbol||'').trim();
  const issue=Number(b.issue||0)||0;
  return symbol+'#'+issue;
}
function bookInContentFilter(b){return contentLangFilter==='all'||String(b&&b.lang)===String(contentLangFilter)}

function svgIcon(name,size){
  const n=Number(size)||24;
  return '<svg viewBox="0 0 24 24" width="'+n+'" height="'+n+'" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+(UI_ICONS[name]||UI_ICONS.help)+'</svg>';
}
Object.assign(I18N.en,{
 '文件约':'File size:','保留原始 JWPUB 以便以后导出分享，会额外占用约':'Keep the original JWPUB for later export and sharing? It uses about','这不是同一本出版物，无法补充原始包。':'This is not the same publication; the original package cannot be added.','补充原始包失败':'Could not add the original package','删除后这本出版物将不能导出分享，阅读和检索仍然可用。确定删除吗？':'After removal this publication can no longer be exported for sharing; reading and lookup still work. Remove it?','补充原始包':'Add original package','正在读取出版物信息…':'Reading publication information…'
});
Object.assign(I18N.ja,{
 '文件约':'ファイルサイズ：','保留原始 JWPUB 以便以后导出分享，会额外占用约':'後で書き出して共有するため元の JWPUB を保存します。追加で約','这不是同一本出版物，无法补充原始包。':'同じ出版物ではないため、元のパッケージを追加できません。','补充原始包失败':'元のパッケージを追加できませんでした','删除后这本出版物将不能导出分享，阅读和检索仍然可用。确定删除吗？':'削除するとこの出版物は書き出して共有できなくなります。読書と検索は引き続き利用できます。削除しますか？','补充原始包':'元のパッケージを追加','正在读取出版物信息…':'出版物情報を読み取っています…'
});
Object.assign(I18N.en,{
 '应用锁已启用，必须选择完整导入以保留原始包；精简版无法在应用锁下使用。':'The app lock is on; choose Full import to keep the original package. Lean import is unavailable while the lock is on.'
});
Object.assign(I18N.ja,{
 '应用锁已启用，必须选择完整导入以保留原始包；精简版无法在应用锁下使用。':'アプリロック有効中は元のパッケージを保存する「完全インポート」を選択してください。簡易インポートは使用できません。'
});
Object.assign(I18N.en,{
 '应用锁启用期间不能删除原始包；原始包是加密的数据来源。':'The original package cannot be removed while the app lock is on; it is the encrypted source of the data.'
});
Object.assign(I18N.ja,{
 '应用锁启用期间不能删除原始包；原始包是加密的数据来源。':'アプリロック有効中は元のパッケージを削除できません。元のパッケージが暗号化されたデータの保存元です。'
});
Object.assign(I18N.en,{'栏目加载失败':'This section could not load','重试':'Retry','原始文件':'Original file','资料名称':'Publication','数据库文件':'Database file','错误':'Error','原始包保存失败，这本书暂时仍以明文保存正文。':'Saving the original package failed; this book currently keeps its text in plaintext.','存储空间不足，无法保存原始包。请先删除不用的出版物或原始包，释放空间后再重新导入；重复导入同一文件不会解决空间不足。':'Not enough storage to save the original package. Delete unused publications or packages first, then re-import; importing the same file again will not fix the lack of space.','请关闭其他打开本应用的页面或项目，检查本地存储后再重新导入。':'Close other pages/projects of this app, check local storage, then re-import.','清理旧版本和残留数据':'Clean old versions and leftovers','全选':'Select all','清理旧版本、已删除出版物和失败导入留下的数据？当前书和笔记不受影响。':'Remove old versions, deleted publications and leftovers from failed imports? Current books and notes are kept.','清理':'Clean','清理完成':'Cleanup complete','清理失败':'Cleanup failed','没有发现可清理的数据。':'No cleanable data was found.','释放约':'freed about','条记录':'records','已清理':'Cleaned','条旧版本/残留记录':'old/leftover records'});
Object.assign(I18N.ja,{'栏目加载失败':'この欄を読み込めませんでした','重试':'再試行','原始文件':'元のファイル','资料名称':'資料名','数据库文件':'データベースファイル','清理旧版本和残留数据':'古い版と残りデータを整理','全选':'すべて選択','清理旧版本、已删除出版物和失败导入留下的数据？当前书和笔记不受影响。':'古い版、削除した出版物、失敗したインポートの残りデータを整理しますか？現在の本とメモは残ります。','清理':'整理','清理完成':'整理完了','清理失败':'整理に失敗しました','没有发现可清理的数据。':'整理するデータは見つかりませんでした。','释放约':'約','条记录':'件','已清理':'整理しました','条旧版本/残留记录':'件の古い/残りデータ'});
Object.assign(I18N.en,{
 '查看图片':'View image','缩小':'Zoom out','放大':'Zoom in','适应屏幕':'Fit to screen','双指缩放 · 拖动移动 · 双击放大':'Pinch to zoom · Drag to move · Double-tap to zoom'
});
Object.assign(I18N.ja,{
 '查看图片':'画像を表示','缩小':'縮小','放大':'拡大','适应屏幕':'画面に合わせる','双指缩放 · 拖动移动 · 双击放大':'ピンチで拡大縮小・ドラッグで移動・ダブルタップで拡大'
});
function t(s){
  if(uiLang==='zh')return s;
  const pack=I18N[uiLang];
  if(pack&&pack[s])return pack[s];
  if(uiLang!=='en'&&I18N.en&&I18N.en[s])return I18N.en[s];
  return s;
}
function renderBookmarkButton(on){
  const b=document.getElementById('bookmarkBtn');if(!b)return;
  const key=on?'已书签':'书签';b.innerHTML='<span class="btn-icon">'+svgIcon(on?'starOn':'star',18)+'</span><span data-i18n="'+key+'">'+t(key)+'</span>';
  b.classList.toggle('is-on',!!on);
  b.setAttribute('aria-pressed',on?'true':'false');
}
function uiLocale(){return (UI_LANGS[uiLang]||UI_LANGS.zh).locale}
let CUSTOM_CATEGORIES=new Map();
const CATEGORY_LABEL_KEYS={
  bible:'圣经',books:'书籍',magazines:'杂志',
  'magazines.watchtower':'守望台','magazines.watchtower.study':'守望台 · 研读版','magazines.watchtower.public':'守望台 · 公众版','magazines.awake':'警醒！','magazines.other':'其他杂志',
  brochures:'册子和单张','brochures.tracts':'单张和邀请函','brochures.booklets':'册子',
  meetings:'聚会资料',reference:'索引和参考资料',daily:'每日经文',songs:'诗歌',other:'其他',uncategorized:'未分类'
};
function catLabel(name){const key=String(name);const custom=CUSTOM_CATEGORIES.get(key);if(custom&&custom.name)return custom.name;return t(CATEGORY_LABEL_KEYS[key]||key)}
function sourceFileName(v){return String(v||'').replace(/\.(jwpub|pub)$/i,'')}
function applyI18n(){
  try{
    document.documentElement.lang=uiLocale();
    document.title=t('我的私人图书馆');
    document.querySelectorAll('[data-i18n]').forEach(el=>{el.textContent=t(el.getAttribute('data-i18n'))});
    document.querySelectorAll('[data-i18n-placeholder]').forEach(el=>{el.placeholder=t(el.getAttribute('data-i18n-placeholder'))});
    document.querySelectorAll('[data-i18n-title]').forEach(el=>{el.title=t(el.getAttribute('data-i18n-title'))});
    document.querySelectorAll('[data-i18n-aria-label]').forEach(el=>{el.setAttribute('aria-label',t(el.getAttribute('data-i18n-aria-label')))});
    const lb=document.getElementById('langBtn');if(lb){lb.textContent=uiLang==='zh'?'中':uiLang==='en'?'EN':uiLang==='ja'?'日':uiLang==='ko'?'한':String(uiLang).toUpperCase();lb.title=t('界面语言')+' · '+((UI_LANGS[uiLang]||UI_LANGS.zh).name||'')}
  }catch(e){}
}
try{const saved=JSON.parse(localStorage.getItem('offlineLibraryLanguagePacks')||'{}');for(const [code,pack] of Object.entries(saved))registerLanguagePack(code,pack.meta,pack.messages,false);const wanted=localStorage.getItem('offlineLibraryUiLang');if(wanted&&UI_LANGS[wanted])uiLang=wanted}catch(e){}
