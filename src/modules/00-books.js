// Book metadata, split document/asset storage, loading and deletion.
// ---- split storage (v3) ----------------------------------------------------
// The v2 design kept every decrypted document, every media Blob, the raw
// SQLite file and the Bible verse blobs in a single `books` record. That made
// catalog rendering and every chapter navigation clone the whole publication.
// v3 keeps a small metadata record and stores documents/assets separately;
// the old `books` store is retained as a lightweight compatibility mirror.
async function getBookMeta(id){return openUserRecord('bookMeta',await reqP(tx('bookMeta').get(id)))}
async function allBooks(){
  if(allBooksCache)return allBooksCache;
  const endPerf=perfStart('读取书库列表');
  let bookCount=0;
  try{
    await ensureDatabase();
    await ensureMigrated();
    const metas=await reqP(tx('bookMeta').getAll());
    // Include any legacy record whose migration failed so the user can still
    // open it instead of it silently disappearing from the library.
    const map=new Map(metas.map(m=>[m.id,m]));
    try{const legacy=await reqP(tx('books').getAll());for(const b of legacy)if(!map.has(b.id))map.set(b.id,b)}catch(e){}
    // One damaged book must not take down every section. Skip the unreadable
    // record, keep the rest, and leave a diagnostic entry.
    const books=[];
    for(const meta of map.values()){
      try{books.push(await openUserRecord('bookMeta',meta))}
      catch(e){logDiag('warn','跳过无法读取的出版物元数据',{id:meta&&meta.id,message:e&&e.message||String(e)})}
    }
    allBooksCache=books;
    bookCount=books.length;
    return books;
  }finally{endPerf({books:bookCount})}
}
async function saveBookMeta(meta){
  if(!meta||meta.id===undefined)return;
  const sealed=await sealUserRecord('bookMeta',meta);
  const t=idb.transaction(['bookMeta','books'],'readwrite');
  t.objectStore('bookMeta').put(sealed);t.objectStore('books').put(sealed);
  await new Promise((res,rej)=>{t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('数据库事务被中止'))});
  if(allBooksCache){
    const i=allBooksCache.findIndex(b=>String(b&&b.id)===String(meta.id));
    if(i>=0)allBooksCache[i]={...allBooksCache[i],...meta};
    else allBooksCache.push({...meta});
  }
}
async function getBookAux(id,gen){
  const a=await reqP(tx('bookAux').get(id));
  if(!a)return null;
  if(gen!==undefined&&a.gen!==undefined&&a.gen!==gen)return null;
  const {id:_id,gen:_g,...rest}=a;
  return rest;
}
// Read one chapter's verse bodies, either from the split asset or from an
// older unsplit aux record. Returns encrypted Uint8Array content.
// Rebuild the per-chapter assets from the stored original package. This is the
// only way to recover Bibles whose local verse bodies were removed by an older
// source-first import. It keeps everything encrypted with the publication key.
// Cipher-first books (large index publications) keep Document.Content and
// Extract.Content encrypted in IndexedDB and decrypt only what is being read.
function bookContentKey(book){
  const ck=book&&book.contentKey;
  if(!ck||!ck.keyHex||!ck.ivHex)return null;
  return {key:bytesHex(ck.keyHex),iv:bytesHex(ck.ivHex)};
}
async function decryptBookCipher(book,blob){
  const ki=bookContentKey(book);
  if(!ki||!blob)return '';
  try{return (await decryptContentAny(bytes(blob),ki)).html||''}catch(e){return ''}
}
async function getBookAsset(bookId,gen,name){
  try{return await reqP(tx('bookAssets').get(`${bookId}:${gen}:${String(name)}`))}catch(e){return null}
}
async function putBookAssetRaw(bookId,gen,name,blob){
  const rec={key:`${bookId}:${gen}:${String(name)}`,bookId,gen,name:String(name),blob};
  await new Promise((res,rej)=>{
    const t=idb.transaction('bookAssets','readwrite');
    t.objectStore('bookAssets').put(rec);
    t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('保存参考摘录事务被中止'));
  });
}
async function deleteBookAssetsByGen(bookId,gen){
  try{
    let removed=0;
    await new Promise((res,rej)=>{
      const t=idb.transaction('bookAssets','readwrite');
      const idx=t.objectStore('bookAssets').index('byBook');
      const req=idx.openCursor(IDBKeyRange.only(bookId));
      req.onsuccess=e=>{
        const c=e.target.result;
        if(!c){res();return}
        if(c.value&&c.value.gen===gen){t.objectStore('bookAssets').delete(c.primaryKey);removed++}
        c.continue();
      };
      req.onerror=()=>rej(req.error);
      t.onabort=()=>rej(t.error||new Error('清理参考摘录事务被中止'));
    });
    return removed;
  }catch(e){return 0}
}
// Optional original-package storage. This keeps the original SQLite and the
// inner files so a JWPUB can be rebuilt without re-parsing or re-encrypting.
// It is off by default; the setting is read in the import path.
// Encryption state is kept in the small book metadata so rendering never has
// to read the (very large) source records just to draw a badge.
// Source-first books keep only document metadata in IndexedDB. The body is
// decrypted from the stored original package on demand and cached in memory.
// Resumable: the lock metadata is written first, then every record is sealed.
// Running this again simply skips what is already encrypted.
// Libraries locked by an earlier build still have readable file names in
// bookMeta and in the sources store. Seal them once after the first unlock.
// Only the flags and sizes are kept. Reading every package with getAll() held
// hundreds of megabytes of Blob handles at once, which made the page reload.
// Which books would still be readable in plaintext after the app lock is on.
// `reason` drives the home warning list: no original package, legacy package
// (inner zip only), package lost after a cleanup, or a plaintext package.

