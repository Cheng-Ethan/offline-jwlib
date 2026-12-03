// Original JWPUB storage and the on-demand source read path.
// Also owns the "strip bodies after import" helpers used by the lock mode.
function keepSourceEnabled(){try{if(lockEnabled())return true;const v=localStorage.getItem('offlineLibraryKeepSource');return v===null?true:v==='1'}catch(e){return true}}

function setKeepSource(on){try{localStorage.setItem('offlineLibraryKeepSource',lockEnabled()?'1':(on?'1':'0'))}catch(e){}}

// Original packages live in a separate IndexedDB so the main library stays at
// DB v5 and a 1.0.0 HTML can still open it after a 2.0 alpha test.
const SOURCE_DB_NAME='OfflineJwLibrarySources',SOURCE_DB_VERSION=1;
let sourceDbPromise=null;

function openSourceDB(){
  if(sourceDbPromise)return sourceDbPromise;
  sourceDbPromise=new Promise((res,rej)=>{
    let settled=false;
    const fail=e=>{sourceDbPromise=null;if(!settled){settled=true;rej(e)}};
    const req=indexedDB.open(SOURCE_DB_NAME,SOURCE_DB_VERSION);
    req.onupgradeneeded=()=>{const d=req.result;if(!d.objectStoreNames.contains('sources'))d.createObjectStore('sources',{keyPath:'id'});};
    req.onsuccess=()=>{
      const d=req.result;
      // If another page upgrades or the container closes the connection, drop
      // the cached promise so the next save can open a fresh one.
      d.onversionchange=()=>{try{d.close()}catch(e){};sourceDbPromise=null};
      d.onclose=()=>{sourceDbPromise=null};
      if(!settled){settled=true;res(d)}
    };
    req.onerror=()=>fail(req.error);
    req.onblocked=()=>fail(new Error('原始包数据库被其他页面占用'));
  });
  return sourceDbPromise;
}

async function getBookSource(id){
  const db=await openSourceDB();
  const rec=await reqP(db.transaction('sources','readonly').objectStore('sources').get(id));
  if(!rec)return null;
  await persistSourceState(id,sourceStateOfRecord(rec));
  const name=typeof rec.name==='string'?await openVaultString(rec.name,'source:'+id):rec.name;
  if(rec.jwpubEnc){
    if(!vaultKey)throw new Error('应用锁未解锁，无法读取原始包。');
    const bytes=await decryptVaultBytes(rec.jwpubEnc,'source:'+id);
    const out={...rec,name,jwpub:new Blob([bytes],{type:'application/octet-stream'}),importedAt:rec.importedAt||Date.now()};
    delete out.jwpubEnc;
    return out;
  }
  return name===rec.name?rec:{...rec,name};
}

