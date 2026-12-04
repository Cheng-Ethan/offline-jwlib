// Bible chapter store: one encrypted asset per chapter, a small in-memory
// cache, and the one-time split/repair migration.
// A Bible's verse/chapter bodies are split into one small asset per chapter.
// Opening a scripture then reads only the few KB of that chapter instead of the
// whole Bible, no matter how rare the chapter is.
const BIBLE_CHAPTER_PREFIX='bible/chapter/';
const BIBLE_HTML_PREFIX='bible-html/';
const BIBLE_CHAPTER_MEM_MAX=8;
const bibleChapterMemCache=new Map();

function bibleChapterAssetName(book,chapter){return `${BIBLE_CHAPTER_PREFIX}${Number(book)}:${Number(chapter)}`}
function bibleHtmlCacheName(book,chapter){return `${BIBLE_HTML_PREFIX}${Number(book)}:${Number(chapter)}`}

function isBibleChapterAsset(name){return String(name||'').startsWith(BIBLE_CHAPTER_PREFIX)}
function isBibleHtmlCacheAsset(name){return String(name||'').startsWith(BIBLE_HTML_PREFIX)}
async function getCachedBibleHtml(bookId,gen,book,chapter){
  try{
    const rec=await getBookAsset(bookId,gen,bibleHtmlCacheName(book,chapter));
    if(!rec||!rec.blob)return '';
    if(rec.encrypted){
      if(!vaultKey)return '';
      try{
        const bytes=await decryptVaultBytes(new Uint8Array(await rec.blob.arrayBuffer()),`bibleHtml:${bookId}:${gen}:${book}:${chapter}`);
        return new TextDecoder().decode(bytes);
      }catch(e){return ''}
    }
    if(lockEnabled())return '';
    return typeof rec.blob.text==='function'?await rec.blob.text():new TextDecoder().decode(await rec.blob.arrayBuffer());
  }catch(e){}
  return '';
}
async function putCachedBibleHtml(bookId,gen,book,chapter,html){
  if(!html)return;
  const name=bibleHtmlCacheName(book,chapter);
  if(lockEnabled()){
    if(!vaultKey)return;
    try{
      const cipher=await encryptVaultBytes(new TextEncoder().encode(html),`bibleHtml:${bookId}:${gen}:${book}:${chapter}`);
      await putBookAssetRaw(bookId,gen,name,new Blob([cipher]),{encrypted:true});
    }catch(e){}
    return;
  }
  try{await putBookAssetRaw(bookId,gen,name,new Blob([html],{type:'text/html'}))}catch(e){}
}

async function mapLimit(items,limit,fn){
  const out=new Array(items.length);let next=0;
  const workers=Array.from({length:Math.min(Math.max(1,limit),items.length)},async()=>{
    while(true){const i=next++;if(i>=items.length)return;out[i]=await fn(items[i],i)}
  });
  await Promise.all(workers);
  return out;
}

function packBibleChapterBlob(rec){
  const payload={
    book:Number(rec.book),chapter:Number(rec.chapter),firstVerseId:Number(rec.firstVerseId||0),lastVerseId:Number(rec.lastVerseId||0),
    chapterContent:rec.chapterContent?toB64(rec.chapterContent):'',
    verses:(rec.verses||[]).map(v=>({id:Number(v.id)||0,label:String(v.label||''),content:v.content?toB64(v.content):''}))
  };
  return new Blob([JSON.stringify(payload)],{type:'application/json'});
}