function buildBookMeta(book,gen,docs,assets){
  const {docs:_d,assets:_a,rawDatabase:_r,bibleData:_b,extracts:_e,commentaries:_c,datedTexts:_dt,verseIndex:_vi,extractIndex:_xi,contentKey:_ck,...rest}=book;
  let estimatedSize=0;
  if(docs)for(const d of docs)estimatedSize+=String(d.html||'').length*2+Number(d.cipher&&(d.cipher.byteLength||d.cipher.length)||0);
  if(assets)for(const a of assets)estimatedSize+=Number(a.blob&&a.blob.size||0);
  if(book.extractBytes)estimatedSize+=Number(book.extractBytes||0);
  if(book.bibleData&&Array.isArray(book.bibleData.verseRows))for(const v of book.bibleData.verseRows)estimatedSize+=Number(v.content&&(v.content.byteLength||v.content.length)||0);
  if(book.bibleData&&Array.isArray(book.bibleData.chapterRows))for(const c of book.bibleData.chapterRows)estimatedSize+=Number(c.content&&(c.content.byteLength||c.content.length)||0);
  if(book.bibleBodyBytes)estimatedSize+=Number(book.bibleBodyBytes||0);
  const dailyDocs=isDailyTextPublication(book)?(docs||[]).filter(d=>d&&d.datedText).map(d=>({id:d.id,title:d.title,dateOffset:Number(d.dateOffset),lastDateOffset:Number(d.lastDateOffset??d.dateOffset),datedText:true})):[];
  const extractLinks=(book.extracts||[]).map(e=>({id:e.id,link:e.link||'',sourceLink:e.sourceLink||'',sourceDocId:Number(e.sourceDocId||0),refSymbol:e.refSymbol||'',refEnglishSymbol:e.refEnglishSymbol||'',refDocId:Number(e.refDocId||0),refBegin:Number(e.refBegin||0),refEnd:Number(e.refEnd||0),refPublicationId:Number(e.refPublicationId||0),refIssue:Number(e.refIssue||0),refUndated:e.refUndated||'',refTitle:e.refTitle||'',beginPid:Number(e.beginPid||0),endPid:Number(e.endPid||0),caption:e.caption||''}));
  const commentaryIds=(book.commentaries||[]).map(c=>c.id);
  const extractsMissingHtml=(book.extracts||[]).filter(e=>!e.html).length;
  const bibleVersions=book.bibleData&&Array.isArray(book.bibleData.versionCodes)?book.bibleData.versionCodes:[];
  const verseIndexCount=Number(book.verseIndexCount||(book.verseIndex?Object.keys(book.verseIndex).length:0))||0;
  const extractCount=Number(book.extractCount||(book.extractIndex?Object.keys(book.extractIndex).length:0))||0;
  const bibleIndex=book.bibleData?{bookNames:book.bibleData.bookNames||{},chapterKeys:Object.keys(book.bibleData.chapterIndex||book.bibleData.chapters||{})}:(rest.bibleIndex||null);
  return {...rest,bibleIndex,id:book.id,gen,docCount:docs?docs.length:Number(rest.docCount||0),assetCount:assets?assets.length:Number(rest.assetCount||0),estimatedSize,dailyDocs,extractLinks,commentaryIds,hasBible:!!book.bibleData||!!rest.hasBible,hasExtracts:!!(book.extracts&&book.extracts.length)||!!rest.hasExtracts,extractsMissingHtml,hasCommentaries:!!(book.commentaries&&book.commentaries.length)||!!rest.hasCommentaries,hasDatedText:!!(dailyDocs.length)||!!rest.hasDatedText,bibleVersions,verseIndexCount,extractCount,extractBytes:Number(book.extractBytes||0),hasVerseIndex:!!verseIndexCount||!!rest.hasVerseIndex,derived:!!book.derived};
}
async function persistBook(book){
  if(!book||book.id===undefined)throw new Error('保存失败：缺少出版物 ID');
  const id=book.id;
  if(book.rawDatabase&&Array.isArray(book.extracts)&&book.extracts.some(e=>!e.html))book=await enrichLegacyExtracts(book);
  const gen=book.gen||book.importedAt||Date.now();
  const docs=Array.isArray(book.docs)?book.docs:null;
  const assets=Array.isArray(book.assets)?book.assets:null;
  // New imports (and old backups) bring whole-Bible verse bodies. Store them
  // as one asset per chapter and keep only the index in bookAux.
  let bibleSplit=null;
  if(book.bibleData&&!book.bibleData.split){
    const split=buildBibleChapterRecords(id,gen,book.bibleData);
    book={...book,bibleData:stripBibleDataForAux(book.bibleData,split.bodyBytes),bibleBodyBytes:split.bodyBytes};
    bibleSplit=split;
  }
  const hasAux=('bibleData'in book)||('extracts'in book)||('commentaries'in book)||('datedTexts'in book)||('verseIndex'in book)||('extractIndex'in book)||('contentKey'in book);
  const aux={id,gen,bibleData:book.bibleData??null,extracts:Array.isArray(book.extracts)?book.extracts:[],commentaries:Array.isArray(book.commentaries)?book.commentaries:[],datedTexts:Array.isArray(book.datedTexts)?book.datedTexts:[],verseIndex:book.verseIndex??null,extractIndex:book.extractIndex??null,contentKey:book.contentKey??null};
  const meta=buildBookMeta(book,gen,docs,assets);
  // Re-importing a publication must not silently reset the user's manual
  // category, favorite flag or usage counters.
  let previous=null;try{previous=await getBookMeta(id)}catch(e){}
  if(previous){
    if(previous.categorySource==='manual'||previous.categorySource==='legacy'||previous.categoryId){
      meta.categoryId=previous.categoryId||meta.categoryId;
      meta.categoryPath=previous.categoryPath||meta.categoryPath;
      meta.categorySource=previous.categorySource||'legacy';
    }
    if(meta.favorite===undefined&&previous.favorite!==undefined)meta.favorite=previous.favorite;
    if(meta.usageCount===undefined&&previous.usageCount!==undefined)meta.usageCount=previous.usageCount;
    if(meta.lastOpenedAt===undefined&&previous.lastOpenedAt!==undefined)meta.lastOpenedAt=previous.lastOpenedAt;
  }
  const stores=['books','bookMeta'];
  if(docs)stores.push('bookDocs');
  if(assets||(bibleSplit&&bibleSplit.records.length))stores.push('bookAssets');
  if(hasAux)stores.push('bookAux');
  const sealedMeta=await sealUserRecord('bookMeta',meta);
  const t=idb.transaction(stores,'readwrite');
  t.objectStore('bookMeta').put(sealedMeta);
  t.objectStore('books').put(sealedMeta);
  if(docs)docs.forEach((d,ord)=>{const docId=String(d.id);t.objectStore('bookDocs').put({key:`${id}:${gen}:${docId}`,bookId:id,gen,docId,mepsId:Number(d.mepsId||0),ord,...d});});
  if(assets)for(const a of assets){const name=String(a.name);t.objectStore('bookAssets').put({key:`${id}:${gen}:${name}`,bookId:id,gen,name,blob:a.blob});}
  if(bibleSplit)for(const rec of bibleSplit.records){
    const name=bibleChapterAssetName(rec.book,rec.chapter);
    t.objectStore('bookAssets').put({key:`${id}:${gen}:${name}`,bookId:id,gen,name,blob:packBibleChapterBlob(rec)});
  }
  if(hasAux)t.objectStore('bookAux').put(aux);
  await new Promise((res,rej)=>{t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('存储空间不足或数据库事务被中止'))});
  bookLoadCache.delete(String(id));
  try{await purgeOldGenerations(id,gen)}catch(e){console.warn('清理旧版本记录失败',e)}
  return meta;
}
async function saveBook(b){if(Array.isArray(b.docs)||Array.isArray(b.assets))return persistBook(b);return saveBookMeta({...b})}
async function loadBook(id,opts={}){
  const cacheKey=String(id);
  if(!opts.assets){
    const cached=bookLoadCache.get(cacheKey);
    if(cached){
      bookLoadCache.delete(cacheKey);bookLoadCache.set(cacheKey,cached);
      if(cached.book&&cached.book.bibleData)bibleCacheStats.hits++;
      return cached.book;
    }
  }
  const endPerf=perfStart('读取出版物数据',{bookId:id,from:sourceFirstEnabled()?'source':'local'});
  const metaRow=await getBookMeta(id);
  const legacy=await reqP(tx('books').get(id));
  const meta=metaRow||legacy;
  if(!meta){endPerf({ok:0});return null}
  // A legacy record that has not been migrated yet still carries its own
  // documents and media; use it as-is instead of returning an empty book.
  if(!metaRow&&legacy&&(Array.isArray(legacy.docs)||Array.isArray(legacy.assets))){endPerf({ok:0,from:'legacy'});return legacy}
  const gen=meta.gen;
  const docsRaw=await reqP(tx('bookDocs').index('byBook').getAll(id));
  const docs=docsRaw.filter(d=>gen===undefined||d.gen===undefined||d.gen===gen)
    .sort((a,b)=>{const av=a.ord!==undefined?a.ord:Number(a.id),bv=b.ord!==undefined?b.ord:Number(b.id);return (Number.isFinite(av)?av:0)-(Number.isFinite(bv)?bv:0)})
    .map(({key,bookId,gen,ord,...d})=>d);
  let assets=[];
  if(opts.assets){
    if(opts.skipExtractAssets){
      await new Promise((res,rej)=>{
        const t=idb.transaction('bookAssets','readonly');
        const idx=t.objectStore('bookAssets').index('byBook');
        const req=idx.openCursor(IDBKeyRange.only(id));
        req.onsuccess=e=>{
          const c=e.target.result;
          if(!c){res();return}
          const a=c.value;
          if((gen===undefined||a.gen===undefined||a.gen===gen)&&!String(a.name||'').startsWith('extract/'))assets.push({name:a.name,blob:a.blob});
          c.continue();
        };
        req.onerror=()=>rej(req.error);
      });
    }else{
      const assetsRaw=await reqP(tx('bookAssets').index('byBook').getAll(id));
      assets=assetsRaw.filter(a=>gen===undefined||a.gen===undefined||a.gen===gen).map(a=>({name:a.name,blob:a.blob}));
    }
  }
  const aux=await getBookAux(id,gen)||{};
  const book=normalizeDailyBook({...meta,docs,assets,...aux});
  // Small publications are cheap to keep whole; a large reference work only
  // caches the article being read (ContentCache), never the whole body.
  const rawDocBytes=(book.docs||[]).reduce((n,d)=>n+String(d.html||'').length*2+Number(d.cipher&&(d.cipher.byteLength||d.cipher.length)||0),0);
  const bible=book.bibleData||null;
  // Source-first mode reads bodies from the original package anyway, so a large
  // publication does not need its parsed copies in memory. Drop html/cipher for
  // big source-backed books; each article is fetched on demand into ContentCache.
  const dropBodies=!opts.assets&&!bible&&sourceFirstEnabled()&&sourceStateOf(meta)!=='none'&&!book.derived&&rawDocBytes>6*1024*1024;
  if(dropBodies){for(const d of book.docs||[]){if(d.html)d.html='';if(d.cipher)d.cipher=null}}
  const docBytes=dropBodies?0:rawDocBytes;
  // A Bible's aux holds the verse index, chapter bodies and margin references.
  // Count the real byte sizes so a stripped Bible is cached (one aux read per
  // session) while an unlocked one with all bodies still is not.
  let bibleBytes=0;
  if(bible){
    for(const v of bible.verseRows||[])bibleBytes+=64+Number(v.content&&(v.content.byteLength||v.content.length)||0);
    for(const c of bible.chapterRows||[])bibleBytes+=96+Number(c.content&&(c.content.byteLength||c.content.length)||0);
    bibleBytes+=Object.keys(bible.crossRefs||{}).length*110+Object.keys(bible.blockRefs||{}).length*110+Object.keys(bible.refs||{}).length*60;
  }
  const auxBytes=(book.extracts||[]).length*1500+(book.commentaries||[]).length*1500+Number(book.verseIndexCount||0)*45+Number(book.extractCount||0)*50+bibleBytes;
  const cacheBytes=docBytes+auxBytes;
  // A stripped Bible aux is a few megabytes and worth keeping for the whole
  // session; an unlocked one with every verse body is not. Give the Bible a
  // larger single-book ceiling but never more than half of the total budget.
  const perBookLimit=bible?Math.min(bookCacheLimit()/2,16*1024*1024):6*1024*1024;
  if(!opts.assets&&cacheBytes<=perBookLimit){
    if(bible)bibleCacheStats.reads++;
    bookLoadCache.set(cacheKey,{gen:book.gen,book,bytes:cacheBytes});
    let total=0;for(const e of bookLoadCache.values())total+=Number(e.bytes||0);
    while(bookLoadCache.size>BOOK_LOAD_CACHE_MAX||(total>bookCacheLimit()&&bookLoadCache.size>1)){
      const [oldKey,old]=bookLoadCache.entries().next().value;
      if(oldKey===cacheKey&&bookLoadCache.size===1)break;
      bookLoadCache.delete(oldKey);total-=Number(old&&old.bytes||0);
    }
  }
  endPerf({docs:(book.docs||[]).length,dropped:dropBodies?1:0});
  return book;
}
// Collect packaged media names referenced by a document, an extract or a
// popover. Loading only these keeps a 100MB Bible from materialising every
// image when one chapter is opened.
// v0.5.1 and earlier kept only extract metadata when a JWPUB was imported;
// the decrypted Extract.Content was not stored. If the legacy record still
// carries its raw SQLite database, rebuild the extract bodies from it.
// The Bible home only needs book names and chapter numbers. Existing imports
// have no compact index, so derive it once from the full aux and keep it in the
// small metadata record; later renders never load verse/chapter bodies.
async function loadBibleIndexBook(id){
  const meta=await getBookMeta(id)||await reqP(tx('books').get(id));
  if(!meta)return null;
  let idx=meta.bibleIndex;
  if(!idx){
    const aux=await getBookAux(id,meta.gen)||{};
    const data=aux.bibleData||{};
    idx={bookNames:data.bookNames||{},chapterKeys:Object.keys(data.chapterIndex||data.chapters||{})};
    try{const row=await getBookMeta(id);if(row){row.bibleIndex=idx;await saveBookMeta(row)}}catch(e){}
  }
  const chapterIndex={};const chapters={};
  for(const k of idx.chapterKeys||[]){chapterIndex[k]=0;chapters[k]={}}
  return {...meta,bibleData:{bookNames:idx.bookNames||{},chapterIndex,chapters},bibleStructure:meta.bibleStructure||null};
}
async function loadBookAuxOnly(id){
  const meta=await getBookMeta(id)||await reqP(tx('books').get(id));
  if(!meta)return null;
  const aux=await getBookAux(id,meta.gen)||{};
  return {...meta,...aux};
}
async function findDocsByMeps(mepsId){return reqP(tx('bookDocs').index('byMeps').getAll(Number(mepsId)))}
async function getBookDoc(bookId,docId){
  const meta=await getBookMeta(bookId);
  if(!meta)return null;
  try{const rec=await reqP(tx('bookDocs').get(`${bookId}:${meta.gen}:${String(docId)}`));if(rec){const {key,bookId:_b,gen,...doc}=rec;return doc;}}catch(e){}
  // Legacy key layout: scan one record at a time instead of loading every
  // document of the book into memory just to find one id.
  try{
    const rec=await new Promise((res,rej)=>{
      const t=idb.transaction('bookDocs','readonly');
      const req=t.objectStore('bookDocs').index('byBook').openCursor(IDBKeyRange.only(bookId));
      req.onsuccess=e=>{const c=e.target.result;if(!c){res(null);return}if(String(c.value&&c.value.docId)===String(docId)){res(c.value);return}c.continue()};
      req.onerror=()=>rej(req.error);
    });
    if(rec){const {key,bookId:_b,gen,...doc}=rec;return doc}
  }catch(e){}
  return null;
}

