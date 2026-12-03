// Strip helpers: remove parsed bodies and assets once the original package is
// the source of truth (used by app lock and storage cleanup).
async function stripBookDocHtml(bookId){
  const meta=await getBookMeta(bookId);if(!meta)return 0;
  let recs=[];try{recs=await reqP(tx('bookDocs').index('byBook').getAll(bookId))}catch(e){return 0}
  const t=idb.transaction('bookDocs','readwrite'),store=t.objectStore('bookDocs');
  let changed=0;
  for(const rec of recs){
    if(rec.bibleChapter||!rec.html)continue;
    const {key,bookId:_b,gen,...doc}=rec;
    store.put({key,bookId:_b,gen,...doc,html:''});
    changed++;
  }
  await new Promise((res,rej)=>{t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('清理正文事务被中止'))});
  bookLoadCache.delete(String(bookId));
  return changed;
}

async function stripBookAuxHtml(bookId){
  const aux=await reqP(tx('bookAux').get(bookId));if(!aux)return 0;
  let changed=0;
  for(const e of aux.extracts||[]){if(e.html){e.html='';changed++}}
  for(const c of aux.commentaries||[]){if(c.html){c.html='';changed++}}
  for(const d of aux.datedTexts||[]){if(d.html){d.html='';changed++}}
  if(changed)await reqP(tx('bookAux','readwrite').put(aux));
  bookLoadCache.delete(String(bookId));
  return changed;
}

async function stripBibleContent(bookId){
  const aux=await reqP(tx('bookAux').get(bookId));if(!aux||!aux.bibleData)return 0;
  const data=aux.bibleData;
  // Split chapters are small encrypted per-chapter assets. Keeping them makes
  // scripture links fast even in source-first/locked mode; the package remains
  // the source of truth and the assets are still encrypted.
  if(data.split)return 0;
  let changed=0;
  for(const v of data.verseRows||[]){if(v.content){v.content=null;changed++}}
  for(const c of data.chapterRows||[]){if(c.content){c.content=null;changed++}}
  if(data.keyHex){data.keyHex='';changed++}
  if(data.ivHex){data.ivHex='';changed++}
  if(changed)await reqP(tx('bookAux','readwrite').put(aux));
  bookLoadCache.delete(String(bookId));
  return changed;
}

async function stripAssets(bookId){
  let removed=0;
  try{
    await new Promise((res,rej)=>{
      const t=idb.transaction('bookAssets','readwrite');
      const idx=t.objectStore('bookAssets').index('byBook');
      const req=idx.openCursor(IDBKeyRange.only(bookId));
      req.onsuccess=e=>{
        const c=e.target.result;
        if(!c){res();return}
        // Extract packs and split Bible chapters are on-demand bodies, not
        // images; the image cleanup action must not remove them.
        if(!String(c.value&&c.value.name||'').startsWith('extract/')&&!isBibleChapterAsset(c.value&&c.value.name)){t.objectStore('bookAssets').delete(c.primaryKey);removed++}
        c.continue();
      };
      req.onerror=()=>rej(req.error);
      t.onabort=()=>rej(t.error||new Error('清理资源事务被中止'));
    });
  }catch(e){return 0}
  if(removed)bookLoadCache.delete(String(bookId));
  return removed;
}

async function stripAllSourceBooks(){
  // Only books whose original package is (or will be) encrypted can lose their
  // parsed body. Legacy packages without a full JWPUB stay readable as-is.
  const metas=await allBooks();
  const map=await sourceRecordsMap();
  let books=0,docs=0,aux=0,bible=0,assets=0;
  for(const m of metas){
    const rec=map.get(String(m.id));
    if(!rec||!(rec.jwpub||rec.jwpubEnc))continue;
    books++;
    docs+=await stripBookDocHtml(m.id);
    aux+=await stripBookAuxHtml(m.id);
    bible+=await stripBibleContent(m.id);
    assets+=await stripAssets(m.id);
    if(!m.hasSource){try{await markBookSource(m.id,{name:m.sourceName||m.originalFilename||'',size:m.sourceSize||0})}catch(e){}}
  }
  closeSourceDbs();
  return {books,docs,aux,bible,assets};
}