function buildBibleChapterRecords(bookId,gen,data){
  const verseRows=data&&data.verseRows||[],chapterRows=data&&data.chapterRows||[];
  const chapters=data&&data.chapters||{};
  const keys=new Set(Object.keys(chapters));
  for(const row of chapterRows)keys.add(`${Number(row.book)}:${Number(row.chapter)}`);
  for(const key of Object.keys(data&&data.chapterIndex||{}))keys.add(key);
  const records=[];let bodyBytes=0;
  for(const key of keys){
    const parts=String(key).split(':'),book=Number(parts[0]),chapter=Number(parts[1]);
    if(!book||!chapter)continue;
    const ch=chapters[key]||{};
    const ci=data&&data.chapterIndex?data.chapterIndex[key]:undefined;
    const crow=ci!==undefined?chapterRows[ci]:null;
    const first=Number(ch.firstVerseId??(crow&&crow.firstVerseId)??0);
    const last=Number(ch.lastVerseId??(crow&&crow.lastVerseId)??0);
    const verses=[];
    if(first&&last&&last>=first&&last-first<=1000){
      for(let id=first;id<=last;id++){
        const ri=data&&data.verseIndex?data.verseIndex[id]:undefined;
        const row=ri===undefined?null:verseRows[ri];
        if(!row)continue;
        const content=bytes(row.content);
        if(content)bodyBytes+=content.byteLength;
        verses.push({id:Number(row.id!==undefined?row.id:id),label:String(row.label||''),content});
      }
    }
    const chapterContent=bytes(crow&&crow.content);
    if(chapterContent)bodyBytes+=chapterContent.byteLength;
    records.push({bookId,gen,book,chapter,firstVerseId:first,lastVerseId:last,chapterContent,verses});
  }
  return {records,bodyBytes};
}

function stripBibleDataForAux(data,bodyBytes){
  return {
    ...data,
    verseRows:(data.verseRows||[]).map(v=>({id:v.id,label:v.label})),
    chapterRows:(data.chapterRows||[]).map(c=>({book:c.book,chapter:c.chapter,firstVerseId:c.firstVerseId,lastVerseId:c.lastVerseId})),
    split:true,
    bibleBodyBytes:Number(bodyBytes||0)
  };
}

async function bibleChapterPayload(bookId,gen,data,book,chapter){
  book=Number(book);chapter=Number(chapter);
  if(!book||!chapter)return {chapterContent:null,verses:[]};
  if(data&&data.sourceOnly)return {chapterContent:null,verses:[]};
  if(data&&data.split){
    const cacheKey=`${bookId}:${gen}:${book}:${chapter}`;
    const cached=bibleChapterMemCache.get(cacheKey);
    if(cached){bibleChapterMemCache.delete(cacheKey);bibleChapterMemCache.set(cacheKey,cached);return cached}
    let rec=null;try{rec=await getBookAsset(bookId,gen,bibleChapterAssetName(book,chapter))}catch(e){}
    if(rec&&rec.blob){
      try{
        const raw=typeof rec.blob.text==='function'?await rec.blob.text():new TextDecoder().decode(await rec.blob.arrayBuffer());
        const j=JSON.parse(raw);
        const payload={chapterContent:j.chapterContent?fromB64(j.chapterContent):null,verses:(j.verses||[]).map(v=>({id:Number(v.id)||0,label:String(v.label||''),content:v.content?fromB64(v.content):null}))};
        bibleChapterMemCache.set(cacheKey,payload);
        while(bibleChapterMemCache.size>BIBLE_CHAPTER_MEM_MAX)bibleChapterMemCache.delete(bibleChapterMemCache.keys().next().value);
        return payload;
      }catch(e){logDiag('warn','读取圣经章节缓存失败',{bookId,book,chapter,message:e&&e.message||String(e)})}
    }
    return {chapterContent:null,verses:[]};
  }
  const key=`${book}:${chapter}`;
  const ch=data&&data.chapters?data.chapters[key]:null;
  const first=Number(ch&&ch.firstVerseId),last=Number(ch&&ch.lastVerseId);
  const verses=[];
  if(Number.isFinite(first)&&Number.isFinite(last)){
    for(let id=first;id<=last;id++){
      const ri=data&&data.verseIndex?data.verseIndex[id]:undefined;
      const row=ri===undefined?null:data.verseRows?.[ri];
      if(!row)continue;
      verses.push({id:Number(row.id!==undefined?row.id:id),label:String(row.label||''),content:bytes(row.content)});
    }
  }
  const ci=data&&data.chapterIndex?data.chapterIndex[key]:undefined;
  const crow=ci!==undefined?data.chapterRows?.[ci]:null;
  return {chapterContent:bytes(crow&&crow.content),verses};
}

