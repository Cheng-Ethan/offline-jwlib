// Background import queue for large source-backed books. The foreground only
// stores the original package and a placeholder metadata record; the queue
// parses the database, writes TOC/body metadata and marks the book ready.
let importQueueBusy=false,importQueueTimer=null;
const IMPORT_QUEUE_ID='importQueueV1';
async function readImportQueue(){
  try{const rec=await reqP(tx('system').get(IMPORT_QUEUE_ID));return rec&&Array.isArray(rec.items)?rec.items:[]}catch(e){return []}
}
async function writeImportQueue(items){
  try{
    if(!items.length)await reqP(tx('system','readwrite').delete(IMPORT_QUEUE_ID));
    else await reqP(tx('system','readwrite').put({id:IMPORT_QUEUE_ID,items,updatedAt:Date.now()}));
  }catch(e){}
}
async function enqueueImportBook(item){
  const items=await readImportQueue();
  if(!items.some(x=>String(x.bookId)===String(item.bookId)))items.push(item);
  items.sort((a,b)=>(a.bible?1:0)-(b.bible?1:0)||Number(a.createdAt||0)-Number(b.createdAt||0));
  await writeImportQueue(items);
  try{updateLockIndicators(true)}catch(e){}
  scheduleImportQueue(600);
}
async function runImportQueueSlice(){
  if(importQueueBusy||importBusy)return;
  const items=await readImportQueue();
  if(!items.length)return;
  const item=items[0];
  importQueueBusy=true;
  let remove=true,error='';
  try{
    const meta=await getBookMeta(item.bookId);
    if(!meta||!meta.indexing){return}
    const src=await getBookSource(item.bookId);
    const file=src&&(src.jwpub instanceof Blob?src.jwpub:(src.file instanceof Blob?src.file:null));
    if(!file)throw new Error('原始包不可用，无法整理');
    const b=await parseJwpub(file,()=>{}, {gen:item.gen,captureSource:false});
    if(String(b.id)!==String(item.bookId))throw new Error('整理后的出版物 ID 与原始包不一致');
    b.hasSource=true;
    b.sourceName=meta.sourceName||b.sourceName||b.originalFilename||'';
    b.sourceSize=Number(meta.sourceSize||0)||Number(src.size||0);
    b.sourceState=meta.sourceState||sourceStateOfRecord(src);
    b.importedAt=meta.importedAt||b.importedAt;
    b.originalFilename=meta.originalFilename||b.originalFilename;
    b.manifestName=meta.manifestName||b.manifestName;
    await saveBook(b,{sourceBacked:!!item.sourceBacked,sourceBackedBible:!!item.sourceBacked&&!!b.bibleData});
    try{bookLoadCache.delete(String(item.bookId))}catch(e){}
    remove=true;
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
  }finally{
    importQueueBusy=false;
    const latest=await readImportQueue();
    const rest=latest.filter(x=>String(x.bookId)!==String(item.bookId));
    if(!remove)rest.push(item);
    rest.sort((a,b)=>(a.bible?1:0)-(b.bible?1:0)||Number(a.createdAt||0)-Number(b.createdAt||0));
    await writeImportQueue(rest);
    try{await updateLockIndicators(true)}catch(e){}
    try{await renderBooks()}catch(e){}
    try{if($('reader').style.display!=='block')await renderSection()}catch(e){}
    if(rest.length)scheduleImportQueue(900);
    try{if(typeof warmBibleSourceDb==='function')setTimeout(()=>warmBibleSourceDb(),1200)}catch(e){}
  }
}
function scheduleImportQueue(delay=800){
  if(importQueueTimer||importQueueBusy)return;
  if(typeof importBusy!=='undefined'&&importBusy)return;
  if(lockEnabled()&&!vaultKey)return;
  if(typeof document!=='undefined'&&document.visibilityState==='hidden')return;
  importQueueTimer=setTimeout(()=>{importQueueTimer=null;runImportQueueSlice()},Math.max(200,Number(delay)||0));
}

function showImportQueueStatus(){
  readImportQueue().then(async items=>{
    const metas=await allBooks().catch(()=>[]);
    const byId=new Map(metas.map(m=>[String(m.id),m]));
    const lines=[`${items.length} ${t('本待整理')}`,''];
    for(const item of items){
      const m=byId.get(String(item.bookId))||{};
      const state=m.indexingError?t('整理失败'):m.indexing?t('排队中/整理中'):t('已完成');
      lines.push(`《${m.displayTitle||m.title||item.bookId}》：${state}${item.attempts?` · ${t('尝试')} ${item.attempts}`:''}`);
    }
    lines.push('','关闭窗口不会停止后台整理；完成后书库和当前栏目会自动刷新。');
    say(t('导入队列'),lines.join('\n'));
  }).catch(()=>say(t('导入队列'),t('读取队列失败')));
}
