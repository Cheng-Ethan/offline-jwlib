// Backup creation: personal data and the hybrid library package.
let restoreMode='library';
// Old backups contain the previous lang_symbol_year_issue book ids. Rewrite
// them to the stable id before saving so notes/highlights still line up.
function buildRestoreIdMap(books){
  const idMap=new Map();
  for(const b of books){
    if(!b||!shouldMigrateId(b))continue;
    const old=String(b.id),next=idFor(b);
    if(next===old)continue;
    idMap.set(old,next);b.id=next;
  }
  return idMap;
}
function remapUserDataIds(idMap,notes,highlights,marks,history){
  if(!idMap||!idMap.size)return;
  const noteIdMap=new Map();
  const remapId=(id,oldId,newId)=>{const s=String(id);if(s.startsWith('answer:'+oldId+':'))return 'answer:'+newId+s.slice(('answer:'+oldId).length);if(s.startsWith(oldId+':'))return newId+s.slice(oldId.length);return s};
  for(const n of notes){
    const old=String(n.bookId||''),next=idMap.get(old);if(!next)continue;
    const nid=remapId(n.id,old,next);if(nid!==String(n.id))noteIdMap.set(String(n.id),nid);
    n.id=nid;n.bookId=next;
  }
  for(const h of highlights){
    const old=String(h.bookId||''),next=idMap.get(old);if(!next)continue;
    h.bookId=next;
    if(h.noteId&&noteIdMap.has(String(h.noteId)))h.noteId=noteIdMap.get(String(h.noteId));
  }
  for(const m of marks){const old=String(m.bookId||''),next=idMap.get(old);if(!next)continue;m.id=remapId(m.id,old,next);m.bookId=next}
  for(const h of history){const old=String(h.bookId||''),next=idMap.get(old);if(!next)continue;h.id=remapId(h.id,old,next);h.bookId=next}
}
const VAULT_BACKUP_MAGIC='OLVAULT1\n';
let pendingVaultInstall=null;
async function installPendingVault(){
  if(!pendingVaultInstall||lockEnabled())return;
  const pending=pendingVaultInstall;pendingVaultInstall=null;
  await persistLockMeta(pending.lock);
  await setVaultRaw(pending.raw);
  try{await setVaultMigrationDone(false)}catch(e){}
  logDiag('info','从加密备份安装应用锁',{format:'offline-library-vault-v1'});
}
async function isVaultBackup(file){try{return (await file.slice(0,VAULT_BACKUP_MAGIC.length).text())===VAULT_BACKUP_MAGIC}catch(e){return false}}
async function decryptVaultBackupFile(file){
  const lenBuf=await file.slice(VAULT_BACKUP_MAGIC.length,VAULT_BACKUP_MAGIC.length+4).arrayBuffer();
  const len=new DataView(lenBuf).getUint32(0);
  const header=JSON.parse(await file.slice(VAULT_BACKUP_MAGIC.length+4,VAULT_BACKUP_MAGIC.length+4+len).text());
  const cipher=new Uint8Array(await file.slice(VAULT_BACKUP_MAGIC.length+4+len).arrayBuffer());
  const secret=prompt(t('输入备份密码或恢复码'));
  if(secret===null)return null;
  const unlocked=await unwrapVaultKeyFromMeta(header.lock,secret);
  const plain=await decryptBytesWithKey(cipher,unlocked.key,'backup');
  if(!lockEnabled())pendingVaultInstall={lock:header.lock,raw:unlocked.raw};
  return new Blob([plain],{type:'application/json'});
}
const RESTORE_DERIVED_SYSTEM_IDS=new Set(['canonicalAnchorsV1','migratedV3','migratedStableIds','categoryIdsV1','lockMeta','lockedNamesSealedV1','vaultMigrationFlag']);
function snapshotLocalStorage(){
  const out={};
  const skip=new Set([LOCK_META_KEY,LOCK_SKIP_KEY,LOCK_ATTENTION_KEY]);
  try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k&&k.startsWith('offlineLibrary')&&!skip.has(k))out[k]=localStorage.getItem(k)}}catch(e){}
  return out;
}
async function snapshotSystemStore(){
  const out=[];
  await new Promise((res,rej)=>{
    const t=idb.transaction('system','readonly');
    const r=t.objectStore('system').openCursor();
    r.onsuccess=e=>{const c=e.target.result;if(c){const v=c.value;if(v&&!RESTORE_DERIVED_SYSTEM_IDS.has(String(v.id)))out.push(v);c.continue()}else res()};
    r.onerror=()=>rej(r.error);
  });
  return out;
}
function applyRestoredSettings(){
  try{
    try{const packs=JSON.parse(localStorage.getItem('offlineLibraryLanguagePacks')||'{}');for(const [code,pack] of Object.entries(packs))registerLanguagePack(code,pack.meta,pack.messages,false)}catch(e){}
    const savedUi=localStorage.getItem('offlineLibraryUiLang');
    if(savedUi&&UI_LANGS[savedUi])uiLang=savedUi;
    const savedContent=localStorage.getItem('offlineLibraryContentLang');
    if(savedContent)contentLangFilter=savedContent;
    const pron=localStorage.getItem('offlineLibraryPronunciation');
    if(pron!==null)setPinyin(pron==='1');
    try{sidebarCollapsed=localStorage.getItem('offlineLibrarySidebarCollapsed')==='1';tocHidden=localStorage.getItem('offlineLibraryTocHidden')==='1';applySidebarState();applyTocState()}catch(e){}
    try{readerSearchSelected=loadReaderSearchSelected()}catch(e){}
    try{const id=localStorage.getItem('offlineLibraryBibleId');if(id)currentBibleId=id}catch(e){}
    applyI18n();
  }catch(e){logDiag('warn','恢复界面设置失败',{message:e&&e.message||String(e)})}
}
function backupDateName(){
  const d=new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function backupPackageName(opts,encrypted){
  const ext=encrypted?'olvault':'olbak';
  if(opts.books===false)return `offline-library-notes-${backupDateName()}.${ext}`;
  return `offline-library-backup-${backupDateName()}.${ext}`;
}
async function collectUserDataBundle(){
  const [notes,tags,highlights,bookmarks,history,categories,system,localStorageData]=await Promise.all([
    getAllUser('notes'),getAllUser('tags'),getAllUser('highlights'),getAllUser('bookmarks'),
    getAllUser('history'),getAllUser('categories'),snapshotSystemStore(),snapshotLocalStorage()
  ]);
  return {
    format:'offline-library-userdata-v1',appVersion:APP_VERSION,createdAt:new Date().toISOString(),
    notes:notes||[],tags:tags||[],highlights:highlights||[],bookmarks:bookmarks||[],
    history:history||[],categories:categories||[],system:system||[],localStorage:localStorageData||{}
  };
}
async function backupEstimate(opts){
  const metas=opts.books===false?[]:await allBooks();
  let sourceBytes=0;
  if(opts.books!==false){
    if(opts.sources!==false)sourceBytes=await bookSourceTotalBytes();
    else sourceBytes=metas.reduce((n,m)=>n+(m.sourceBacked&&m.hasSource?Number(m.sourceSize||0):0),0);
  }
  const bookBytes=metas.reduce((n,m)=>n+Number(m.estimatedSize||0),0);
  return {metas,sourceBytes,bookBytes,est:bookBytes+sourceBytes,count:metas.length};
}
// Parsed books are written as small independent entries instead of one giant
// JSON object. Restore can then write documents and assets as they arrive and
// never holds a 100MB+ book in memory. Extract packs are included here, which
// the old loadBook({skipExtractAssets}) path deliberately skipped.
async function writeParsedBookV2(writer,m,state,paint){
  const id=String(m.id),oldGen=m.gen,gen=oldGen||Date.now();
  paint('正在读取正文和图片…',true);
  let docsRaw=[];
  try{docsRaw=await reqP(tx('bookDocs').index('byBook').getAll(id))}catch(e){}
  const docs=docsRaw.filter(d=>oldGen===undefined||d.gen===undefined||d.gen===oldGen).map(({key:_k,bookId:_b,gen:_g,...d})=>d);
  let assetKeys=[];
  try{assetKeys=await reqP(tx('bookAssets').index('byBook').getAllKeys(id))}catch(e){}
  const meta={...m,id,gen};
  paint('正在打包书目…',true);
  await writer.beginEntry(2,{
    kind:'book',mode:'parsed-v2',bookId:id,title:m.displayTitle||m.title||id,
    docCount:docs.length,assetCount:Number(m.assetCount||assetKeys.length),gen,
    meta:backupPkgPickMeta(m)
  },'gzip');
  await writePackedValue(meta,writer,()=>{},state);
  await writer.endEntry();
  const DOC_CHUNK=32;
  for(let i=0,chunk=0;i<docs.length;i+=DOC_CHUNK,chunk++){
    paint(`正在打包正文… ${Math.min(i+DOC_CHUNK,docs.length)} / ${docs.length}`,true);
    await writer.beginEntry(5,{kind:'bookDoc',bookId:id,gen,chunk},'gzip');
    await writePackedValue(docs.slice(i,i+DOC_CHUNK),writer,()=>{},state);
    await writer.endEntry();
  }
  let written=0;
  for(const key of assetKeys){
    const rec=await reqP(tx('bookAssets').get(key));
    if(!rec||(oldGen!==undefined&&rec.gen!==undefined&&rec.gen!==oldGen))continue;
    paint(`正在打包图片和摘录… ${++written} / ${assetKeys.length}`,true);
    await writer.beginEntry(6,{kind:'bookAsset',bookId:id,gen,name:String(rec.name||'')},'store');
    await writer.writeStoredBlob(rec.blob);
    await writer.endEntry();
  }
  let aux=null;
  try{aux=await getBookAux(id,oldGen)}catch(e){}
  if(aux){
    paint('正在打包索引和摘录位置…',true);
    await writer.beginEntry(7,{kind:'bookAux',bookId:id,gen},'gzip');
    await writePackedValue(aux,writer,()=>{},state);
    await writer.endEntry();
  }
}
const BACKUP_CKPT_ID='backupCheckpointV1';
const BACKUP_PARTIAL_NAME='backup-partial.olbak';
const BACKUP_DIRECT_SHARE_MAX=200*1024*1024;
async function readBackupCheckpoint(){
  try{return await reqP(tx('system').get(BACKUP_CKPT_ID))}catch(e){return null}
}
async function saveBackupCheckpoint(rec){
  try{await reqP(tx('system','readwrite').put(Object.assign({id:BACKUP_CKPT_ID},rec,{updatedAt:Date.now()})))}catch(e){logDiag('warn','保存备份断点失败',{message:e&&e.message||String(e)})}
}
async function clearBackupCheckpoint(){
  try{await reqP(tx('system','readwrite').delete(BACKUP_CKPT_ID))}catch(e){}
}
async function discardBackupCheckpoint(){
  let ck=null;try{ck=await readBackupCheckpoint()}catch(e){}
  if(ck&&ck.partialName)await streamTargetRemove(ck.partialName);
  await clearBackupCheckpoint();
}
function backupCancelledError(){const e=new Error('已取消');e.cancelled=true;return e}
async function exportBackup(opts={}){
  const resume=!!opts.resume;
  let checkpoint=null;
  let options;
  if(resume){
    checkpoint=await readBackupCheckpoint();
    if(!checkpoint)throw new Error('没有找到未完成的备份。');
    options=Object.assign({personal:true,books:true,sources:true,password:String(opts.password||'')},checkpoint.options||{});
    options.background=!!opts.background;
    options.onProgress=typeof opts.onProgress==='function'?opts.onProgress:null;
  }else{
    options={personal:opts.personal!==false,books:opts.books!==false,sources:opts.sources!==false,password:String(opts.password||''),background:!!opts.background,onProgress:typeof opts.onProgress==='function'?opts.onProgress:null};
    await discardBackupCheckpoint();
  }
  const endPerf=perfStart('导出备份',{personal:options.personal?1:0,books:options.books?1:0,sources:options.sources?1:0});
  let writer=null,lastCommitted=checkpoint?Number(checkpoint.bytes||0):0;
  try{
    if(lockEnabled()&&!vaultKey)throw new Error(t('应用锁已锁定，请先解锁再备份。'));
    const {metas,sourceBytes,est,count}=await backupEstimate(options);
    const total=checkpoint?Number(checkpoint.total||metas.length):metas.length;
    const booksDone=new Set(((checkpoint&&checkpoint.books)||[]).map(String));
    let done=lastCommitted,lastPaint=0,bookCount=booksDone.size,sourceCount=0,parsedCount=0;
    for(const e of (checkpoint&&checkpoint.entries)||[]){
      if(e.kind!=='book')continue;
      if(e.mode==='source')sourceCount++;else parsedCount++;
    }
    let currentIndex=0,currentTitle='',currentStep=resume?'正在继续上次备份…':'正在准备备份…';
    const recent=[];
    const paint=(step,force)=>{
      if(step)currentStep=step;
      const now=Date.now();
      if(!force&&now-lastPaint<250)return;
      lastPaint=now;
      const target=est>0?Math.min(est,done):done;
      const pct=est>0?Math.min(100,Math.round(target/est*100)):0;
      const head=currentIndex>0
        ?`${t('第')} ${currentIndex} / ${metas.length} ${t('份资料')}\n${currentTitle?`《${currentTitle}》\n`:''}`
        :`${currentTitle||t('正在准备…')}\n`;
      const plan=options.books?`${t('共')} ${metas.length} ${t('份资料')}${sourceCount?` · ${t('已打包原始包')} ${sourceCount} ${t('个')}`:''}`:`${t('仅个人数据')}`;
      if(options.onProgress)options.onProgress({stage:currentStep,title:currentTitle,current:currentIndex,total:metas.length,done,est,bytesDone:done,bytesTotal:est,percent:pct,recent:[...recent],sourceCount,parsedCount});
      if(options.background)return;
      say(t('正在备份'),`${head}\n${t(currentStep)}\n\n${plan}\n${t('已写入')}：${fmtMb(done)}${est>0?` / ${fmtMb(est)}（${pct}%）`:''}\n${t('备份会边写边压缩，实际文件通常更小。')}`,true);
    };
    paint('正在准备备份…',true);await tick();
    await streamTargetCheckSpace(Math.max(0,est-done));
    const output=await createStreamTarget(checkpoint?checkpoint.partialName:BACKUP_PARTIAL_NAME,{
      resumeBytes:checkpoint?Number(checkpoint.bytes||0):0,
      estimateBytes:est
    });
    writer=await createBackupPackageWriter({
      output,
      password:options.password,
      counts:checkpoint?checkpoint.counts:{books:options.books?count:0,personal:options.personal?1:0},
      resume:checkpoint||null,
      onProgress:bytes=>{done=bytes;paint(currentStep)}
    });
    const state={lastYield:Date.now()};
    const savePoint=async(patch)=>{
      const snap=await writer.checkpoint();
      lastCommitted=snap.bytes;
      await saveBackupCheckpoint(Object.assign(snap,{
        partialName:output.name,
        total,
        options:{personal:options.personal,books:options.books,sources:options.sources},
        name:backupPackageName(options,writer.encrypted),
        books:[...booksDone]
      },patch||{}));
    };
    if(options.books){
      for(let i=0;i<metas.length;i++){
        if(backgroundJobCancelled())throw backupCancelledError();
        const m=metas[i];
        const title=m.displayTitle||m.title||m.id;
        if(booksDone.has(String(m.id))){bookCount++;continue}
        currentIndex=i+1;currentTitle=title;currentStep='正在读取原始包…';paint(currentStep,true);
        let info=null;
        if((options.sources||m.sourceBacked)&&m.hasSource){
          try{info=await getBookSourceInfo(m.id)}catch(e){logDiag('warn','备份时读取原始包信息失败，改用解析内容',{id:m.id,message:e&&e.message||String(e)})}
        }
        let rawIter=null,firstChunk=null;
        if(info&&info.raw){
          try{
            const iter=bookSourceChunks(m.id);
            const first=await iter.next();
            if(!first.done){rawIter=iter;firstChunk=first.value}
          }catch(e){logDiag('warn','备份时读取原始包失败，改用解析内容',{id:m.id,message:e&&e.message||String(e)})}
        }
        if(rawIter){
          currentStep='正在打包原始包…';paint(currentStep,true);
          let light=null;
          try{light=await loadBookMetadataForSource(m.id)}catch(e){logDiag('warn','备份时读取书目元数据失败',{id:m.id,message:e&&e.message||String(e)})}
          if(light){
            await writer.beginEntry(4,{kind:'bookMeta',bookId:String(m.id),title},'gzip');
            await writePackedValue(light,writer,()=>{},state);
            await writer.endEntry();
          }
          await writer.beginEntry(3,{
            kind:'book',mode:'source',bookId:String(m.id),title,
            sourceName:info.name||m.sourceName||m.originalFilename||`${m.id}.jwpub`,
            sourceSize:Number(info.size||m.sourceSize||0),
            meta:backupPkgPickMeta(m),hasMeta:!!light
          },'store');
          await writer.writeStoredChunks((async function*(){yield firstChunk;yield* rawIter})());
          await writer.endEntry();
          sourceCount++;bookCount++;
          recent.push(title);if(recent.length>5)recent.shift();
        }else{
          await writeParsedBookV2(writer,m,state,paint);
          parsedCount++;bookCount++;
          recent.push(title);if(recent.length>5)recent.shift();
        }
        booksDone.add(String(m.id));
        currentStep='正在保存备份断点…';
        await savePoint({phase:'books',personalDone:false});
        paint(currentStep,true);
        await tick();
      }
    }
    if(options.personal&&!(checkpoint&&checkpoint.personalDone)){
      if(backgroundJobCancelled())throw backupCancelledError();
      currentIndex=metas.length;currentTitle='个人数据';currentStep='正在读取笔记、标签和划线…';paint(currentStep,true);
      const data=await collectUserDataBundle();
      currentStep='正在打包个人数据…';paint(currentStep,true);
      await writer.beginEntry(1,{
        kind:'userdata',
        counts:{
          notes:(data.notes||[]).length,tags:(data.tags||[]).length,highlights:(data.highlights||[]).length,
          bookmarks:(data.bookmarks||[]).length,history:(data.history||[]).length,categories:(data.categories||[]).length
        }
      },'gzip');
      await writePackedValue(data,writer,()=>{},state);
      await writer.endEntry();
      currentStep='正在保存备份断点…';paint(currentStep,true);
      await savePoint({phase:'personal',personalDone:true});
    }
    if(backgroundJobCancelled())throw backupCancelledError();
    currentStep='正在写入备份索引…';paint(currentStep,true);
    const out=await writer.finish();
    writer=null;
    await clearBackupCheckpoint();
    try{$('modal').style.display='none'}catch(e){}
    const name=checkpoint&&checkpoint.name?checkpoint.name:backupPackageName(options,out.encrypted);
    logDiag('info','导出备份',{
      format:BACKUP_PKG_FORMAT,encrypted:out.encrypted,books:bookCount,sources:sourceCount,parsed:parsedCount,
      notes:options.personal?1:0,bytes:out.size,resumed:resume?1:0
    });
    endPerf({books:bookCount,sources:sourceCount,bytes:out.size});
    await deliverBackupOutput(out.file,name,{
      books:bookCount,sources:sourceCount,parsed:parsedCount,
      personal:options.personal,encrypted:out.encrypted,name
    });
  }catch(err){
    const cancelled=!!(err&&err.cancelled);
    if(writer){
      try{
        if(cancelled)await discardBackupCheckpoint();
        await writer.abort(cancelled,cancelled?null:lastCommitted);
      }catch(e){}
    }
    if(cancelled&&!checkpoint){
      try{await discardBackupCheckpoint()}catch(e){}
    }
    if(!options.background)say(t(cancelled?'备份已取消':'备份失败'),err&&err.message||String(err));
    logDiag(cancelled?'warn':'error','导出备份失败',{message:err&&err.message||String(err),cancelled:cancelled?1:0});
    endPerf({ok:0,cancelled:cancelled?1:0});
    throw err;
  }
}
async function deliverBackupOutput(file,name,info){
  await showBackupSavePanel(file,name,info);
}
// Kept as thin wrappers for old callers/tests. The unified panel calls
// exportBackup() directly with its own password.
async function backupLibrary(){
  const password=prompt(t('为此备份设置密码（留空则不加密）'));
  if(password===null){reopenMenuAfterDialog();return}
  await exportBackup({personal:true,books:true,sources:true,password});
}
async function backupNotes(){
  const password=prompt(t('为此备份设置密码（留空则不加密）'));
  if(password===null){reopenMenuAfterDialog();return}
  await exportBackup({personal:true,books:false,sources:false,password});
}