// Decrypted chapters are kept for the current session so a second click on the
// same chapter does not decrypt it again (important when WebCrypto is absent
// and the app has to use the slower JS AES fallback).
const BIBLE_TEXT_CACHE_MAX=8;
const bibleTextCache=new Map();

function bibleTextCacheKey(bookId,gen,book,chapter){return `${bookId}:${gen}:${book}:${chapter}`}

function bibleTextCacheGet(bookId,gen,book,chapter){
  const key=bibleTextCacheKey(bookId,gen,book,chapter);
  const hit=bibleTextCache.get(key);
  if(hit){bibleTextCache.delete(key);bibleTextCache.set(key,hit)}
  return hit||null;
}

function bibleTextCacheSet(bookId,gen,book,chapter,value){
  const key=bibleTextCacheKey(bookId,gen,book,chapter);
  bibleTextCache.delete(key);bibleTextCache.set(key,value);
  while(bibleTextCache.size>BIBLE_TEXT_CACHE_MAX)bibleTextCache.delete(bibleTextCache.keys().next().value);
}

async function bibleCacheStatus(meta){
  if(!meta||!meta.id)return {state:'none'};
  let aux=null;try{aux=await reqP(tx('bookAux').get(meta.id))}catch(e){}
  const data=aux&&aux.bibleData;
  if(!data)return {state:'none'};
  const keys=Object.keys(data.chapterIndex||{}).length?Object.keys(data.chapterIndex):Object.keys(data.chapters||{});
  const chapters=keys.length;
  if(data.sourceOnly){
    let cached=0;
    try{
      await new Promise((res,rej)=>{
        const t=idb.transaction('bookAssets','readonly');
        const req=t.objectStore('bookAssets').index('byBook').openCursor(IDBKeyRange.only(meta.id));
        req.onsuccess=e=>{const c=e.target.result;if(!c){res();return}const v=c.value;if((meta.gen===undefined||v.gen===undefined||v.gen===meta.gen)&&isBibleHtmlCacheAsset(v.name))cached++;c.continue()};
        req.onerror=()=>rej(req.error);
      });
    }catch(e){}
    return {state:'source',chapters,bytes:0,cached};
  }
  if(data.split){
    let found=0,checked=0;
    for(const key of [keys[0],keys[Math.floor(keys.length/2)],keys[keys.length-1]]){
      if(!key)continue;checked++;
      const p=String(key).split(':');
      try{const rec=await getBookAsset(meta.id,meta.gen,bibleChapterAssetName(p[0],p[1]));if(rec&&rec.blob)found++}catch(e){}
    }
    return {state:checked&&found===checked?'ready':found?'partial':'empty',chapters,bytes:Number(data.bibleBodyBytes||0),checked,found};
  }
  const hasBodies=(data.verseRows||[]).some(v=>v&&v.content)||(data.chapterRows||[]).some(c=>c&&c.content);
  return {state:hasBodies?'unsplit':'stripped',chapters,bytes:0};
}

