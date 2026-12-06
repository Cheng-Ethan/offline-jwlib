// Original JWPUB storage: open the source database, save/count/delete
// packages and remember per-book source flags.
// Original JWPUB storage and the on-demand source read path.
// Also owns the "strip bodies after import" helpers used by the lock mode.
function keepSourceEnabled(){try{if(lockEnabled())return true;const v=localStorage.getItem('offlineLibraryKeepSource');return v===null?true:v==='1'}catch(e){return true}}

function setKeepSource(on){try{localStorage.setItem('offlineLibraryKeepSource',lockEnabled()?'1':(on?'1':'0'))}catch(e){}}

// Original packages live in a separate IndexedDB so the main library stays at
// DB v5 and a 1.0.0 HTML can still open it after a 2.0 alpha test.
const SOURCE_DB_NAME='OfflineJwLibrarySources',SOURCE_DB_VERSION=1;
// Plaintext packages are stored in ~8 MB Blobs instead of one huge Blob. This
// keeps IndexedDB writes from copying a 300 MB file through the page at once.
const SOURCE_PLAIN_CHUNK=8*1024*1024,SOURCE_PLAIN_CHUNK_MIN=32*1024*1024;
let sourceDbPromise=null;

function openSourceDB(){
  if(sourceDbPromise)return sourceDbPromise;
  sourceDbPromise=new Promise((res,rej)=>{
    let settled=false;
    const fail=e=>{sourceDbPromise=null;if(!settled){settled=true;rej(e)}};
    const req=indexedDB.open(SOURCE_DB_NAME,SOURCE_DB_VERSION);
    req.onupgradeneeded=()=>{const d=req.result;if(!d.objectStoreNames.contains('sources'))d.createObjectStore('sources',{keyPath:'id'});};
    req.onsuccess=()=>{
      const d=req.result;
      // If another page upgrades or the container closes the connection, drop
      // the cached promise so the next save can open a fresh one.
      d.onversionchange=()=>{try{d.close()}catch(e){};sourceDbPromise=null};
      d.onclose=()=>{sourceDbPromise=null};
      if(!settled){settled=true;res(d)}
    };
    req.onerror=()=>fail(req.error);
    req.onblocked=()=>fail(new Error('原始包数据库被其他页面占用'));
  });
  return sourceDbPromise;
}

async function getBookSource(id){
  const db=await openSourceDB();
  const rec=await reqP(db.transaction('sources','readonly').objectStore('sources').get(id));
  if(!rec)return null;
  await persistSourceState(id,sourceStateOfRecord(rec));
  const name=typeof rec.name==='string'?await openVaultString(rec.name,'source:'+id):rec.name;
  if(rec.jwpubEnc){
    if(!vaultKey)throw new Error('应用锁未解锁，无法读取原始包。');
    const bytes=await decryptVaultBytes(rec.jwpubEnc,'source:'+id);
    const out={...rec,name,jwpub:new Blob([bytes],{type:'application/octet-stream'}),importedAt:rec.importedAt||Date.now()};
    delete out.jwpubEnc;
    return out;
  }
  if(rec.jwpubEncChunks){
    if(!vaultKey)throw new Error('应用锁未解锁，无法读取原始包。');
    const parts=[];
    for(let i=0;i<rec.jwpubEncChunks.length;i++){
      const c=rec.jwpubEncChunks[i];
      const data=c instanceof Blob?new Uint8Array(await c.arrayBuffer()):new Uint8Array(c);
      const plain=await decryptBytesWithKey(data,vaultKey,'source:'+id+':'+i);
      parts.push(new Blob([plain]));
    }
    const out={...rec,name,jwpub:new Blob(parts,{type:'application/octet-stream'}),importedAt:rec.importedAt||Date.now()};
    delete out.jwpubEncChunks;
    return out;
  }
  if(rec.jwpubChunks){
    const out={...rec,name,jwpub:new Blob(rec.jwpubChunks,{type:'application/octet-stream'}),importedAt:rec.importedAt||Date.now()};
    delete out.jwpubChunks;
    return out;
  }
  return name===rec.name?rec:{...rec,name};
}

