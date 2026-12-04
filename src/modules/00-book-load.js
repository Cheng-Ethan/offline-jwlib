// Load a publication, its Bible index, aux data and documents.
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

// Backup helper for source-backed books: keep navigation metadata and one
// record per document, but never the document body or media. The reader can
// fetch each body from the stored JWPUB on demand, so restore does not need to
// run the whole importer again.
async function loadBookMetadataForSource(id){
  const meta=await getBookMeta(id)||await reqP(tx('books').get(id));
  if(!meta)return null;
  const gen=meta.gen;
  const docs=[];
  await new Promise((res,rej)=>{
    const t=idb.transaction('bookDocs','readonly');
    const idx=t.objectStore('bookDocs').index('byBook');
    const req=idx.openCursor(IDBKeyRange.only(id));
    req.onsuccess=e=>{
      const c=e.target.result;if(!c){res();return}
      const v=c.value||{};
      if(gen===undefined||v.gen===undefined||v.gen===gen){
        const {key,bookId,gen:g,html,cipher,content,rawHtml,...rest}=v;
        docs.push(rest);
      }
      c.continue();
    };
    req.onerror=()=>rej(req.error);
  });
  docs.sort((a,b)=>{const av=a.ord!==undefined?a.ord:Number(a.id),bv=b.ord!==undefined?b.ord:Number(b.id);return (Number.isFinite(av)?av:0)-(Number.isFinite(bv)?bv:0)});
  let aux=null;
  if(!meta.hasBible&&!meta.bibleIndex){try{aux=await getBookAux(id,gen)}catch(e){}}
  if(aux){
    const light={};
    if(Array.isArray(aux.extracts))light.extracts=aux.extracts.map(({html,content,cipher,...e})=>e);
    if(Array.isArray(aux.commentaries))light.commentaries=aux.commentaries.map(({html,content,cipher,...c})=>c);
    if(Array.isArray(aux.datedTexts))light.datedTexts=aux.datedTexts;
    aux=Object.keys(light).length?light:null;
  }
  return {meta,docs,aux};
}
