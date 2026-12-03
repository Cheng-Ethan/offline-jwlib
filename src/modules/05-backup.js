// Backup creation: notes, library and encrypted-vault backups.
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
async function saveBackupBlob(raw,plainName){
  if(!(lockEnabled()&&vaultKey)){download(raw,plainName);return}
  const cipher=await encryptVaultBytes(new Uint8Array(await raw.arrayBuffer()),'backup');
  const header={format:'offline-library-vault-v1',appVersion:APP_VERSION,createdAt:new Date().toISOString(),lock:lockMeta()};
  const hb=new TextEncoder().encode(JSON.stringify(header));
  const len=new Uint8Array(4);new DataView(len.buffer).setUint32(0,hb.length);
  download(new Blob([VAULT_BACKUP_MAGIC,len,hb,cipher],{type:'application/octet-stream'}),plainName.replace(/\.json$/,'')+'.olvault');
}
async function backupNotes(){
  try{
    const [notes,tags,highlights]=await Promise.all([getAllUser('notes'),getAllUser('tags'),getAllUser('highlights')]);
    const data={format:'offline-library-notes-v1',appVersion:APP_VERSION,createdAt:new Date().toISOString(),notes:notes||[],tags:tags||[],highlights:highlights||[]};
    await saveBackupBlob(new Blob([JSON.stringify(data)],{type:'application/json'}),'offline-library-notes-v1.json');
    logDiag('info','导出笔记备份',{notes:(notes||[]).length,tags:(tags||[]).length,highlights:(highlights||[]).length});
    reopenMenuAfterDialog();
  }catch(err){modalReturnToMenu=true;say('备份失败',err.message||String(err));logDiag('error','导出笔记备份失败',{message:err.message||String(err)})}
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
async function backupLibrary(){
  try{
    const metas=await allBooks();
    const sourceBytes=await bookSourceTotalBytes();
    const est=metas.reduce((n,m)=>n+Number(m.estimatedSize||0),0)+sourceBytes;
    const sourceMb=Math.round(sourceBytes/1048576);
    if(est>150*1048576&&!(await askConfirm(t('备份整个图书馆'),`此设备上的资料约 ${Math.round(est/1048576)} MB${sourceMb?`（其中原始包约 ${sourceMb} MB）`:''}，导出完整备份可能较慢或失败。`,'继续'))){reopenMenuAfterDialog();return}
    let done=0,lastPaint=0,bookCount=0,sourceCount=0;
    const paint=(label,force)=>{
      const now=Date.now();
      if(!force&&now-lastPaint<250)return;
      lastPaint=now;
      const pct=est>0?Math.min(100,Math.round(done/est*100)):0;
      say('正在备份图书馆',`${label}\n\n计划：${metas.length} 份出版物${sourceCount?`（含 ${sourceCount} 个原始包）`:''}，约 ${fmtMb(est)}\n已打包：${fmtMb(done)} / ${fmtMb(est)}（${pct}%）\n以上体积为估算值，实际文件会因 Base64 编码而更大。`);
    };
    paint('正在读取笔记、标签和划线…',true);
    await tick();
    const [notes,tags,highlights,marks,history,categories,system,localStorageData]=await Promise.all([getAllUser('notes'),getAllUser('tags'),getAllUser('highlights'),getAllUser('bookmarks'),getAllUser('history'),getAllUser('categories'),snapshotSystemStore(),snapshotLocalStorage()]);
    const sink=createJsonSink(),state={lastYield:Date.now()};
    sink.write('{"format":"offline-library-library-v2","appVersion":'+JSON.stringify(APP_VERSION)+',"createdAt":'+JSON.stringify(new Date().toISOString())+',"books":[');
    for(let i=0;i<metas.length;i++){
      const m=metas[i];
      paint(`正在读取：${m.title||m.id}（${i+1}/${metas.length}）`,true);
      const full=await loadBook(m.id,{assets:true,skipExtractAssets:true});
      if(!full)continue;
      try{const src=await getBookSource(m.id);if(src){full.__source=src;sourceCount++}}catch(e){}
      const label=`正在打包：${full.title||m.id}（${i+1}/${metas.length}）${full.__source?'，含原始包':''}`;
      paint(label,true);
      if(bookCount)sink.write(',');
      await writePackedValue(full,sink,b=>{done+=b;paint(label)},state);
      bookCount++;
      await tick();
    }
    const tail=[['notes',notes],['tags',tags],['highlights',highlights],['bookmarks',marks],['history',history],['categories',categories],['system',system],['localStorage',localStorageData]];
    sink.write(']');
    for(const [name,value] of tail){
      sink.write(','+JSON.stringify(name)+':');
      await writePackedValue(value||[],sink,()=>{},state);
    }
    sink.write('}');
    paint(`正在生成备份文件（${metas.length} 份出版物、${sourceCount} 个原始包、${(notes||[]).length} 条笔记）…`,true);
    await tick();
    await saveBackupBlob(new Blob(sink.parts(),{type:'application/json'}),'offline-library-library-v2.json');
    try{$('modal').style.display='none'}catch(e){}
    logDiag('info','导出图书馆备份',{format:'offline-library-library-v2',books:bookCount,sources:sourceCount,notes:(notes||[]).length,tags:(tags||[]).length,highlights:(highlights||[]).length,estimatedBytes:est});
    reopenMenuAfterDialog();
  }catch(err){modalReturnToMenu=true;say('备份失败',err.message||String(err));logDiag('error','导出图书馆备份失败',{message:err.message||String(err)})}
}
