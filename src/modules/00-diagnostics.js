// Visible diagnostics: event log, timings and the JSON snapshot used by the
// diagnostics panel. Kept free of UI so it can be called from anywhere.
const diagEvents=[];

function logDiag(level,message,detail){
  try{
    diagEvents.push({at:new Date().toISOString(),level:String(level||'info'),message:String(message||''),detail:detail===undefined?null:detail});
    if(diagEvents.length>300)diagEvents.splice(0,diagEvents.length-300);
    try{console[level==='error'?'error':'log']('[offline-library]',message,detail||'')}catch(e){}
  }catch(e){}
}

// Timings the user can actually see. This app runs on phones where there is no
// usable console, so every expensive step records a duration and the
// diagnostics panel groups them. Only labels and numbers are kept — never
// publication text, titles or file names.
const perfMarks=[],perfSlow=[];
const PERF_MARKS_MAX=600,PERF_SLOW_MAX=80,PERF_SLOW_MS=600;
let perfLongTaskObserver=null;

function perfNow(){try{return performance.now()}catch(e){return Date.now()}}
// Sample Chromium's JS heap while an import runs. `usedJSHeapSize` does not
// include every external ArrayBuffer, so the report also stores how many bytes
// of the database the importer explicitly allocated (0 for the page reader).
function startMemoryProbe(){
  let m0=null;
  try{m0=performance.memory||null}catch(e){}
  if(!m0)return {stop:()=>({available:false})};
  const started=Date.now();
  const read=()=>{try{const m=performance.memory||m0;return {used:Number(m.usedJSHeapSize||0),total:Number(m.totalJSHeapSize||0),limit:Number(m.jsHeapSizeLimit||0)}}catch(e){return {used:0,total:0,limit:0}}};
  const first=read();
  let peak=first.used,samples=1,timer=null,stopped=false;
  const sample=()=>{const m=read();if(m.used>peak)peak=m.used;samples++};
  try{timer=setInterval(sample,200)}catch(e){}
  return {
    stop(){
      if(stopped)return {available:true,start:first.used,end:first.used,peak,limit:first.limit,samples,ms:0};
      stopped=true;try{clearInterval(timer)}catch(e){}
      sample();
      const last=read();
      return {available:true,start:first.used,end:last.used,peak:Math.max(peak,last.used),limit:last.limit||first.limit,total:last.total,samples,ms:Date.now()-started};
    }
  };
}

function perfDetail(detail){
  const out={};
  if(!detail||typeof detail!=='object')return out;
  for(const k of ['tab','from','bookId','docId','hit','ok','files','books','docs','count'])if(detail[k]!==undefined)out[k]=String(detail[k]).slice(0,60);
  return out;
}

function perfRecord(name,ms,detail){
  try{
    const rec={at:Date.now(),ms:Math.round((Number(ms)||0)*10)/10,name:String(name||''),detail:perfDetail(detail)};
    perfMarks.push(rec);
    if(perfMarks.length>PERF_MARKS_MAX)perfMarks.splice(0,perfMarks.length-PERF_MARKS_MAX);
    if(rec.ms>=PERF_SLOW_MS){
      perfSlow.push(rec);
      if(perfSlow.length>PERF_SLOW_MAX)perfSlow.splice(0,perfSlow.length-PERF_SLOW_MAX);
      logDiag('perf',`${rec.name} ${rec.ms}ms`,Object.keys(rec.detail).length?rec.detail:null);
    }
  }catch(e){}
  return ms;
}

function perfStart(name,detail){
  const t0=perfNow();let done=false;
  return function end(more){
    if(done)return 0;done=true;
    const ms=perfNow()-t0;
    perfRecord(name,ms,more?Object.assign({},detail,more):detail);
    return ms;
  };
}

function perfReset(){perfMarks.length=0;perfSlow.length=0}

