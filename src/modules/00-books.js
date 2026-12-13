// Book metadata, split document/asset storage and persistence.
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
async function putBookAssetRaw(bookId,gen,name,blob,extra){
  const rec={key:`${bookId}:${gen}:${String(name)}`,bookId,gen,name:String(name),blob,...(extra||{})};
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
async function deleteBookGenRecords(bookId,gen){
  try{
    await new Promise((res,rej)=>{
      const t=idb.transaction(['bookDocs','bookAssets'],'readwrite');
      for(const name of ['bookDocs','bookAssets']){
        const idx=t.objectStore(name).index('byBook');
        const req=idx.openCursor(IDBKeyRange.only(bookId));
        req.onsuccess=e=>{const c=e.target.result;if(!c)return;if(c.value&&c.value.gen===gen)t.objectStore(name).delete(c.primaryKey);c.continue()};
      }
      t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('清理导入残留事务被中止'));
    });
    const aux=await reqP(tx('bookAux').get(bookId));
    if(aux&&aux.gen===gen)await reqP(tx('bookAux','readwrite').delete(bookId));
  }catch(e){}
}
function parsedImportSaveOptions(book,sourceSaved,sourceSize){
  const backed=!!(sourceSaved&&book&&!book.isIndex&&(book.bibleData||Number(sourceSize||0)>50*1024*1024));
  return {sourceBacked:backed,sourceBackedBible:backed&&!!(book&&book.bibleData)};
}
async function persistBook(book,opts={}){
  if(!book||book.id===undefined)throw new Error('保存失败：缺少出版物 ID');
  const id=book.id;
  if(book.rawDatabase&&Array.isArray(book.extracts)&&book.extracts.some(e=>!e.html))book=await enrichLegacyExtracts(book);
  const gen=book.gen||book.importedAt||Date.now();
  let docs=Array.isArray(book.docs)?book.docs:null;
  let assets=Array.isArray(book.assets)?book.assets:null;
  const sourceBacked=!!(opts&&opts.sourceBacked);
  if(sourceBacked){
    if(docs)docs=docs.map(d=>({...d,html:'',rawHtml:'',cipher:null}));
    // Source-backed books read images and fonts straight from the original
    // package (loadAssetsForHtml). Storing a second copy doubled import memory
    // and device usage, so do not keep packaged assets for them.
    assets=null;
    if(Array.isArray(book.extracts))book={...book,extracts:book.extracts.map(({html,content,cipher,...e})=>e)};
    if(Array.isArray(book.commentaries))book={...book,commentaries:book.commentaries.map(({html,content,cipher,...c})=>c)};
    if(Array.isArray(book.datedTexts))book={...book,datedTexts:book.datedTexts.map(({html,content,...d})=>d)};
    book={...book,sourceBacked:true,extractBytes:0};
  }
  // New imports (and old backups) bring whole-Bible verse bodies. Store them
  // as one asset per chapter and keep only the index in bookAux.
  let bibleSplit=null;
  if(book.bibleData&&!book.bibleData.split){
    if(opts&&opts.sourceBackedBible){
      // The complete JWPUB is already stored for sharing. Keep only the
      // navigation index here and read chapters from that package, instead of
      // Base64-packing 1,000+ chapter blobs during import.
      book={...book,bibleData:{...stripBibleDataForAux(book.bibleData,0),sourceOnly:true}};
    }else{
      const split=buildBibleChapterRecords(id,gen,book.bibleData);
      book={...book,bibleData:stripBibleDataForAux(book.bibleData,split.bodyBytes),bibleBodyBytes:split.bodyBytes};
      bibleSplit=split;
    }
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
  const sealedMeta=await sealUserRecord('bookMeta',meta);
  // Documents are flushed by bytes as well as by count: a few huge articles
  // must not sit in the trans-action queue, and a low-memory device flushes
  // earlier while a roomy one keeps the transaction count low.
  let DOC_BATCH_BYTES=4*1024*1024;
  try{const mb=memoryBudget();DOC_BATCH_BYTES=Math.max(1024*1024,Number(mb.docBatchBytes)||DOC_BATCH_BYTES)}catch(e){}
  const DOC_BATCH=32,ASSET_BATCH_BYTES=8*1024*1024,ASSET_BATCH_MAX=24;
  const writeDocsBatch=async list=>{
    if(!list.length)return;
    await new Promise((res,rej)=>{
      const t=idb.transaction('bookDocs','readwrite'),s=t.objectStore('bookDocs');
      for(const r of list)s.put(r);
      t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('保存正文事务被中止'));
    });
    await tick();
  };
  const writeAssetBatch=async list=>{
    if(!list.length)return;
    await new Promise((res,rej)=>{
      const t=idb.transaction('bookAssets','readwrite'),s=t.objectStore('bookAssets');
      for(const r of list)s.put(r);
      t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('保存图片事务被中止'));
    });
    await tick();
  };
  try{
    if(docs){
      let i=0;
      while(i<docs.length){
        if(typeof importCancelled==='function'&&importCancelled(id))throw importCancelledError();
        const list=[];let bytes=0,j=i;
        while(j<docs.length&&list.length<DOC_BATCH){
          const d=docs[j],docId=String(d.id);
          list.push({key:`${id}:${gen}:${docId}`,bookId:id,gen,docId,mepsId:Number(d.mepsId||0),ord:j,...d});
          bytes+=String(d.html||d.rawHtml||'').length*2+Number(d.cipher&&(d.cipher.byteLength||d.cipher.length)||0);
          j++;
          if(bytes>=DOC_BATCH_BYTES)break;
        }
        await writeDocsBatch(list);
        i=j;
      }
    }
    let assetQueue=[],assetBytes=0;
    const flushAssets=async()=>{if(!assetQueue.length)return;const q=assetQueue;assetQueue=[];assetBytes=0;await writeAssetBatch(q)};
    if(assets)for(const a of assets){
      if(typeof importCancelled==='function'&&importCancelled(id))throw importCancelledError();
      const name=String(a.name),size=Number(a.blob&&a.blob.size||0);
      assetQueue.push({key:`${id}:${gen}:${name}`,bookId:id,gen,name,blob:a.blob});
      assetBytes+=size;
      if(assetQueue.length>=ASSET_BATCH_MAX||assetBytes>=ASSET_BATCH_BYTES)await flushAssets();
    }
    if(bibleSplit)for(const rec of bibleSplit.records){
      const name=bibleChapterAssetName(rec.book,rec.chapter),blob=packBibleChapterBlob(rec);
      assetQueue.push({key:`${id}:${gen}:${name}`,bookId:id,gen,name,blob});
      assetBytes+=Number(blob.size||0);
      if(assetQueue.length>=ASSET_BATCH_MAX||assetBytes>=ASSET_BATCH_BYTES)await flushAssets();
    }
    await flushAssets();
    if(typeof importCancelled==='function'&&importCancelled(id))throw importCancelledError();
    const stores=['books','bookMeta'];
    if(hasAux)stores.push('bookAux');
    const t=idb.transaction(stores,'readwrite');
    t.objectStore('bookMeta').put(sealedMeta);
    t.objectStore('books').put(sealedMeta);
    if(hasAux)t.objectStore('bookAux').put(aux);
    await new Promise((res,rej)=>{t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('存储空间不足或数据库事务被中止'))});
    await tick();
    if(allBooksCache){
      const i=allBooksCache.findIndex(b=>String(b&&b.id)===String(meta.id));
      if(i>=0)allBooksCache[i]={...allBooksCache[i],...meta};
      else allBooksCache.push({...meta});
    }
  }catch(err){
    await deleteBookGenRecords(id,gen);
    throw err;
  }
  bookLoadCache.delete(String(id));
  try{await purgeOldGenerations(id,gen)}catch(e){console.warn('清理旧版本记录失败',e)}
  return meta;
}
async function saveBook(b,opts){if(Array.isArray(b.docs)||Array.isArray(b.assets))return persistBook(b,opts);return saveBookMeta({...b})}
