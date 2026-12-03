// JWPUB size limits, ZIP magic checks, damaged-archive rebuild and identity
// reads shared by the importer.
const JWPUB_MAX_BYTES=380*1024*1024;
const JWPUB_MAX_INNER_FILES=8000;
const JWPUB_MAX_DOC_BYTES=48*1024*1024;
const JWPUB_MAX_FAIL_RATIO=0.6;
function pubSizeMb(n){return (Number(n||0)/1048576).toFixed(1)}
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
// Read only the identity fields needed by "update this publication" so we can
// reject a wrong file before doing the full decrypt/import pass.
async function readJwpubIdentity(file){
  if(!window.JSZip)throw new Error('内置 PUB 压缩包组件未能加载，请重新打开完整的单文件 HTML。');
  const outer=await loadJwpubArchive(file);
  const manifestFile=outer.file('manifest.json');
  if(!manifestFile)throw new Error('找不到 manifest.json；这可能不是标准 PUB 文件。');
  const manifestBytes=await manifestFile.async('uint8array');
  const manifest=JSON.parse(new TextDecoder('utf-8').decode(manifestBytes));
  let inner=outer;
  const contents=outer.file('contents');
  if(contents){const data=await contents.async('uint8array');if(data[0]===0x50&&data[1]===0x4b)inner=await JSZip.loadAsync(data);}
  const mp=manifest.publication||{};
  const preferred=mp.fileName;
  let dbEntry=preferred?inner.file(preferred):null;
  if(!dbEntry){for(const [name,entry] of Object.entries(inner.files)){if(!entry.dir&&/\.(db|sqlite|sqlite3)$/i.test(name)){dbEntry=entry;break}}}
  if(!dbEntry)throw new Error('压缩包中没有找到数据库文件。');
  const dbBytes=await dbEntry.async('uint8array');
  SQL=SQL||await initSqlJs();
  const db=new SQL.Database(dbBytes);
  try{
    const p=rows(db,'Publication')[0];
    if(!p)throw new Error('数据库中没有 Publication 记录。');
    const pub={
      lang:Number(pick(p,['MepsLanguageIndex','LanguageIndex','Language'],mp.language??0)),
      symbol:String(pick(p,['Symbol','PublicationSymbol'],mp.symbol||'unknown')),
      undatedSymbol:String(pick(p,['UndatedSymbol'],mp.undatedSymbol||'')),
      year:Number(pick(p,['Year'],mp.year||0)),
      issue:Number(pick(p,['IssueTagNumber','IssueNumber'],mp.issueNumber||0)),
      manifestRaw:manifest
    };
    const title=String(pick(p,['Title','Name'],mp.title||manifest.name||file.name||''));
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
  }finally{try{db.close()}catch(e){}}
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
