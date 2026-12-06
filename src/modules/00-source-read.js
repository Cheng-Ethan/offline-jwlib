// On-demand reads from a stored JWPUB: document HTML, extracts, dated text,
// commentary and assets, with the chapter/asset caches.
// Experimental 2.0 read path: open the stored original JWPUB, query SQLite on
// demand and decrypt one document. Parsed data remains the fallback.
const sourceDbCache=new Map(),sourcePkgCache=new Map(),sourceAssetCache=new Map(),sourceDbLoading=new Map();
const SOURCE_DB_CACHE_BYTES=256*1024*1024,SOURCE_ASSET_CACHE_MAX=16,SOURCE_PKG_CACHE_MAX=16;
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
function sourceBackedOf(book){return !!(book&&book.sourceBacked)}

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

async function sourcePubMeta(db){
  const p=(await dbRowsAsync(db,'Publication'))[0]||{};
  return {
    lang:Number(pick(p,['MepsLanguageIndex','LanguageIndex','Language'],0)),
    symbol:String(pick(p,['Symbol','PublicationSymbol'],'unknown')),
    year:Number(pick(p,['Year'],0)),
    issue:Number(pick(p,['IssueTagNumber','IssueNumber'],0))
  };
}

async function trimSourceDbCache(need,keepKey){
  let total=0;
  for(const e of sourceDbCache.values())total+=Number(e.dbSize||0);
  const budget=Math.max(SOURCE_DB_CACHE_BYTES,Number(need||0));
  while(sourceDbCache.size&&total+Number(need||0)>budget){
    const first=sourceDbCache.entries().next().value;
    if(!first)break;
    const [oldKey,old]=first;
    if(keepKey!==undefined&&String(oldKey)===String(keepKey))break;
    try{await old.db.close()}catch(e){}
    sourceDbCache.delete(oldKey);
    total-=Number(old.dbSize||0);
  }
  if(Number(need||0)>SOURCE_DB_CACHE_BYTES){
    while(sourceDbCache.size){
      const [oldKey,old]=sourceDbCache.entries().next().value;
      if(keepKey!==undefined&&String(oldKey)===String(keepKey))break;
      try{await old.db.close()}catch(e){}
      sourceDbCache.delete(oldKey);
    }
  }
}
async function openBookSourceDb(bookId){
  const key=String(bookId);
  const cached=sourceDbCache.get(key);
  if(cached){sourceDbCache.delete(key);sourceDbCache.set(key,cached);return cached}
  if(sourceDbLoading.has(key))return sourceDbLoading.get(key);
  const loading=openBookSourceDbUncached(key);
  sourceDbLoading.set(key,loading);
  try{return await loading}finally{sourceDbLoading.delete(key)}
}
async function openBookSourceDbUncached(key){
  const bookId=key;
  const endPerf=perfStart('打开原始包',{bookId});
  try{
    const rec=await getBookSource(bookId);
    if(!rec)throw new Error('没有保存原始包');
    let pkg=null,manifest={},dbBytes=null,db=null;
    const assetIndex=new Map();
    if(rec.jwpub){
      pkg=await openAnyPackageCompat(rec.jwpub);
      manifest=pkg.manifest||{};
    }else if(rec.innerZip){
      pkg=await openAnyPackageCompat(rec.innerZip);
      manifest=pkg.manifest||{};
      if(rec.manifestBytes&&!(manifest.publication)){
        try{
          const mb=rec.manifestBytes instanceof Uint8Array?rec.manifestBytes:new Uint8Array(rec.manifestBytes);
          manifest=JSON.parse(new TextDecoder('utf-8').decode(mb));
        }catch(e){}
      }
    }
    const dbSize=pkg&&pkg.dbEntry?pubEntryBytes(pkg.dbEntry):(rec.db?Number(rec.db.size||0):0);
    await trimSourceDbCache(dbSize);
    if(dbSize>48*1024*1024&&typeof openJwpubDbStream==='function'){
      const session='src-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
      try{
        if(pkg&&pkg.dbEntry)db=await openJwpubDbStream(pkg.dbEntry,session);
        else if(rec.db)db=await openStreamingSqlite(sqliteBlobStore(rec.db));
      }catch(e){
        const msg=String(e&&e.message||e||'');
        if(/quota|storage|空间|磁盘|full/i.test(msg))throw new Error(`临时空间不足：打开这本原始包需要约 ${pubSizeMb(dbSize)} MB 临时存储。请先清理不用的资料。`);
        logDiag('warn','原始包按页读取失败，回退整库读取',{bookId:key,message:msg});
        db=null;
      }
    }
    if(!db){
      if(rec.db&&!dbBytes)dbBytes=new Uint8Array(await rec.db.arrayBuffer());
      if(!dbBytes){
        if(!pkg)throw new Error('原始包缺少 SQLite');
        if(!pkg.dbEntry)throw new Error('原始包内没有数据库文件');
        try{dbBytes=await pkg.readBytes(pkg.dbEntry,JWPUB_MAX_DB_BYTES)}
        catch(e){throw pubMemoryError(e,dbSize)}
      }
      try{
        SQL=SQL||await initSqlJs();
        db=new SQL.Database(dbBytes);
      }catch(e){throw pubMemoryError(e,dbBytes.length)}
      dbBytes=null;
    }
    const pub=await sourcePubMeta(db);
    const ki=await keyIv(pub);
    if(pkg)for(const e of pkg.innerEntries){if(!e.dir)assetIndex.set(resourceKey(e.name),e)}
    const entry={db,ki,bookId:key,pkg,assetIndex,dbSize};
    sourceDbCache.set(key,entry);
    await trimSourceDbCache(0,key);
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
  let row=await sourceRowByIdAsync(db,'Document',['DocumentId','Id','RowId'],target);
  if(!row&&!sourceColumn(db,'Document',['DocumentId','Id','RowId']))row=(await dbRowsAsync(db,'Document')).find(r=>normId(pick(r,['DocumentId','Id','RowId'],''))===target);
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
  let row=await sourceRowByIdAsync(db,'Extract',['ExtractId','Id'],id);
  if(!row&&!sourceColumn(db,'Extract',['ExtractId','Id']))row=(await dbRowsAsync(db,'Extract')).find(r=>normId(pick(r,['ExtractId','Id'],''))===id);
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
  let row=await sourceRowByIdAsync(db,'DatedText',['DatedTextId','Id'],id);
  if(!row&&!sourceColumn(db,'DatedText',['DatedTextId','Id']))row=(await dbRowsAsync(db,'DatedText')).find(r=>normId(pick(r,['DatedTextId','Id'],''))===id);
  if(!row){endPerf({ok:0});return ''}
  const blob=bytes(pick(row,['Content'],null));
  if(!blob){endPerf({ok:0});return ''}
  const html=(await decryptContentAny(blob,ki)).html;
  sourceDocCache.set(cacheKey,html);
  endPerf({ok:1});
  return html;
}

// Images need only the inner ZIP, not the SQLite database. Opening the package
// without the database keeps magazine covers and article pictures cheap even
// when the publication itself is large.
async function openBookSourcePackage(bookId){
  const key=String(bookId);
  const dbEntry=sourceDbCache.get(key);
  if(dbEntry&&dbEntry.pkg&&dbEntry.assetIndex)return {pkg:dbEntry.pkg,assetIndex:dbEntry.assetIndex};
  const cached=sourcePkgCache.get(key);
  if(cached){sourcePkgCache.delete(key);sourcePkgCache.set(key,cached);return cached}
  const rec=await getBookSource(bookId);
  if(!rec)throw new Error('没有保存原始包');
  let pkg=null;
  if(rec.jwpub)pkg=await openAnyPackageCompat(rec.jwpub);
  else if(rec.innerZip)pkg=await openAnyPackageCompat(rec.innerZip);
  if(!pkg)throw new Error('原始包中缺少图片文件');
  const assetIndex=new Map();
  for(const e of pkg.innerEntries)if(!e.dir)assetIndex.set(resourceKey(e.name),e);
  const entry={pkg,assetIndex};
  sourcePkgCache.set(key,entry);
  while(sourcePkgCache.size>SOURCE_PKG_CACHE_MAX)sourcePkgCache.delete(sourcePkgCache.keys().next().value);
  return entry;
}

async function sourceAssetBlob(bookId,name){
  const key=resourceKey(name);
  if(!key)return null;
  const cacheKey=String(bookId)+':'+key;
  if(sourceAssetCache.has(cacheKey)){
    const v=sourceAssetCache.get(cacheKey);sourceAssetCache.delete(cacheKey);sourceAssetCache.set(cacheKey,v);return v;
  }
  const {pkg,assetIndex}=await openBookSourcePackage(bookId);
  const entry=assetIndex.get(key);
  if(!entry)return null;
  const blob=await pkg.readBlob(entry);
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
  let row=await sourceRowByIdAsync(db,table,idNames,id);
  if(!row&&!sourceColumn(db,table,idNames))row=(await dbRowsAsync(db,table)).find(r=>normId(pick(r,idNames,''))===id);
  if(!row)return '';
  const blob=bytes(pick(row,['Content'],null));
  if(!blob)return '';
  const html=(await decryptContentAny(blob,ki)).html;
  sourceDocCache.set(cacheKey,html);
  return html;
}

// Close one book's source database and cached documents while keeping other
// books (notably a Bible the user is reading) warm. The import queue calls this
// after finishing a book so parsing big imports cannot evict the reader's DB.
function closeBookSourceDb(bookId){
  const key=String(bookId);
  const e=sourceDbCache.get(key);
  if(e){try{e.db.close()}catch(err){};sourceDbCache.delete(key)}
  sourcePkgCache.delete(key);
  for(const k of [...sourceDocCache.keys()]){
    if(k.startsWith(key+':')||k.startsWith('bible:'+key+':')||k.startsWith('commentary:'+key+':'))sourceDocCache.delete(k);
  }
  for(const k of [...sourceAssetCache.keys()])if(k.startsWith(key+':'))sourceAssetCache.delete(k);
}
function closeSourceDbs(){
  for(const e of sourceDbCache.values()){
    try{const p=e.db.close();if(p&&typeof p.catch==='function')p.catch(()=>{})}catch(err){}
  }
  sourceDbCache.clear();sourcePkgCache.clear();sourceDocCache.clear();sourceAssetCache.clear();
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