// Metadata for backup: does this book still have the original package bytes,
// and what name/size should the restored file use? No decryption happens here.
async function getBookSourceInfo(id){
  const db=await openSourceDB();
  const rec=await reqP(db.transaction('sources','readonly').objectStore('sources').get(id));
  if(!rec)return null;
  const name=typeof rec.name==='string'?await openVaultString(rec.name,'source:'+id):rec.name;
  return {
    name:name||`${id}.jwpub`,
    size:Number(rec.size||0),
    raw:!!(rec.jwpub||rec.jwpubChunks||rec.jwpubEnc||rec.jwpubEncChunks),
    state:sourceStateOfRecord(rec)
  };
}
// Stream the plaintext package in 1 MB chunks. The backup writer consumes this
// directly, so a locked 300 MB book never becomes one decrypted Blob.
async function* bookSourceChunks(id){
  const db=await openSourceDB();
  const rec=await reqP(db.transaction('sources','readonly').objectStore('sources').get(id));
  if(!rec)throw new Error('没有保存原始包');
  if(rec.jwpubEncChunks){
    if(!vaultKey)throw new Error('应用锁未解锁，无法读取原始包。');
    for(let i=0;i<rec.jwpubEncChunks.length;i++){
      const c=rec.jwpubEncChunks[i];
      const data=c instanceof Blob?new Uint8Array(await c.arrayBuffer()):new Uint8Array(c);
      yield await decryptBytesWithKey(data,vaultKey,'source:'+id+':'+i);
    }
    return;
  }
  if(rec.jwpubEnc){
    if(!vaultKey)throw new Error('应用锁未解锁，无法读取原始包。');
    yield await decryptVaultBytes(rec.jwpubEnc,'source:'+id);
    return;
  }
  if(Array.isArray(rec.jwpubChunks)){
    for(const c of rec.jwpubChunks)yield new Uint8Array(await c.arrayBuffer());
    return;
  }
  if(rec.jwpub instanceof Blob){
    const size=Number(rec.jwpub.size||0);
    for(let off=0;off<size;off+=1024*1024){
      yield new Uint8Array(await rec.jwpub.slice(off,Math.min(off+1024*1024,size)).arrayBuffer());
    }
    return;
  }
  throw new Error('原始包是旧格式，无法直接备份。');
}