function perfSummary(limit=14){
  const groups=new Map();
  for(const r of perfMarks){
    let g=groups.get(r.name);
    if(!g){g={name:r.name,count:0,sum:0,max:0,last:0,lastAt:0};groups.set(r.name,g)}
    g.count++;g.sum+=r.ms;if(r.ms>g.max)g.max=r.ms;g.last=r.ms;g.lastAt=r.at;
  }
  const rows=[...groups.values()].map(g=>({name:g.name,count:g.count,avg:Math.round(g.sum/g.count*10)/10,max:Math.round(g.max*10)/10,last:g.last,lastAt:g.lastAt}));
  rows.sort((a,b)=>b.max-a.max);
  return {rows:rows.slice(0,limit),slow:perfSlow.slice(-limit).reverse(),recent:perfMarks.slice(-limit).reverse(),total:perfMarks.length};
}

function watchLongTasks(){
  if(perfLongTaskObserver)return;
  try{
    if(typeof PerformanceObserver==='undefined')return;
    const types=PerformanceObserver.supportedEntryTypes||[];
    if(!types.includes('longtask'))return;
    perfLongTaskObserver=new PerformanceObserver(list=>{for(const e of list.getEntries())perfRecord('主线程阻塞',e.duration,{from:'longtask'})});
    perfLongTaskObserver.observe({type:'longtask',buffered:true});
  }catch(e){perfLongTaskObserver=null}
}

// Approximate the bytes IndexedDB actually holds, without ever keeping more
// than one record in memory. Used only by the explicit diagnostics panel.
function diagValueBytes(v){
  if(v==null)return 0;
  const type=typeof v;
  if(type==='string')return v.length*2;
  if(type==='number'||type==='boolean'||type==='bigint')return 8;
  if(type==='object'){
    if(typeof Blob!=='undefined'&&v instanceof Blob)return Number(v.size||0);
    if(v instanceof ArrayBuffer)return v.byteLength;
    if(ArrayBuffer.isView(v))return v.byteLength;
    if(Array.isArray(v)){let n=0;for(const x of v)n+=diagValueBytes(x);return n}
    let n=0;for(const k in v)if(Object.prototype.hasOwnProperty.call(v,k))n+=diagValueBytes(v[k]);
    return n;
  }
  return 0;
}
function diagStoreBytes(name,db){
  return new Promise(res=>{
    let total=0,count=0,t=null;
    try{t=(db||idb).transaction(name,'readonly')}catch(e){res({bytes:0,count:0,missing:true});return}
    const req=t.objectStore(name).openCursor();
    req.onsuccess=e=>{const c=e.target.result;if(!c){res({bytes:total,count});return}total+=diagValueBytes(c.value);count++;c.continue()};
    req.onerror=()=>res({bytes:total,count,error:String(req.error&&req.error.message||req.error||'')});
  });
}
async function diagAppStorage(metas){
  let parsed=0,reportedSource=0;
  for(const m of metas){
    parsed+=Number(m.estimatedSize||0);
    if(m.hasSource)reportedSource+=Number(m.sourceSize||0);
  }
  const stores={};
  for(const name of ['bookMeta','notes','tags','highlights','bookmarks','history','categories','system'])stores[name]=await diagStoreBytes(name);
  let sources={bytes:0,count:0};
  try{const db=await openSourceDB();sources=await diagStoreBytes('sources',db)}catch(e){sources={bytes:0,count:0,error:String(e&&e.message||e)}}
  let temp={bytes:0,count:0};
  try{const db=await openSqliteTempDb();temp=await diagStoreBytes(SQLITE_TEMP_STORE,db)}catch(e){}
  const metaBytes=Number(stores.bookMeta&&stores.bookMeta.bytes||0);
  let personal=0;
  for(const [name,v] of Object.entries(stores))if(name!=='bookMeta')personal+=Number(v.bytes||0);
  const sourceBytes=Number(sources.bytes||0)||reportedSource;
  return {parsed,source:sourceBytes,reportedSource,meta:metaBytes,personal,sources,temp,stores,total:parsed+sourceBytes+metaBytes+personal+Number(temp.bytes||0)};
}
function diagRuntime(){
  const out={
    deviceMemory:Number(navigator.deviceMemory||0)||null,
    hardwareConcurrency:Number(navigator.hardwareConcurrency||0)||null,
    memoryTier:memoryTier(),
    crossOriginIsolated:!!window.crossOriginIsolated,
    features:{
      indexedDB:!!window.indexedDB,
      fileStream:typeof Blob!=='undefined'&&typeof Blob.prototype.stream==='function',
      decompressionStream:typeof DecompressionStream==='function',
      worker:typeof Worker==='function',
      storagePersist:!!(navigator.storage&&navigator.storage.persist),
      savePicker:typeof window.showSaveFilePicker==='function',
      shareFiles:!!(navigator.canShare&&navigator.share)
    }
  };
  try{
    const m=performance.memory;
    if(m)out.heap={used:Number(m.usedJSHeapSize||0),total:Number(m.totalJSHeapSize||0),limit:Number(m.jsHeapSizeLimit||0)};
  }catch(e){}
  return out;
}

