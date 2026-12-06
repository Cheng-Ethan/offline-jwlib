// Background import queue. Full imports are staged as source + placeholder
// metadata in the foreground; this module parses them one by one. Two lanes
// keep a large/book parser and a small/book parser from blocking each other;
// both still yield between IndexedDB batches.
const IMPORT_QUEUE_ID='importQueueV1';
const IMPORT_QUEUE_LANES=['light','heavy'];
let importQueueBusy=false,importQueueTimer=null,importQueueCache=null,importQueueLoad=null;
const importQueueWrite=[];let importQueueWriteBusy=false;
let importQueueRunning={light:false,heavy:false};

function importQueueSort(items){
  const now=Date.now();
  return items.sort((a,b)=>{
    const aa=(now-Number(a.createdAt||0))>15*60000?0:1;
    const bb=(now-Number(b.createdAt||0))>15*60000?0:1;
    return aa-bb||(a.heavy?1:0)-(b.heavy?1:0)||Number(a.size||0)-Number(b.size||0)||Number(a.createdAt||0)-Number(b.createdAt||0);
  });
}
async function readImportQueue(){
  if(importQueueCache)return importQueueCache.map(x=>({...x}));
  if(!importQueueLoad)importQueueLoad=(async()=>{
    let items=[];
    try{const rec=await reqP(tx('system').get(IMPORT_QUEUE_ID));if(rec&&Array.isArray(rec.items))items=rec.items}catch(e){}
    for(const item of items)item.running=false;
    importQueueCache=importQueueSort(items);
    return importQueueCache;
  })();
  await importQueueLoad;
  return importQueueCache.map(x=>({...x}));
}
async function persistImportQueue(){
  if(!importQueueCache)return;
  const snapshot=importQueueCache.map(x=>({...x}));
  importQueueWrite.push(snapshot);
  if(importQueueWriteBusy)return;
  importQueueWriteBusy=true;
  try{
    while(importQueueWrite.length){
      const items=importQueueWrite.shift();
      try{
        if(!items.length)await reqP(tx('system','readwrite').delete(IMPORT_QUEUE_ID));
        else await reqP(tx('system','readwrite').put({id:IMPORT_QUEUE_ID,items,updatedAt:Date.now()}));
      }catch(e){}
    }
  }finally{importQueueWriteBusy=false}
}
async function enqueueImportBook(item){
  await readImportQueue();
  item.running=false;
  item.size=Number(item.size||0);
  item.heavy=item.heavy!==undefined?!!item.heavy:(!!item.sourceBacked||!!item.bible||item.size>50*1024*1024);
  const i=importQueueCache.findIndex(x=>String(x.bookId)===String(item.bookId));
  if(i>=0)importQueueCache[i]={...importQueueCache[i],...item};
  else importQueueCache.push(item);
  importQueueSort(importQueueCache);
  await persistImportQueue();
  try{updateLockIndicators(true)}catch(e){}
  scheduleImportQueue(300);
}
async function pickImportQueueItem(lane){
  await readImportQueue();
  const item=importQueueCache.find(x=>!x.running&&!!x.heavy===(lane==='heavy'));
  if(!item)return null;
  item.running=lane;
  await persistImportQueue();
  return {...item};
}
async function finishImportQueueItem(item,remove,error){
  await readImportQueue();
  const i=importQueueCache.findIndex(x=>String(x.bookId)===String(item.bookId));
  if(i>=0){
    if(remove)importQueueCache.splice(i,1);
    else{
      importQueueCache[i].running=false;
      importQueueCache[i].attempts=Number(item.attempts||importQueueCache[i].attempts||0);
      importQueueCache[i].lastError=error||'';
    }
  }
  importQueueSort(importQueueCache);
  await persistImportQueue();
  try{await updateLockIndicators(true)}catch(e){}
  try{await renderBooks()}catch(e){}
  try{if($('reader').style.display!=='block')await renderSection()}catch(e){}
}
async function processImportQueueItem(item){
  let remove=true,error='';
  try{
    const meta=await getBookMeta(item.bookId);
    if(!meta||!meta.indexing)return {remove:true,error:''};
    const file=await getBookSourceParseInput(item.bookId);
    if(!file)throw new Error('原始包不可用，无法整理');
    // A queued book with a kept source package is source-backed: persistBook
    // blanks its parsed bodies, and reading takes images from the package.
    // Skip both here so a 200-300 MB book never holds all text and media.
    const sourceBacked=!meta.isIndex&&(!!item.sourceBacked||Number(item.size||0)>50*1024*1024);
    const b=await parseJwpub(file,()=>{}, {gen:item.gen,captureSource:false,discardBodies:sourceBacked,skipAssets:sourceBacked});
    if(String(b.id)!==String(item.bookId))throw new Error('整理后的出版物 ID 与原始包不一致');
    b.hasSource=true;
    b.sourceName=meta.sourceName||b.sourceName||b.originalFilename||'';
    b.sourceSize=Number(meta.sourceSize||0)||Number(file.size||0);
    b.sourceState=meta.sourceState||(meta.hasSource?'unknown':'none');
    b.importedAt=meta.importedAt||b.importedAt;
    b.originalFilename=meta.originalFilename||b.originalFilename;
    b.manifestName=meta.manifestName||b.manifestName;
    await saveBook(b,parsedImportSaveOptions(b,true,Number(item.size||0)));
    try{bookLoadCache.delete(String(item.bookId))}catch(e){}
    logDiag('info','后台整理出版物完成',{id:item.bookId,docs:b.docs?.length,assets:b.assets?.length});
  }catch(e){
    error=String(e&&e.message||e||'');
    remove=false;
    const attempts=Number(item.attempts||0)+1;
    item.attempts=attempts;
    if(attempts>=3)remove=true;
    try{
      const meta=await getBookMeta(item.bookId);
      if(meta){
        meta.indexing=false;meta.indexingError=error;meta.indexingAttempts=attempts;
        await saveBookMeta(meta);
      }
    }catch(_e){}
    logDiag('warn','后台整理出版物失败',{id:item.bookId,message:error,attempts});
  }
  return {remove,error};
}
async function runImportQueueLane(lane){
  if(importQueueRunning[lane]||importBusy)return;
  importQueueRunning[lane]=true;updateImportQueueBusy();
  let item=null;
  try{
    item=await pickImportQueueItem(lane);
    if(!item)return;
    const r=await processImportQueueItem(item);
    await finishImportQueueItem(item,r.remove,r.error);
  }catch(e){
    if(item)await finishImportQueueItem(item,false,String(e&&e.message||e||''));
  }finally{
    importQueueRunning[lane]=false;updateImportQueueBusy();
    try{await updateLockIndicators(true)}catch(e){}
    try{if(typeof warmBibleSourceDb==='function')setTimeout(()=>warmBibleSourceDb(),1200)}catch(e){}
    if(importQueueCache&&importQueueCache.length)scheduleImportQueue(700);
  }
}
function updateImportQueueBusy(){importQueueBusy=!!(importQueueRunning.heavy||importQueueRunning.light)}
function scheduleImportQueue(delay=800){
  if(importQueueTimer)return;
  if(importBusy)return;
  if(lockEnabled()&&!vaultKey)return;
  if(typeof document!=='undefined'&&document.visibilityState==='hidden')return;
  importQueueTimer=setTimeout(()=>{
    importQueueTimer=null;
    for(const lane of IMPORT_QUEUE_LANES)runImportQueueLane(lane);
  },Math.max(200,Number(delay)||0));
}
function showImportQueueStatus(){
  readImportQueue().then(async items=>{
    const metas=await allBooks().catch(()=>[]);
    const byId=new Map(metas.map(m=>[String(m.id),m]));
    const lines=[`${items.length} ${t('本待整理')}`,''];
    for(const item of items){
      const m=byId.get(String(item.bookId))||{};
      const state=item.running?t('正在整理'):m.indexingError?t('整理失败'):m.indexing?t('排队中'):t('已完成');
      lines.push(`《${m.displayTitle||m.title||item.bookId}》：${state}${item.attempts?` · ${t('尝试')} ${item.attempts}`:''}`);
    }
    lines.push('','关闭窗口不会停止后台整理；完成后书库和当前栏目会自动刷新。');
    say(t('导入队列'),lines.join('\n'));
  }).catch(()=>say(t('导入队列'),t('读取队列失败')));
}
