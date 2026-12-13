// Restore/merge: stream a backup, remap IDs, apply settings and refresh
// canonical anchors.
// Read a v1 library backup one book at a time instead of JSON.parse-ing the
// whole file. A 300-500 MB backup otherwise needs a full text copy plus the
// parsed object tree at once, which crashes mobile/Sitecase tabs.
async function streamLibraryBackup(file,opts={}){
  if(!file||typeof file.stream!=='function')throw new Error('当前浏览器不支持流式恢复；请换用较新的浏览器，或改成分批备份。');
  const reader=file.stream().getReader(),decoder=new TextDecoder();
  let buf='',eof=false,readBytes=0,lastYield=Date.now(),lastProgress=0,bookIndex=0;
  const pull=async()=>{
    const {value,done}=await reader.read();
    if(done){eof=true;buf+=decoder.decode();return false}
    readBytes+=value.byteLength;buf+=decoder.decode(value,{stream:true});
    const now=Date.now();
    if(now-lastYield>50){await tick();lastYield=now}
    if(opts.onProgress&&now-lastProgress>250){lastProgress=now;opts.onProgress(readBytes)}
    return true;
  };
  const skipSep=async()=>{
    while(true){
      if(!buf){if(eof)return false;await pull()}
      let i=0;while(i<buf.length){const c=buf.charCodeAt(i);if(c===44||c===32||c===10||c===13||c===9)i++;else break}
      buf=buf.slice(i);
      if(buf)return true;
      if(eof)return false;
    }
  };
  const readObject=async()=>{
    const parts=[];let depth=0,inStr=false,esc=false;
    while(true){
      if(!buf){if(eof)throw new Error('备份文件意外结束');await pull()}
      let end=0,complete=false;
      for(let i=0;i<buf.length;i++){
        const c=buf.charCodeAt(i);
        if(inStr){
          if(esc)esc=false;
          else if(c===92)esc=true;
          else if(c===34)inStr=false;
        }else{
          if(c===34)inStr=true;
          else if(c===123||c===91)depth++;
          else if(c===125||c===93){depth--;if(depth===0){complete=true;end=i+1;break}}
        }
      }
      if(complete){parts.push(buf.slice(0,end));buf=buf.slice(end);return parts.join('')}
      parts.push(buf);buf='';
      if(eof)throw new Error('备份文件中的出版物数据不完整');
      await pull();
    }
  };
  let head='';
  while(true){
    if(!buf){if(eof)throw new Error('不是完整的图书馆备份文件');await pull()}
    const m=buf.match(/"books"\s*:\s*\[/);
    if(m){head+=buf.slice(0,m.index);buf=buf.slice(m.index+m[0].length);break}
    // Keep a small overlap so a "books":[ split across two chunks is found.
    if(buf.length>128){head+=buf.slice(0,buf.length-128);buf=buf.slice(buf.length-128)}
    if(head.length>1048576)throw new Error('备份文件头部异常');
    if(eof)throw new Error('备份文件里没有 books 数组');
    await pull();
  }
  const format=(head.match(/"format"\s*:\s*"([^"]+)"/)||[])[1]||'';
  if(opts.onFormat)await opts.onFormat(format,head);
  while(true){
    const has=await skipSep();
    if(!has)throw new Error('备份中的 books 数组不完整');
    if(buf[0]===']'){buf=buf.slice(1);break}
    if(buf[0]!=='{')throw new Error('备份中的出版物数据格式不正确');
    const text=await readObject();
    bookIndex++;
    let book=null;
    try{book=JSON.parse(text)}catch(e){throw new Error(`第 ${bookIndex} 本出版物数据损坏：${e.message||e}`)}
    await opts.onBook(book,bookIndex);
  }
  let tail=buf;buf='';
  while(!eof){await pull();tail+=buf;buf=''}
  let data={books:[]};
  if(tail.trim())data=JSON.parse('{"books":[]'+tail);
  if(opts.onProgress)opts.onProgress(readBytes);
  return {format,bookCount:bookIndex,readBytes,tail:data};
}
async function refreshCanonicalAnchorsAfterRestore(){
  try{await reqP(tx('system','readwrite').delete('canonicalAnchorsV1'))}catch(e){}
  try{await ensureCanonicalAnchors()}catch(e){}
}
async function saveBookDocsMetadata(bookId,gen,docs){
  if(!Array.isArray(docs)||!docs.length)return 0;
  await new Promise((res,rej)=>{
    const t=idb.transaction('bookDocs','readwrite');
    const store=t.objectStore('bookDocs');
    docs.forEach((d,i)=>{
      if(!d)return;
      const docId=d.docId!==undefined?d.docId:d.id;
      const key=`${bookId}:${gen}:${docId}`;
      store.put({key,bookId,gen,docId,ord:d.ord!==undefined?d.ord:i,...d});
    });
    t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('保存书目元数据事务被中止'));
  });
  return docs.length;
}
async function restorePutDocs(bookId,gen,docs){
  if(!Array.isArray(docs)||!docs.length)return;
  const t=idb.transaction('bookDocs','readwrite');
  const s=t.objectStore('bookDocs');
  for(const d of docs){
    if(!d)continue;
    const docId=String(d.docId!==undefined?d.docId:d.id);
    const {key:_k,bookId:_b,gen:_g,...rest}=d;
    s.put({key:`${bookId}:${gen}:${docId}`,bookId,gen,docId,mepsId:Number(d.mepsId||0),ord:d.ord,...rest});
  }
  await new Promise((res,rej)=>{t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('恢复正文事务被中止'))});
}
async function restorePutAsset(bookId,gen,name,blob){
  if(!name)return 0;
  await new Promise((res,rej)=>{
    const t=idb.transaction('bookAssets','readwrite');
    t.objectStore('bookAssets').put({key:`${bookId}:${gen}:${name}`,bookId,gen,name,blob});
    t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('恢复图片事务被中止'));
  });
  return Number(blob&&blob.size||0);
}
async function restoreDeleteGen(bookId,gen){
  try{
    await new Promise((res,rej)=>{
      const t=idb.transaction(['bookDocs','bookAssets'],'readwrite');
      for(const name of ['bookDocs','bookAssets']){
        const idx=t.objectStore(name).index('byBook');
        const r=idx.openCursor(IDBKeyRange.only(bookId));
        r.onsuccess=e=>{const c=e.target.result;if(!c)return;if(c.value&&c.value.gen===gen)t.objectStore(name).delete(c.primaryKey);c.continue()};
      }
      t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('清理恢复残留事务被中止'));
    });
  }catch(e){}
}
async function restoreSaveBookWithAux(meta,aux){
  const sealed=await sealUserRecord('bookMeta',meta);
  const stores=aux?['bookMeta','books','bookAux']:['bookMeta','books'];
  const t=idb.transaction(stores,'readwrite');
  t.objectStore('bookMeta').put(sealed);t.objectStore('books').put(sealed);
  if(aux)t.objectStore('bookAux').put({...aux,id:meta.id,gen:meta.gen});
  await new Promise((res,rej)=>{t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('恢复书目事务被中止'))});
  if(allBooksCache){
    const i=allBooksCache.findIndex(b=>String(b&&b.id)===String(meta.id));
    if(i>=0)allBooksCache[i]={...allBooksCache[i],...meta};
    else allBooksCache.push({...meta});
  }
}
async function restoreParsedBookV2(file,pkg,e,children,idMap,paint){
  const text=await readBackupEntryText(file,pkg,e);
  let meta=null;
  try{meta=await unpackValue(JSON.parse(text))}catch(err){meta=null}
  if(!meta||typeof meta!=='object')meta=Object.assign({},e.meta||{});
  if(!meta.id)meta.id=e.bookId;
  const oldId=String(meta.id||e.bookId||'');
  const map=buildRestoreIdMap([meta]);
  map.forEach((v,k)=>idMap.set(k,v));
  const newId=String(meta.id);
  if(oldId&&oldId!==newId){idMap.set(oldId,newId);try{await deleteBookRecord(oldId);await deleteBookSource(oldId)}catch(err){}}
  const gen=meta.gen||e.gen||Date.now();
  meta.gen=gen;
  if(!meta.categoryPath)meta.categoryPath=classifyPublication(meta);
  let bytes=Number(meta.estimatedSize||0);
  try{
    const docs=children.filter(c=>c.kind==='bookDoc').sort((a,b)=>Number(a.chunk||0)-Number(b.chunk||0));
    for(let i=0;i<docs.length;i++){
      paint(`正在写回正文… ${i+1} / ${docs.length}`,true);
      const list=await unpackValue(JSON.parse(await readBackupEntryText(file,pkg,docs[i])));
      if(Array.isArray(list)){
        if(!bytes)for(const d of list)bytes+=String(d&&d.html||'').length*2;
        await restorePutDocs(newId,gen,list);
      }
    }
    const assets=children.filter(c=>c.kind==='bookAsset');
    for(let i=0;i<assets.length;i++){
      paint(`正在写回图片和摘录… ${i+1} / ${assets.length}`,true);
      const blob=await readBackupEntryBlob(file,pkg,assets[i]);
      bytes+=await restorePutAsset(newId,gen,assets[i].name,blob);
    }
    let aux=null;
    const auxEntry=children.find(c=>c.kind==='bookAux');
    if(auxEntry){
      paint('正在写回索引…',true);
      aux=await unpackValue(JSON.parse(await readBackupEntryText(file,pkg,auxEntry)));
      if(!aux||typeof aux!=='object')aux=null;
    }
    if(bytes&&!Number(meta.estimatedSize||0))meta.estimatedSize=bytes;
    paint('正在写入书目…',true);
    await restoreSaveBookWithAux(meta,aux);
  }catch(err){
    await restoreDeleteGen(newId,gen);
    throw err;
  }
  bookLoadCache.delete(newId);
  try{await purgeOldGenerations(newId,gen)}catch(err){}
  return newId;
}
const RESTORE_SOURCE_STREAM_MIN=48*1024*1024;
// The same adaptive budget used by imports decides when a restored package is
// too large to hold in memory and must stream into a temporary device file.
function restoreSourceStreamMin(){
  try{return Math.max(16*1024*1024,Math.min(96*1024*1024,Number(memoryBudget().dbStreamBytes)||RESTORE_SOURCE_STREAM_MIN))}catch(e){return RESTORE_SOURCE_STREAM_MIN}
}
let restoreTempSeq=0;
// A restored original package can be 300 MB. Stream it into a temporary device
// file; parse/encrypt then reads that File in slices instead of building one
// giant Blob in JS memory.
async function readBackupEntryFile(file,pkg,entry,paint){
  if(Number(entry.rawBytes||0)<restoreSourceStreamMin()){
    const fileObj=await readBackupEntryBlob(file,pkg,entry);
    return {file:fileObj,name:null,cleanup:async()=>{}};
  }
  const name=`restore-source-${Date.now()}-${++restoreTempSeq}.jwpub`;
  const target=await createStreamTarget(name,{allowMemory:true});
  try{
    let i=0;
    for await(const chunk of backupPackageEntryChunks(file,pkg,entry)){
      await target.write(chunk instanceof Uint8Array?chunk:new Uint8Array(chunk));
      if(paint&&(++i%8===0))paint('正在写入原始包…',true);
    }
    return {file:await target.finish(),name,cleanup:async()=>{try{await target.discard()}catch(e){}}};
  }catch(e){
    try{await target.discard()}catch(e2){}
    throw e;
  }
}
async function cleanupRestoreTemps(){
  try{await streamTargetCleanupPrefix('restore-source-')}catch(e){}
  if(!streamTargetOpfsAvailable())return;
  try{
    const dir=await streamTargetRoot();
    const names=[];
    for await(const [name,handle] of dir.entries()){
      if(handle.kind==='file'&&name.startsWith('restore-source-'))names.push(name);
    }
    for(const name of names)await streamTargetRemove(name);
  }catch(e){}
}
const RESTORE_CKPT_ID='restoreCheckpointV1';
async function readRestoreCheckpoint(){
  try{return await reqP(tx('system').get(RESTORE_CKPT_ID))}catch(e){return null}
}
async function writeRestoreCheckpoint(rec){
  try{await reqP(tx('system','readwrite').put({id:RESTORE_CKPT_ID,...rec,updatedAt:Date.now()}))}catch(e){}
}
async function clearRestoreCheckpoint(){
  try{await reqP(tx('system','readwrite').delete(RESTORE_CKPT_ID))}catch(e){}
}
async function restoreBackupPackage(file,password,selection,onProgress,opts){
  const sel=Object.assign({personal:true,books:true},selection||{});
  const jobOpts=opts||{};
  const report=patch=>{if(jobOpts.background&&jobOpts.onProgress)jobOpts.onProgress(patch)};
  const pkg=await readBackupPackageIndex(file,password);
  const entries=pkg.index.entries||[];
  const bookEntries=entries.filter(e=>e.kind==='book');
  const childrenByBook=new Map();
  for(const ce of entries){
    if(ce.kind!=='bookDoc'&&ce.kind!=='bookAsset'&&ce.kind!=='bookAux')continue;
    const key=String(ce.bookId||'');
    if(!key)continue;
    if(!childrenByBook.has(key))childrenByBook.set(key,[]);
    childrenByBook.get(key).push(ce);
  }
  const metaByBook=new Map(entries.filter(e=>e.kind==='bookMeta').map(e=>[String(e.bookId),e]));
  const personalEntry=entries.find(e=>e.kind==='userdata');
  const idMap=new Map();
  let bookCount=0,sourceCount=0,parsedCount=0,resumedCount=0;
  const failed=[];
  const total=bookEntries.length;
  const fileId=String(pkg.header&&pkg.header.fileId||'');
  const checkpointEnabled=!!sel.books&&!!fileId;
  const selectionKey=JSON.stringify({personal:!!sel.personal,books:!!sel.books});
  let ckpt=checkpointEnabled?await readRestoreCheckpoint():null;
  if(ckpt&&(String(ckpt.fileId||'')!==fileId||String(ckpt.selection||'')!==selectionKey))ckpt=null;
  const restoredSet=new Set(((ckpt&&ckpt.books)||[]).map(String));
  const persistCheckpoint=()=>checkpointEnabled?writeRestoreCheckpoint({fileId,selection:selectionKey,books:[...restoredSet]}):Promise.resolve();
  if(sel.books){
    for(let i=0;i<bookEntries.length;i++){
      if(backgroundJobCancelled()){const err=new Error('已取消');err.cancelled=true;throw err}
      const e=bookEntries[i];
      const title=e.title||e.bookId||`${i+1}`;
      if(restoredSet.has(String(e.bookId))){bookCount++;resumedCount++;continue}
      if(onProgress)onProgress({phase:'book',index:i+1,total,title,source:e.mode==='source'});
      let lastPaint=0;
      const paint=(step,force)=>{
        const now=Date.now();if(!force&&now-lastPaint<200)return;lastPaint=now;
        if(jobOpts.background){report({stage:step||'正在读取…',title,current:i+1,total});return}
        say(t('正在恢复'),`${t('第')} ${i+1} / ${total} ${t('份资料')}\n《${title}》\n\n${t(step||'正在读取…')}`,true);
      };
      paint('正在读取…',true);
      try{
        if(e.mode==='parsed-v2'){
          const children=childrenByBook.get(String(e.bookId))||[];
          await restoreParsedBookV2(file,pkg,e,children,idMap,paint);
          parsedCount++;
        }else if(e.mode==='source'){
          const metaEntry=metaByBook.get(String(e.bookId));
          let restoredLazy=false;
          if(metaEntry){
            paint('正在读取书目元数据…',true);
            const payload=await unpackValue(JSON.parse(await readBackupEntryText(file,pkg,metaEntry)));
            const meta=payload.meta||{};
            const docs=Array.isArray(payload.docs)?payload.docs:[];
            if(meta.id&&(docs.length||!Number(meta.docCount||0))){
              const oldId=String(e.bookId||meta.id);
              const newId=String(meta.id);
              meta.gen=meta.gen||Date.now();
              paint('正在读取原始包…',true);
              const blob=await readBackupEntryFile(file,pkg,e,paint);
              const fileName=e.sourceName||meta.sourceName||meta.originalFilename||`${newId}.jwpub`;
              try{
                paint('正在保存书目和原始包…',true);
                await saveBookMeta(meta);
                await saveBookDocsMetadata(newId,meta.gen,docs);
                if(payload.aux)await reqP(tx('bookAux','readwrite').put({id:newId,gen:meta.gen,...payload.aux}));
                await saveBookSource(newId,{jwpub:blob.file,name:fileName,size:Number(blob.file.size||0)});
              }catch(err){
                try{await deleteBookRecord(newId)}catch(e){}
                throw err;
              }finally{
                try{await blob.cleanup()}catch(e){}
              }
              if(oldId!==newId){idMap.set(oldId,newId);try{await deleteBookRecord(oldId);await deleteBookSource(oldId)}catch(err2){}}
              restoredLazy=true;
              // Lazy source books read bodies from the package on first open.
              try{localStorage.setItem('offlineLibrarySourceRead','1')}catch(e){}
              sourceCount++;
            }
          }
          if(!restoredLazy){
            paint('正在读取原始包…',true);
            const blob=await readBackupEntryFile(file,pkg,e,paint);
            const fileName=e.sourceName||`${e.bookId}.jwpub`;
            const f=blob.file instanceof File?blob.file:(typeof File==='function'?new File([blob.file],fileName,{type:'application/octet-stream'}):blob.file);
            const b=await parseJwpub(f,msg=>paint(msg),{captureSource:true});
            b.originalFilename=fileName;
            const oldId=String(e.bookId||'');
            if(oldId&&String(b.id)!==oldId){idMap.set(oldId,String(b.id));try{await deleteBookRecord(oldId);await deleteBookSource(oldId)}catch(err2){}}
            await saveBook(b);
            try{
              if(b.source)await saveBookSource(b.id,b.source);
              else await saveBookSource(b.id,{jwpub:blob.file,name:fileName,size:Number(blob.file.size||0)});
            }catch(err){
              try{await deleteBookRecord(b.id)}catch(e){}
              throw err;
            }finally{
              try{await blob.cleanup()}catch(e){}
            }
            const meta=await getBookMeta(b.id);
            if(meta&&e.meta){
              for(const k of ['categoryId','categoryPath','categorySource','favorite','usageCount','lastOpenedAt','originalFilename','manifestName'])if(e.meta[k]!==undefined)meta[k]=e.meta[k];
              await saveBookMeta(meta);
            }
            sourceCount++;
          }
        }else{
          paint('正在读取解析正文…',true);
          const text=await readBackupEntryText(file,pkg,e);
          const full=await unpackValue(JSON.parse(text));
          if(full&&!full.id)full.id=e.bookId;
          const oldId=String(full&&full.id||e.bookId||'');
          const map=buildRestoreIdMap([full]);
          map.forEach((v,k)=>idMap.set(k,v));
          if(String(oldId)!==String(full.id)){idMap.set(oldId,String(full.id));try{await deleteBookRecord(oldId);await deleteBookSource(oldId)}catch(err2){}}
          if(!full.categoryPath)full.categoryPath=classifyPublication(full);
          paint('正在写回正文和图片…',true);
          await persistBook(full);
          parsedCount++;
        }
        bookCount++;
        restoredSet.add(String(e.bookId));await persistCheckpoint();
      }catch(err){
        failed.push(`${title}：${err&&err.message||String(err)}`);
        logDiag('error','恢复出版物失败',{id:e.bookId,mode:e.mode,message:err&&err.message||String(err)});
      }finally{
        // Release the current book before starting the next one. Parsed books
        // can otherwise stay reachable through caches while the next large
        // package is being decrypted.
        try{bookLoadCache.clear();sourceDocCache.clear();sourceAssetCache.clear()}catch(err2){}
        try{allBooksCache=null}catch(err2){}
      }
      await new Promise(r=>setTimeout(r,0));
    }
  }
  if(sel.personal&&personalEntry){
    if(backgroundJobCancelled()){const err=new Error('已取消');err.cancelled=true;throw err}
    if(jobOpts.background)report({stage:'正在写入笔记、标签和划线…',title:'个人数据'});else say(t('正在恢复'),`${t('个人数据')}\n\n${t('正在写入笔记、标签和划线…')}`,true);
    const text=await readBackupEntryText(file,pkg,personalEntry);
    const data=await unpackValue(JSON.parse(text));
    const notes=data.notes||[],tags=data.tags||[],highlights=data.highlights||[],marks=data.bookmarks||[],history=data.history||[],categories=data.categories||[];
    remapUserDataIds(idMap,notes,highlights,marks,history);
    for(const tg of tags)await saveOne('tags',tg);
    for(const n of notes)await saveOne('notes',n);
    for(const h of highlights)await saveOne('highlights',h);
    for(const m of marks)await saveOne('bookmarks',m);
    for(const h of history)await saveOne('history',h);
    for(const c of categories)await saveOne('categories',c);
    const system=await unpackValue(data.system||[]);
    const localData=await unpackValue(data.localStorage||{});
    for(const rec of system)await saveOne('system',rec);
    for(const [k,v] of Object.entries(localData||{}))try{localStorage.setItem(k,String(v))}catch(e){}
    applyRestoredSettings();
  }
  if(lockEnabled()&&vaultKey){try{await finishVaultEncryption()}catch(e){logDiag('warn','恢复后补加密失败',{message:e&&e.message||String(e)})}}
  invalidateNotesCache();
  try{await loadReaderCache()}catch(e){}
  await refreshCanonicalAnchorsAfterRestore();
  allBooksCache=null;
  await renderBooks();
  if(checkpointEnabled&&!failed.length)await clearRestoreCheckpoint();
  return {format:pkg.index.format,bookCount,sourceCount,parsedCount,resumedCount,failed,personal:!!(sel.personal&&personalEntry),entries};
}
async function restoreBackupPackageSummary(file,password,header,headBytes){
  const pkg=await readBackupPackageIndex(file,password,header,headBytes);
  const entries=pkg.index.entries||[];
  const books=entries.filter(e=>e.kind==='book');
  return {
    header:pkg.header,index:pkg.index,
    books:books.length,
    sources:books.filter(e=>e.mode==='source').length,
    parsed:books.filter(e=>e.mode==='parsed'||e.mode==='parsed-v2').length,
    personal:entries.some(e=>e.kind==='userdata'),
    bytes:Number(file.size||0),
    entries
  };
}
function startRestore(mode){restoreMode=mode==='notes'?'notes':'library';try{$('backupInput').value=''}catch(e){};$('backupInput').click()}
async function restoreLegacyBackupFile(f,mode){
  restoreMode=mode==='notes'?'notes':'library';
  let restoreFormat='';
  try{
    if(!f){reopenMenuAfterDialog();return}
    pendingVaultInstall=null;
    if(await isVaultBackup(f)){
      const decrypted=await decryptVaultBackupFile(f);
      if(!decrypted){reopenMenuAfterDialog();return}
      f=decrypted;
    }
    const libraryFormats=['offline-library-backup-v1','offline-library-backup-v2','offline-library-backup-v3','offline-library-library-v1','offline-library-library-v2'];
    if(restoreMode==='library'){let head='';try{head=await f.slice(0,4096).text()}catch(e){};if(/"format"\s*:\s*"offline-library-notes-v1"/.test(head))restoreMode='notes'}
    if(restoreMode==='notes'){
      let head='';try{head=await f.slice(0,4096).text()}catch(err){}
      if(!/"format"\s*:\s*"offline-library-notes-v1"/.test(head))throw new Error('这是图书馆备份，请使用“恢复整个图书馆”。');
      const d=JSON.parse(await f.text());
      if(d.format!=='offline-library-notes-v1')throw new Error('备份文件格式不正确');
      restoreFormat=d.format;
      await installPendingVault();
      const notes=d.notes||[],tags=d.tags||[],highlights=d.highlights||[];
      for(const tg of tags)await saveOne('tags',tg);
      for(const n of notes)await saveOne('notes',n);
      for(const h of highlights)await saveOne('highlights',h);
      await refreshCanonicalAnchorsAfterRestore();
      await renderBooks();
      modalReturnToMenu=true;
      say('恢复完成',`恢复笔记 ${notes.length} 条、标签 ${tags.length} 个、划线 ${highlights.length} 条。`);
      logDiag('info','恢复笔记备份',{format:d.format,notes:notes.length,tags:tags.length,highlights:highlights.length});
      return;
    }
    if(!(await askConfirm(t('恢复整个图书馆'),'恢复整个图书馆会按出版物 ID 覆盖/合并此设备上的记录，并导入笔记、标签、划线、书签和阅读历史。','继续'))){reopenMenuAfterDialog();return}
    await installPendingVault();
    say('正在恢复图书馆','正在读取备份文件…',true);await tick();
    let idMap=new Map(),bookCount=0,readBytes=0,sourceCount=0;
    const result=await streamLibraryBackup(f,{
      onFormat:(format)=>{restoreFormat=format;if(format==='offline-library-notes-v1')throw new Error('这是笔记备份，请使用“恢复笔记”。');if(!libraryFormats.includes(format))throw new Error('备份文件格式不正确')},
      onProgress:(bytes)=>{readBytes=bytes;say('正在恢复图书馆',`正在读取备份…\n${fmtMb(bytes)} / ${fmtMb(f.size)}`,true)},
      onBook:async(book,bookIndex)=>{
        const full=await unpackValue(book);
        const source=full&&full.__source?full.__source:null;
        if(full&&'__source'in full)delete full.__source;
        const oldId=full.id;
        const map=buildRestoreIdMap([full]);map.forEach((v,k)=>idMap.set(k,v));
        if(!full.categoryPath)full.categoryPath=classifyPublication(full);
        if(source){try{await saveBookSource(full.id,source)}catch(err){throw new Error(`第 ${bookIndex} 本原始包恢复失败：${err&&err.message||String(err)}`)}}
        try{await persistBook(full)}catch(err){if(source){try{await deleteBookSource(full.id)}catch(e){}};throw err}
        if(source){sourceCount++;await markBookSource(full.id,{name:source.name,size:source.size,state:sourceStateOfRecord(source)})}
        if(String(oldId)!==String(full.id))await deleteBookSource(oldId);
        bookCount++;
        say('正在恢复图书馆',`正在读取备份…\n已恢复 ${bookCount} 本 · ${fmtMb(readBytes)} / ${fmtMb(f.size)}`,true);
      }
    });
    let notes=await unpackValue(result.tail.notes||[]),tags=await unpackValue(result.tail.tags||[]),highlights=await unpackValue(result.tail.highlights||[]),marks=await unpackValue(result.tail.bookmarks||[]),history=await unpackValue(result.tail.history||[]),categories=await unpackValue(result.tail.categories||[]);
    remapUserDataIds(idMap,notes,highlights,marks,history);
    for(const tg of tags)await saveOne('tags',tg);
    for(const n of notes)await saveOne('notes',n);
    for(const h of highlights)await saveOne('highlights',h);
    for(const m of marks)await saveOne('bookmarks',m);
    for(const h of history)await saveOne('history',h);
    for(const c of categories)await saveOne('categories',c);
    const system=await unpackValue(result.tail.system||[]);
    const localData=await unpackValue(result.tail.localStorage||{});
    for(const rec of system)await saveOne('system',rec);
    for(const [k,v] of Object.entries(localData||{}))try{localStorage.setItem(k,String(v))}catch(e){}
    applyRestoredSettings();
    if(lockEnabled()&&vaultKey){try{await finishVaultEncryption()}catch(e){logDiag('warn','恢复后补加密失败',{message:e&&e.message||String(e)})}}
    await loadReaderCache();
    await refreshCanonicalAnchorsAfterRestore();
    await renderBooks();
    modalReturnToMenu=true;
    say('恢复完成',`恢复/合并出版物 ${bookCount} 本${sourceCount?`（含原始包 ${sourceCount} 个）`:''}、笔记 ${notes.length} 条、标签 ${tags.length} 个、划线 ${highlights.length} 条、书签 ${marks.length} 条、阅读记录 ${history.length} 条；界面设置/语言包/阅读位置已恢复。`);
    logDiag('info','恢复备份',{format:restoreFormat,books:bookCount,sources:sourceCount,notes:notes.length,tags:tags.length,highlights:highlights.length,system:system.length,localStorage:Object.keys(localData||{}).length});
  }catch(err){modalReturnToMenu=true;say('恢复失败',err.message||String(err));logDiag('error','恢复备份失败',{message:err.message||String(err),format:restoreFormat})}
}
$('backupInput').onchange=async e=>{
  const f=e.target.files&&e.target.files[0];
  try{await restoreLegacyBackupFile(f,restoreMode)}finally{e.target.value=''}
};
$('backupInput').addEventListener('cancel',()=>{try{$('backupInput').value=''}catch(e){};reopenMenuAfterDialog()});
