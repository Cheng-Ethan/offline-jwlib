// Streaming backup package: one compressed/encrypted entry at a time, then an
// encrypted index at the end. Memory stays bounded to one chunk, never the
// whole library. The outer package is intentionally not a ZIP: a ZIP password
// is either weak (ZipCrypto) or not portable, and building a whole ZIP before
// encrypting would defeat the low-memory goal.
const BACKUP_PKG_MAGIC='OLBAK3\n';
const BACKUP_PKG_FORMAT='offline-library-stream-v3';
const BACKUP_PKG_CHUNK=1024*1024;
const BACKUP_PKG_HEAD_BYTES=64*1024;
const BACKUP_PKG_TAIL_BYTES=8*1024*1024;
const BACKUP_KDF_ITERATIONS=310000;
const BACKUP_ENTRY_HEADER=6; // 1 byte type + 1 byte flags + 4 byte id

function backupPkgText(s){return new TextEncoder().encode(String(s))}
function backupPkgU32(n){const u=new Uint8Array(4);new DataView(u.buffer).setUint32(0,Number(n)>>>0);return u}
function backupPkgReadU32(buf,off=0){const u=buf instanceof Uint8Array?buf:new Uint8Array(buf);return new DataView(u.buffer,u.byteOffset,u.byteLength).getUint32(off)}
function backupPkgJoin(parts){
  let len=0;for(const p of parts)len+=p.length;
  const out=new Uint8Array(len);let off=0;
  for(const p of parts){out.set(p,off);off+=p.length}
  return out;
}
function backupPkgAad(fileId,kind,id,index){
  return backupPkgText(`olbak3|${fileId}|${kind}|${id}|${index}`);
}
function backupPkgGzip(u8){
  const p=window.pako;
  if(!p||typeof p.gzip!=='function')throw new Error('压缩组件未能加载，请重新打开完整的单文件 HTML。');
  return p.gzip(u8);
}
function backupPkgUngzip(u8){
  const p=window.pako;
  if(!p||typeof p.ungzip!=='function')throw new Error('压缩组件未能加载，请重新打开完整的单文件 HTML。');
  return p.ungzip(u8);
}
async function backupPkgEncrypt(key,bytes,fileId,kind,id,index){
  if(!key)return bytes;
  const u8=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
  return encryptBytesWithKey(u8,key,backupPkgAad(fileId,kind,id,index));
}
async function backupPkgDecrypt(key,bytes,fileId,kind,id,index){
  if(!key)return bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
  const u8=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
  return decryptBytesWithKey(u8,key,backupPkgAad(fileId,kind,id,index));
}
function backupPkgPickMeta(meta,extra){
  const out={};
  for(const k of ['id','title','displayTitle','lang','symbol','year','issue','categoryId','categoryPath','categorySource','favorite','usageCount','lastOpenedAt','originalFilename','manifestName','sourceName','sourceSize','hasSource','sourceState','sourceBacked','bibleSourceOnly','publicationType','uniqueEnglishSymbol','englishSymbol','docCount','assetCount','estimatedSize','gen','hasBible','hasExtracts','hasCommentaries','hasDatedText','derived'])if(meta&&meta[k]!==undefined)out[k]=meta[k];
  return Object.assign(out,extra||{});
}
async function createBackupPackageWriter(opts={}){
  const password=String(opts.password||'');
  const output=opts.output;
  if(!output)throw new Error('备份输出未准备');
  const resume=opts.resume||null;
  let fileId=null,key=null,salt=null,header=null,entries=[],written=0;
  if(resume){
    header=Object.assign({},resume.header||{});
    fileId=String(header.fileId||'');
    entries=(resume.entries||[]).map(e=>Object.assign({},e));
    written=Number(resume.bytes||0);
    if(header.encrypted){
      if(!password)throw new Error('这个备份已加密，需要输入备份密码。');
      const kdf=header.kdf||{};
      salt=fromB64(kdf.salt||'');
      key=await deriveKek(password,salt,Number(kdf.iterations)||BACKUP_KDF_ITERATIONS);
      if(header.keyCheck){
        try{await backupPkgDecrypt(key,fromB64(header.keyCheck),fileId,'check',0,0)}
        catch(e){throw new Error('备份密码不正确。')}
      }
    }
  }else{
    fileId=toB64(randomBytes(18));
    if(password){salt=randomBytes(16);key=await deriveKek(password,salt,BACKUP_KDF_ITERATIONS)}
    header={
      format:BACKUP_PKG_FORMAT,
      appVersion:APP_VERSION,
      createdAt:new Date().toISOString(),
      encrypted:!!key,
      compression:'gzip',
      chunkSize:BACKUP_PKG_CHUNK,
      fileId,
      kdf:key?{salt:toB64(salt),iterations:BACKUP_KDF_ITERATIONS}:null
    };
    if(key)header.keyCheck=toB64(await backupPkgEncrypt(key,backupPkgText('olbak3-keycheck'),fileId,'check',0,0));
  }
  const counts=Object.assign({},resume?resume.counts:{},opts.counts||{});
  let pending=[],pendingBytes=0,current=null,finished=false;
  const progress=()=>{if(typeof opts.onProgress==='function')opts.onProgress(written)};
  async function flushRaw(force){
    if(!pendingBytes)return;
    if(!force&&pendingBytes<BACKUP_PKG_CHUNK)return;
    const buf=backupPkgJoin(pending);pending=[];pendingBytes=0;
    await output.write(buf);
    progress();
  }
  async function writeRaw(u8){
    if(!u8||!u8.length)return;
    // `written` is the logical package offset. It must grow with every byte,
    // including bytes still waiting in the 1 MB buffer, or the index records
    // entry.end before the entry's compressed data and restore reads nothing.
    pending.push(u8);pendingBytes+=u8.length;written+=u8.length;
    await flushRaw(false);
  }
  async function writeChunk(bytes){
    if(!current)throw new Error('备份条目未开始');
    const payload=await backupPkgEncrypt(key,bytes,fileId,'entry',current.id,current.chunkIndex);
    await writeRaw(backupPkgU32(payload.length));
    await writeRaw(payload);
    current.chunkIndex++;
    current.compressedBytes+=bytes.length;
    progress();
  }
  async function drain(){
    if(!current)return;
    while(current.queue.length){
      const chunk=current.queue.shift();
      await writeChunk(chunk);
    }
  }
  async function beginEntry(type,meta,compression){
    if(current)throw new Error('上一个备份条目尚未结束');
    const id=entries.length+1;
    current={id,type,meta:meta||{},compression:compression||'gzip',start:written,chunkIndex:0,rawBytes:0,compressedBytes:0,queue:[],deflate:null};
    const h=new Uint8Array(BACKUP_ENTRY_HEADER);
    h[0]=Number(type)||0;h[1]=compression==='store'?2:1;
    new DataView(h.buffer).setUint32(2,id);
    await writeRaw(h);
    if(current.compression==='gzip'){
      const p=window.pako;
      if(!p||typeof p.Deflate!=='function')throw new Error('压缩组件未能加载，请重新打开完整的单文件 HTML。');
      current.deflate=new p.Deflate({gzip:true,level:6});
      current.deflate.onData=chunk=>current.queue.push(chunk);
    }
  }
  async function write(s){
    if(!current)throw new Error('备份条目未开始');
    if(!s)return;
    const u8=backupPkgText(s);
    current.rawBytes+=u8.length;
    if(current.compression!=='gzip'){
      // Store mode is used only for raw packages; text is not expected here.
      await writeChunk(u8);return;
    }
    current.deflate.push(u8,false);
    if(current.deflate.err)throw new Error(current.deflate.msg||'压缩失败');
    await drain();
  }
  async function writeStoredChunks(chunks){
    if(!current)throw new Error('备份条目未开始');
    if(current.compression!=='store')throw new Error('当前条目不是原始包模式');
    for await(const chunk of chunks){
      if(!chunk||!chunk.length)continue;
      const u8=chunk instanceof Uint8Array?chunk:new Uint8Array(chunk);
      current.rawBytes+=u8.length;
      await writeChunk(u8);
    }
  }
  async function writeStoredBlob(blob){
    if(!current)throw new Error('备份条目未开始');
    if(current.compression!=='store')throw new Error('当前条目不是原始包模式');
    const size=Number(blob&&blob.size||0);
    await writeStoredChunks((async function*(){
      for(let off=0;off<size;off+=BACKUP_PKG_CHUNK){
        yield new Uint8Array(await blob.slice(off,Math.min(off+BACKUP_PKG_CHUNK,size)).arrayBuffer());
      }
    })());
  }
  async function endEntry(){
    if(!current)throw new Error('没有正在写入的备份条目');
    if(current.compression==='gzip'){
      current.deflate.push(new Uint8Array(0),true);
      if(current.deflate.err)throw new Error(current.deflate.msg||'压缩失败');
      await drain();
    }
    await writeRaw(backupPkgU32(0));
    const meta=Object.assign({},current.meta,{
      id:current.id,
      kind:current.meta.kind||'unknown',
      offset:current.start,
      end:written,
      compression:current.compression,
      encrypted:!!key,
      chunkCount:current.chunkIndex,
      rawBytes:current.rawBytes,
      compressedBytes:current.compressedBytes
    });
    entries.push(meta);
    current=null;
    progress();
  }
  // A checkpoint is a committed entry boundary: flush the target, then remember
  // the exact byte offset. Resume truncates anything written after it.
  async function checkpoint(){
    if(current)throw new Error('还有备份条目没有结束');
    await flushRaw(true);
    await output.flush();
    return {header:Object.assign({},header),entries:entries.map(e=>Object.assign({},e)),bytes:written,fileId,counts:Object.assign({},counts)};
  }
  async function finish(){
    if(finished)throw new Error('备份已经结束');
    if(current)throw new Error('还有备份条目没有结束');
    finished=true;
    const index={
      format:BACKUP_PKG_FORMAT,
      appVersion:APP_VERSION,
      createdAt:header.createdAt,
      encrypted:!!key,
      compression:'gzip',
      counts:Object.assign({},counts),
      entries
    };
    const indexGzip=backupPkgGzip(backupPkgText(JSON.stringify(index)));
    const indexPayload=await backupPkgEncrypt(key,indexGzip,fileId,'index',0,0);
    await writeRaw(indexPayload);
    await writeRaw(backupPkgU32(indexPayload.length));
    await flushRaw(true);
    const file=await output.finish();
    return {file,blob:file,size:written,encrypted:!!key,entries,header};
  }
  async function abort(discard,keepBytes){
    try{
      if(!discard&&keepBytes!=null)await output.truncate(keepBytes);
      if(discard)await output.discard();
      else await output.close();
    }catch(e){}
  }
  if(!resume){
    // Package header first, then entries.
    await writeRaw(backupPkgText(BACKUP_PKG_MAGIC));
    const hb=backupPkgText(JSON.stringify(header));
    await writeRaw(backupPkgU32(hb.length));
    await writeRaw(hb);
    await flushRaw(true);
  }
  return {beginEntry,write,writeStoredBlob,writeStoredChunks,endEntry,checkpoint,finish,abort,get encrypted(){return !!key},get size(){return written},get fileId(){return fileId},get header(){return header},get entries(){return entries},get counts(){return counts}};
}
async function isBackupPackage(file){
  try{
    if(!file||typeof file.slice!=='function')return false;
    return (await file.slice(0,BACKUP_PKG_MAGIC.length).text())===BACKUP_PKG_MAGIC;
  }catch(e){return false}
}
async function readBackupPackageHeader(file,headBytes){
  const magicLen=BACKUP_PKG_MAGIC.length;
  let head=headBytes;
  if(!(head instanceof Uint8Array)){
    const size=Math.min(Number(file.size||0),BACKUP_PKG_HEAD_BYTES);
    if(size<magicLen+4)throw new Error('备份文件不完整');
    head=new Uint8Array(await file.slice(0,size).arrayBuffer());
  }
  if(head.length<magicLen||new TextDecoder().decode(head.subarray(0,magicLen))!==BACKUP_PKG_MAGIC)throw new Error('不是本应用的新版备份文件');
  const headerLen=backupPkgReadU32(head,magicLen);
  if(!headerLen||headerLen>4*1024*1024)throw new Error('备份文件头部异常');
  const start=magicLen+4;
  let text;
  if(head.length>=start+headerLen)text=new TextDecoder().decode(head.subarray(start,start+headerLen));
  else text=await file.slice(start,start+headerLen).text();
  const header=JSON.parse(text);
  if(header.format!==BACKUP_PKG_FORMAT)throw new Error('备份文件格式不正确');
  return header;
}
async function readBackupPackageIndex(file,password,header,headBytes){
  const h=header||await readBackupPackageHeader(file,headBytes);
  let key=null;
  if(h.encrypted){
    if(!password)throw new Error('这个备份已加密，需要输入备份密码。');
    const kdf=h.kdf||{};
    try{
      key=await deriveKek(String(password),fromB64(kdf.salt||''),Number(kdf.iterations)||BACKUP_KDF_ITERATIONS);
    }catch(e){throw new Error('备份密码不正确。')}
  }
  if(file.size<4)throw new Error('备份文件不完整');
  let indexBytes=null;
  const tailSize=Math.min(Number(file.size||0),BACKUP_PKG_TAIL_BYTES);
  if(tailSize>=4){
    const tailStart=Number(file.size)-tailSize;
    const tail=new Uint8Array(await file.slice(tailStart,Number(file.size)).arrayBuffer());
    const indexLen=backupPkgReadU32(tail,tail.length-4);
    if(indexLen&&indexLen<=tail.length-4){
      indexBytes=tail.slice(tail.length-4-indexLen,tail.length-4);
    }
  }
  if(!indexBytes){
    const tailLenBuf=await file.slice(file.size-4).arrayBuffer();
    const indexLen=backupPkgReadU32(tailLenBuf,0);
    if(!indexLen||indexLen>file.size-4)throw new Error('备份索引长度异常');
    indexBytes=await file.slice(file.size-4-indexLen,file.size-4).arrayBuffer();
  }
  if(h.encrypted){
    try{indexBytes=await backupPkgDecrypt(key,indexBytes,h.fileId,'index',0,0)}
    catch(e){throw new Error('备份密码不正确，或文件已损坏。')}
  }
  let index;
  try{index=JSON.parse(new TextDecoder().decode(backupPkgUngzip(new Uint8Array(indexBytes))))}
  catch(e){throw new Error('备份索引损坏，无法读取。')}
  if(index.format!==BACKUP_PKG_FORMAT||!Array.isArray(index.entries))throw new Error('备份索引格式不正确');
  return {header:h,key,index};
}
async function* backupPackageEntryChunks(file,pkg,entry){
  let offset=Number(entry.offset||0)+BACKUP_ENTRY_HEADER;
  const end=Number(entry.end||0);
  let index=0;
  while(offset+4<=end){
    const lenBuf=await file.slice(offset,offset+4).arrayBuffer();offset+=4;
    const len=backupPkgReadU32(lenBuf,0);
    if(!len)return;
    if(offset+len>end)throw new Error('备份条目数据不完整');
    let payload=new Uint8Array(await file.slice(offset,offset+len).arrayBuffer());offset+=len;
    if(pkg.header.encrypted){
      try{payload=await backupPkgDecrypt(pkg.key,payload,pkg.header.fileId,'entry',entry.id,index)}
      catch(e){throw new Error('备份条目解密失败，文件可能已损坏。')}
    }
    index++;
    yield payload;
  }
}
async function readBackupEntryBlob(file,pkg,entry){
  const parts=[];
  if(entry.compression==='store'){
    for await(const chunk of backupPackageEntryChunks(file,pkg,entry))parts.push(new Blob([chunk]));
    return new Blob(parts,{type:'application/octet-stream'});
  }
  const p=window.pako;
  if(!p||typeof p.Inflate!=='function')throw new Error('解压组件未能加载，请重新打开完整的单文件 HTML。');
  const inf=new p.Inflate({gzip:true});
  inf.onData=chunk=>parts.push(new Blob([chunk]));
  for await(const chunk of backupPackageEntryChunks(file,pkg,entry)){
    inf.push(chunk,false);
    if(inf.err)throw new Error(inf.msg||'备份条目解压失败');
  }
  inf.push(new Uint8Array(0),true);
  if(inf.err)throw new Error(inf.msg||'备份条目解压失败');
  return new Blob(parts,{type:'application/octet-stream'});
}
async function readBackupEntryText(file,pkg,entry){
  return (await readBackupEntryBlob(file,pkg,entry)).text();
}
async function readBackupEntryJson(file,pkg,entry){
  return JSON.parse(await readBackupEntryText(file,pkg,entry));
}