async function saveBookSource(id,source){
  if(!id||!source)return null;
  // Store the exact file the user imported. Exporting these bytes unchanged is
  // the only way to guarantee the outer ZIP matches the original JWPUB.
  const jwpub=source.jwpub instanceof Blob?source.jwpub:(source.file instanceof Blob?source.file:(source.bytes?new Blob([source.bytes]):null));
  if(!jwpub&&!source.innerZip&&!source.db)return null;
  // While the lock is on, a package must never be stored as readable plaintext.
  // A missing key here means the app locked mid-import; fail loudly instead.
  if(lockEnabled()&&!vaultKey)throw new Error('应用锁已锁定，无法保存原始包。请解锁后重新导入。');
  let rec=null;
  const name=source.name||`${id}.jwpub`;
  if(jwpub){
    const base={id,name,size:Number(source.size||0)||jwpub.size,importedAt:source.importedAt||Date.now()};
    if(vaultKey){
      const bytes=new Uint8Array(await jwpub.arrayBuffer());
      rec={...base,name:await sealVaultString(name,'source:'+id),jwpubEnc:await encryptVaultBytes(bytes,'source:'+id)};
    }else{
      rec={...base,jwpub};
    }
  }else{
    if(vaultKey)throw new Error('这份原始包是旧格式，请重新导入后再启用应用锁。');
    const manifestBytes=source.manifestBytes instanceof Blob?new Uint8Array(await source.manifestBytes.arrayBuffer()):source.manifestBytes;
    const innerZipBlob=source.innerZip instanceof Blob?source.innerZip:source.innerZip?new Blob([source.innerZip]):null;
    const dbBlob=source.db instanceof Blob?source.db:(source.dbBytes||source.db)?new Blob([source.dbBytes||source.db]):null;
    const files=(source.files||[]).map(f=>({name:f.name,blob:f.blob instanceof Blob?f.blob:new Blob([f.blob])}));
    const payloadSize=innerZipBlob?innerZipBlob.size:(dbBlob?dbBlob.size:0)+files.reduce((n,f)=>n+Number(f.blob&&f.blob.size||0),0);
    const size=Number(source.size||0)||payloadSize+Number(manifestBytes&&manifestBytes.byteLength||0);
    rec={id,name,size,dbName:source.dbName||'publication.db',innerZip:innerZipBlob,manifestBytes,outerFiles:source.outerFiles||[],importedAt:source.importedAt||Date.now()};
    if(!innerZipBlob){if(dbBlob)rec.db=dbBlob;rec.files=files}
  }
  const write=async()=>{
    const db=await openSourceDB();
    await new Promise((res,rej)=>{
      const t=db.transaction('sources','readwrite');
      t.objectStore('sources').put(rec);
      t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('原始包保存事务被中止'));
    });
  };
  try{await write()}
  catch(e){
    // A connection closed by the container is retryable; a quota error is not.
    if(/closing|InvalidState|数据库被其他页面占用|connection/i.test(String(e&&e.name||'')+' '+String(e&&e.message||''))){
      sourceDbPromise=null;
      await new Promise(r=>setTimeout(r,300));
      await write();
    }else throw e;
  }
  // Metadata stores the readable file name; the sources store keeps the sealed one.
  const state=sourceStateOfRecord(rec);
  await markBookSource(id,{name,size:rec.size,state});
  lockSourceState.set(String(id),state);
  return rec;
}

async function markBookSource(id,source){
  const meta=await getBookMeta(id);if(!meta)return;
  if(source){
    meta.hasSource=true;
    if(source.name!==undefined)meta.sourceName=source.name||'';
    if(source.size!==undefined)meta.sourceSize=Number(source.size||0);
    if(source.state)meta.sourceState=source.state;
  }else{
    meta.hasSource=false;meta.sourceName='';meta.sourceSize=0;meta.sourceState='none';
  }
  bookLoadCache.delete(String(id));
  await saveBookMeta(meta);
}

function sourceStateOf(meta){
  if(!meta)return '';
  if(meta.sourceState)return meta.sourceState;
  return meta.hasSource?'unknown':'none';
}

function sourceStateOfRecord(rec){
  return rec?(rec.jwpubEnc?'encrypted':(rec.jwpub?'plaintext':(rec.innerZip||rec.db?'legacy':'none'))):'none';
}

async function persistSourceState(id,state){
  try{
    const meta=await getBookMeta(id);
    if(!meta||meta.sourceState===state)return;
    meta.sourceState=state;
    if(state==='none')meta.hasSource=false;
    await saveBookMeta(meta);
  }catch(e){}
}

async function deleteBookSource(id){
  let deleted=false;
  try{
    const db=await openSourceDB();
    await new Promise((res,rej)=>{const t=db.transaction('sources','readwrite');t.objectStore('sources').delete(id);t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('原始包删除事务被中止'))});
    deleted=true;
  }catch(e){}
  lockSourceState.delete(String(id));
  if(deleted)await markBookSource(id,null);
}

async function countBookSources(){
  try{const metas=await allBooks();return metas.filter(m=>m.hasSource).length}catch(e){return 0}
}

async function bookSourceTotalBytes(){
  try{const metas=await allBooks();return metas.reduce((n,m)=>n+(m.hasSource?Number(m.sourceSize||0):0),0)}catch(e){return 0}
}