// Random-access view over a locked package. The import parser slices and
// streams the package the same way it would a Blob, but only the requested
// chunks are decrypted and a few stay cached. A 300 MB locked book therefore
// never becomes one 300 MB plaintext Blob just to be parsed in the queue.
const SOURCE_SLICE_CHUNK=1024*1024,SOURCE_SLICE_CACHE=8;
function encryptedSourceReader(rec,id){
  const chunks=rec.jwpubEncChunks||[];
  const cipherBytes=chunks.reduce((n,c)=>n+Number(c.size||0),0);
  const size=Number(rec.size||0)||Math.max(0,cipherBytes-chunks.length*28);
  const cache=new Map();
  const plainChunk=async i=>{
    if(cache.has(i)){const v=cache.get(i);cache.delete(i);cache.set(i,v);return v}
    const c=chunks[i];
    if(!c)throw new Error('原始包分块缺失');
    const data=c instanceof Blob?new Uint8Array(await c.arrayBuffer()):new Uint8Array(c);
    const plain=await decryptBytesWithKey(data,vaultKey,'source:'+id+':'+i);
    cache.set(i,plain);
    while(cache.size>SOURCE_SLICE_CACHE)cache.delete(cache.keys().next().value);
    return plain;
  };
  const readRange=async(start,end)=>{
    start=Math.max(0,Math.min(Number(start)||0,size));
    end=Math.max(start,Math.min(Number(end)||0,size));
    const out=new Uint8Array(end-start);let pos=0;
    while(pos<out.length){
      const at=start+pos,ci=Math.floor(at/SOURCE_SLICE_CHUNK),co=at%SOURCE_SLICE_CHUNK;
      const chunk=await plainChunk(ci);
      const take=Math.min(out.length-pos,chunk.length-co);
      if(take<=0)break;
      out.set(chunk.subarray(co,co+take),pos);pos+=take;
    }
    return out;
  };
  const makeSlice=(start,end)=>({
    size:Math.max(0,Math.min(end,size)-Math.max(0,start)),
    async arrayBuffer(){const u8=await readRange(start,end);return u8.buffer.slice(u8.byteOffset,u8.byteOffset+u8.byteLength)},
    stream(){
      let off=Math.max(0,start);const stop=Math.min(end,size);
      return new ReadableStream({pull:async c=>{if(off>=stop){c.close();return}const n=Math.min(SOURCE_SLICE_CHUNK,stop-off);const u8=await readRange(off,off+n);off+=n;c.enqueue(u8)}});
    }
  });
  return {
    size,
    slice:(start,end)=>makeSlice(Math.max(0,Number(start)||0),end===undefined?size:Math.min(size,Number(end)||0)),
    async arrayBuffer(){const u8=await readRange(0,size);return u8.buffer.slice(u8.byteOffset,u8.byteOffset+u8.byteLength)}
  };
}
// Resolve just what the parser needs: a Blob for plaintext packages, or an
// on-demand decrypting view for a locked package.
async function getBookSourceParseInput(id){
  const db=await openSourceDB();
  const rec=await reqP(db.transaction('sources','readonly').objectStore('sources').get(id));
  if(!rec)return null;
  await persistSourceState(id,sourceStateOfRecord(rec));
  if(rec.jwpubEncChunks){
    if(!vaultKey)throw new Error('应用锁未解锁，无法读取原始包。');
    return encryptedSourceReader(rec,id);
  }
  if(rec.jwpubEnc){
    if(!vaultKey)throw new Error('应用锁未解锁，无法读取原始包。');
    const bytes=await decryptVaultBytes(rec.jwpubEnc,'source:'+id);
    return new Blob([bytes],{type:'application/octet-stream'});
  }
  if(Array.isArray(rec.jwpubChunks))return new Blob(rec.jwpubChunks,{type:'application/octet-stream'});
  return rec.jwpub instanceof Blob?rec.jwpub:null;
}
async function saveBookSource(id,source){
  if(!id||!source)return null;
  // Store the exact file the user imported. Exporting these bytes unchanged is
  // the only way to guarantee the outer ZIP matches the original JWPUB.
  const jwpub=source.jwpub instanceof Blob?source.jwpub:(source.file instanceof Blob?source.file:(source.bytes?new Blob([source.bytes]):null));
  if(!jwpub&&!source.innerZip&&!source.db)return null;
  // While the lock is on, a package must never be stored as readable plaintext.
  // A missing key here means the app locked mid-import; fail loudly instead.
  if(lockEnabled()&&!vaultKey)throw new Error('应用锁已锁定，无法保存原始包。请解锁后重新导入。');
  let rec=null;
  const name=source.name||`${id}.jwpub`;
  if(jwpub){
    const base={id,name,size:Number(source.size||0)||jwpub.size,importedAt:source.importedAt||Date.now()};
    if(vaultKey){
      // Encrypt the package in 1 MB pieces so the page never holds a whole
      // 100-300 MB package as an ArrayBuffer plus its ciphertext at once.
      const chunks=[];
      for(let off=0;off<jwpub.size;off+=1024*1024){
        if(typeof importCancelled==='function'&&importCancelled(id))throw importCancelledError();
        const part=new Uint8Array(await jwpub.slice(off,Math.min(off+1024*1024,jwpub.size)).arrayBuffer());
        chunks.push(new Blob([await encryptBytesWithKey(part,vaultKey,'source:'+id+':'+chunks.length)]));
      }
      rec={...base,name:await sealVaultString(name,'source:'+id),jwpubEncChunks:chunks};
    }else if(jwpub.size>SOURCE_PLAIN_CHUNK_MIN){
      const chunks=[];
      for(let off=0;off<jwpub.size;off+=SOURCE_PLAIN_CHUNK){
        if(typeof importCancelled==='function'&&importCancelled(id))throw importCancelledError();
        chunks.push(jwpub.slice(off,Math.min(off+SOURCE_PLAIN_CHUNK,jwpub.size)));
      }
      rec={...base,jwpubChunks:chunks};
    }else{
      rec={...base,jwpub};
    }
  }else{
    if(vaultKey)throw new Error('这份原始包是旧格式，请重新导入后再启用应用锁。');
    const manifestBytes=source.manifestBytes instanceof Blob?new Uint8Array(await source.manifestBytes.arrayBuffer()):source.manifestBytes;
    const innerZipBlob=source.innerZip instanceof Blob?source.innerZip:source.innerZip?new Blob([source.innerZip]):null;
    const dbBlob=source.db instanceof Blob?source.db:(source.dbBytes||source.db)?new Blob([source.dbBytes||source.db]):null;
    const files=(source.files||[]).map(f=>({name:f.name,blob:f.blob instanceof Blob?f.blob:new Blob([f.blob])}));
    const payloadSize=innerZipBlob?innerZipBlob.size:(dbBlob?dbBlob.size:0)+files.reduce((n,f)=>n+Number(f.blob&&f.blob.size||0),0);
    const size=Number(source.size||0)||payloadSize+Number(manifestBytes&&manifestBytes.byteLength||0);
    rec={id,name,size,dbName:source.dbName||'publication.db',innerZip:innerZipBlob,manifestBytes,outerFiles:source.outerFiles||[],importedAt:source.importedAt||Date.now()};
    if(!innerZipBlob){if(dbBlob)rec.db=dbBlob;rec.files=files}
  }
  const write=async()=>{
    const db=await openSourceDB();
    await new Promise((res,rej)=>{
      const t=db.transaction('sources','readwrite');
      t.objectStore('sources').put(rec);
      t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('原始包保存事务被中止'));
    });
  };
  try{await write()}
  catch(e){
    // A connection closed by the container is retryable; a quota error is not.
    if(/closing|InvalidState|数据库被其他页面占用|connection/i.test(String(e&&e.name||'')+' '+String(e&&e.message||''))){
      sourceDbPromise=null;
      await new Promise(r=>setTimeout(r,300));
      await write();
    }else throw e;
  }
  // Metadata stores the readable file name; the sources store keeps the sealed one.
  const state=sourceStateOfRecord(rec);
  await markBookSource(id,{name,size:rec.size,state});
  lockSourceState.set(String(id),state);
  return rec;
}

