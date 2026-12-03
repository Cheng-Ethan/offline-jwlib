// IndexedDB open/reopen, transactions and the small user-data accessors.
// Also owns book-ID normalisation used by migrations.
function isDbConnectionError(e){
  return !e||/closing|InvalidState|database connection/i.test(String(e.name||'')+' '+String(e.message||''));
}
function refreshAfterDbReopen(){
  try{
    // Keep a visible article untouched; the next action will use the new connection.
    if($('reader')&&$('reader').style.display==='block')return;
    renderSection().catch(()=>{});
  }catch(e){}
  try{updateLockIndicators(true)}catch(e){}
}
function scheduleDbReopen(reason){
  if(dbReopening)return dbReopening;
  // Mark the recovery before closing, so the closing event cannot re-enter.
  try{idb&&idb.close()}catch(e){}
  idb=null;
  dbReopening=openDB().then(db=>{
    dbReopening=null;dbReopenFailures=0;
    logDiag('info','本地数据库连接已重新打开',{reason});
    refreshAfterDbReopen();
    return db;
  }).catch(e=>{
    dbReopening=null;dbReopenFailures++;
    logDiag('error','重新打开本地数据库失败',{reason,message:e&&e.message||String(e)});
    if(dbReopenFailures>=2){
      try{say('本地数据库不可用','无法重新打开本地数据库。请关闭其他正在打开本应用的页面或 Sitecase 项目，然后重新打开这个 HTML。\n\n'+(e&&e.message||e))}catch(err){}
    }else{
      setTimeout(()=>scheduleDbReopen(reason),400);
    }
  });
  return dbReopening;
}
function recoverDbConnection(reason){scheduleDbReopen(reason)}
async function ensureDatabase(){
  if(idb){
    try{const t=idb.transaction('system');t.abort();return}
    catch(e){if(!isDbConnectionError(e))throw e}
  }
  await scheduleDbReopen('ensure');
  if(!idb)throw new Error('数据库连接不可用');
}
function openDB(){return new Promise((resolve,reject)=>{const req=indexedDB.open(DB_NAME,DB_VERSION);req.onupgradeneeded=()=>{
  const d=req.result;
  for(const name of ['books','notes','bookmarks','history']) if(!d.objectStoreNames.contains(name)) d.createObjectStore(name,{keyPath:'id'});
  if(!d.objectStoreNames.contains('system')) d.createObjectStore('system',{keyPath:'id'});
  if(!d.objectStoreNames.contains('bookMeta')) d.createObjectStore('bookMeta',{keyPath:'id'});
  if(!d.objectStoreNames.contains('bookDocs')){const s=d.createObjectStore('bookDocs',{keyPath:'key'});s.createIndex('byBook','bookId',{unique:false});s.createIndex('byMeps','mepsId',{unique:false});}
  if(!d.objectStoreNames.contains('bookAssets')){const s=d.createObjectStore('bookAssets',{keyPath:'key'});s.createIndex('byBook','bookId',{unique:false});}
  if(!d.objectStoreNames.contains('bookAux')) d.createObjectStore('bookAux',{keyPath:'id'});
  if(!d.objectStoreNames.contains('categories')) d.createObjectStore('categories',{keyPath:'id'});
  if(!d.objectStoreNames.contains('tags')){const s=d.createObjectStore('tags',{keyPath:'id'});s.createIndex('byName','name',{unique:false});}
  if(!d.objectStoreNames.contains('highlights')){const s=d.createObjectStore('highlights',{keyPath:'id'});s.createIndex('byBook','bookId',{unique:false});s.createIndex('byBookDoc',['bookId','docId'],{unique:false});s.createIndex('byNote','noteId',{unique:false});}
};req.onsuccess=()=>{idb=req.result;idb.onversionchange=()=>{try{idb.close()}catch(e){};idb=null;recoverDbConnection('versionchange')};idb.onclose=()=>{idb=null;recoverDbConnection('close')};try{navigator.storage?.persist?.().catch(()=>{})}catch(e){}resolve(idb)};req.onerror=()=>reject(req.error)})}
function tx(store,mode='readonly'){
  if(!idb){recoverDbConnection('missing');throw new Error('数据库连接已关闭')}
  try{return idb.transaction(store,mode).objectStore(store)}
  catch(e){if(isDbConnectionError(e))recoverDbConnection('transaction');throw e}
}
function reqP(r){return new Promise((res,rej)=>{r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}
async function getAllUser(store){
  const rows=await reqP(tx(store).getAll());
  const out=[];
  for(const row of rows){try{out.push(await openUserRecord(store,row))}catch(e){logDiag('warn','跳过无法读取的用户记录',{store,id:row&&row.id,message:e&&e.message||String(e)})}}
  return out;
}
async function getAllUserIndex(store,index,key){
  const rows=await reqP(tx(store).index(index).getAll(key));
  const out=[];
  for(const row of rows){try{out.push(await openUserRecord(store,row))}catch(e){logDiag('warn','跳过无法读取的用户记录',{store,id:row&&row.id,message:e&&e.message||String(e)})}}
  return out;
}
async function getOne(store,key){return openUserRecord(store,await reqP(tx(store).get(key)))}
// Notes are read when an article opens and when the study list renders. Load
// them once per session and invalidate on every write instead of fetching the
// whole notes store two or three times per article.
const notesCache={rows:null};
function invalidateNotesCache(){notesCache.rows=null}
async function allNotesCached(){
  if(notesCache.rows)return notesCache.rows;
  try{notesCache.rows=await getAllUser('notes')}catch(e){notesCache.rows=[]}
  return notesCache.rows;
}
async function saveOne(store,v){
  if(store==='notes')invalidateNotesCache();
  const sealed=await sealUserRecord(store,v);
  const result=await reqP(tx(store,'readwrite').put(sealed));
  if(store==='notes')invalidateNotesCache();
  return result;
}
// The long-term identity follows the same idea as the official app's own user data:
// language + key symbol + issue. The year is only needed to derive the content
// encryption key, so a new yearly edition of the same publication keeps the
// same notes/highlights instead of looking like a different publication.
function legacyIdFor(b){return [b.lang,b.symbol,b.year,b.issue||0].join('_')}
function keySymbolFor(b){
  const issue=Number(b.issue||0)||0;
  if(!issue)return String(b.symbol||'unknown');
  if(b.undatedSymbol)return String(b.undatedSymbol);
  // Old records/backups have no top-level UndatedSymbol, but they do keep the
  // manifest. Use its undated symbol when available.
  try{
    const mp=b.manifestRaw&&b.manifestRaw.publication;
    if(mp&&mp.undatedSymbol)return String(mp.undatedSymbol);
  }catch(e){}
  // Last resort: strip a trailing year and optional issue suffix
  // (《警》26, w26, mwb26.09 -> 《警》, w, mwb).
  const s=String(b.symbol||'unknown');
  return s.replace(/(?:19|20)?\d{2}(?:[.\-]\d+)?$/,'')||s;
}
function idFor(b){
  const parts=[String(b.lang??0),keySymbolFor(b)];
  const issue=Number(b.issue||0)||0;
  if(issue)parts.push(String(issue));
  return parts.join('_');
}
function shouldMigrateId(b){
  const old=String(b&&b.id);
  return old===legacyIdFor(b)&&old!==idFor(b);
}