async function touchedBookMeta(book,patch){
  if(!book||book.id===undefined)return;
  const meta=await getBookMeta(book.id);
  if(!meta)return;
  Object.assign(meta,patch||{});Object.assign(book,patch||{});
  await saveBookMeta(meta);
}
// Remove document/asset generations no longer referenced by the current book,
// plus records left behind by deleted books or failed imports. Runs after an
// import and from the More → settings repair button.
async function cleanupOrphanedData(){
  await ensureDatabase();
  const metas=await reqP(tx('bookMeta').getAll());
  const map=new Map(metas.map(m=>[String(m.id),m]));
  try{const legacy=await reqP(tx('books').getAll());for(const b of legacy)if(!map.has(String(b.id)))map.set(String(b.id),b)}catch(e){}
  const ids=new Set(map.keys());
  const genOf=id=>String((map.get(id)&&map.get(id).gen)??'');
  let removed=0;
  const cleanStore=name=>new Promise((res,rej)=>{
    const t=idb.transaction(name,'readwrite');
    const req=t.objectStore(name).openCursor();
    req.onsuccess=e=>{
      const c=e.target.result;if(!c)return;
      const rec=c.value||{},id=String(rec.bookId||'');
      const keep=ids.has(id)&&String(rec.gen??'')===genOf(id);
      if(!keep){t.objectStore(name).delete(c.primaryKey);removed++}
      c.continue();
    };
    t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('清理旧数据事务被中止'));
  });
  await cleanStore('bookDocs');
  await cleanStore('bookAssets');
  await new Promise((res,rej)=>{
    const t=idb.transaction('bookAux','readwrite');
    const req=t.objectStore('bookAux').openCursor();
    req.onsuccess=e=>{const c=e.target.result;if(!c)return;if(!ids.has(String((c.value||{}).id||''))){t.objectStore('bookAux').delete(c.primaryKey);removed++}c.continue()};
    t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('清理辅助数据事务被中止'));
  });
  try{
    const db=await openSourceDB();
    const keys=await reqP(db.transaction('sources','readonly').objectStore('sources').getAllKeys());
    await new Promise((res,rej)=>{
      const t=db.transaction('sources','readwrite');
      for(const id of keys)if(!ids.has(String(id))){t.objectStore('sources').delete(id);removed++}
      t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('清理原始包事务被中止'));
    });
  }catch(e){logDiag('warn','清理原始包库失败',{message:e&&e.message||String(e)})}
  bookLoadCache.clear();
  try{closeSourceDbs()}catch(e){}
  return removed;
}
function deleteBookData(bookId){
  bookLoadCache.delete(String(bookId));
  if(allBooksCache)allBooksCache=allBooksCache.filter(b=>String(b&&b.id)!==String(bookId));
  return new Promise((res,rej)=>{
    const t=idb.transaction(['bookDocs','bookAssets'],'readwrite');
    const del=name=>{const idx=t.objectStore(name).index('byBook');const r=idx.openKeyCursor(IDBKeyRange.only(bookId));r.onsuccess=e=>{const c=e.target.result;if(c){t.objectStore(name).delete(c.primaryKey);c.continue();}};};
    del('bookDocs');del('bookAssets');
    t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('删除事务被中止'));
  });
}
// Remove a publication that failed to import completely (books, metadata and
// split stores) so a locked library never keeps a body without its package.
async function deleteBookRecord(bookId){
  try{await deleteBookData(bookId)}catch(e){}
  await new Promise((res,rej)=>{
    const t=idb.transaction(['books','bookMeta','bookAux'],'readwrite');
    t.objectStore('books').delete(bookId);t.objectStore('bookMeta').delete(bookId);t.objectStore('bookAux').delete(bookId);
    t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('删除事务被中止'));
  });
  bookLoadCache.delete(String(bookId));
  if(allBooksCache)allBooksCache=allBooksCache.filter(b=>String(b&&b.id)!==String(bookId));
}
// Re-importing a publication creates a new generation. Remove older document
// and asset generations only after the new transaction has committed.
function purgeOldGenerations(bookId,keepGen){
  return new Promise((res,rej)=>{
    const t=idb.transaction(['bookDocs','bookAssets'],'readwrite');
    const purge=name=>{const idx=t.objectStore(name).index('byBook');const r=idx.openCursor(IDBKeyRange.only(bookId));r.onsuccess=e=>{const c=e.target.result;if(c){if(c.value&&c.value.gen!==keepGen)t.objectStore(name).delete(c.primaryKey);c.continue();}};};
    purge('bookDocs');purge('bookAssets');
    t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('清理旧版本事务被中止'));
  });
}