async function markBookSource(id,source){
  const meta=await getBookMeta(id);if(!meta)return;
  if(source){
    meta.hasSource=true;
    if(source.name!==undefined)meta.sourceName=source.name||'';
    if(source.size!==undefined)meta.sourceSize=Number(source.size||0);
    if(source.state)meta.sourceState=source.state;
  }else{
    meta.hasSource=false;meta.sourceName='';meta.sourceSize=0;meta.sourceState='none';
  }
  bookLoadCache.delete(String(id));
  await saveBookMeta(meta);
}

function sourceStateOf(meta){
  if(!meta)return '';
  if(meta.sourceState)return meta.sourceState;
  return meta.hasSource?'unknown':'none';
}

function sourceStateOfRecord(rec){
  return rec?((rec.jwpubEnc||rec.jwpubEncChunks)?'encrypted':((rec.jwpub||rec.jwpubChunks)?'plaintext':(rec.innerZip||rec.db?'legacy':'none'))):'none';
}

async function persistSourceState(id,state){
  try{
    const meta=await getBookMeta(id);
    if(!meta||meta.sourceState===state)return;
    meta.sourceState=state;
    if(state==='none')meta.hasSource=false;
    await saveBookMeta(meta);
  }catch(e){}
}

async function deleteBookSource(id){
  let deleted=false;
  try{
    const db=await openSourceDB();
    await new Promise((res,rej)=>{const t=db.transaction('sources','readwrite');t.objectStore('sources').delete(id);t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('原始包删除事务被中止'))});
    deleted=true;
  }catch(e){}
  lockSourceState.delete(String(id));
  if(deleted)await markBookSource(id,null);
}

async function countBookSources(){
  try{const metas=await allBooks();return metas.filter(m=>m.hasSource).length}catch(e){return 0}
}

async function bookSourceTotalBytes(){
  try{const metas=await allBooks();return metas.reduce((n,m)=>n+(m.hasSource?Number(m.sourceSize||0):0),0)}catch(e){return 0}
}