// Experimental 2.0 read path: open the stored original JWPUB, query SQLite on
// demand and decrypt one document. Parsed data remains the fallback.
const sourceDbCache=new Map(),sourceAssetCache=new Map();
const SOURCE_DB_CACHE_MAX=1,SOURCE_ASSET_CACHE_MAX=16;
// Decoded article/chapter bodies. 2Q: first read goes to "probation"; a second
// read promotes it to "protected", so often-read chapters survive while a
// one-off lookup is evicted first. Eviction is by bytes, not item count.
const CONTENT_CACHE_LIMIT=(typeof window!=='undefined'&&window.innerWidth>=1100?64:32)*1024*1024;
class ContentCache{
  constructor(limit){this.limit=limit;this.probation=new Map();this.protected=new Map();this.bytes=0;this.hits=0;this.misses=0;this.evictions=0}
  _b(v){return String(v||'').length*2+96}
  has(k){return this.protected.has(k)||this.probation.has(k)}
  get(k){
    if(this.protected.has(k)){const e=this.protected.get(k);this.protected.delete(k);this.protected.set(k,e);this.hits++;return e.v}
    if(this.probation.has(k)){const e=this.probation.get(k);this.probation.delete(k);this.protected.set(k,e);this.hits++;return e.v}
    this.misses++;return undefined
  }
  set(k,v){
    if(this.has(k)){const q=this.protected.has(k)?this.protected:this.probation;const e=q.get(k);this.bytes-=e.b;e.v=v;e.b=this._b(v);this.bytes+=e.b;q.delete(k);q.set(k,e);return}
    const e={v,b:this._b(v)};this.probation.set(k,e);this.bytes+=e.b;this._trim()
  }
  delete(k){for(const q of [this.probation,this.protected]){const e=q.get(k);if(e){q.delete(k);this.bytes-=e.b;return true}}return false}
  clear(){this.probation.clear();this.protected.clear();this.bytes=0}
  _trim(){
    while(this.bytes>this.limit){
      const q=this.probation.size?this.probation:this.protected;
      const first=q.keys().next();if(first.done)break;
      const e=q.get(first.value);q.delete(first.value);this.bytes-=e.b;this.evictions++;
    }
  }
  get size(){return this.probation.size+this.protected.size}
  stats(){return {entries:this.size,probation:this.probation.size,protected:this.protected.size,bytes:this.bytes,limit:this.limit,hits:this.hits,misses:this.misses,evictions:this.evictions}}
}
const sourceDocCache=new ContentCache(CONTENT_CACHE_LIMIT);

function sourceReadEnabled(){try{return localStorage.getItem('offlineLibrarySourceRead')==='1'}catch(e){return false}}

function setSourceRead(on){try{localStorage.setItem('offlineLibrarySourceRead',on?'1':'0')}catch(e){}}

function sourceFirstEnabled(){try{return lockEnabled()||localStorage.getItem('offlineLibrarySourceFirst')==='1'}catch(e){return false}}

function setSourceFirst(on){try{localStorage.setItem('offlineLibrarySourceFirst',lockEnabled()?'1':(on?'1':'0'))}catch(e){}}

async function ensureDocHtml(book,doc){
  if(!book||!doc)return '';
  if(doc.html)return doc.html;
  if(doc.cipher){
    // Cipher-first publications decrypt one article at a time. Keep the result
    // in the bounded body cache instead of pinning it to the in-memory doc, so
    // browsing many articles cannot grow past the cache budget.
    const cacheKey=String(book.id)+':'+String(doc.id);
    if(sourceDocCache.has(cacheKey))return sourceDocCache.get(cacheKey);
    const html=await decryptBookCipher(book,doc.cipher);
    if(html){sourceDocCache.set(cacheKey,html);return html}
  }
  if(doc.bibleChapter)return '';
  if(doc.datedText){
    try{const html=await sourceDatedTextHtml(book.id,doc.datedTextId);if(html){doc.html=html;return html}}catch(e){}
    return '';
  }
  try{const html=await sourceDocHtml(book.id,doc.id);if(html){doc.html=html;return html}}catch(e){}
  return '';
}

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

