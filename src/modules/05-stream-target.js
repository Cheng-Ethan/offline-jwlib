// Durable output for long jobs (backup packages and restored source files).
// A 1 GB package must never live in a JS Blob: write each chunk to the Origin
// Private File System as it is produced. Newer Safari has createWritable on the
// main thread; older Safari/iOS only has createSyncAccessHandle in a worker.
const STREAM_TARGET_DIR='offline-library-jobs';
const STREAM_TARGET_MEMORY_LIMIT=256*1024*1024;
const STREAM_TARGET_WORKER=`self.onmessage=async function(e){var m=e.data||{};try{
if(m.cmd==='open'){var root=await navigator.storage.getDirectory();var dir=await root.getDirectoryHandle('${STREAM_TARGET_DIR}',{create:true});var fh=await dir.getFileHandle(m.name,{create:true});var ah=await fh.createSyncAccessHandle();if(m.truncate!=null)ah.truncate(m.truncate);self.postMessage({id:m.id,ok:true,size:ah.getSize()});return}
if(m.cmd==='write'){var buf=m.data instanceof Uint8Array?m.data:new Uint8Array(m.data);var off=0;while(off<buf.length){var n=ah.write(buf.subarray(off),{at:m.position+off});if(!n)break;off+=n}self.postMessage({id:m.id,ok:true,size:ah.getSize()});return}
if(m.cmd==='truncate'){ah.truncate(m.size);ah.flush();self.postMessage({id:m.id,ok:true,size:ah.getSize()});return}
if(m.cmd==='flush'){ah.flush();self.postMessage({id:m.id,ok:true,size:ah.getSize()});return}
if(m.cmd==='close'){ah.flush();ah.close();ah=null;self.postMessage({id:m.id,ok:true});return}
}catch(err){self.postMessage({id:m.id,ok:false,error:err&&err.message||String(err)})}};`;
let streamTargetWorkerUrl=null;

