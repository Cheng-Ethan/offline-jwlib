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
    return {
      appVersion:APP_VERSION,
      dbName:DB_NAME,
      dbVersion:DB_VERSION,
      cryptoMode:hasWebCrypto()?'webcrypto':'js-fallback',
      generatedAt:new Date().toISOString(),
      userAgent:(typeof navigator!=='undefined'&&navigator.userAgent)||'',
      storage:storage?{usage:storage.usage,quota:storage.quota,persisted}:null,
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