function sourcePubMeta(db){
  const p=rows(db,'Publication')[0]||{};
  return {
    lang:Number(pick(p,['MepsLanguageIndex','LanguageIndex','Language'],0)),
    symbol:String(pick(p,['Symbol','PublicationSymbol'],'unknown')),
    year:Number(pick(p,['Year'],0)),
    issue:Number(pick(p,['IssueTagNumber','IssueNumber'],0))
  };
}

async function openBookSourceDb(bookId){
  const key=String(bookId);
  const cached=sourceDbCache.get(key);
  if(cached){sourceDbCache.delete(key);sourceDbCache.set(key,cached);return cached}
  const endPerf=perfStart('打开原始包',{bookId});
  try{
    // Close the previous package before building the next one. Keeping both
    // SQLite databases alive at once doubles peak memory, which is what makes
    // a large Bible kill the page on a phone.
    while(sourceDbCache.size>=SOURCE_DB_CACHE_MAX){
      const [oldKey,old]=sourceDbCache.entries().next().value;
      try{old.db.close()}catch(e){}
      sourceDbCache.delete(oldKey);
    }
    const rec=await getBookSource(bookId);
    if(!rec)throw new Error('没有保存原始包');
    let inner=null,innerBytes=null,manifest={},dbBytes=null;
    if(rec.jwpub){
      // JSZip reads the Blob itself, so the encrypted package is not copied
      // into an extra ArrayBuffer first.
      const outer=await JSZip.loadAsync(rec.jwpub);
      const contents=outer.file('contents');
      if(!contents)throw new Error('原始包缺少 contents');
      innerBytes=await contents.async('uint8array');
      const mf=outer.file('manifest.json');
      if(mf){try{manifest=JSON.parse(new TextDecoder('utf-8').decode(await mf.async('uint8array')))}catch(e){}}
    }else if(rec.innerZip){
      inner=await JSZip.loadAsync(rec.innerZip);
      if(rec.manifestBytes){try{manifest=JSON.parse(new TextDecoder('utf-8').decode(rec.manifestBytes))}catch(e){}}
    }else if(rec.db){
      dbBytes=await rec.db.arrayBuffer();
    }
    if(!dbBytes){
      if(!inner){
        if(!innerBytes)throw new Error('原始包缺少 SQLite');
        inner=await JSZip.loadAsync(new Uint8Array(innerBytes));
        innerBytes=null;
      }
      const preferred=manifest.publication&&manifest.publication.fileName;
      let dbEntry=preferred?inner.file(preferred):null;
      if(!dbEntry){for(const [name,entry] of Object.entries(inner.files)){if(!entry.dir&&/\.(db|sqlite|sqlite3)$/i.test(name)){dbEntry=entry;break}}}
      if(!dbEntry)throw new Error('原始包内没有数据库文件');
      dbBytes=await dbEntry.async('uint8array');
    }
    SQL=SQL||await initSqlJs();
    const db=new SQL.Database(dbBytes);
    dbBytes=null;
    const pub=sourcePubMeta(db);
    const ki=await keyIv(pub);
    const assetIndex=new Map();
    if(inner)for(const name of Object.keys(inner.files)){if(!inner.files[name].dir)assetIndex.set(resourceKey(name),name)}
    const entry={db,ki,bookId:key,inner,assetIndex};
    sourceDbCache.set(key,entry);
    while(sourceDbCache.size>SOURCE_DB_CACHE_MAX){
      const [oldKey,old]=sourceDbCache.entries().next().value;
      try{old.db.close()}catch(e){}
      sourceDbCache.delete(oldKey);
    }
    return entry;
  }finally{endPerf()}
}

async function sourceDocHtml(bookId,docId){
  const cacheKey=String(bookId)+':'+String(docId);
  if(sourceDocCache.has(cacheKey)){
    return sourceDocCache.get(cacheKey);
  }
  const endPerf=perfStart('原始包取正文',{bookId,docId,from:'doc'});
  const {db,ki}=await openBookSourceDb(bookId);
  const target=normId(docId);
  let row=sourceRowById(db,'Document',['DocumentId','Id','RowId'],target);
  if(!row&&!sourceColumn(db,'Document',['DocumentId','Id','RowId']))row=rows(db,'Document').find(r=>normId(pick(r,['DocumentId','Id','RowId'],''))===target);
  if(!row){endPerf({ok:0});return ''}
  const blob=bytes(pick(row,['Content'],null));
  if(!blob){endPerf({ok:0});return ''}
  const decoded=await decryptContentAny(blob,ki);
  sourceDocCache.set(cacheKey,decoded.html);
  endPerf({ok:1});
  return decoded.html;
}

