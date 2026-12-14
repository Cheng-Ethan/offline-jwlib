// Background import queue. Full imports are staged as source + placeholder
// metadata in the foreground; this module parses them one by one. Two lanes
// keep a large/book parser and a small/book parser from blocking each other;
// both still yield between IndexedDB batches.
const IMPORT_QUEUE_ID='importQueueV1';
const IMPORT_QUEUE_LANES=['light','heavy'];
let importQueueBusy=false,importQueueTimer=null,importQueueCache=null,importQueueLoad=null;
const importQueueWrite=[];let importQueueWriteBusy=false;
let importQueueRunning={light:false,heavy:false};
let importQueueSourceBusy=false;
// The chosen File lives only for this session. The queue saves the package and
// parses from it; after a restart the source in IndexedDB is used instead.
const importFilesById=new Map();
function registerImportFile(id,file){if(id&&file)importFilesById.set(String(id),file)}
function getImportFile(id){return importFilesById.get(String(id))||null}
function dropImportFile(id){importFilesById.delete(String(id))}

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
    // If the database was not open yet, do not cache an empty queue forever;
    // a later call must be able to read the persisted items.
    if(!importQueueCache.length&&typeof idb!=='undefined'&&!idb)importQueueLoad=null;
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
  item.stage=item.needsSource?'source':'parse';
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
// The number of books that actually entered the queue is only known after the
// staging loop. Until then the batch total stays open so a partially staged
// batch is not reported as "the last one".
async function finalizeImportQueueBatch(batchId,total){
  if(!batchId)return;
  await readImportQueue();
  const count=Math.max(0,Number(total)||0);
  let changed=false;
  for(const item of importQueueCache){
    if(String(item.batchId||'')!==String(batchId))continue;
    item.batch=count;item.batchFinal=true;changed=true;
  }
  if(changed)await persistImportQueue();
}
async function pickImportQueueItem(lane){
  await readImportQueue();
  const item=importQueueCache.find(x=>!x.running&&x.stage!=='source'&&!!x.heavy===(lane==='heavy'));
  if(!item)return null;
  item.running=lane;
  await persistImportQueue();
  return {...item};
}
async function finishImportQueueItem(item,remove,error){
  await readImportQueue();
  const i=importQueueCache.findIndex(x=>String(x.bookId)===String(item.bookId));
  if(i>=0){
    const cur=importQueueCache[i];
    // The item may already have been handed to another lane (for example a
    // just-promoted source item that a parse lane picked up). Only the owner
    // may clear its running flag or remove it.
    const owned=!cur.running||!item.running||cur.running===item.running;
    if(owned){
      if(remove){importQueueCache.splice(i,1);dropImportFile(item.bookId)}
      else{
        cur.running=false;
        cur.attempts=Number(item.attempts||cur.attempts||0);
        cur.lastError=error||'';
      }
    }
  }
  importQueueSort(importQueueCache);
  await persistImportQueue();
  try{await updateLockIndicators(true)}catch(e){}
  try{await renderBooks()}catch(e){}
  try{if($('reader').style.display!=='block')await renderSection()}catch(e){}
}
async function discardCanceledImport(item){
  const id=String(item.bookId);
  importCancelRequested.delete(id);
  dropImportFile(id);
  try{
    if(item.prevMeta)await saveBookMeta(item.prevMeta);
    else await deleteBookRecord(id);
    if(!item.hadSource)await deleteBookSource(id);
  }catch(e){logDiag('warn','取消导入后清理失败',{id,message:e&&e.message||String(e)})}
  try{
    const i=importQueueCache?importQueueCache.findIndex(x=>String(x.bookId)===id):-1;
    if(i>=0)importQueueCache.splice(i,1);
    await persistImportQueue();
  }catch(e){}
  try{updateLockIndicators(true)}catch(e){}
  try{await renderBooks()}catch(e){}
}
async function cancelImportTask(id){
  const key=String(id);
  importCancelRequested.add(key);
  dropImportFile(key);
  await readImportQueue();
  const item=importQueueCache.find(x=>String(x.bookId)===key);
  if(!item)return;
  if(item.running){item.cancelling=true;await persistImportQueue();return}
  await discardCanceledImport(item);
}
async function cancelAllImportTasks(){
  await readImportQueue();
  const ids=importQueueCache.map(x=>String(x.bookId));
  for(const id of ids)await cancelImportTask(id);
}
async function processImportQueueItem(item){
  let remove=true,error='';
  try{
    let meta=await getBookMeta(item.bookId);
    if(!meta||!meta.indexing)return {remove:true,error:''};
    if(importCancelled(item.bookId))throw importCancelledError();
    // Phase 1: persist the original package first. This is the only step that
    // must survive a restart, so the queue drains every source copy before it
    // starts parsing any book.
    if(item.stage==='source'&&item.needsSource){
      if(!meta.hasSource){
        const file=getImportFile(item.bookId);
        if(!file)throw new Error('应用重启后原始文件已不在内存，请重新导入这份资料。');
        await saveBookSource(item.bookId,{file,name:meta.sourceName||file.name,size:Number(file.size||meta.sourceSize||0)});
        meta=await getBookMeta(item.bookId)||meta;
        try{bookLoadCache.delete(String(item.bookId))}catch(e){}
      }
      // The package is now on device storage. Release the picked file handle so
      // a long batch does not keep every chosen file (and its backing blob)
      // alive for the rest of the session; parsing reads the stored copy.
      dropImportFile(item.bookId);
      const i=importQueueCache.findIndex(x=>String(x.bookId)===String(item.bookId));
      if(i>=0){importQueueCache[i].stage='parse';importQueueCache[i].running=false;}
      await persistImportQueue();
      return {remove:false,error:'',stage:'parse'};
    }
    // Parse only from the saved package when one is required. The source-first
    // mode then works even if the original file was deleted from the device.
    let file=item.needsSource?await getBookSourceParseInput(item.bookId):getImportFile(item.bookId);
    if(!file&&!item.needsSource)file=await getBookSourceParseInput(item.bookId);
    if(!file)throw new Error(item.needsSource?'已保存的原始包不可用，无法整理':'原始包不可用，无法整理');
    // A queued book with a kept source package is source-backed: persistBook
    // blanks its parsed bodies, and reading takes images from the package.
    // Skip both here so a 200-300 MB book never holds all text and media.
    const sourceBacked=!!item.needsSource&&!meta.isIndex&&(!!item.sourceBacked||Number(item.size||0)>50*1024*1024);
    const b=await parseJwpub(file,()=>{}, {gen:item.gen,captureSource:false,discardBodies:sourceBacked,skipAssets:sourceBacked,shouldAbort:()=>importCancelled(item.bookId),onCheckpoint:()=>memoryCheckpoint()});
    if(String(b.id)!==String(item.bookId))throw new Error('整理后的出版物 ID 与原始包不一致');
    if(item.needsSource){
      b.hasSource=true;
      b.sourceName=meta.sourceName||b.sourceName||b.originalFilename||'';
      b.sourceSize=Number(meta.sourceSize||0)||Number(file.size||0);
      b.sourceState=meta.sourceState||'unknown';
    }else{
      b.hasSource=false;b.sourceName='';b.sourceSize=0;b.sourceState='none';
    }
    b.derived=!!(meta.isIndex&&!item.needsSource);
    b.importedAt=meta.importedAt||b.importedAt;
    b.originalFilename=meta.originalFilename||b.originalFilename;
    b.manifestName=meta.manifestName||b.manifestName;
    if(importCancelled(item.bookId))throw importCancelledError();
    await saveBook(b,parsedImportSaveOptions(b,!!item.needsSource,Number(item.size||0)));
    dropImportFile(item.bookId);
    if(!item.needsSource){try{await deleteBookSource(item.bookId)}catch(e){}}
    try{bookLoadCache.delete(String(item.bookId))}catch(e){}
    logDiag('info','后台整理出版物完成',{id:item.bookId,docs:b.docs?.length,assets:b.assets?.length,source:item.needsSource?1:0});
    try{if(!b.bibleData&&typeof closeBookSourceDb==='function')closeBookSourceDb(item.bookId)}catch(e){}
  }catch(e){
    if((e&&e.importCancelled)||importCancelled(item.bookId)){
      await discardCanceledImport(item);
      return {remove:true,error:'',cancelled:true};
    }
    error=String(e&&e.message||e||'');
    remove=false;
    const attempts=Number(item.attempts||0)+1;
    item.attempts=attempts;
    const restartLost=/应用重启后原始文件/.test(error);
    if(restartLost){
      // The file was only a session handle; a placeholder without a saved
      // package can never be finished, so remove it instead of leaving a ghost.
      await discardCanceledImport(item);
      return {remove:true,error:''};
    }
    if(attempts>=3)remove=true;
    try{
      const meta=await getBookMeta(item.bookId);
      if(meta){
        meta.indexing=false;meta.indexingError=error;meta.indexingAttempts=attempts;
        await saveBookMeta(meta);
      }
    }catch(_e){}
    logDiag('warn','后台整理出版物失败',{id:item.bookId,message:error,attempts});
    try{if(typeof closeBookSourceDb==='function')closeBookSourceDb(item.bookId)}catch(e){}
  }
  return {remove,error};
}
async function runImportQueueSource(){
  if(importQueueSourceBusy||importBusy)return;
  importQueueSourceBusy=true;updateImportQueueBusy();
  let item=null;
  try{
    await readImportQueue();
    item=importQueueCache.find(x=>!x.running&&x.stage==='source')||null;
    if(!item)return;
    item.running='source';
    await persistImportQueue();
    const copy={...item};
    const r=await processImportQueueItem(copy);
    await finishImportQueueItem(copy,r.remove,r.error);
  }catch(e){
    if(item)await finishImportQueueItem(item,false,String(e&&e.message||e||''));
  }finally{
    importQueueSourceBusy=false;updateImportQueueBusy();
    try{await updateLockIndicators(true)}catch(e){}
    scheduleImportQueue(150);
  }
}
async function runImportQueueLane(lane){
  if(importQueueRunning[lane]||importBusy)return;
  // Adaptive concurrency: the budget decides how many parse lanes may run at
  // once. On a 2GB phone this is one; on a roomy device two small books can be
  // parsed while a big one is skipped.
  if(importQueueActiveLanes()>=importQueueLaneLimit())return;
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
    try{if(memoryBudget().tight)memoryTrimAll()}catch(e){}
    if(importQueueCache&&importQueueCache.length)scheduleImportQueue(180);
    else try{if(typeof decodePoolShutdown==='function')decodePoolShutdown()}catch(e){}
  }
}
function importQueueActiveLanes(){return (importQueueRunning.light?1:0)+(importQueueRunning.heavy?1:0)}
function importQueueLaneLimit(){
  try{return Math.max(1,Number(memoryBudget().maxLanes)||1)}catch(e){return 1}
}
// Decode workers follow the memory tier and the work that is actually left: a
// single remaining book keeps at most two (one to decode while the main thread
// reads SQLite), a longer batch may use the full pool, and an empty queue
// releases them instead of leaving idle threads for the rest of the session.
function syncDecodePool(items){
  try{
    if(typeof decodePoolSetBudget!=='function')return;
    if(typeof decodePoolShutdown!=='function')return;
    if(!items||!items.length){decodePoolShutdown();return}
    const b=memoryBudget();
    const want=Math.min(Math.max(1,Number(b.decodeWorkers)||1),Math.max(2,items.length));
    decodePoolSetBudget(b.tight?1:want);
  }catch(e){}
}
function updateImportQueueBusy(){importQueueBusy=!!(importQueueRunning.heavy||importQueueRunning.light||importQueueSourceBusy)}
function scheduleImportQueue(delay=800){
  if(importQueueTimer)return;
  if(importBusy)return;
  if(lockEnabled()&&!vaultKey)return;
  if(typeof document!=='undefined'&&document.visibilityState==='hidden')return;
  importQueueTimer=setTimeout(()=>{
    importQueueTimer=null;
    readImportQueue().then(items=>{
      // Saving a package and parsing another one overlap: the package lives in
      // the source database, so waiting for every copy before the first parse
      // only delays the first readable book.
      const hasSource=items.some(x=>x.stage==='source');
      const hasParse=items.some(x=>x.stage!=='source');
      syncDecodePool(items);
      if(hasSource&&!importQueueSourceBusy)runImportQueueSource();
      if(hasParse&&importQueueActiveLanes()<importQueueLaneLimit()){
        if(!memoryCanStart(0)){scheduleImportQueue(1200);return}
        for(const lane of IMPORT_QUEUE_LANES){
          if(importQueueActiveLanes()>=importQueueLaneLimit())break;
          runImportQueueLane(lane);
        }
      }
    }).catch(()=>{});
  },Math.max(200,Number(delay)||0));
}
function showImportQueueStatus(){
  document.getElementById('importQueuePanel')?.remove();
  const panel=document.createElement('div');panel.id='importQueuePanel';panel.className='vv-overlay';
  panel.style.cssText='z-index:200001;background:rgba(0,0,0,.35)';
  const box=document.createElement('div');box.className='vv-box';
  box.style.cssText='background:#fff;color:#172026;border-radius:14px;padding:18px;max-width:460px;width:100%;box-sizing:border-box;box-shadow:0 16px 48px rgba(0,0,0,.28);font:14px/1.5 system-ui,-apple-system,sans-serif';
  const title=document.createElement('div');title.style.cssText='font-weight:700;font-size:16px;margin-bottom:4px';title.textContent=t('导入队列');
  const sub=document.createElement('div');sub.style.cssText='font-size:12px;color:#5d7079;margin-bottom:8px;white-space:pre-wrap';
  const list=document.createElement('div');list.id='importQueueList';
  const actions=document.createElement('div');actions.id='importQueueActions';actions.style.cssText='display:flex;gap:8px;justify-content:flex-end;margin-top:12px';
  box.append(title,sub,list,actions);panel.appendChild(box);document.body.appendChild(panel);
  let timer=null;
  const close=()=>{try{clearInterval(timer)}catch(e){}panel.remove()};
  panel.onclick=e=>{if(e.target===panel)close()};
  const render=async()=>{
    if(!document.body.contains(panel))return;
    const items=await readImportQueue();
    const running=items.find(x=>x.running);
    // Progress is counted per import batch and from completed queue items, not
    // from the position the book had in the file picker: the queue sorts and
    // removes items while it runs, so the original index would look frozen.
    const focus=running||items[0]||null;
    let batchIndex=0,batchTotal=0;
    if(focus){
      const keyOf=x=>x.batchId?String(x.batchId):'legacy:'+Number(x.batch||0);
      const key=keyOf(focus);
      const group=items.filter(x=>keyOf(x)===key);
      const finalized=focus.batchId?focus.batchFinal!==false:true;
      batchTotal=finalized?Math.max(Number(focus.batch||0),group.length):group.length;
      const done=finalized?Math.max(0,batchTotal-group.length):0;
      batchIndex=batchTotal?Math.min(batchTotal,done+1):0;
    }
    title.textContent=items.length&&batchTotal?`${t('导入队列')} · ${t('第')} ${batchIndex} / ${t('共')} ${batchTotal} ${t('份资料')}`:t('导入队列');
    if(running)sub.textContent=`《${running.title||running.bookId}》${running.running==='source'?t('正在保存原始包'):t('正在整理')}`;
    else sub.textContent=items.length?t('等待开始'):'';
    list.innerHTML='';
    if(!items.length){const empty=document.createElement('div');empty.style.cssText='color:#5d7079;font-size:13px;padding:4px 0';empty.textContent=t('没有待整理的资料。');list.appendChild(empty)}
    for(const [index,item] of items.entries()){
      const row=document.createElement('div');row.style.cssText='display:flex;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid #eef1f3';
      const num=document.createElement('span');num.style.cssText='width:18px;flex:none;color:#8a9aa1;font-size:11px;text-align:right';num.textContent=String(index+1);
      const name=document.createElement('div');name.style.cssText='flex:1;min-width:0;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
      name.textContent=item.title||String(item.bookId);
      const state=document.createElement('span');state.style.cssText='font-size:11px;color:#5d7079;white-space:nowrap';
      state.textContent=item.running==='source'?t('正在保存原始包'):(item.running?t('正在整理'):(item.stage==='source'?t('等待保存原始包'):t('排队中')));
      const btn=document.createElement('button');btn.type='button';btn.className='btn secondary';btn.style.cssText='padding:5px 9px;font-size:12px';
      btn.textContent=item.running?t('停止'):t('取消');
      btn.onclick=()=>{cancelImportTask(item.bookId).then(()=>render()).catch(()=>{})};
      row.append(num,name,state,btn);list.appendChild(row);
    }
    actions.innerHTML='';
    const closeBtn=document.createElement('button');closeBtn.type='button';closeBtn.className='btn secondary';closeBtn.textContent=t('关闭');closeBtn.onclick=close;actions.appendChild(closeBtn);
    if(items.length){
      const all=document.createElement('button');all.type='button';all.className='btn ghost';all.textContent=t('全部取消');
      all.onclick=async()=>{
        if(!(await askConfirm(t('取消全部导入'),t('排队和正在整理的资料会停止，未完成的记录会删除。'),t('全部取消'))))return;
        await cancelAllImportTasks();render();
      };
      actions.appendChild(all);
    }
  };
  render().catch(()=>{});timer=setInterval(()=>{render().catch(()=>{})},1500);
}