async function rebuildBibleChaptersFromSource(bookId,onProgress){
  const meta=await getBookMeta(bookId)||(await reqP(tx('books').get(bookId)));
  if(!meta)return {ok:false,error:'missing-book'};
  let aux=null;try{aux=await reqP(tx('bookAux').get(bookId))}catch(e){}
  const data=aux&&aux.bibleData;
  if(!data||!Object.keys(data.chapters||{}).length)return {ok:false,error:'no-index'};
  if(sourceStateOf(meta)==='none')return {ok:false,error:'no-source'};
  let source=null;
  try{source=await openBookSourceDb(bookId)}catch(e){return {ok:false,error:String(e&&e.message||e)}}
  const db=source.db,ki=source.ki;
  const gen=meta.gen??aux.gen??'';
  const keyHex=Array.from(ki.key).map(x=>x.toString(16).padStart(2,'0')).join('');
  const ivHex=Array.from(ki.iv).map(x=>x.toString(16).padStart(2,'0')).join('');
  const bookCol=sourceColumn(db,'BibleChapter',['BookNumber']);
  const chapterCol=sourceColumn(db,'BibleChapter',['ChapterNumber']);
  const verseIdCol=sourceColumn(db,'BibleVerse',['BibleVerseId','Id']);
  const keys=Object.keys(data.chapters||{});
  let totalBytes=0,done=0,records=0;
  const flush=async list=>{
    if(!list.length)return;
    const t=idb.transaction('bookAssets','readwrite');
    for(const rec of list){
      const name=bibleChapterAssetName(rec.book,rec.chapter);
      t.objectStore('bookAssets').put({key:`${bookId}:${gen}:${name}`,bookId,gen,name,blob:packBibleChapterBlob(rec)});
    }
    await new Promise((res,rej)=>{t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('重建圣经章节事务被中止'))});
  };
  let batch=[];
  for(const key of keys){
    const parts=String(key).split(':'),book=Number(parts[0]),chapter=Number(parts[1]);
    if(!book||!chapter)continue;
    const ch=data.chapters[key]||{};
    const first=Number(ch.firstVerseId)||0,last=Number(ch.lastVerseId)||0;
    let chapterContent=null;
    try{
      const crow=bookCol&&chapterCol
        ?sourceRowsWhere(db,'SELECT * FROM "BibleChapter" WHERE "'+bookCol+'"=? AND "'+chapterCol+'"=? LIMIT 1',[book,chapter])[0]
        :rows(db,'BibleChapter').find(r=>Number(pick(r,['BookNumber'],0))===book&&Number(pick(r,['ChapterNumber'],0))===chapter);
      chapterContent=bytes(pick(crow||{},['Content'],null));
    }catch(e){}
    let vrows=[];
    try{
      vrows=verseIdCol
        ?sourceRowsWhere(db,'SELECT * FROM "BibleVerse" WHERE "'+verseIdCol+'" BETWEEN ? AND ? ORDER BY "'+verseIdCol+'"',[first,last])
        :rows(db,'BibleVerse').filter(v=>{const id=Number(pick(v,['BibleVerseId','Id'],0));return id>=first&&id<=last});
    }catch(e){}
    const verses=[];
    for(const v of vrows){
      const content=bytes(pick(v,['Content'],null));if(!content)continue;
      const id=Number(pick(v,['BibleVerseId','Id'],0));if(!id)continue;
      totalBytes+=content.byteLength;
      verses.push({id,label:String(pick(v,['Label'],'')),content});
    }
    if(chapterContent)totalBytes+=chapterContent.byteLength;
    batch.push({book,chapter,firstVerseId:first,lastVerseId:last,chapterContent,verses});
    records++;done++;
    if(batch.length>=40){await flush(batch);batch=[];if(onProgress)onProgress(done,keys.length);await tick()}
  }
  if(batch.length){await flush(batch);if(onProgress)onProgress(done,keys.length)}
  const next={...data,split:true,keyHex,ivHex,bibleBodyBytes:totalBytes};
  await reqP(tx('bookAux','readwrite').put({...aux,gen,bibleData:next}));
  bookLoadCache.delete(String(bookId));bibleChapterMemCache.clear();bibleTextCache.clear();
  return {ok:true,chapters:records,bytes:totalBytes};
}

let bibleRepairPromise=null;

async function repairMissingBibleChapters(onProgress){
  if(lockEnabled()&&!vaultKey)return [];
  const metas=await reqP(tx('bookMeta').getAll());
  const results=[];
  for(const m of metas){
    if(!m.hasBible&&!m.bibleIndex)continue;
    const st=await bibleCacheStatus(m);
    if(st.state==='ready'||st.state==='unsplit')continue;
    if(st.state!=='empty'&&st.state!=='stripped'&&st.state!=='partial')continue;
    try{const r=await rebuildBibleChaptersFromSource(m.id,onProgress);results.push({id:m.id,title:m.displayTitle||m.title,state:st.state,...r})}
    catch(e){results.push({id:m.id,title:m.displayTitle||m.title,state:st.state,ok:false,error:String(e&&e.message||e)})}
    await tick();
  }
  return results;
}

