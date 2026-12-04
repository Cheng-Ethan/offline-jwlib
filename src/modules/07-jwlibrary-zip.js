// ZIP container helpers: central-directory copy, CRC table and member reads.
// ---- ZIP container --------------------------------------------------------
const JWL_CRC_TABLE=(()=>{
  const table=new Uint32Array(256);
  for(let n=0;n<256;n++){
    let c=n;
    for(let k=0;k<8;k++)c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1);
    table[n]=c>>>0;
  }
  return table;
})();
function jwlCrc32(u8){
  let c=0xffffffff;
  for(let i=0;i<u8.length;i++)c=JWL_CRC_TABLE[(c^u8[i])&0xff]^(c>>>8);
  return (c^0xffffffff)>>>0;
}
async function jwlCrc32Blob(blob,onProgress){
  let c=0xffffffff;
  const total=Number(blob&&blob.size||0);
  const CHUNK=1024*1024;
  for(let off=0;off<total;off+=CHUNK){
    const end=Math.min(off+CHUNK,total);
    const u8=new Uint8Array(await blob.slice(off,end).arrayBuffer());
    for(let i=0;i<u8.length;i++)c=JWL_CRC_TABLE[(c^u8[i])&0xff]^(c>>>8);
    if(onProgress)onProgress(end,total);
  }
  return (c^0xffffffff)>>>0;
}
// Build a ZIP from Blob parts without materialising member data. Used for
// sharing a legacy source package: the inner ZIP is copied as-is and the
// outer "contents" member is STORED, so a 150MB package never becomes one
// ArrayBuffer or gets deflated again.
async function jwlBuildStoredZip(entries,onProgress){
  const parts=[],central=[];
  let offset=0;
  const now=jwlDosDateTime(new Date());
  for(const e of entries){
    if(!e||!e.name)continue;
    const nameBytes=new TextEncoder().encode(String(e.name));
    let data=null;
    if(e.blob instanceof Blob)data=e.blob;
    else if(e.data instanceof Blob)data=e.data;
    else data=new Blob([e.data||new Uint8Array(0)]);
    const method=Number.isFinite(e.method)?Number(e.method):0;
    const csize=Number.isFinite(e.csize)?Number(e.csize):Number(data.size||0);
    const usize=Number.isFinite(e.usize)?Number(e.usize):csize;
    if(csize>0xffffffff||usize>0xffffffff)throw new Error('ZIP 成员超过 4GB。');
    const crc=Number.isFinite(e.crc)?Number(e.crc)>>>0:await jwlCrc32Blob(data,onProgress?((done,total)=>onProgress(String(e.name),done,total)):null);
    const local=new Uint8Array(30+nameBytes.length);
    const lv=new DataView(local.buffer);
    lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint16(6,0x0800,true);lv.setUint16(8,method,true);
    lv.setUint16(10,now.time,true);lv.setUint16(12,now.date,true);lv.setUint32(14,crc,true);lv.setUint32(18,csize,true);lv.setUint32(22,usize,true);
    lv.setUint16(26,nameBytes.length,true);lv.setUint16(28,0,true);
    local.set(nameBytes,30);
    parts.push(local,data);
    const cd=new Uint8Array(46+nameBytes.length);
    const cv=new DataView(cd.buffer);
    cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,0x0800,true);cv.setUint16(10,method,true);
    cv.setUint16(12,now.time,true);cv.setUint16(14,now.date,true);cv.setUint32(16,crc,true);cv.setUint32(20,csize,true);cv.setUint32(24,usize,true);
    cv.setUint16(28,nameBytes.length,true);cv.setUint16(30,0,true);cv.setUint16(32,0,true);cv.setUint16(34,0,true);cv.setUint16(36,0,true);cv.setUint32(38,0,true);cv.setUint32(42,offset,true);
    cd.set(nameBytes,46);
    central.push(cd);
    offset+=local.length+csize;
  }
  if(!central.length)throw new Error('没有可写出的 ZIP 成员。');
  const cdSize=central.reduce((n,c)=>n+c.length,0);
  for(const c of central)parts.push(c);
  const eocd=new Uint8Array(22),ev=new DataView(eocd.buffer);
  ev.setUint32(0,0x06054b50,true);ev.setUint16(4,0,true);ev.setUint16(6,0,true);
  ev.setUint16(8,central.length,true);ev.setUint16(10,central.length,true);
  ev.setUint32(12,cdSize,true);ev.setUint32(16,offset,true);ev.setUint16(20,0,true);
  parts.push(eocd);
  return new Blob(parts,{type:'application/zip'});
}
function jwlDosDateTime(date){
  const d=date||new Date();
  const year=Math.max(1980,d.getFullYear());
  return {
    time:(d.getHours()<<11)|(d.getMinutes()<<5)|Math.floor(d.getSeconds()/2),
    date:((year-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate()
  };
}
function jwlZipDirectory(u8){
  const len=u8.length;
  if(len<22)throw new Error('文件太小，不是有效的 ZIP。');
  const dv=new DataView(u8.buffer,u8.byteOffset,u8.byteLength);
  const u16=o=>dv.getUint16(o,true),u32=o=>dv.getUint32(o,true);
  let eocd=-1;
  for(let i=len-22;i>=Math.max(0,len-65557);i--){
    if(u32(i)===0x06054b50){eocd=i;break}
  }
  if(eocd<0)throw new Error('找不到 ZIP 中央目录，文件可能不完整。');
  const total=u16(eocd+10),cdSize=u32(eocd+12),cdOffset=u32(eocd+16);
  if(total===0xffff||cdSize===0xffffffff||cdOffset===0xffffffff)throw new Error('暂不支持 ZIP64 备份。');
  if(total>JWL_MAX_MEMBERS)throw new Error(`压缩包内文件过多（${total} 个）。`);
  if(cdOffset+cdSize>len)throw new Error('ZIP 中央目录超出文件范围。');
  const td=new TextDecoder('utf-8');
  const entries=[];
  let off=cdOffset;
  for(let i=0;i<total;i++){
    if(off+46>len||u32(off)!==0x02014b50)throw new Error('ZIP 中央目录损坏。');
    const flags=u16(off+8),method=u16(off+10),time=u16(off+12),date=u16(off+14);
    const crc=u32(off+16),csize=u32(off+20),usize=u32(off+24);
    const nameLen=u16(off+28),extraLen=u16(off+30),commentLen=u16(off+32);
    const localOffset=u32(off+42);
    const rawName=u8.slice(off+46,off+46+nameLen);
    const name=td.decode(rawName);
    off+=46+nameLen+extraLen+commentLen;
    if(flags&1)throw new Error(`压缩包包含加密成员：${name}`);
    if(method!==0&&method!==8)throw new Error(`不支持的 ZIP 压缩方式：${method}`);
    if(usize===0xffffffff||csize===0xffffffff)throw new Error('暂不支持 ZIP64 成员。');
    if(localOffset+30>len||u32(localOffset)!==0x04034b50)throw new Error(`ZIP 成员头损坏：${name}`);
    const localName=u16(localOffset+26),localExtra=u16(localOffset+28);
    const dataOffset=localOffset+30+localName+localExtra;
    if(dataOffset+csize>len)throw new Error(`ZIP 成员数据超出文件范围：${name}`);
    entries.push({name,rawName,flags,method,time,date,crc,csize,usize,localOffset,dataOffset});
  }
  return entries;
}
function jwlSafeMember(name){
  const n=String(name||'');
  return !!n&&!n.startsWith('/')&&!/^[a-zA-Z]:[\\/]/.test(n)&&!n.split(/[\\/]/).some(p=>p==='..');
}
function jwlInflateRaw(u8){
  const lib=(typeof pako!=='undefined'?pako:(window.pako||null));
  if(!lib)throw new Error('内置压缩组件未能加载。');
  return new Uint8Array(lib.inflateRaw(u8));
}
function jwlDeflateRaw(u8){
  const lib=(typeof pako!=='undefined'?pako:(window.pako||null));
  if(!lib)throw new Error('内置压缩组件未能加载。');
  return new Uint8Array(lib.deflateRaw(u8,{level:6}));
}
function jwlReadMember(u8,entry,limit){
  const size=Number(entry.usize||0);
  if(size>limit)throw new Error(`备份成员过大：${entry.name}`);
  const data=u8.subarray(entry.dataOffset,entry.dataOffset+entry.csize);
  const out=entry.method===8?jwlInflateRaw(data):data;
  if(out.length>limit)throw new Error(`备份成员解压后过大：${entry.name}`);
  return out;
}
async function jwlReadArchiveBlob(file){
  if(!(file&&typeof file.slice==='function'))throw new Error('当前浏览器不支持读取这个文件。');
  const magic=new Uint8Array(await file.slice(0,4).arrayBuffer());
  if(!(magic[0]===0x50&&magic[1]===0x4b))throw new Error('这不是 .jwlibrary 文件（缺少 ZIP 头）。');
  const dir=await readZipDirectoryFromBlob(file);
  const entries=dir.entries;
  const safe=entries.filter(e=>jwlSafeMember(e.name));
  if(!safe.length)throw new Error('压缩包中没有可用成员。');
  if(safe.some(e=>/(?:^|\/)(?:userData\.db-(?:wal|shm))$/i.test(e.name))){
    throw new Error('这个压缩包带有 userData.db-wal。请回到官方应用 重新导出完整备份，或在导出前完全关闭官方应用。');
  }
  const pickByName=(pred)=>safe.filter(pred).sort((a,b)=>a.name.split('/').length-b.name.split('/').length||a.name.length-b.name.length)[0]||null;
  const manifestEntry=pickByName(e=>/(^|\/)manifest\.json$/i.test(e.name));
  const dbEntry=pickByName(e=>/(^|\/)userData\.db$/i.test(e.name));
  if(!dbEntry)throw new Error('压缩包中没有 userData.db，可能不是官方备份。');
  const manifestBytes=manifestEntry?await readZipEntryBytes(manifestEntry,JWL_MAX_MANIFEST_BYTES):null;
  let manifest=null;
  if(manifestBytes){
    try{manifest=JSON.parse(new TextDecoder('utf-8').decode(manifestBytes))}
    catch(e){throw new Error('manifest.json 不是有效的 JSON。')}
  }
  const dbBytes=await readZipEntryBytes(dbEntry,JWL_MAX_DB_BYTES);
  if(!(dbBytes[0]===0x53&&dbBytes[1]===0x51&&dbBytes[2]===0x4c&&dbBytes[3]===0x69))throw new Error('userData.db 不是 SQLite 数据库。');
  return {stream:true,blob:file,entries,manifest,manifestName:manifestEntry?manifestEntry.name:'manifest.json',dbName:dbEntry.name,dbBytes,schemaVersion:Number(manifest&&manifest.userDataBackup&&manifest.userDataBackup.schemaVersion||0)};
}
async function jwlBuildArchiveBlob(archive,manifest,dbBytes){
  const byName=new Map();
  for(const e of archive.entries.filter(e=>jwlSafeMember(e.name)))if(!byName.has(e.name))byName.set(e.name,e);
  const manifestData=new TextEncoder().encode(JSON.stringify(manifest,null,2));
  const manifestZip=jwlDeflateRaw(manifestData);
  const entries=[
    {name:'manifest.json',blob:new Blob([manifestZip]),method:8,crc:jwlCrc32(manifestData),csize:manifestZip.length,usize:manifestData.length}
  ];
  if(dbBytes.length>16*1024*1024){
    entries.push({name:archive.dbName||'userData.db',blob:new Blob([dbBytes]),method:0,crc:jwlCrc32(dbBytes),csize:dbBytes.length,usize:dbBytes.length});
  }else{
    const zip=jwlDeflateRaw(dbBytes);
    entries.push({name:archive.dbName||'userData.db',blob:new Blob([zip]),method:8,crc:jwlCrc32(dbBytes),csize:zip.length,usize:dbBytes.length});
  }
  const rest=[...byName.keys()].filter(name=>!/(^|\/)(?:manifest\.json|userData\.db)$/i.test(name)).sort();
  for(const name of rest){
    const base=byName.get(name);
    const off=await readZipEntryDataOffset(base);
    entries.push({name,blob:archive.blob.slice(off,off+base.csize),method:base.method,crc:base.crc,csize:base.csize,usize:base.usize});
  }
  return jwlBuildStoredZip(entries);
}
async function jwlReadArchive(file){
  const size=Number(file&&file.size||0)||0;
  if(size>JWL_MAX_ARCHIVE_BYTES)throw new Error(`备份过大（${pubSizeMb(size)} MB）。`);
  if(file&&typeof file.slice==='function'){
    try{return await jwlReadArchiveBlob(file)}
    catch(e){
      if(!e||e.code!=='JWPUB_NEEDS_LEGACY')throw e;
      if(size>128*1024*1024)throw new Error(`这个备份的 ZIP 结构需要整包读取（${pubSizeMb(size)} MB），手机上可能内存不足。请改用桌面浏览器导入。`);
      logDiag('warn','流式读取官方备份失败，改用整包读取',{message:e.message});
    }
  }
  const u8=await fileToBytes(file);
  if(!u8.length)throw new Error('文件是空的。');
  if(!(u8[0]===0x50&&u8[1]===0x4b))throw new Error('这不是 .jwlibrary 文件（缺少 ZIP 头）。');
  const entries=jwlZipDirectory(u8);
  const safe=entries.filter(e=>jwlSafeMember(e.name));
  if(!safe.length)throw new Error('压缩包中没有可用成员。');
  if(safe.some(e=>/(?:^|\/)(?:userData\.db-(?:wal|shm))$/i.test(e.name))){
    throw new Error('这个压缩包带有 userData.db-wal。请回到官方应用 重新导出完整备份，或在导出前完全关闭官方应用。');
  }
  const pickByName=(pred)=>safe.filter(pred).sort((a,b)=>a.name.split('/').length-b.name.split('/').length||a.name.length-b.name.length)[0]||null;
  const manifestEntry=pickByName(e=>/(^|\/)manifest\.json$/i.test(e.name));
  const dbEntry=pickByName(e=>/(^|\/)userData\.db$/i.test(e.name));
  if(!dbEntry)throw new Error('压缩包中没有 userData.db，可能不是官方备份。');
  const manifestBytes=manifestEntry?jwlReadMember(u8,manifestEntry,JWL_MAX_MANIFEST_BYTES):null;
  let manifest=null;
  if(manifestBytes){
    try{manifest=JSON.parse(new TextDecoder('utf-8').decode(manifestBytes))}
    catch(e){throw new Error('manifest.json 不是有效的 JSON。')}
  }
  const dbBytes=jwlReadMember(u8,dbEntry,JWL_MAX_DB_BYTES);
  if(!(dbBytes[0]===0x53&&dbBytes[1]===0x51&&dbBytes[2]===0x4c&&dbBytes[3]===0x69))throw new Error('userData.db 不是 SQLite 数据库。');
  return {bytes:u8,entries,manifest,manifestName:manifestEntry?manifestEntry.name:'manifest.json',dbName:dbEntry.name,dbBytes,schemaVersion:Number(manifest&&manifest.userDataBackup&&manifest.userDataBackup.schemaVersion||0)};
}
async function jwlBuildArchive(archive,manifest,dbBytes){
  if(archive&&archive.stream&&archive.blob)return jwlBuildArchiveBlob(archive,manifest,dbBytes);
  const entries=archive.entries.filter(e=>jwlSafeMember(e.name));
  const byName=new Map();
  for(const e of entries)if(!byName.has(e.name))byName.set(e.name,e);
  const replacements=new Map();
  replacements.set('manifest.json',{data:new TextEncoder().encode(JSON.stringify(manifest,null,2)),method:8});
  replacements.set('userData.db',{data:dbBytes,method:8});
  const order=['manifest.json','userData.db'];
  const rest=[...byName.keys()].filter(name=>!replacements.has(name)&&!/(^|\/)(?:manifest\.json|userData\.db)$/i.test(name)).sort();
  const names=[...order,...rest];
  const parts=[],central=[];
  let offset=0;
  const now=jwlDosDateTime(new Date());
  for(const name of names){
    let method,flags=0x0800,crc,csize,usize,data;
    const base=byName.get(name);
    const repl=replacements.get(name);
    if(repl){
      method=repl.method;data=repl.method===8?jwlDeflateRaw(repl.data):repl.data;
      crc=jwlCrc32(repl.data);csize=data.length;usize=repl.data.length;
    }else if(base){
      method=base.method;flags=base.flags&0x0800;
      crc=base.crc;csize=base.csize;usize=base.usize;
      data=archive.bytes.subarray(base.dataOffset,base.dataOffset+base.csize);
    }else continue;
    const nameBytes=base&&base.rawName?base.rawName:new TextEncoder().encode(name);
    const local=new Uint8Array(30+nameBytes.length);
    const lv=new DataView(local.buffer);
    lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint16(6,flags,true);lv.setUint16(8,method,true);
    lv.setUint16(10,now.time,true);lv.setUint16(12,now.date,true);lv.setUint32(14,crc,true);lv.setUint32(18,csize,true);lv.setUint32(22,usize,true);
    lv.setUint16(26,nameBytes.length,true);lv.setUint16(28,0,true);
    local.set(nameBytes,30);
    parts.push(local,data);
    const cd=new Uint8Array(46+nameBytes.length);
    const cv=new DataView(cd.buffer);
    cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,flags,true);cv.setUint16(10,method,true);
    cv.setUint16(12,now.time,true);cv.setUint16(14,now.date,true);cv.setUint32(16,crc,true);cv.setUint32(20,csize,true);cv.setUint32(24,usize,true);
    cv.setUint16(28,nameBytes.length,true);cv.setUint16(30,0,true);cv.setUint16(32,0,true);cv.setUint16(34,0,true);cv.setUint16(36,0,true);cv.setUint32(38,0,true);cv.setUint32(42,offset,true);
    cd.set(nameBytes,46);
    central.push(cd);
    offset+=local.length+data.length;
  }
  if(!central.length)throw new Error('没有可写出的 ZIP 成员。');
  const cdSize=central.reduce((n,c)=>n+c.length,0);
  for(const c of central)parts.push(c);
  const eocd=new Uint8Array(22),ev=new DataView(eocd.buffer);
  ev.setUint32(0,0x06054b50,true);ev.setUint16(4,0,true);ev.setUint16(6,0,true);
  ev.setUint16(8,central.length,true);ev.setUint16(10,central.length,true);
  ev.setUint32(12,cdSize,true);ev.setUint32(16,offset,true);ev.setUint16(20,0,true);
  parts.push(eocd);
  return new Blob(parts,{type:'application/zip'});
}