async function sourceExtractHtml(bookId,extractId){
  const id=normId(extractId);
  const cacheKey=`extract:${bookId}:${id}`;
  if(sourceDocCache.has(cacheKey)){
    return sourceDocCache.get(cacheKey);
  }
  const {db,ki}=await openBookSourceDb(bookId);
  let row=sourceRowById(db,'Extract',['ExtractId','Id'],id);
  if(!row&&!sourceColumn(db,'Extract',['ExtractId','Id']))row=rows(db,'Extract').find(r=>normId(pick(r,['ExtractId','Id'],''))===id);
  if(!row)return '';
  const blob=bytes(pick(row,['Content'],null));
  if(!blob)return '';
  const html=(await decryptContentAny(blob,ki)).html;
  sourceDocCache.set(cacheKey,html);
  return html;
}

async function sourceDatedTextHtml(bookId,datedTextId){
  const id=normId(datedTextId);
  const cacheKey=`dated:${bookId}:${id}`;
  if(sourceDocCache.has(cacheKey)){
    return sourceDocCache.get(cacheKey);
  }
  const endPerf=perfStart('原始包取正文',{bookId,docId:id,from:'dated'});
  const {db,ki}=await openBookSourceDb(bookId);
  let row=sourceRowById(db,'DatedText',['DatedTextId','Id'],id);
  if(!row&&!sourceColumn(db,'DatedText',['DatedTextId','Id']))row=rows(db,'DatedText').find(r=>normId(pick(r,['DatedTextId','Id'],''))===id);
  if(!row){endPerf({ok:0});return ''}
  const blob=bytes(pick(row,['Content'],null));
  if(!blob){endPerf({ok:0});return ''}
  const html=(await decryptContentAny(blob,ki)).html;
  sourceDocCache.set(cacheKey,html);
  endPerf({ok:1});
  return html;
}

async function sourceAssetBlob(bookId,name){
  const key=resourceKey(name);
  if(!key)return null;
  const cacheKey=String(bookId)+':'+key;
  if(sourceAssetCache.has(cacheKey)){
    const v=sourceAssetCache.get(cacheKey);sourceAssetCache.delete(cacheKey);sourceAssetCache.set(cacheKey,v);return v;
  }
  const {inner,assetIndex}=await openBookSourceDb(bookId);
  if(!inner||!assetIndex)return null;
  const actual=assetIndex.get(key);
  if(!actual)return null;
  const entry=inner.file(actual);
  if(!entry)return null;
  const blob=await entry.async('blob');
  sourceAssetCache.set(cacheKey,blob);
  while(sourceAssetCache.size>SOURCE_ASSET_CACHE_MAX)sourceAssetCache.delete(sourceAssetCache.keys().next().value);
  return blob;
}