function scheduleBibleRepair(){
  if(!bibleRepairPromise)bibleRepairPromise=Promise.resolve(bibleSplitPromise).catch(()=>{}).then(()=>repairMissingBibleChapters()).catch(e=>{bibleRepairPromise=null;logDiag('warn','自动重建圣经章节缓存失败',{message:e&&e.message||String(e)})});
  return bibleRepairPromise;
}

async function splitBibleAux(bookId,gen,aux){
  if(!aux||!aux.bibleData||aux.bibleData.split)return 0;
  const effectiveGen=gen!==undefined&&gen!==''?gen:(aux.gen!==undefined?aux.gen:'');
  const {records,bodyBytes}=buildBibleChapterRecords(bookId,effectiveGen,aux.bibleData);
  const stripped=stripBibleDataForAux(aux.bibleData,bodyBytes);
  const t=idb.transaction(['bookAssets','bookAux'],'readwrite');
  for(const rec of records){
    const name=bibleChapterAssetName(rec.book,rec.chapter);
    t.objectStore('bookAssets').put({key:`${bookId}:${effectiveGen}:${name}`,bookId,gen:effectiveGen,name,blob:packBibleChapterBlob(rec)});
  }
  t.objectStore('bookAux').put({...aux,gen:effectiveGen,bibleData:stripped});
  await new Promise((res,rej)=>{t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('拆分圣经章节事务被中止'))});
  bookLoadCache.delete(String(bookId));
  return records.length;
}

let bibleSplitPromise=null;

async function ensureBibleSplit(){
  let flag=null;try{flag=await reqP(tx('system').get('bibleChaptersV1'))}catch(e){}
  if(flag&&flag.done)return;
  let metas=[];try{metas=await reqP(tx('bookMeta').getAll())}catch(e){}
  const failed=[];
  for(const m of metas){
    if(!m.hasBible&&!m.bibleIndex)continue;
    let aux=null;try{aux=await reqP(tx('bookAux').get(m.id))}catch(e){continue}
    if(!aux||!aux.bibleData||aux.bibleData.split)continue;
    const data=aux.bibleData;
    const hasBodies=(data.verseRows||[]).some(v=>v&&v.content)||(data.chapterRows||[]).some(c=>c&&c.content);
    // A source-first import deliberately removed the local bodies; splitting
    // would only create empty records. Those books keep reading the package.
    if(!hasBodies)continue;
    try{await splitBibleAux(m.id,aux.gen??m.gen??'',aux)}
    catch(e){failed.push({id:String(m.id),error:String(e&&e.message||e)});logDiag('warn','拆分圣经章节失败',{bookId:m.id,message:e&&e.message||String(e)})}
    await tick();
  }
  // Retry on the next launch when a split failed (for example, out of space).
  await reqP(tx('system','readwrite').put({id:'bibleChaptersV1',done:!failed.length,at:Date.now(),failed}));
}

function scheduleBibleSplit(){
  if(!bibleSplitPromise)bibleSplitPromise=ensureBibleSplit().catch(e=>{bibleSplitPromise=null;logDiag('warn','拆分圣经章节任务失败',{message:e&&e.message||String(e)})});
  return bibleSplitPromise;
}

// Background Bible chapter cache. The import keeps only the source package and
// chapter index; this worker fills the per-chapter HTML cache while the app is
// idle. It scans existing cache assets on every start, so it resumes naturally
// after a reload without a large persisted queue.
let bibleCachePlan=null,bibleCacheTimer=null,bibleCacheRunning=false;
let bibleCacheLastActivity=0,bibleCacheHoldUntil=0;
const bibleCacheSummary={total:0,cached:0,pending:0};
if(typeof document!=='undefined')document.addEventListener('pointerdown',()=>{bibleCacheLastActivity=Date.now()},{passive:true,capture:true});