async function buildDiagnostics(){
  const endPerf=perfStart('读取诊断信息');
  try{
    const metas=await allBooks();
    let storage=null,persisted=null;
    try{storage=await navigator.storage.estimate()}catch(e){}
    try{persisted=await navigator.storage.persisted()}catch(e){}
    const counts={};
    for(const s of ['books','bookMeta','bookDocs','bookAssets','bookAux','notes','tags','highlights','bookmarks','history','categories'])counts[s]=await countStore(s);
    counts.bookSources=await countBookSources();
    let migration=null;try{migration=await getOne('system','migratedV3')}catch(e){}
    let vaultMigration=null;try{vaultMigration=await vaultMigrationDoneFlag()}catch(e){}
    const books=[];
    for(const m of metas){
      const rec={
        id:m.id,title:m.displayTitle||m.title||'',lang:m.lang,symbol:m.symbol,year:m.year,issue:m.issue,
        category:Array.isArray(m.categoryPath)?m.categoryPath.join(' / '):'',
        docCount:m.docCount,assetCount:m.assetCount,estimatedSize:m.estimatedSize,gen:m.gen||null,
        hasBible:!!m.hasBible,hasExtracts:!!m.hasExtracts,extractsMissingHtml:Number(m.extractsMissingHtml||0),hasCommentaries:!!m.hasCommentaries,hasDatedText:!!m.hasDatedText,
        legacy:!m.gen,
        source:(()=>{const st=sourceStateOf(m);if(st==='none')return m.hasSource?{kind:'unknown',encrypted:false,size:Number(m.sourceSize||0)||null}:null;return {kind:st==='encrypted'?'encrypted-jwpub':st==='plaintext'?'plaintext-jwpub':st==='legacy'?'legacy':'unknown',encrypted:st==='encrypted',size:Number(m.sourceSize||0)||null}})(),
        importReport:m.importReport||null,
        lastOpenedAt:m.lastOpenedAt||null,usageCount:m.usageCount||0
      };
      if(rec.hasBible){try{rec.bibleCache=await bibleCacheStatus(m)}catch(e){rec.bibleCache={state:'error',error:String(e&&e.message||e)}}}
      books.push(rec);
    }
    const appStorage=await diagAppStorage(metas);
    return {
      appVersion:APP_VERSION,
      dbName:DB_NAME,
      dbVersion:DB_VERSION,
      cryptoMode:hasWebCrypto()?'webcrypto':'js-fallback',
      generatedAt:new Date().toISOString(),
      userAgent:(typeof navigator!=='undefined'&&navigator.userAgent)||'',
      runtime:diagRuntime(),
      memory:memoryStats(),
      decode:decodePoolSnapshot(),
      storage:storage?{usage:storage.usage,quota:storage.quota,persisted}:null,
      appStorage,
      counts,
      migration:migration||null,
      vault:{enabled:lockEnabled(),unlocked:!!vaultKey,migrationDone:!!vaultMigration},
      books,
      pinyin:pinyinDebug(),
      cache:{content:sourceDocCache.stats(),books:bookCacheStats(),bible:{...bibleCacheStats}},
      perf:perfSummary(20),
      events:diagEvents.slice(-120)
    };
  }finally{endPerf()}
}
// Late binding: these helpers are created across several modules, so the
// public diagnostics handle is installed once every module has loaded.
try{window.__offlineLibrary={version:APP_VERSION,cryptoMode:hasWebCrypto()?'webcrypto':'js-fallback',diagnostics:buildDiagnostics,cleanOldGenerations,pinyinDebug,registerLanguagePack,setUiLanguage:(code)=>setUiLang(code),perf:perfSummary,perfReset,perfMarks:()=>perfMarks.slice(),events:()=>diagEvents.slice()} }catch(e){}