async function sourceCommentaryHtml(bookId,commentary){
  const id=normId(commentary&&commentary.id);
  const kind=commentary&&commentary.kind==='verse'?'verse':'paragraph';
  const cacheKey=`commentary:${bookId}:${kind}:${id}`;
  if(sourceDocCache.has(cacheKey)){
    return sourceDocCache.get(cacheKey);
  }
  const {db,ki}=await openBookSourceDb(bookId);
  const table=kind==='verse'?'VerseCommentary':'ParagraphCommentary';
  const idNames=kind==='verse'?['VerseCommentaryId','Id']:['ParagraphCommentaryId','Id'];
  let row=sourceRowById(db,table,idNames,id);
  if(!row&&!sourceColumn(db,table,idNames))row=rows(db,table).find(r=>normId(pick(r,idNames,''))===id);
  if(!row)return '';
  const blob=bytes(pick(row,['Content'],null));
  if(!blob)return '';
  const html=(await decryptContentAny(blob,ki)).html;
  sourceDocCache.set(cacheKey,html);
  return html;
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

function closeSourceDbs(){
  for(const e of sourceDbCache.values()){try{e.db.close()}catch(err){}}
  sourceDbCache.clear();sourceDocCache.clear();sourceAssetCache.clear();
}

async function extractsFromDb(db,ki){
  const extractRows=rows(db,'Extract'),deRows=rows(db,'DocumentExtract');
  const join=new Map();
  for(const de of deRows){const id=String(pick(de,['ExtractId','Id'],''));if(!join.has(id))join.set(id,[]);join.get(id).push(de)}
  const out=[];
  for(const er of extractRows){
    const id=String(pick(er,['ExtractId','Id'],''));
    const blob=bytes(pick(er,['Content','Html','HTML','Data'],null));
    let html='';
    if(blob){try{html=(await decryptContentAny(blob,ki)).html}catch(e){continue}}
    if(!html)continue;
    const related=join.get(id)||[null];
    for(const de of related){
      const meta={...(er||{}),...(de||{})};
      const rawLink=String(pick(meta,['Link','Href','URL'],pick(er,['Link','Href','URL'],''))||'').trim();
      const refDocId=Number(pick(meta,['RefMepsDocumentId','RefDocID','ReferencedDocumentId'],pick(er,['RefMepsDocumentId','RefDocID'],0))||0);
      const refSymbol=String(pick(meta,['RefSymbol','PublicationSymbol'],pick(er,['RefSymbol'],''))||'').trim();
      const refBegin=Number(pick(meta,['RefBeginParagraphOrdinal','RefBegin','BeginParagraph','FirstParagraph'],pick(er,['RefBeginParagraphOrdinal','RefBegin'],0))||0);
      const refEnd=Number(pick(meta,['RefEndParagraphOrdinal','RefEnd','EndParagraph','LastParagraph'],pick(er,['RefEndParagraphOrdinal','RefEnd'],refBegin))||refBegin);
      const refPublicationId=Number(pick(meta,['RefPublicationId'],pick(er,['RefPublicationId'],0))||0);
      let link=rawLink;
      if(/^p\//i.test(link))link='jwpub://'+link; else if(/^\/p\//i.test(link))link='jwpub:/'+link;
      const caption=String(pick(meta,['Caption','CaptionRich','Title','Label'],pick(er,['Caption','CaptionRich','Title','Label'],''))||'');
      const captionText=caption.replace(/<[^>]+>/g,' ').replace(/[\s\u200b]+/g,' ').trim();
      out.push({id:`${id}:${String(pick(de||{},['DocumentId','DocId'],''))}`,extractId:id,sourceDocId:Number(pick(de||{},['DocumentId','DocId'],0)),link,html,caption,captionText,refDocId,refSymbol,refBegin,refEnd,refPublicationId,refClass:Number(pick(meta,['RefMepsDocumentClass','RefClass'],pick(er,['RefMepsDocumentClass','RefClass'],0))||0),refUndated:String(pick(meta,['RefUndated'],pick(er,['RefUndated'],''))||''),refIssue:Number(pick(meta,['RefIssue'],pick(er,['RefIssue'],0))||0),beginPid:Number(pick(meta,['BeginPID','BeginParagraphNumber','ParagraphNumber'],0)),sort:Number(pick(meta,['Sort','SortOrder','ViewOrder'],0))});
    }
  }
  return out;
}

async function enrichLegacyExtracts(book){
  if(!book||!book.rawDatabase)return book;
  try{
    const ki=await keyIv(book);
    SQL=SQL||await initSqlJs();
    const raw=bytes(book.rawDatabase)||book.rawDatabase;
    const db=new SQL.Database(raw);
    try{
      const extracts=await extractsFromDb(db,ki);
      if(extracts.length)return {...book,extracts};
    }finally{try{db.close()}catch(e){}}
  }catch(e){logDiag('warn','补全旧版相关文章失败',{id:book.id,message:e&&e.message||String(e)})}
  return book;
}