function bibleCacheBusy(){
  if(Date.now()<bibleCacheHoldUntil)return true;
  if(typeof importBusy!=='undefined'&&importBusy)return true;
  if(lockEnabled()&&!vaultKey)return true;
  if(typeof document!=='undefined'&&document.visibilityState==='hidden')return true;
  const reader=document.getElementById('reader');
  if(reader&&reader.style.display==='block')return true;
  if(Date.now()-bibleCacheLastActivity<1200)return true;
  const ids=['backupModal','settingsModal','diagModal','importDialog','choiceModal','confirmModal'];
  for(const id of ids){const el=document.getElementById(id);if(el&&(el.style.display==='flex'||el.classList.contains('show')))return true}
  const m=document.getElementById('modal');
  if(m&&m.style.display==='flex'){
    const title=document.getElementById('modalTitle');
    if(!title||title.textContent!==t('正在缓存圣经章节'))return true;
  }
  return false;
}
function bibleCacheStatusText(){
  const s=bibleCacheSummary;
  const lines=[`总进度：已缓存 ${s.cached} / ${s.total} 章${s.pending?`，剩余 ${s.pending} 章`:'，已全部缓存'}`];
  if(bibleCachePlan){
    for(const b of bibleCachePlan.books){
      if(!b.chapters.length)continue;
      lines.push(`《${b.title}》：${b.cachedCount||0} / ${b.chapters.length}`);
    }
  }
  if(s.pending)lines.push('','关闭窗口不会停止缓存；应用打开时会在空闲时继续。');
  return lines.join('\n');
}
let bibleCacheWasPending=false;
function updateBibleCacheIndicator(){
  const btn=document.getElementById('lockWarnBtn'),count=document.getElementById('lockWarnCount');
  if(!btn)return;
  const pending=Number(bibleCacheSummary.pending||0);
  if(pending>0){
    bibleCacheWasPending=true;
    btn.hidden=false;btn.dataset.cache='1';
    if(count)count.textContent=pending>99?'99+':String(pending);
    btn.title=`正在缓存圣经章节：已缓存 ${bibleCacheSummary.cached} / ${bibleCacheSummary.total} 章`;
    btn.setAttribute('aria-label',btn.title);
  }else if(bibleCacheWasPending){
    bibleCacheWasPending=false;
    btn.dataset.cache='';
    try{updateLockIndicators(true)}catch(e){}
  }
  const m=document.getElementById('modal');
  const title=document.getElementById('modalTitle');
  if(m&&m.style.display==='flex'&&title&&title.textContent===t('正在缓存圣经章节')){
    const text=document.getElementById('modalText');if(text)text.textContent=bibleCacheStatusText();
  }
}
function showBibleCacheStatus(){
  say(t('正在缓存圣经章节'),bibleCacheStatusText());
  scheduleBibleCache(400);
}
async function buildBibleCachePlan(){
  const metas=await allBooks();
  const books=[];
  for(const m of metas){
    if(!(m.hasBible||m.bibleIndex)||sourceStateOf(m)==='none')continue;
    let aux=null;try{aux=await getBookAux(m.id,m.gen)}catch(e){}
    const data=aux&&aux.bibleData;
    if(!data||!data.sourceOnly)continue;
    const keys=Object.keys(data.chapterIndex||{}).length?Object.keys(data.chapterIndex):Object.keys(data.chapters||{});
    const chapters=[];const seen=new Set();
    for(const k of keys){
      const p=String(k).split(':'),b=Number(p[0]),c=Number(p[1]);
      if(!b||!c||seen.has(`${b}:${c}`))continue;
      seen.add(`${b}:${c}`);chapters.push({b,c,key:`${b}:${c}`});
    }
    chapters.sort((a,b)=>a.b-b.b||a.c-b.c);
    if(!chapters.length)continue;
    const cached=new Set();
    try{
      await new Promise((res,rej)=>{
        const t=idb.transaction('bookAssets','readonly');
        const q=t.objectStore('bookAssets').index('byBook').openCursor(IDBKeyRange.only(m.id));
        q.onsuccess=e=>{const c=e.target.result;if(!c){res();return}const v=c.value;if((m.gen===undefined||v.gen===undefined||v.gen===m.gen)&&isBibleHtmlCacheAsset(v.name))cached.add(String(v.name).slice(BIBLE_HTML_PREFIX.length));c.continue()};
        q.onerror=()=>rej(q.error);
      });
    }catch(e){}
    let cachedCount=0;for(const ch of chapters)if(cached.has(ch.key))cachedCount++;
    books.push({bookId:String(m.id),gen:m.gen,title:m.displayTitle||m.title||m.id,chapters,cached,next:0,cachedCount,pending:chapters.length-cachedCount});
  }
  let total=0,cached=0,pending=0;
  for(const b of books){total+=b.chapters.length;cached+=b.cachedCount;pending+=b.pending}
  Object.assign(bibleCacheSummary,{total,cached,pending});
  return {books,total,cached,pending};
}
function scheduleBibleCache(delay=1200,rebuild=false){
  if(rebuild)bibleCachePlan=null;
  if(bibleCacheTimer||bibleCacheRunning)return;
  if(lockEnabled()&&!vaultKey)return;
  if(typeof document!=='undefined'&&document.visibilityState==='hidden')return;
  bibleCacheTimer=setTimeout(()=>{bibleCacheTimer=null;runBibleCacheSlice()},Math.max(200,Number(delay)||0));
}
function holdBibleCache(ms=4000,replace=false){
  const until=Date.now()+Math.max(0,Number(ms)||0);
  bibleCacheHoldUntil=replace?until:Math.max(bibleCacheHoldUntil,until);
  if(bibleCacheTimer){try{clearTimeout(bibleCacheTimer)}catch(e){}bibleCacheTimer=null}
}
async function runBibleCacheSlice(){
  if(bibleCacheRunning)return;
  if(bibleCacheBusy()){scheduleBibleCache(2500);return}
  bibleCacheRunning=true;
  let processed=0;
  try{
    if(!bibleCachePlan)bibleCachePlan=await buildBibleCachePlan();
    updateBibleCacheIndicator();
    if(!bibleCachePlan.pending)return;
    const started=Date.now();
    for(const book of bibleCachePlan.books){
      while(book.next<book.chapters.length&&book.cached.has(book.chapters[book.next].key))book.next++;
      if(book.next>=book.chapters.length)continue;
      const meta=await getBookMeta(book.bookId);
      if(!meta||(book.gen!==undefined&&meta.gen!==book.gen)){book.next=book.chapters.length;continue}
      const ch=book.chapters[book.next];
      let html='';
      try{html=await sourceBibleChapterHtml(book.bookId,ch.b,ch.c)}catch(e){logDiag('warn','后台缓存章节失败',{bookId:book.bookId,chapter:ch.key,message:e&&e.message||String(e)})}
      book.next++;
      book.pending=Math.max(0,book.pending-1);
      bibleCacheSummary.pending=Math.max(0,bibleCacheSummary.pending-1);
      if(html){book.cached.add(ch.key);book.cachedCount=Number(book.cachedCount||0)+1;bibleCacheSummary.cached++}
      else logDiag('warn','后台缓存章节为空',{bookId:book.bookId,chapter:ch.key});
      updateBibleCacheIndicator();
      processed++;
      if(processed>=1||Date.now()-started>350||bibleCacheBusy())break;
    }
  }catch(e){logDiag('warn','后台缓存圣经章节失败',{message:e&&e.message||String(e)})}
  finally{
    bibleCacheRunning=false;
    updateBibleCacheIndicator();
    if(bibleCacheSummary.pending>0)scheduleBibleCache(900);
  }
}
