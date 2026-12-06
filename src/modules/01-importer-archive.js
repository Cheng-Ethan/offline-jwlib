// JWPUB size limits, ZIP magic checks, damaged-archive rebuild and identity
// reads shared by the importer.
const JWPUB_MAX_BYTES=380*1024*1024;
const JWPUB_MAX_INNER_FILES=8000;
const JWPUB_MAX_DOC_BYTES=48*1024*1024;
const JWPUB_MAX_DB_BYTES=512*1024*1024;
const JWPUB_MAX_ASSET_BYTES=128*1024*1024;
const JWPUB_ZIP_EOCD_MAX=65557;
const JWPUB_ZIP_CD_MAX=32*1024*1024;
const JWPUB_MAX_FAIL_RATIO=0.6;
function pubSizeMb(n){return (Number(n||0)/1048576).toFixed(1)}
function pubEntryBytes(entry){
  const z=entry&&entry.zip;
  if(!z)return 0;
  if(Number(z.usize||0))return Number(z.usize);
  const d=z._data;
  return Number(d&&d.uncompressedSize||0);
}
// Turn the opaque V8 allocation failure into advice the user can act on. A
// 150MB package with a 200MB database needs the database twice (JS + wasm), so
// older phones can still run out even with the streaming reader.
function pubMemoryError(e,size){
  const msg=String(e&&e.message||e||'');
  if(e&&(e.name==='RangeError'||/array buffer allocation failed|invalid typed array length|out of memory|allocation failed/i.test(msg))){
    const mb=pubSizeMb(size);
    return new Error(`内存不足：这份资料解压后的数据库约 ${mb?mb+' MB':'较大'}，当前浏览器无法一次装下。可先关闭其他标签页再试；仍失败请在桌面版导入后把备份传到手机恢复。`);
  }
  return e;
}
async function checkImportTempSpace(bytes){
  const need=Number(bytes||0);
  if(!(need>0))return;
  try{
    if(!navigator.storage||!navigator.storage.estimate)return;
    const est=await navigator.storage.estimate();
    const free=Number(est.quota||0)-Number(est.usage||0);
    if(free>0&&free<need*1.05){
      const err=new Error(`临时空间不足：解压后的数据库约 ${pubSizeMb(need)} MB，当前可用约 ${pubSizeMb(free)} MB。请先清理不用的资料或旧备份再试。`);
      err.importSpace=true;throw err;
    }
  }catch(e){if(e&&e.importSpace)throw e}
}
function zipMagicHex(u8,n=8){return Array.from(u8.subarray(0,Math.min(n,u8.length))).map(b=>b.toString(16).padStart(2,'0')).join(' ')}
function zipHasEocd(u8){for(let i=u8.length-22;i>=0;i--){if(u8[i]===0x50&&u8[i+1]===0x4b&&u8[i+2]===0x05&&u8[i+3]===0x06)return true}return false}
function zipHasLocalHeader(u8){return u8.length>=4&&u8[0]===0x50&&u8[1]===0x4b&&u8[2]===0x03&&u8[3]===0x04}
function rebuildZipFromLocalHeaders(u8){
  const len=u8.length,dv=new DataView(u8.buffer,u8.byteOffset,u8.byteLength);
  const u16=o=>dv.getUint16(o,true),u32=o=>dv.getUint32(o,true),td=new TextDecoder('utf-8');
  const SIG_LOCAL=0x04034b50,entries=[];
  let off=0,lastEnd=0;
  while(off+30<=len&&u32(off)===SIG_LOCAL){
    const flags=u16(off+6),method=u16(off+8),time=u16(off+10),date=u16(off+12);
    const crc=u32(off+14),csize=u32(off+18),usize=u32(off+22);
    const nameLen=u16(off+26),extraLen=u16(off+28);
    if(flags&0x08)return null;
    if(csize===0xffffffff||usize===0xffffffff)return null;
    const nameStart=off+30,dataStart=nameStart+nameLen+extraLen,dataEnd=dataStart+csize;
    if(dataStart>len||dataEnd>len)return null;
    entries.push({flags,method,time,date,crc,csize,usize,offset:off,nameBytes:u8.subarray(nameStart,nameStart+nameLen)});
    off=dataEnd;lastEnd=off;
  }
  if(!entries.length||!lastEnd)return null;
  const cdParts=[];let cdSize=0;
  for(const e of entries){
    const rec=new Uint8Array(46+e.nameBytes.length),rv=new DataView(rec.buffer);
    const w16=(o,v)=>rv.setUint16(o,v,true),w32=(o,v)=>rv.setUint32(o,v,true);
    w32(0,0x02014b50);w16(4,20);w16(6,20);w16(8,e.flags);w16(10,e.method);w16(12,e.time);w16(14,e.date);
    w32(16,e.crc);w32(20,e.csize);w32(24,e.usize);w16(28,e.nameBytes.length);w16(30,0);w16(32,0);w16(34,0);w16(36,0);w32(38,0);w32(42,e.offset);
    rec.set(e.nameBytes,46);
    cdParts.push(rec);cdSize+=rec.length;
  }
  const eocd=new Uint8Array(22),ev=new DataView(eocd.buffer);
  ev.setUint32(0,0x06054b50,true);ev.setUint16(4,0,true);ev.setUint16(6,0,true);
  ev.setUint16(8,entries.length,true);ev.setUint16(10,entries.length,true);
  ev.setUint32(12,cdSize,true);ev.setUint32(16,lastEnd,true);ev.setUint16(20,0,true);
  const out=new Uint8Array(lastEnd+cdSize+22);
  out.set(u8.subarray(0,lastEnd),0);
  let p=lastEnd;for(const c of cdParts){out.set(c,p);p+=c.length}
  out.set(eocd,p);
  return out;
}
async function fileToBytes(file){
  if(file instanceof Uint8Array)return file;
  if(file instanceof ArrayBuffer)return new Uint8Array(file);
  if(file&&typeof file.arrayBuffer==='function')return new Uint8Array(await file.arrayBuffer());
  if(file&&file.buffer instanceof ArrayBuffer)return new Uint8Array(file.buffer,file.byteOffset||0,file.byteLength||file.buffer.byteLength);
  throw new Error('无法读取文件内容。');
}
async function loadJwpubArchive(file){
  const name=(file&&file.name)||'PUB 文件';
  const u8=await fileToBytes(file);
  if(!u8.length)throw new Error(`${name} 是空文件（0 字节），请重新获取。`);
  if(zipHasEocd(u8))return JSZip.loadAsync(u8);
  if(zipHasLocalHeader(u8)){
    const repaired=rebuildZipFromLocalHeaders(u8);
    if(repaired)return JSZip.loadAsync(repaired);
    throw new Error(`文件不完整：${name} 以 ZIP 头开始，但缺少中央目录（可能下载或传输没有完成）。当前 ${pubSizeMb(u8.length)} MB，文件头 ${zipMagicHex(u8)}。请重新获取完整的 .pub 文件。`);
  }
  throw new Error(`这不是有效的 PUB：${name} 的文件头是 ${zipMagicHex(u8)}，应为 50 4b 03 04。文件可能被保存成网页、文本，或下载未完成。`);
}
// ---- Blob-based ZIP reader -------------------------------------------------
// Large JWPUB files must never be read into one ArrayBuffer just to find the
// database: a 143MB package with a 192MB database otherwise needs ~670MB at
// peak. These helpers read the EOCD/central directory through Blob.slice and
// inflate only the requested member. STORED inner packages (all current JWPUBs)
// are addressed directly by their offset, so "contents" is never copied.
function jwpubU16(b,o){return b[o]|(b[o+1]<<8)}
function jwpubU32(b,o){return (b[o]|(b[o+1]<<8)|(b[o+2]<<16)|(b[o+3]<<24))>>>0}
function jwpubNeedsLegacy(message){
  const e=new Error(message);e.code='JWPUB_NEEDS_LEGACY';return e;
}
async function readBlobBytes(source,offset,length){
  const n=Math.max(0,Number(length)||0);
  if(!n)return new Uint8Array(0);
  return new Uint8Array(await source.slice(Number(offset)||0,(Number(offset)||0)+n).arrayBuffer());
}
async function readZipDirectoryFromBlob(source,base=0,size){
  const total=Number(size!==undefined?size:(source.size||0))||0;
  if(total<22)throw jwpubNeedsLegacy('压缩包太小，缺少 ZIP 中央目录。');
  const tailLen=Math.min(total,JWPUB_ZIP_EOCD_MAX);
  const tail=await readBlobBytes(source,base+total-tailLen,tailLen);
  let eocd=-1;
  for(let i=tail.length-22;i>=0;i--){if(jwpubU32(tail,i)===0x06054b50){eocd=i;break}}
  if(eocd<0)throw jwpubNeedsLegacy('找不到 ZIP 中央目录，文件可能不完整。');
  const entryCount=jwpubU16(tail,eocd+10),cdSize=jwpubU32(tail,eocd+12),cdOffset=jwpubU32(tail,eocd+16);
  if(entryCount===0xffff||cdSize===0xffffffff||cdOffset===0xffffffff)throw jwpubNeedsLegacy('暂不支持 ZIP64 压缩包。');
  if(cdSize>JWPUB_ZIP_CD_MAX)throw jwpubNeedsLegacy('ZIP 中央目录过大。');
  if(cdOffset+cdSize>total)throw jwpubNeedsLegacy('ZIP 中央目录超出文件范围。');
  const cd=await readBlobBytes(source,base+cdOffset,cdSize);
  const entries=[];
  let off=0;
  for(let i=0;i<entryCount;i++){
    if(off+46>cd.length||jwpubU32(cd,off)!==0x02014b50)throw jwpubNeedsLegacy('ZIP 中央目录损坏。');
    const flags=jwpubU16(cd,off+8),method=jwpubU16(cd,off+10),crc=jwpubU32(cd,off+16);
    const csize=jwpubU32(cd,off+20),usize=jwpubU32(cd,off+24);
    const nameLen=jwpubU16(cd,off+28),extraLen=jwpubU16(cd,off+30),commentLen=jwpubU16(cd,off+32);
    const localOffset=jwpubU32(cd,off+42);
    const name=new TextDecoder('utf-8').decode(cd.subarray(off+46,off+46+nameLen));
    off+=46+nameLen+extraLen+commentLen;
    if(flags&1)throw new Error(`压缩包包含加密成员：${name}`);
    if(method!==0&&method!==8)throw new Error(`不支持的 ZIP 压缩方式：${method}`);
    if(usize===0xffffffff||csize===0xffffffff)throw jwpubNeedsLegacy('暂不支持 ZIP64 成员。');
    entries.push({name,method,csize,usize,crc,localOffset,base,source});
  }
  const byName=new Map();
  for(const e of entries)if(!byName.has(e.name))byName.set(e.name,e);
  return {entries,byName,base,size:total};
}
async function readZipEntryDataOffset(entry){
  if(entry.dataOffset!==undefined)return entry.dataOffset;
  const source=entry.source;
  const local=await readBlobBytes(source,entry.base+entry.localOffset,30);
  if(local.length<30||jwpubU32(local,0)!==0x04034b50)throw new Error(`ZIP 成员头损坏：${entry.name}`);
  const nameLen=jwpubU16(local,26),extraLen=jwpubU16(local,28);
  entry.dataOffset=entry.base+entry.localOffset+30+nameLen+extraLen;
  return entry.dataOffset;
}
async function inflateZipEntryRaw(entry,size){
  const start=await readZipEntryDataOffset(entry);
  const compressed=entry.source.slice(start,start+entry.csize);
  let nativeError=null;
  if(typeof DecompressionStream==='function'){
    let out=null;
    try{
      out=new Uint8Array(size);
      let pos=0;
      const reader=compressed.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      for(;;){const r=await reader.read();if(r.done)break;if(pos+r.value.length>size)throw new Error('解压数据超出预期');out.set(r.value,pos);pos+=r.value.length}
      if(pos!==size)throw new Error('解压后大小不一致');
      return out;
    }catch(e){nativeError=e;out=null}
  }
  const p=window.pako;
  if(!p||typeof p.Inflate!=='function')throw nativeError||new Error('内置压缩组件未能加载。');
  const out=new Uint8Array(size);
  let pos=0,overflow=false;
  const inflator=new p.Inflate({raw:true,chunkSize:1024*1024});
  inflator.onData=chunk=>{if(overflow)return;if(pos+chunk.length>size){overflow=true;return}out.set(chunk,pos);pos+=chunk.length};
  try{
    const reader=compressed.stream().getReader();
    for(;;){if(shouldAbort&&shouldAbort())throw importCancelledError();const r=await reader.read();if(r.done)break;inflator.push(r.value,false)}
    inflator.push(new Uint8Array(0),true);
  }catch(e){throw nativeError||e}
  if(overflow)throw new Error('解压数据超出预期');
  if(pos!==size)throw new Error('解压后大小不一致');
  return out;
}
async function inflateZipEntryToBlob(entry,onProgress,shouldAbort){
  const start=await readZipEntryDataOffset(entry);
  const compressed=entry.source.slice(start,start+entry.csize);
  const parts=[];let nativeError=null;
  // Wrap every output chunk in its own Blob immediately. Blob storage is not a
  // single JS ArrayBuffer, so a 200MB database no longer needs one contiguous
  // allocation just to become addressable again.
  if(typeof DecompressionStream==='function'){
    try{
      const reader=compressed.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      for(;;){if(shouldAbort&&shouldAbort())throw importCancelledError();const r=await reader.read();if(r.done)break;parts.push(new Blob([r.value]))}
      return new Blob(parts);
    }catch(e){parts.length=0;nativeError=e}
  }
  const p=window.pako;
  if(!p||typeof p.Inflate!=='function')throw nativeError||new Error('内置压缩组件未能加载。');
  const inflator=new p.Inflate({raw:true,chunkSize:1024*1024});
  inflator.onData=chunk=>parts.push(new Blob([chunk]));
  try{
    const reader=compressed.stream().getReader();
    for(;;){const r=await reader.read();if(r.done)break;inflator.push(r.value,false)}
    inflator.push(new Uint8Array(0),true);
  }catch(e){throw nativeError||e}
  return new Blob(parts);
}
async function readZipEntryBytes(entry,limit){
  const size=Number(entry.usize||0)||0;
  if(limit&&size>limit)throw new Error(`压缩包成员过大：${entry.name} ${pubSizeMb(size)} MB。`);
  if(entry.method===0){
    const start=await readZipEntryDataOffset(entry);
    const out=await readBlobBytes(entry.source,start,entry.csize);
    if(out.length!==size)throw new Error(`ZIP 成员长度不一致：${entry.name}`);
    return out;
  }
  return inflateZipEntryRaw(entry,size);
}
async function readZipEntryBlob(entry){
  if(entry.method===0){
    const start=await readZipEntryDataOffset(entry);
    return entry.source.slice(start,start+entry.csize);
  }
  return inflateZipEntryToBlob(entry);
}
function findJwpubDbEntry(entries,manifest){
  const preferred=manifest&&manifest.publication&&manifest.publication.fileName;
  if(preferred){const e=entries.find(x=>x.name===preferred);if(e)return e}
  return entries.find(e=>!e.dir&&/\.(db|sqlite|sqlite3)$/i.test(e.name))||null;
}
async function openJwpubStream(file){
  const outer=await readZipDirectoryFromBlob(file);
  const manifestEntry=outer.byName.get('manifest.json')||outer.entries.find(e=>/(^|\/)manifest\.json$/i.test(e.name));
  if(!manifestEntry)throw new Error('找不到 manifest.json；这可能不是标准 PUB 文件。');
  const manifest=JSON.parse(new TextDecoder('utf-8').decode(await readZipEntryBytes(manifestEntry)));
  const contentsEntry=outer.byName.get('contents');
  let innerSource=file,innerBase=0,innerSize=file.size,inner=outer;
  if(contentsEntry){
    if(contentsEntry.method===0){
      innerBase=await readZipEntryDataOffset(contentsEntry);
      innerSize=contentsEntry.usize;
      const magic=innerSize>=4?await readBlobBytes(file,innerBase,4):new Uint8Array(0);
      if(magic.length>=4&&magic[0]===0x50&&magic[1]===0x4b)inner=await readZipDirectoryFromBlob(file,innerBase,innerSize);
      else{innerSource=file;innerBase=0;innerSize=file.size;inner=outer}
    }else{
      const blob=await inflateZipEntryToBlob(contentsEntry);
      const magic=blob.size>=4?await readBlobBytes(blob,0,4):new Uint8Array(0);
      if(magic.length>=4&&magic[0]===0x50&&magic[1]===0x4b){innerSource=blob;innerBase=0;innerSize=blob.size;inner=await readZipDirectoryFromBlob(blob)}
      else{innerSource=file;innerBase=0;innerSize=file.size;inner=outer}
    }
  }
  const normalize=list=>list.map(e=>({name:e.name,dir:false,key:e.name,zip:e}));
  const innerEntries=normalize(inner.entries);
  return {
    mode:'stream',
    manifest,
    outerEntries:normalize(outer.entries),
    innerEntries,
    dbEntry:findJwpubDbEntry(innerEntries,manifest),
    readBytes:(entry,limit)=>readZipEntryBytes(entry.zip,limit),
    readBlob:entry=>readZipEntryBlob(entry.zip)
  };
}
async function openJwpubLegacy(file){
  if(!window.JSZip)throw new Error('内置 PUB 压缩包组件未能加载，请重新打开完整的单文件 HTML。');
  const outer=await loadJwpubArchive(file);
  const manifestFile=outer.file('manifest.json');
  if(!manifestFile)throw new Error('找不到 manifest.json；这可能不是标准 PUB 文件。');
  const manifest=JSON.parse(new TextDecoder('utf-8').decode(await manifestFile.async('uint8array')));
  let inner=outer;
  const contents=outer.file('contents');
  if(contents){const data=await contents.async('uint8array');if(data[0]===0x50&&data[1]===0x4b)inner=await JSZip.loadAsync(data);}
  const normalize=zip=>Object.keys(zip.files).map(name=>{const e=zip.files[name];return {name,dir:!!e.dir,key:name,zip:e}});
  const innerEntries=normalize(inner);
  return {
    mode:'legacy',
    manifest,
    outerEntries:normalize(outer),
    innerEntries,
    dbEntry:findJwpubDbEntry(innerEntries,manifest),
    readBytes:async(entry,limit)=>{const b=new Uint8Array(await entry.zip.async('uint8array'));if(limit&&b.length>limit)throw new Error(`压缩包成员过大：${entry.name} ${pubSizeMb(b.length)} MB。`);return b},
    readBlob:entry=>entry.zip.async('blob')
  };
}
async function openJwpubArchiveCompat(file){
  try{return await openJwpubStream(file)}
  catch(e){
    if(!e||e.code!=='JWPUB_NEEDS_LEGACY')throw e;
    logDiag('warn','流式读取 PUB 失败，改用整包读取',{name:file&&file.name,message:e.message});
    return openJwpubLegacy(file);
  }
}
// Open an inner ZIP Blob (the decrypted "contents" member or a legacy
// innerZip record) with the same streaming reader. Used by the lazy source
// reader so opening a saved package never copies the whole outer file.
async function openZipBlobCompat(blob,manifest){
  let dir=null;
  try{dir=await readZipDirectoryFromBlob(blob)}
  catch(e){if(!e||e.code!=='JWPUB_NEEDS_LEGACY')throw e}
  if(dir){
    const normalize=list=>list.map(e=>({name:e.name,dir:false,key:e.name,zip:e}));
    const entries=normalize(dir.entries);
    return {
      mode:'stream',manifest:manifest||{},innerEntries:entries,
      dbEntry:findJwpubDbEntry(entries,manifest),
      readBytes:(entry,limit)=>readZipEntryBytes(entry.zip,limit),
      readBlob:entry=>readZipEntryBlob(entry.zip)
    };
  }
  if(!window.JSZip)throw new Error('内置 PUB 压缩包组件未能加载，请重新打开完整的单文件 HTML。');
  const zip=await JSZip.loadAsync(blob);
  const entries=Object.keys(zip.files).map(name=>{const e=zip.files[name];return {name,dir:!!e.dir,key:name,zip:e}});
  return {
    mode:'legacy',manifest:manifest||{},innerEntries:entries,
    dbEntry:findJwpubDbEntry(entries,manifest),
    readBytes:async(entry,limit)=>{const b=new Uint8Array(await entry.zip.async('uint8array'));if(limit&&b.length>limit)throw new Error(`压缩包成员过大：${entry.name} ${pubSizeMb(b.length)} MB。`);return b},
    readBlob:entry=>entry.zip.async('blob')
  };
}
// Resolve an outer JWPUB or a saved inner ZIP to a common archive handle.
async function openAnyPackageCompat(blob){
  try{
    const head=await readBlobBytes(blob,0,Math.min(Number(blob.size||0),1024));
    if(head.length>=30&&jwpubU32(head,0)===0x04034b50){
      const nlen=jwpubU16(head,26);
      const name=new TextDecoder('utf-8').decode(head.subarray(30,30+Math.min(nlen,Math.max(0,head.length-30))));
      if(name==='manifest.json')return openJwpubArchiveCompat(blob);
    }
  }catch(e){}
  return openZipBlobCompat(blob,null);
}
// Read only the identity fields needed by "update this publication" so we can
// reject a wrong file before doing the full decrypt/import pass.
async function readJwpubIdentity(file){
  const archive=await openJwpubArchiveCompat(file);
  const manifest=archive.manifest||{};
  const mp=manifest.publication||{};
  const dbEntry=archive.dbEntry;
  if(!dbEntry)throw new Error('压缩包中没有找到数据库文件。');
  const dbSize=pubEntryBytes(dbEntry);
  let db=null,dbBytes=null;
  if(dbSize>48*1024*1024&&typeof openJwpubDbStream==='function'){
    const session='id-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
    try{db=await openJwpubDbStream(dbEntry,session)}
    catch(e){logDiag('warn','流式识别数据库失败，回退整库读取',{message:e&&e.message||String(e)});db=null}
  }
  if(!db){
    try{dbBytes=await archive.readBytes(dbEntry,JWPUB_MAX_DB_BYTES)}
    catch(e){throw pubMemoryError(e,dbSize)}
    try{SQL=SQL||await initSqlJs();db=new SQL.Database(dbBytes)}
    catch(e){throw pubMemoryError(e,dbBytes.length)}
    dbBytes=null;
  }
  try{
    const p=(await dbRowsAsync(db,'Publication'))[0];
    if(!p)throw new Error('数据库中没有 Publication 记录。');
    const pub={
      lang:Number(pick(p,['MepsLanguageIndex','LanguageIndex','Language'],mp.language??0)),
      symbol:String(pick(p,['Symbol','PublicationSymbol'],mp.symbol||'unknown')),
      undatedSymbol:String(pick(p,['UndatedSymbol'],mp.undatedSymbol||'')),
      year:Number(pick(p,['Year'],mp.year||0)),
      issue:Number(pick(p,['IssueTagNumber','IssueNumber'],mp.issueNumber||0)),
      manifestRaw:manifest
    };
    const title=String(pick(p,['Title','Name'],mp.title||manifest.name||(file&&file.name)||''));
    return {
      id:idFor(pub),
      title,
      displayTitle:String(mp.displayTitle||mp.title||manifest.name||title||''),
      symbol:pub.symbol,
      year:pub.year,
      issue:pub.issue,
      lang:pub.lang,
      fileName:(file&&file.name)||'',
      dbFileName:String(mp.fileName||'')
    };
  }finally{try{await db.close()}catch(e){}}
}
// Read only the first ZIP entry (manifest.json) so a 150MB JWPUB can be
// identified for the keep-original prompt without loading the database.
async function readJwpubManifestIdentity(file){
  try{
    if(!file||typeof file.slice!=='function')return null;
    const headSize=Math.min(Number(file.size||0)||0,2*1024*1024);
    if(!headSize)return null;
    const head=new Uint8Array(await file.slice(0,headSize).arrayBuffer());
    if(head.length<30||head[0]!==0x50||head[1]!==0x4b||head[2]!==0x03||head[3]!==0x04)return null;
    const dv=new DataView(head.buffer,head.byteOffset,head.byteLength);
    const method=dv.getUint16(8,true),csize=dv.getUint32(18,true);
    const nlen=dv.getUint16(26,true),elen=dv.getUint16(28,true);
    const start=30+nlen+elen;
    const entryName=new TextDecoder('utf-8').decode(head.subarray(30,30+nlen));
    if(entryName!=='manifest.json'||!csize||start+csize>head.length)return null;
    let bytes=head.subarray(start,start+csize);
    const pk=(typeof pako!=='undefined'?pako:(window.pako||null));
    if(method===8)bytes=pk?pk.inflateRaw(bytes):null;
    else if(method!==0)return null;
    if(!bytes)return null;
    const manifest=JSON.parse(new TextDecoder('utf-8').decode(bytes));
    const mp=manifest.publication||{};
    const pub={lang:Number(mp.language??mp.languageIndex??0),symbol:String(mp.symbol||mp.uniqueSymbol||'unknown'),undatedSymbol:String(mp.undatedSymbol||''),year:Number(mp.year||0),issue:Number(mp.issueId||0)};
    return {
      id:idFor(pub),
      undatedSymbol:pub.undatedSymbol,
      title:String(mp.title||manifest.name||file.name||''),
      displayTitle:String(mp.displayTitle||mp.title||manifest.name||file.name||''),
      symbol:pub.symbol,
      year:pub.year,
      issue:pub.issue,
      lang:pub.lang,
      publicationType:String(mp.publicationType||''),
      uniqueEnglishSymbol:String(mp.uniqueEnglishSymbol||mp.englishSymbol||''),
      fileName:(file&&file.name)||''
    };
  }catch(e){return null}
}