function streamTargetOpfsAvailable(){
  try{return !!(navigator.storage&&typeof navigator.storage.getDirectory==='function')}catch(e){return false}
}
async function streamTargetRoot(){
  const root=await navigator.storage.getDirectory();
  return root.getDirectoryHandle(STREAM_TARGET_DIR,{create:true});
}
function streamTargetWorkerUrlFor(){
  if(streamTargetWorkerUrl)return streamTargetWorkerUrl;
  streamTargetWorkerUrl=URL.createObjectURL(new Blob([STREAM_TARGET_WORKER],{type:'text/javascript'}));
  return streamTargetWorkerUrl;
}
function createWorkerTarget(name,position){
  const worker=new Worker(streamTargetWorkerUrlFor());
  let seq=0;const waiting=new Map();
  worker.onmessage=e=>{const m=e.data||{};const p=waiting.get(m.id);if(!p)return;waiting.delete(m.id);m.ok?p.resolve(m):p.reject(new Error(m.error||'后台写入失败'))};
  worker.onerror=e=>{for(const p of waiting.values())p.reject(new Error(e.message||'后台写入进程出错'));waiting.clear()};
  const call=(cmd,data)=>new Promise((resolve,reject)=>{const id=++seq;waiting.set(id,{resolve,reject});worker.postMessage(Object.assign({id,cmd},data||{}))});
  return {
    kind:'opfs-worker',name,
    async init(truncateBytes){await call('open',{name,truncate:truncateBytes})},
    async write(u8){await call('write',{data:u8,position:position});position+=u8.length},
    async truncate(n){await call('truncate',{size:n});position=n},
    async flush(){await call('flush')},
    async finish(){await call('close');worker.terminate();return await streamTargetReadFile(name)},
    async close(){try{await call('close')}catch(e){}worker.terminate()},
    async discard(){try{await call('close')}catch(e){}worker.terminate();await streamTargetRemove(name)},
    async remove(){await streamTargetRemove(name)},
    get position(){return position}
  };
}
async function streamTargetReadFile(name){
  const dir=await streamTargetRoot();
  const h=await dir.getFileHandle(name);
  return h.getFile();
}
async function streamTargetRemove(name){
  try{const dir=await streamTargetRoot();await dir.removeEntry(name)}catch(e){}
}
async function streamTargetExists(name){
  try{const dir=await streamTargetRoot();await dir.getFileHandle(name);return true}catch(e){return false}
}
async function createWritableTarget(handle,name,position,keepExisting){
  const writable=await handle.createWritable({keepExistingData:!!keepExisting});
  return {
    kind:'opfs-writable',name,
    async init(truncateBytes){if(truncateBytes!=null&&truncateBytes!==position){await writable.truncate(truncateBytes);position=truncateBytes}},
    async write(u8){
      if(position===0)await writable.write(u8);
      else await writable.write({type:'write',position,data:u8});
      position+=u8.length;
    },
    async truncate(n){await writable.truncate(n);position=n},
    async flush(){},
    async finish(){await writable.close();return handle.getFile()},
    async close(){try{await writable.close()}catch(e){}},
    async discard(){try{await writable.abort()}catch(e){}await streamTargetRemove(name)},
    async remove(){await streamTargetRemove(name)},
    get position(){return position}
  };
}
const STREAM_TARGET_CHUNK_DB='OfflineJwLibraryJobChunks';
let streamTargetChunkDb=null;
function openStreamChunkDb(){
  if(streamTargetChunkDb)return streamTargetChunkDb;
  streamTargetChunkDb=new Promise((res,rej)=>{
    let settled=false;
    const fail=e=>{streamTargetChunkDb=null;if(!settled){settled=true;rej(e)}};
    const req=indexedDB.open(STREAM_TARGET_CHUNK_DB,1);
    req.onupgradeneeded=()=>{const d=req.result;if(!d.objectStoreNames.contains('chunks'))d.createObjectStore('chunks',{keyPath:'id'})};
    req.onsuccess=()=>{const d=req.result;d.onversionchange=()=>{try{d.close()}catch(e){};streamTargetChunkDb=null};d.onclose=()=>{streamTargetChunkDb=null};if(!settled){settled=true;res(d)}};
    req.onerror=()=>fail(req.error);
    req.onblocked=()=>fail(new Error('备份临时存储被其他页面占用'));
  });
  return streamTargetChunkDb;
}
function streamChunkRange(name){
  return IDBKeyRange.bound([name,0],[name,Number.MAX_SAFE_INTEGER]);
}
async function streamChunkAll(name){
  const db=await openStreamChunkDb();
  return new Promise((res,rej)=>{const r=db.transaction('chunks','readonly').objectStore('chunks').getAll(streamChunkRange(name));r.onsuccess=()=>res(r.result||[]);r.onerror=()=>rej(r.error)});
}
async function streamChunkDelete(name){
  const db=await openStreamChunkDb();
  return new Promise((res,rej)=>{const t=db.transaction('chunks','readwrite');t.objectStore('chunks').delete(streamChunkRange(name));t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error)});
}
// IndexedDB chunks are the fallback that still works when OPFS is unavailable
// (for example a file:// page). Blobs written here live on disk, so the final
// composite Blob references them instead of copying gigabytes into JS memory.
function createIdbTarget(name,position){
  let index=Math.ceil(position/(1024*1024));
  return {
    kind:'idb',name,
    async init(truncateBytes){if(truncateBytes!=null)await this.truncate(truncateBytes)},
    async write(u8){
      const db=await openStreamChunkDb();
      const blob=new Blob([u8]);
      await new Promise((res,rej)=>{const t=db.transaction('chunks','readwrite');t.objectStore('chunks').put({id:[name,index],blob});t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error)});
      index++;position+=u8.length;
    },
    async truncate(n){
      const recs=await streamChunkAll(name);
      let cum=0,maxIdx=-1;const db=await openStreamChunkDb();
      await new Promise((res,rej)=>{
        const t=db.transaction('chunks','readwrite');const store=t.objectStore('chunks');
        for(const rec of recs){
          const size=Number(rec.blob&&rec.blob.size||0);
          if(cum>=n){store.delete(rec.id);continue}
          if(cum+size>n){store.put({id:rec.id,blob:rec.blob.slice(0,n-cum)});cum=n;maxIdx=rec.id[1];continue}
          cum+=size;maxIdx=rec.id[1];
        }
        t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error);
      });
      position=n;index=maxIdx+1;
    },
    async flush(){},
    async finish(){const recs=await streamChunkAll(name);return new Blob(recs.map(r=>r.blob),{type:'application/octet-stream'})},
    async close(){},
    async discard(){await streamChunkDelete(name);position=0;index=0},
    async remove(){await streamChunkDelete(name)},
    get position(){return position}
  };
}
async function streamTargetCleanupPrefix(prefix){
  let db=null;try{db=await openStreamChunkDb()}catch(e){return}
  const names=new Set();
  try{
    await new Promise((res,rej)=>{
      const req=db.transaction('chunks','readonly').objectStore('chunks').openCursor();
      req.onsuccess=()=>{const c=req.result;if(!c)return res();const id=c.value&&c.value.id;if(Array.isArray(id)&&String(id[0]).startsWith(prefix))names.add(id[0]);c.continue()};
      req.onerror=()=>rej(req.error);
    });
  }catch(e){}
  for(const name of names){try{await streamChunkDelete(name)}catch(e){}}
}
function createMemoryTarget(name){
  const parts=[];
  let position=0;
  return {
    kind:'memory',name,
    async init(){},
    async write(u8){parts.push(new Blob([u8]));position+=u8.length},
    async truncate(n){throw new Error('当前设备不支持备份断点续传。')},
    async flush(){},
    async finish(){return new Blob(parts,{type:'application/octet-stream'})},
    async close(){},
    async discard(){parts.length=0;position=0},
    async remove(){parts.length=0},
    get position(){return position}
  };
}
// opts: {resumeBytes, allowMemory, estimateBytes}
async function createStreamTarget(name,opts={}){
  const resumeBytes=Number(opts.resumeBytes||0);
  if(streamTargetOpfsAvailable()){
    try{
      const dir=await streamTargetRoot();
      const handle=await dir.getFileHandle(name,{create:true});
      if(typeof handle.createWritable==='function'){
        const target=await createWritableTarget(handle,name,resumeBytes,resumeBytes>0);
        await target.init(resumeBytes);
        return target;
      }
      if(typeof Worker==='function'){
        const target=createWorkerTarget(name,resumeBytes);
        await target.init(resumeBytes);
        return target;
      }
    }catch(e){logDiag('warn','无法使用设备文件写入，改用内存备份',{message:e&&e.message||String(e)})}
  }
  // OPFS can be blocked on a file:// page; IndexedDB chunks still give durable,
  // low-memory writes and resumable checkpoints there.
  try{const target=createIdbTarget(name,resumeBytes);await target.init(resumeBytes);return target}
  catch(e){logDiag('warn','无法使用临时分块存储，改用内存备份',{message:e&&e.message||String(e)})}
  if(opts.allowMemory===false&&Number(opts.estimateBytes||0)>STREAM_TARGET_MEMORY_LIMIT)throw new Error('当前浏览器不支持大文件流式保存。请更新系统浏览器，或在桌面浏览器上备份。');
  return createMemoryTarget(name);
}
async function streamTargetFreeBytes(){
  try{
    if(!navigator.storage||typeof navigator.storage.estimate!=='function')return null;
    const s=await navigator.storage.estimate();
    const quota=Number(s.quota||0),usage=Number(s.usage||0);
    return quota>0?Math.max(0,quota-usage):null;
  }catch(e){return null}
}
async function streamTargetCheckSpace(bytes){
  const need=Number(bytes||0);
  if(!need||!streamTargetOpfsAvailable())return;
  const free=await streamTargetFreeBytes();
  // Leave a little room for the page itself. A clearly insufficient device is
  // better told now than after an hour of writing.
  if(free!==null&&free>0&&free<need+16*1024*1024)throw new Error(`设备可用空间不足：备份约需 ${fmtMb(need)}，当前可用 ${fmtMb(free)}。`);
}
