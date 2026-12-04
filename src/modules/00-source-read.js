// On-demand reads from a stored JWPUB: document HTML, extracts, dated text,
// commentary and assets, with the chapter/asset caches.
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
    let pkg=null,manifest={},dbBytes=null;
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
    }else if(rec.db){
      dbBytes=new Uint8Array(await rec.db.arrayBuffer());
    }
    if(!dbBytes){
      if(!pkg)throw new Error('原始包缺少 SQLite');
      if(!pkg.dbEntry)throw new Error('原始包内没有数据库文件');
      try{dbBytes=await pkg.readBytes(pkg.dbEntry,JWPUB_MAX_DB_BYTES)}
      catch(e){throw pubMemoryError(e,pubEntryBytes(pkg.dbEntry))}
    }
    let db=null;
    try{
      SQL=SQL||await initSqlJs();
      db=new SQL.Database(dbBytes);
    }catch(e){throw pubMemoryError(e,dbBytes.length)}
    dbBytes=null;
    const pub=sourcePubMeta(db);
    const ki=await keyIv(pub);
    if(pkg)for(const e of pkg.innerEntries){if(!e.dir)assetIndex.set(resourceKey(e.name),e)}
    const entry={db,ki,bookId:key,pkg,assetIndex};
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
  const {pkg,assetIndex}=await openBookSourceDb(bookId);
  if(!pkg||!assetIndex)return null;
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
  let row=sourceRowById(db,table,idNames,id);
  if(!row&&!sourceColumn(db,table,idNames))row=rows(db,table).find(r=>normId(pick(r,idNames,''))===id);
  if(!row)return '';
  const blob=bytes(pick(row,['Content'],null));
  if(!blob)return '';
  const html=(await decryptContentAny(blob,ki)).html;
  sourceDocCache.set(cacheKey,html);
  return html;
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
