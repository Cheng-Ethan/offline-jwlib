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
function startRestore(mode){restoreMode=mode==='notes'?'notes':'library';try{$('backupInput').value=''}catch(e){};$('backupInput').click()}
$('backupInput').onchange=async e=>{
  let restoreFormat='';
  try{
    let f=e.target.files[0];if(!f){reopenMenuAfterDialog();return}
    pendingVaultInstall=null;
    if(await isVaultBackup(f)){
      const decrypted=await decryptVaultBackupFile(f);
      if(!decrypted){reopenMenuAfterDialog();return}
      f=decrypted;
    }
    const libraryFormats=['offline-library-backup-v1','offline-library-backup-v2','offline-library-backup-v3','offline-library-library-v1','offline-library-library-v2'];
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
        // Source-first books have no parsed body. Save the package first so a
        // failed package write cannot leave an empty, unreadable book behind.
        if(source){
          try{await saveBookSource(full.id,source)}
          catch(err){throw new Error(`第 ${bookIndex} 本原始包恢复失败：${err&&err.message||String(err)}`)}
        }
        try{await persistBook(full)}
        catch(err){if(source){try{await deleteBookSource(full.id)}catch(e){}};throw err}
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
  }catch(err){modalReturnToMenu=true;say('恢复失败',err.message||String(err));logDiag('error','恢复备份失败',{message:err.message||String(err),format:restoreFormat})}finally{e.target.value=''}
};
$('backupInput').addEventListener('cancel',()=>{try{$('backupInput').value=''}catch(e){};reopenMenuAfterDialog()});
