// Official .jwlibrary notes compatibility.
//
// Two directions:
//   import: read manifest.json + userData.db from an official backup, map
//           Location/Note/UserMark/BlockRange/Tag onto our notes/highlights,
//           and only add or update rows whose GUID we already know.
//   export: open a complete backup supplied by the user as the base, overlay
//           our notes/tags/highlights/bookmarks, and write every unchanged ZIP
//           member back byte-for-byte. The base is never rebuilt from DDL and
//           no official row is deleted in the normal export path.
//
// The database is handled by the already-vendored sql.js. ZIP members are
// copied from the central directory in compressed form so a base with media
// does not have to be decompressed and recompressed in memory.

const JWL_MAX_ARCHIVE_BYTES=520*1024*1024;
const JWL_MAX_DB_BYTES=260*1024*1024;
const JWL_MAX_MANIFEST_BYTES=64*1024;
const JWL_MAX_MEMBERS=12000;
const JWL_SCHEMA_MIN=14;
const JWL_SCHEMA_MAX=16;
const JWL_REQUIRED_TABLES=['Note','Location','UserMark','BlockRange','Tag','TagMap'];
const JWL_COLOR_TO_INDEX={'#d9d9d9':0,'#ffea8f':1,'#bdf6ad':2,'#b4d9ff':3,'#ffadc6':4,'#ffcba3':5,'#edbdff':6,'#ffe66f':1,'#a6f29a':2,'#94cbff':3,'#ff9fba':4,'#ffc08c':5,'#dfa6ff':6,'#ffe892':1,'#bff2b3':2,'#b5d8ff':3,'#ffb1c6':4,'#ffcfa8':5,'#e8bcff':6,'#ffe066':1,'#a8e6a3':2,'#9cc9f5':3,'#ff9c9c':4,'#ffc17a':5,'#d7a6ff':6,'#ffe58a':1,'#b7e4c7':2,'#bcd9f2':3,'#f4b6b6':4};
const JWL_INDEX_TO_COLOR={0:'#d9d9d9',1:'#ffea8f',2:'#bdf6ad',3:'#b4d9ff',4:'#ffadc6',5:'#ffcba3',6:'#edbdff'};

function jwlHex(u8){
  let s='';
  for(let i=0;i<u8.length;i++)s+=u8[i].toString(16).padStart(2,'0');
  return s;
}
function jwlUuidBytes(u8){
  const b=new Uint8Array(u8.subarray(0,16));
  b[6]=(b[6]&0x0f)|0x40;
  b[8]=(b[8]&0x3f)|0x80;
  const h=jwlHex(b);
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20,32)}`;
}
async function jwlStableGuid(seed){
  const digest=await sha256Digest(new TextEncoder().encode('offline-library:jwl:'+String(seed)));
  return jwlUuidBytes(digest);
}
function jwlParseTime(v){
  if(v===null||v===undefined||v==='')return 0;
  const n=Number(v);
  if(Number.isFinite(n)&&n>100000000000)return n;
  const ms=Date.parse(String(v));
  return Number.isFinite(ms)?ms:0;
}
function jwlIsoDate(ms){
  const d=new Date(Number(ms)||Date.now());
  return d.toISOString().replace(/\.\d{3}Z$/,'Z');
}
// iOS writes local ISO timestamps with a numeric offset (for example
// 2026-12-02T13:47:26+0800), while Android writes UTC with Z. Keep whichever
// style the supplied base uses.
function jwlIsoLocal(d){
  const pad=n=>String(n).padStart(2,'0');
  const off=-d.getTimezoneOffset();
  const sign=off>=0?'+':'-';
  const abs=Math.abs(off);
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${pad(Math.floor(abs/60))}${pad(abs%60)}`;
}
function jwlDateInBaseStyle(baseValue,ms){
  const base=String(baseValue||'');
  const date=new Date(Number(ms)||Date.now());
  if(base.includes('T')&&/[+-]\d{2}:?\d{2}$/.test(base))return jwlIsoLocal(date);
  return jwlIsoDate(date);
}
function jwlCleanText(v){return String(v??'').replace(/\r\n?/g,'\n').trim()}
function jwlTextKey(v){return jwlCleanText(v).toLowerCase().replace(/\s+/g,' ')}
function jwlColorFromIndex(i){return JWL_INDEX_TO_COLOR[Number(i)]||'#ffea8f'}
function jwlColorIndex(color){return JWL_COLOR_TO_INDEX[String(color||'').toLowerCase()]||1}

// The official database numbers word tokens, not whitespace-separated chunks:
// Chinese and Japanese verses have many words without spaces. Intl.Segmenter
// gives the same kind of language-aware segmentation in modern browsers.
const JWL_LOCALE_BY_LANG={0:'en',1:'es',2:'de',3:'fr',4:'it',5:'pt',6:'nl',7:'ja',8:'ko',9:'ru',11:'pl',279:'zh'};
function jwlLocaleFor(book){
  if(!book)return '';
  return JWL_LOCALE_BY_LANG[Number(book.lang)]||'';
}
const JWL_SEGMENTERS={};
function jwlWordSpans(text,locale){
  const s=String(text??'');
  const out=[];
  try{
    if(typeof Intl!=='undefined'&&Intl.Segmenter){
      const key=locale||'';
      const segmenter=JWL_SEGMENTERS[key]||(JWL_SEGMENTERS[key]=new Intl.Segmenter(locale||undefined,{granularity:'word'}));
      for(const part of segmenter.segment(s)){
        if(!part.isWordLike)continue;
        out.push({start:part.index,end:part.index+part.segment.length,text:part.segment});
      }
      if(out.length)return out;
    }
  }catch(e){}
  const re=/\S+/g;
  let m;
  while((m=re.exec(s)))out.push({start:m.index,end:m.index+m[0].length,text:m[0]});
  return out;
}
// Convert a character range inside one block to the word indexes the official
// database stores in BlockRange.StartToken/EndToken.
function jwlTokenRange(text,start,end,locale){
  const s=String(text??'');
  const spans=jwlWordSpans(s,locale);
  if(!spans.length)return {startToken:0,endToken:0,quote:''};
  let a=Math.max(0,Math.min(Number(start)||0,s.length));
  let b=Math.max(a,Math.min(Number.isFinite(Number(end))?Number(end):a+1,s.length));
  let first=-1,last=-1;
  for(let i=0;i<spans.length;i++){
    if(spans[i].end>a&&first<0)first=i;
    if(spans[i].start<b)last=i;
  }
  if(first<0)first=Math.min(spans.length-1,Math.max(0,last));
  if(last<first)last=first;
  // StartToken is 0-based and EndToken is exclusive: a whole 13-word verse is
  // stored as 0..13, not 0..12.
  return {startToken:first,endToken:last+1,quote:s.slice(a,b).trim()};
}
function jwlTokensToRange(text,startToken,endToken,locale){
  const s=String(text??'');
  const spans=jwlWordSpans(s,locale);
  if(!spans.length)return {startOffset:0,endOffset:0,quote:''};
  const a=Math.max(0,Math.min(Number(startToken)||0,spans.length-1));
  const endIndex=Number.isFinite(Number(endToken))?Number(endToken)-1:a;
  const b=Math.max(a,Math.min(endIndex,spans.length-1));
  return {startOffset:spans[a].start,endOffset:spans[b].end,quote:s.slice(spans[a].start,spans[b].end)};
}
function jwlNaturalLocation(loc){
  const l=loc||{};
  // Empty strings and NULL mean the same thing in the official schema. Keep
  // NULL so a lookup matches rows written by the official app.
  const text=v=>v===null||v===undefined||String(v)===''?null:String(v);
  return {
    KeySymbol:text(l.KeySymbol),
    IssueTagNumber:Number(l.IssueTagNumber||0),
    MepsLanguage:l.MepsLanguage===null||l.MepsLanguage===undefined?null:Number(l.MepsLanguage),
    DocumentId:l.DocumentId===null||l.DocumentId===undefined?null:Number(l.DocumentId),
    Track:l.Track===null||l.Track===undefined?null:Number(l.Track),
    BookNumber:l.BookNumber===null||l.BookNumber===undefined?null:Number(l.BookNumber),
    ChapterNumber:l.ChapterNumber===null||l.ChapterNumber===undefined?null:Number(l.ChapterNumber),
    Type:Number(l.Type||0),
    Specialty:text(l.Specialty),
    Edition:text(l.Edition)
  };
}
function jwlLocationKey(loc){
  const l=jwlNaturalLocation(loc);
  return [l.KeySymbol,l.IssueTagNumber,l.MepsLanguage??'',l.DocumentId??'',l.Track??'',l.BookNumber??'',l.ChapterNumber??'',l.Type,l.Specialty,l.Edition].join('\u001f');
}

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
async function jwlReadArchive(file){
  const size=Number(file&&file.size||0)||0;
  if(size>JWL_MAX_ARCHIVE_BYTES)throw new Error(`备份过大（${pubSizeMb(size)} MB）。`);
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
function jwlBuildArchive(archive,manifest,dbBytes){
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

// ---- SQLite helpers -------------------------------------------------------
async function jwlOpenDb(dbBytes,writable){
  if(!window.initSqlJs)throw new Error('SQLite 组件未能加载，请重新打开完整的单文件 HTML。');
  SQL=SQL||await initSqlJs();
  const db=new SQL.Database(dbBytes);
  if(!writable){try{db.exec('PRAGMA query_only=ON')}catch(e){}}
  return db;
}
function jwlScalar(db,sql,params){
  const stmt=db.prepare(sql);
  try{if(params)stmt.bind(params);if(stmt.step())return stmt.get()[0]}finally{stmt.free()}
  return null;
}
function jwlRun(db,sql,params){
  const stmt=db.prepare(sql);
  try{if(params)stmt.bind(params);stmt.step();stmt.reset()}finally{stmt.free()}
}
function jwlLastId(db){return Number(jwlScalar(db,'SELECT last_insert_rowid()')||0)}
function jwlTableNames(db){
  const q=db.exec("SELECT name FROM sqlite_master WHERE type='table'");
  const out=new Set();
  if(q.length)for(const v of q[0].values)out.add(String(v[0]));
  return out;
}
function jwlColumns(db,table){
  const q=db.exec(`PRAGMA table_info("${String(table).replace(/"/g,'""')}")`);
  const out=[];
  if(q.length)for(const v of q[0].values)out.push(String(v[1]));
  return out;
}
function jwlSchemaInfo(db,archive){
  const manifestVersion=Number(archive.schemaVersion||0);
  let dbVersion=Number(jwlScalar(db,'PRAGMA user_version')||0);
  if(!dbVersion){
    try{
      const q=db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='grdb_migrations'");
      if(q.length&&q[0].values.length){
        const rows=db.exec('SELECT * FROM grdb_migrations');
        if(rows.length)for(const v of rows[0].values)for(const cell of v){const m=String(cell||'').match(/^v?(\d+)$/i);if(m)dbVersion=Math.max(dbVersion,Number(m[1]))}
      }
    }catch(e){}
  }
  const version=dbVersion||manifestVersion;
  if(!(version>=JWL_SCHEMA_MIN&&version<=JWL_SCHEMA_MAX))throw new Error(`不支持的官方数据库版本：${version||'未知'}。目前支持 14–16。`);
  const tables=jwlTableNames(db);
  for(const name of JWL_REQUIRED_TABLES)if(!tables.has(name))throw new Error(`备份缺少数据表 ${name}。`);
  return {version,dbVersion,manifestVersion,tables,warning:manifestVersion&&dbVersion&&manifestVersion!==dbVersion?`manifest 版本 ${manifestVersion} 与数据库版本 ${dbVersion} 不一致，已按数据库处理。`:''};
}
function jwlRows(db,table,where,params){
  const sql=`SELECT * FROM "${String(table).replace(/"/g,'""')}"${where?' WHERE '+where:''}`;
  const stmt=db.prepare(sql);
  const out=[];
  try{
    if(params)stmt.bind(params);
    while(stmt.step())out.push(stmt.getAsObject());
  }finally{stmt.free()}
  return out;
}
function jwlInsert(db,table,data){
  const cols=Object.keys(data).filter(k=>data[k]!==undefined);
  if(!cols.length)throw new Error(`无法写入空记录：${table}`);
  const sql=`INSERT INTO "${table}" (${cols.map(c=>`"${c}"`).join(',')}) VALUES (${cols.map(()=>'?').join(',')})`;
  jwlRun(db,sql,cols.map(c=>data[c]));
  return jwlLastId(db);
}
function jwlUpdate(db,table,data,where,params){
  const cols=Object.keys(data).filter(k=>data[k]!==undefined);
  if(!cols.length)return;
  const sql=`UPDATE "${table}" SET ${cols.map(c=>`"${c}"=?`).join(',')} WHERE ${where}`;
  jwlRun(db,sql,[...cols.map(c=>data[c]),...(params||[])]);
}
function jwlFindLocation(db,loc,columns){
  const l=jwlNaturalLocation(loc);
  const fields=['KeySymbol','IssueTagNumber','MepsLanguage','DocumentId','Track','BookNumber','ChapterNumber','Type'];
  if(columns.includes('Specialty'))fields.push('Specialty');
  if(columns.includes('Edition'))fields.push('Edition');
  const clauses=[],params=[];
  for(const f of fields){
    const v=l[f];
    if(v===null)clauses.push(`"${f}" IS NULL`);
    else{clauses.push(`"${f}"=?`);params.push(v)}
  }
  const rows=jwlRows(db,'Location',clauses.join(' AND ')+' LIMIT 1',params);
  if(rows.length)return Number(rows[0].LocationId);
  // Some official rows (for example meeting workbooks) keep MepsLanguage NULL.
  // Reuse such a row instead of creating a near-duplicate language-specific one.
  if(l.MepsLanguage!==null){
    const loose=[],looseParams=[];
    for(const f of fields){
      if(f==='MepsLanguage'){loose.push('"MepsLanguage" IS NULL');continue}
      const v=l[f];
      if(v===null)loose.push(`"${f}" IS NULL`);
      else{loose.push(`"${f}"=?`);looseParams.push(v)}
    }
    const alt=jwlRows(db,'Location',loose.join(' AND ')+' LIMIT 2',looseParams);
    if(alt.length===1)return Number(alt[0].LocationId);
  }
  return 0;
}
function jwlEnsureLocation(db,loc,columns,cache){
  if(!loc)return null;
  const key=jwlLocationKey(loc);
  if(cache&&cache.has(key))return cache.get(key)||null;
  const l=jwlNaturalLocation(loc);
  let id=jwlFindLocation(db,l,columns);
  if(!id){
    const data={
      BookNumber:l.BookNumber,ChapterNumber:l.ChapterNumber,DocumentId:l.DocumentId,Track:l.Track,
      IssueTagNumber:l.IssueTagNumber,KeySymbol:l.KeySymbol||null,MepsLanguage:l.MepsLanguage,Type:l.Type,Title:null
    };
    if(columns.includes('Specialty'))data.Specialty=l.Specialty||null;
    if(columns.includes('Edition'))data.Edition=l.Edition||null;
    try{id=jwlInsert(db,'Location',data)}catch(e){id=jwlFindLocation(db,l,columns)}
  }
  if(cache)cache.set(key,id||null);
  return id||null;
}

// ---- app <-> official mapping --------------------------------------------
// The official database stores a language-independent key symbol: periodicals use the
// root letters (w, g, mwb), everything else uses the unique English symbol
// (nwtsty, lfb, es25). The app's own `symbol` is localised, so never send it
// to an official Location.
function jwlPeriodicalRoot(book){
  if(!book)return '';
  const mp=(()=>{try{return book.manifestRaw&&book.manifestRaw.publication||{}}catch(e){return {}}})();
  const type=String(book.publicationType||mp.publicationType||'').toLowerCase();
  const cats=[...(Array.isArray(book.categories)?book.categories:[]),...(Array.isArray(book.categoryCodes)?book.categoryCodes:[]),String(book.publicationCategorySymbol||'')].map(x=>String(x||'').toLowerCase());
  const english=String(book.uniqueEnglishSymbol||book.englishSymbol||mp.uniqueEnglishSymbol||mp.englishSymbol||'').toLowerCase();
  if(/meeting workbook/.test(type)||cats.includes('mwb')||/^mwb\d{2}$/.test(english))return 'mwb';
  if(/watchtower/.test(type)||cats.includes('w')||/^w\d{2}$/.test(english))return 'w';
  if(/awake/.test(type)||cats.includes('g')||/^g\d{2}$/.test(english))return 'g';
  return '';
}
function jwlOfficialKeySymbol(book){
  const root=jwlPeriodicalRoot(book);
  if(root)return root;
  const mp=(()=>{try{return book&&book.manifestRaw&&book.manifestRaw.publication||{}}catch(e){return {}}})();
  return String(book&&(book.uniqueEnglishSymbol||book.englishSymbol)||mp.uniqueEnglishSymbol||mp.englishSymbol||book&&book.uniqueSymbol||book&&book.undatedSymbol||book&&book.symbol||'').trim();
}
function jwlBookSymbols(book){
  const mp=(()=>{try{return book&&book.manifestRaw&&book.manifestRaw.publication||{}}catch(e){return {}}})();
  const values=[jwlPeriodicalRoot(book),book&&book.symbol,book&&book.uniqueSymbol,book&&book.undatedSymbol,book&&book.englishSymbol,book&&book.uniqueEnglishSymbol,book&&keySymbolFor(book),mp.symbol,mp.uniqueSymbol,mp.undatedSymbol,mp.englishSymbol,mp.uniqueEnglishSymbol];
  return [...new Set(values.map(v=>String(v||'').trim().toLowerCase()).filter(Boolean))];
}
function jwlBookScore(book,loc){
  const l=jwlNaturalLocation(loc);
  if(!l.KeySymbol)return -1;
  const symbols=jwlBookSymbols(book);
  if(!symbols.includes(l.KeySymbol.trim().toLowerCase()))return -1;
  if(l.MepsLanguage!==null&&book&&book.lang!==undefined&&book.lang!==null&&Number(book.lang)!==Number(l.MepsLanguage))return -1;
  const issue=Number(l.IssueTagNumber||0);
  if(issue&&Number(book.issue||0)&&Number(book.issue)!==issue)return -1;
  let score=10;
  if(issue&&Number(book.issue||0)===issue)score+=8;
  else if(issue&&Number(book.year||0)===Math.floor(issue/10000))score+=3;
  if(l.BookNumber&&Number(book.chapterNumber||0))score+=1;
  return score;
}
function jwlChooseBook(books,loc){
  let best=null,bestScore=-1;
  for(const book of books){const s=jwlBookScore(book,loc);if(s>bestScore){best=book;bestScore=s}}
  return best;
}
async function jwlResolveLocation(loc,ctx){
  if(!loc)return {book:null,doc:null};
  const book=jwlChooseBook(ctx.books,loc);
  if(!book)return {book:null,doc:null};
  let doc=null;
  const l=jwlNaturalLocation(loc);
  if(l.DocumentId){
    const cached=ctx.docByMeps.get(l.DocumentId);
    const recs=cached||await findDocsByMeps(l.DocumentId);
    if(!cached)ctx.docByMeps.set(l.DocumentId,recs);
    const picked=recs.find(r=>String(r.bookId)===String(book.id))||recs[0]||null;
    doc=picked?{...picked,id:picked.docId}:null;
  }
  if(!doc&&l.BookNumber&&l.ChapterNumber){
    // A Bible is stored as 66 book documents plus chapter bodies. Chapters are
    // opened as synthetic docs named bible-<book>-<chapter>, so notes and
    // highlights must use that same doc id; its docs' chapterNumber is the book
    // number, not the chapter.
    const isBible=!!(book.hasBible||book.bibleData||book.bibleVersions||String(book.publicationType||'')==='Bible');
    if(isBible){
      const docId=`bible-${l.BookNumber}-${l.ChapterNumber}`;
      doc={id:docId,docId,mepsId:0,title:'',chapterNumber:l.ChapterNumber,bibleChapter:true};
    }else{
      let full=ctx.bookFull.get(book.id);
      if(!full){try{full=await loadBook(book.id);ctx.bookFull.set(book.id,full)}catch(e){ctx.bookFull.set(book.id,null)}}
      if(full&&Array.isArray(full.docs)){
        const picked=full.docs.find(d=>Number(d.chapterNumber)===Number(l.ChapterNumber))||null;
        doc=picked?{...picked,docId:picked.docId??picked.id}:null;
      }
    }
  }
  return {book,doc};
}
function jwlDocTextNode(html,pid){
  try{
    const parsed=new DOMParser().parseFromString(String(html||''),'text/html');
    let node=null;
    if(pid!==null&&pid!==undefined&&String(pid)!==''){
      try{node=parsed.querySelector('[data-pid="'+String(pid).replace(/"/g,'')+'"]')}catch(e){}
    }
    if(!node)return '';
    node.querySelectorAll('rt,rp,script,style,.pageNum').forEach(el=>el.remove());
    return String(node.textContent||'').replace(/\s+/g,' ').trim();
  }catch(e){return ''}
}
async function jwlDocBlockText(bookId,docId,pid){
  if(!bookId||!docId)return '';
  try{
    const doc=await getBookDoc(bookId,docId);
    return doc&&doc.html?jwlDocTextNode(doc.html,pid):'';
  }catch(e){return ''}
}
async function jwlRangeQuote(match,range){
  if(!match||!match.doc||Number(range.BlockType)!==1)return null;
  const text=await jwlDocBlockText(match.book&&match.book.id,match.doc.id,range.Identifier);
  if(!text)return null;
  const tokens=jwlTokensToRange(text,Number(range.StartToken||0),Number(range.EndToken||0),jwlLocaleFor(match.book));
  return {quote:tokens.quote,startOffset:tokens.startOffset,endOffset:tokens.endOffset};
}

// Read the whole archive into plain rows. No app data is touched here.
async function jwlReadPackage(file,onProgress){
  if(onProgress)onProgress('正在读取官方备份…');
  const archive=await jwlReadArchive(file);
  const db=await jwlOpenDb(archive.dbBytes,false);
  try{
    const info=jwlSchemaInfo(db,archive);
    const locations=jwlRows(db,'Location');
    const locById=new Map(locations.map(l=>[Number(l.LocationId),l]));
    const tags=jwlRows(db,'Tag');
    const tagById=new Map(tags.map(t=>[Number(t.TagId),t]));
    const tagMaps=jwlRows(db,'TagMap');
    const notes=jwlRows(db,'Note');
    const userMarks=jwlRows(db,'UserMark');
    const markById=new Map(userMarks.map(m=>[Number(m.UserMarkId),m]));
    const ranges=jwlRows(db,'BlockRange');
    const rangesByMark=new Map();
    for(const r of ranges){
      const id=Number(r.UserMarkId);
      if(!rangesByMark.has(id))rangesByMark.set(id,[]);
      rangesByMark.get(id).push(r);
    }
    let bookmarks=[],inputFields=[],playlistItems=[],playlistLocationMap=[],playlistMarkers=[],playlistMarkerBibleVerseMap=[],playlistMarkerParagraphMap=[],playlistIndependentMediaMap=[],independentMedia=[];
    if(info.tables.has('Bookmark'))bookmarks=jwlRows(db,'Bookmark');
    if(info.tables.has('InputField'))inputFields=jwlRows(db,'InputField');
    if(info.tables.has('PlaylistItem'))playlistItems=jwlRows(db,'PlaylistItem');
    if(info.tables.has('PlaylistItemLocationMap'))playlistLocationMap=jwlRows(db,'PlaylistItemLocationMap');
    if(info.tables.has('PlaylistItemMarker'))playlistMarkers=jwlRows(db,'PlaylistItemMarker');
    if(info.tables.has('PlaylistItemMarkerBibleVerseMap'))playlistMarkerBibleVerseMap=jwlRows(db,'PlaylistItemMarkerBibleVerseMap');
    if(info.tables.has('PlaylistItemMarkerParagraphMap'))playlistMarkerParagraphMap=jwlRows(db,'PlaylistItemMarkerParagraphMap');
    if(info.tables.has('PlaylistItemIndependentMediaMap'))playlistIndependentMediaMap=jwlRows(db,'PlaylistItemIndependentMediaMap');
    if(info.tables.has('IndependentMedia'))independentMedia=jwlRows(db,'IndependentMedia');
    const itemById=new Map(playlistItems.map(x=>[Number(x.PlaylistItemId),x]));
    const mediaById=new Map(independentMedia.map(x=>[Number(x.IndependentMediaId),x]));
    const tagsByPlaylist=new Map();
    for(const tm of tagMaps){
      if(tm.PlaylistItemId===null||tm.PlaylistItemId===undefined)continue;
      const id=Number(tm.TagId);if(!tagsByPlaylist.has(id))tagsByPlaylist.set(id,new Set());tagsByPlaylist.get(id).add(Number(tm.PlaylistItemId));
    }
    const playlists=tags.filter(tg=>Number(tg.Type)===2).map(tg=>{
      const ids=[...(tagsByPlaylist.get(Number(tg.TagId))||[])].sort((a,b)=>a-b);
      return {
        tagId:Number(tg.TagId),name:jwlCleanText(tg.Name),
        items:ids.map(id=>{
          const item=itemById.get(id)||{};
          const locations=playlistLocationMap.filter(m=>Number(m.PlaylistItemId)===id).map(m=>{
            const loc=locById.get(Number(m.LocationId))||{};
            return {locationId:Number(m.LocationId),majorType:Number(m.MajorMultimediaType||0),duration:Number(m.BaseDurationTicks||0),KeySymbol:loc.KeySymbol||'',DocumentId:loc.DocumentId??null,Track:loc.Track??null,Type:Number(loc.Type||0),BookNumber:loc.BookNumber??null,ChapterNumber:loc.ChapterNumber??null,IssueTagNumber:Number(loc.IssueTagNumber||0),MepsLanguage:loc.MepsLanguage??null};
          });
          const media=playlistIndependentMediaMap.filter(m=>Number(m.PlaylistItemId)===id).map(m=>{
            const md=mediaById.get(Number(m.IndependentMediaId))||{};
            return {duration:Number(m.DurationTicks||0),originalFilename:String(md.OriginalFilename||''),filePath:String(md.FilePath||''),mimeType:String(md.MimeType||''),hash:String(md.Hash||'')};
          });
          const markers=playlistMarkers.filter(m=>Number(m.PlaylistItemId)===id).map(m=>({
            id:Number(m.PlaylistItemMarkerId),label:String(m.Label||''),start:Number(m.StartTimeTicks||0),duration:Number(m.DurationTicks||0),
            verses:playlistMarkerBibleVerseMap.filter(v=>Number(v.PlaylistItemMarkerId)===Number(m.PlaylistItemMarkerId)).map(v=>Number(v.VerseId)),
            paragraphs:playlistMarkerParagraphMap.filter(p=>Number(p.PlaylistItemMarkerId)===Number(m.PlaylistItemMarkerId)).map(p=>({documentId:Number(p.MepsDocumentId||0),paragraph:Number(p.ParagraphIndex||0),marker:Number(p.MarkerIndexWithinParagraph||0)}))
          }));
          return {id,label:String(item.Label||''),accuracy:Number(item.Accuracy||0),endAction:Number(item.EndAction||0),thumbnail:String(item.ThumbnailFilePath||''),startTrim:item.StartTrimOffsetTicks??null,endTrim:item.EndTrimOffsetTicks??null,locations,media,markers};
        })
      };
    });
    return {archive,info,locations,locById,tags,tagById,tagMaps,notes,userMarks,markById,rangesByMark,bookmarks,inputFields,playlistItems,playlists};
  }finally{try{db.close()}catch(e){}}
}

async function jwlImportFile(file,onProgress,commit){
  const pkg=await jwlReadPackage(file,onProgress);
  const books=await allBooks();
  const existingNotes=await allNotesCached();
  const existingHighlights=await getAllUser('highlights');
  const existingBookmarks=await getAllUser('bookmarks');
  const noteByGuid=new Map();
  const noteByMark=new Map();
  for(const n of existingNotes){
    if(n.jwlGuid)noteByGuid.set(String(n.jwlGuid).toLowerCase(),n);
    if(n.jwlUserMarkGuid)noteByMark.set(String(n.jwlUserMarkGuid).toLowerCase(),n);
  }
  const highlightByGuid=new Map(existingHighlights.filter(h=>h.jwlGuid).map(h=>[String(h.jwlGuid).toLowerCase(),h]));
  const tagNoteIds=new Map();
  for(const tm of pkg.tagMaps){
    if(tm.NoteId===null||tm.NoteId===undefined)continue;
    const tag=pkg.tagById.get(Number(tm.TagId));
    if(!tag||Number(tag.Type)!==1)continue;
    const name=jwlCleanText(tag.Name);
    if(!name)continue;
    const noteId=Number(tm.NoteId);
    if(!tagNoteIds.has(noteId))tagNoteIds.set(noteId,new Set());
    tagNoteIds.get(noteId).add(name);
  }
  // Resolve note tag names to real tag ids once, creating missing tags only on
  // a committed import. Identical names reuse one tag instead of multiplying.
  const existingTags=await allTags();
  const tagIdByName=new Map(existingTags.map(tg=>[jwlTextKey(tg.name),String(tg.id)]));
  const tagNames=[...new Set([...tagNoteIds.values()].flatMap(set=>[...set]))];
  let createdTags=0;
  for(const name of tagNames){
    const key=jwlTextKey(name);
    if(!key||tagIdByName.has(key))continue;
    const id='jwl-tag:'+await jwlStableGuid('tag:'+key);
    if(commit)await saveOne('tags',{id,name,createdAt:Date.now()});
    tagIdByName.set(key,id);createdTags++;
  }
  const ctx={books,docByMeps:new Map(),bookFull:new Map()};
  const report={added:0,updated:0,reused:0,skipped:0,highlights:0,unmatchedNotes:0,unmatchedHighlights:0,tags:tagNames.length,createdTags,bookmarks:0,favorites:0,savedBookmarks:0,inputFields:0,emptyInputFields:0,officialPlaylists:pkg.tags.filter(tg=>Number(tg.Type)===2).length,officialPlaylistItems:pkg.playlistItems.length,officialBookmarks:pkg.bookmarks.length,playlistsImported:0,warnings:[],schemaVersion:pkg.info.version};
  const appNoteForMark=new Map();
  const saveNote=async(note)=>{if(commit)await saveOne('notes',note);return note};

  for(const row of pkg.notes){
    const guid=jwlCleanText(row.Guid);
    if(!guid){report.skipped++;continue}
    const loc=row.LocationId!==null&&row.LocationId!==undefined?pkg.locById.get(Number(row.LocationId)):null;
    const match=await jwlResolveLocation(loc,ctx);
    const title=jwlCleanText(row.Title);
    const text=jwlCleanText(row.Content);
    const tagNamesForNote=[...(tagNoteIds.get(Number(row.NoteId))||[])];
    const tags=tagNamesForNote.map(name=>tagIdByName.get(jwlTextKey(name))).filter(Boolean);
    // Keep every note row, including empty ones: an empty row can be a
    // placeholder the user wants to fill in, and dropping it would change the
    // official database on export. The card shows an empty-body placeholder.
    const blockType=Number(row.BlockType||0);
    const blockId=row.BlockIdentifier===null||row.BlockIdentifier===undefined?null:Number(row.BlockIdentifier);
    const lastModified=jwlParseTime(row.LastModified)||jwlParseTime(row.Created)||Date.now();
    const created=jwlParseTime(row.Created)||lastModified;
    let note=noteByGuid.get(guid.toLowerCase())||null;
    const locKey=jwlLocationKey(loc||{});
    if(note){
      const localUpdated=Number(note.updatedAt||0);
      if(lastModified>localUpdated){
        note.title=title;note.text=text;note.updatedAt=lastModified;
        report.updated++;
      }else report.reused++;
      // A publication may be imported after its notes. Re-run the mapping so an
      // earlier unmatched note becomes anchored, without touching its text.
      if(match.book){
        let anchored=false;
        if(String(note.bookId||'')!==String(match.book.id)){note.bookId=String(match.book.id);anchored=true}
        if(!note.seriesKey){note.seriesKey=seriesKeyFor(match.book);anchored=true}
        if(match.doc&&String(note.docId||'')!==String(match.doc.docId)){
          note.docId=String(match.doc.docId);note.mepsDocId=String(match.doc.mepsId||'');anchored=true;
        }
        if(blockType===1&&blockId!==null&&String(note.pid||'')!==String(blockId)){note.pid=String(blockId);anchored=true}
        if(blockType===2){
          if(blockId!==null&&String(note.verseId||'')!==String(blockId)){note.verseId=String(blockId);anchored=true}
          const bb=Number(loc&&loc.BookNumber||0),bc=Number(loc&&loc.ChapterNumber||0);
          if(bb&&Number(note.bibleBook||0)!==bb){note.bibleBook=bb;anchored=true}
          if(bc&&Number(note.bibleChapter||0)!==bc){note.bibleChapter=bc;anchored=true}
        }
        if(anchored){
          note.jwlBlockType=blockType;note.jwlBlockIdentifier=blockId;note.jwlLocationKey=locKey;
          delete note.jwlUnmatched;delete note.jwlLocationTitle;
        }
      }
    }else{
      note={
        id:'jwl-note:'+guid,
        title,text,tagIds:[],kind:blockType===1?'paragraph':blockType===2?'verse':'independent',
        jwlGuid:guid,jwlSource:'jwlibrary',jwlLastModified:jwlIsoDate(lastModified),jwlCreated:jwlIsoDate(created),
        jwlBlockType:blockType,jwlBlockIdentifier:blockId,jwlLocationKey:locKey,
        jwlLocation:loc?jwlNaturalLocation(loc):null,jwlLocationType:loc?Number(loc.Type||0):0,
        createdAt:created,updatedAt:lastModified
      };
      if(match.book){
        note.bookId=String(match.book.id);note.seriesKey=seriesKeyFor(match.book);
        if(match.doc){note.docId=String(match.doc.docId);note.mepsDocId=String(match.doc.mepsId||'')}note.jwlLocale=jwlLocaleFor(match.book)
      }else if(loc){
        note.jwlUnmatched=true;note.jwlLocationTitle=jwlCleanText(loc.Title);
        report.unmatchedNotes++;
      }
      if(blockType===1&&blockId!==null)note.pid=String(blockId);
      if(blockType===2){
        note.verseId=blockId!==null?String(blockId):'';
        note.bibleBook=Number(loc&&loc.BookNumber||0);
        note.bibleChapter=Number(loc&&loc.ChapterNumber||0);
      }
      if(row.UserMarkId!==null&&row.UserMarkId!==undefined)note.jwlUserMarkGuid=String((pkg.markById.get(Number(row.UserMarkId))||{}).UserMarkGuid||'');
      noteByGuid.set(guid.toLowerCase(),note);
      report.added++;
    }
    if(loc){
      note.jwlLocation=jwlNaturalLocation(loc);
      note.jwlLocationType=Number(loc.Type||0);
      if(!note.bookId)note.jwlLocationTitle=jwlCleanText(loc.Title);
    }
    if(!title&&!text&&!tags.length)note.jwlEmptyNote=true;
    const mergedTags=[...new Set([...(Array.isArray(note.tagIds)?note.tagIds:[]),...tags])];
    if(mergedTags.length)note.tagIds=mergedTags;
    await saveNote(note);
    if(row.UserMarkId!==null&&row.UserMarkId!==undefined)appNoteForMark.set(Number(row.UserMarkId),note);
  }

  for(const mark of pkg.userMarks){
    const guid=jwlCleanText(mark.UserMarkGuid);
    if(!guid)continue;
    const loc=pkg.locById.get(Number(mark.LocationId))||null;
    const match=await jwlResolveLocation(loc,ctx);
    if(!match.book||!match.doc){report.unmatchedHighlights++;continue}
    const ranges=(pkg.rangesByMark.get(Number(mark.UserMarkId))||[]).slice().sort((a,b)=>Number(a.BlockType)-Number(b.BlockType)||Number(a.Identifier)-Number(b.Identifier)||Number(a.StartToken||0)-Number(b.StartToken||0));
    if(!ranges.length)continue;
    let highlight=highlightByGuid.get(guid.toLowerCase())||null;
    const priorNote=appNoteForMark.get(Number(mark.UserMarkId))||noteByMark.get(guid.toLowerCase())||null;
    if(!highlight){
      const first=ranges[0];
      const quoteInfo=await jwlRangeQuote(match,first);
      highlight={
        id:'jwl-hl:'+guid,bookId:String(match.book.id),docId:String(match.doc.docId),
        seriesKey:seriesKeyFor(match.book),mepsDocId:String(match.doc.mepsId||''),
        pid:Number(first.BlockType)===1?String(first.Identifier):'',
        quote:quoteInfo?quoteInfo.quote:'',color:jwlColorFromIndex(mark.ColorIndex),
        noteId:priorNote?priorNote.id:null,createdAt:Date.now(),
        jwlGuid:guid,jwlVersion:Number(mark.Version||0),jwlColorIndex:Number(mark.ColorIndex||0),
        jwlRanges:ranges.map(r=>({BlockType:Number(r.BlockType),Identifier:Number(r.Identifier),StartToken:r.StartToken===null?null:Number(r.StartToken),EndToken:r.EndToken===null?null:Number(r.EndToken)})),
        verseId:ranges.some(r=>Number(r.BlockType)===2)?String((ranges.find(r=>Number(r.BlockType)===2)||{}).Identifier||''):'',
        bibleBook:Number(loc&&loc.BookNumber||0)||null,bibleChapter:Number(loc&&loc.ChapterNumber||0)||null,
        jwlLocale:jwlLocaleFor(match.book),
        jwlLocationKey:jwlLocationKey(loc||{}),jwlLocation:loc?jwlNaturalLocation(loc):null,jwlLocationType:loc?Number(loc.Type||0):0
      };
      if(quoteInfo){highlight.startOffset=quoteInfo.startOffset;highlight.endOffset=quoteInfo.endOffset}
      highlightByGuid.set(guid.toLowerCase(),highlight);
      report.highlights++;
      if(commit)await saveHighlight(highlight);
    }else if(priorNote&&!highlight.noteId){
      highlight.noteId=priorNote.id;
      if(commit)await saveHighlight(highlight);
    }
    if(priorNote){
      priorNote.highlightId=highlight.id;
      if(Number(firstRangeBlockType(ranges))===1&&!priorNote.pid)priorNote.pid=String(ranges[0].Identifier);
      if(commit)await saveOne('notes',priorNote);
    }
  }

  // Official study-answer fields have no GUID; keep them in the notes store so
  // the text is visible, and mark them so export can put them back as fields.
  for(const field of pkg.inputFields){
    const loc=pkg.locById.get(Number(field.LocationId))||null;
    const match=await jwlResolveLocation(loc,ctx);
    const text=jwlCleanText(field.Value);
    if(!text){report.emptyInputFields++;continue}
    const stable=await jwlStableGuid('input:'+jwlLocationKey(loc||{})+':'+String(field.TextTag||''));
    const id='jwl-answer:'+stable;
    let note=existingNotes.find(n=>String(n.id)===id)||null;
    if(!note){
      note={id,title:t('研读答案'),text,tagIds:[],kind:'independent',jwlInputField:true,jwlTextTag:String(field.TextTag||''),jwlLocationKey:jwlLocationKey(loc||{}),jwlLocation:loc?jwlNaturalLocation(loc):null,jwlLocationType:loc?Number(loc.Type||0):0,createdAt:Date.now(),updatedAt:Date.now()};
      if(match.book){note.bookId=String(match.book.id);note.seriesKey=seriesKeyFor(match.book);if(match.doc){note.docId=String(match.doc.docId);note.mepsDocId=String(match.doc.mepsId||'')}note.jwlLocale=jwlLocaleFor(match.book)}
      else{note.jwlUnmatched=true;report.unmatchedNotes++}
      if(commit)await saveOne('notes',note);
      report.inputFields++;
    }
  }

  // Bookmarks are saved but not listed yet. Map the official document-level
  // bookmark to the app's bookmark store when possible, and keep the raw row
  // (including Bible verse bookmarks) for future UI.
  for(const mark of pkg.bookmarks){
    const loc=pkg.locById.get(Number(mark.LocationId))||null;
    const match=await jwlResolveLocation(loc,ctx);
    const raw={id:'jwlBookmark:'+Number(mark.BookmarkId),kind:'jwlBookmark',bookmarkId:Number(mark.BookmarkId),slot:Number(mark.Slot||0),title:jwlCleanText(mark.Title),snippet:jwlCleanText(mark.Snippet),blockType:Number(mark.BlockType||0),blockIdentifier:mark.BlockIdentifier===null?null:Number(mark.BlockIdentifier),jwlLocation:loc?jwlNaturalLocation(loc):null,updatedAt:Date.now()};
    if(commit)try{await saveOne('system',raw)}catch(e){}
    report.savedBookmarks++;
    if(match.book&&match.doc&&!String(match.doc.id).startsWith('bible-')){
      const id=`${match.book.id}:${match.doc.docId}`;
      if(!existingBookmarks.some(b=>String(b.id)===id)){
        const rec={id,bookId:String(match.book.id),docId:String(match.doc.docId),title:raw.title||t('书签'),createdAt:Date.now(),jwlSource:'official',jwlBookmarkId:raw.bookmarkId,jwlSlot:raw.slot,jwlLocation:raw.jwlLocation,jwlBlockType:raw.blockType,jwlBlockIdentifier:raw.blockIdentifier};
        if(commit)try{await saveOne('bookmarks',rec);existingBookmarks.push(rec);report.bookmarks++}catch(e){}
        else report.bookmarks++;
      }
    }
  }
  // Official favorites are Tag.Type=0 on a Location. Mark the matching
  // publication as favorite so it appears on the home screen; also keep the
  // raw row for publications that are not imported yet.
  for(const tag of pkg.tags.filter(tg=>Number(tg.Type)===0)){
    for(const tm of pkg.tagMaps.filter(x=>Number(x.TagId)===Number(tag.TagId)&&x.LocationId!==null)){
      const loc=pkg.locById.get(Number(tm.LocationId))||null;
      const match=await jwlResolveLocation(loc,ctx);
      if(match.book){
        try{
          const meta=await getBookMeta(match.book.id);
          if(meta){
            const already=!!meta.favorite;
            if(!already){meta.favorite=true;if(commit)await saveBookMeta(meta)}
            if(!already)report.favorites++;
          }
        }catch(e){}
      }
      if(commit)try{await saveOne('system',{id:'jwlFavorite:'+Number(tag.TagId)+':'+Number(tm.LocationId),kind:'jwlFavorite',tagName:jwlCleanText(tag.Name),bookId:match.book?String(match.book.id):null,jwlLocation:loc?jwlNaturalLocation(loc):null,updatedAt:Date.now()})}catch(e){}
    }
  }
  if(commit){
    for(const pl of pkg.playlists){
      const id='jwl-playlist:'+pl.tagId;
      try{
        await saveOne('notes',{id,kind:'jwlPlaylist',title:pl.name,text:JSON.stringify(pl.items),tagIds:[],jwlPlaylistId:pl.tagId,jwlSource:'official',createdAt:Date.now(),updatedAt:Date.now()});
        report.playlistsImported++;
      }catch(e){}
    }
    let sourceHash='';
    try{sourceHash=jwlHex((await sha256Digest(pkg.archive.dbBytes)).subarray(0,8))}catch(e){}
    try{
      await saveOne('system',{
        id:'jwlImport:'+sourceHash,kind:'jwlImport',at:Date.now(),schemaVersion:report.schemaVersion,
        counts:{added:report.added,updated:report.updated,reused:report.reused,highlights:report.highlights,unmatchedNotes:report.unmatchedNotes,unmatchedHighlights:report.unmatchedHighlights,inputFields:report.inputFields,emptyInputFields:report.emptyInputFields,officialPlaylists:report.officialPlaylists,officialPlaylistItems:report.officialPlaylistItems,officialBookmarks:report.officialBookmarks,playlistsImported:report.playlistsImported,bookmarksImported:report.savedBookmarks,favoritesImported:report.favorites}
      });
    }catch(e){}
  }
  if(commit)invalidateNotesCache();
  try{logDiag('info',commit?'导入官方笔记':'预览官方笔记',report)}catch(e){}
  return report;
}
function firstRangeBlockType(ranges){return ranges&&ranges[0]?ranges[0].BlockType:0}

// ---- export ---------------------------------------------------------------
function jwlLocationForNote(note,ctx){
  if(!note||!note.bookId)return null;
  const book=ctx.booksById.get(String(note.bookId));
  if(!book)return null;
  const symbol=jwlOfficialKeySymbol(book);
  if(!symbol)return null;
  const issue=Number(book.issue||0);
  if(note.kind==='verse'||note.verseId){
    return {KeySymbol:symbol,IssueTagNumber:0,MepsLanguage:Number(book.lang||0),DocumentId:null,Track:null,BookNumber:Number(note.bibleBook||0)||null,ChapterNumber:Number(note.bibleChapter||0)||null,Type:0};
  }
  const docId=Number(note.mepsDocId||0)||Number(note.jwlDocumentId||0)||0;
  if(docId)return {KeySymbol:symbol,IssueTagNumber:issue,MepsLanguage:Number(book.lang||0),DocumentId:docId,Track:null,BookNumber:null,ChapterNumber:null,Type:0};
  return {KeySymbol:symbol,IssueTagNumber:issue,MepsLanguage:Number(book.lang||0),DocumentId:null,Track:null,BookNumber:null,ChapterNumber:null,Type:1};
}
// Imported official rows keep their original Location. Reuse it on export so
// media, unmatched publications and Bible verse notes stay where they belong,
// even when this device does not have the publication.
function jwlStoredLocation(item){
  return item&&item.jwlLocation?jwlNaturalLocation(item.jwlLocation):null;
}
function jwlLocationForBookRoot(book){
  if(!book)return null;
  const symbol=jwlOfficialKeySymbol(book);
  if(!symbol)return null;
  return {KeySymbol:symbol,IssueTagNumber:Number(book.issue||0),MepsLanguage:Number(book.lang||0),DocumentId:null,Track:null,BookNumber:null,ChapterNumber:null,Type:1};
}
function jwlNoteBlock(note){
  if(note.kind==='verse'||note.verseId){
    const id=Number(note.verseId||note.jwlBlockIdentifier||0);
    return id>0?{type:2,id}:null;
  }
  const pid=Number(note.pid||note.jwlBlockIdentifier||0);
  if((note.kind==='paragraph'||note.pid)&&pid>0)return {type:1,id:pid};
  return null;
}
async function jwlHighlightRanges(highlight,note,ctx){
  if(highlight&&Array.isArray(highlight.jwlRanges)&&highlight.jwlRanges.length)return highlight.jwlRanges.map(r=>({BlockType:Number(r.BlockType),Identifier:Number(r.Identifier),StartToken:r.StartToken===null?null:Number(r.StartToken),EndToken:r.EndToken===null?null:Number(r.EndToken)}));
  const block=jwlNoteBlock(note||{});
  const book=ctx&&ctx.booksById&&ctx.booksById.get(String(note&&note.bookId||''));
  const locale=jwlLocaleFor(book)||String(note&&note.jwlLocale||highlight&&highlight.jwlLocale||'');
  if(!block)return null;
  let start=Number(highlight&&highlight.startOffset||0),end=Number(highlight&&highlight.endOffset||0);
  let quote=String(highlight&&highlight.quote||'');
  if(block.type===1&&note&&note.bookId&&note.docId){
    const text=await jwlDocBlockText(note.bookId,note.docId,block.id);
    if(text){
      if(quote){const idx=text.indexOf(quote);if(idx>=0){start=idx;end=idx+quote.length}}
      const tok=jwlTokenRange(text,start,Math.max(start+1,end||start+1),locale);
      return [{BlockType:1,Identifier:block.id,StartToken:tok.startToken,EndToken:tok.endToken}];
    }
  }
  return [{BlockType:block.type,Identifier:block.id,StartToken:null,EndToken:null}];
}
async function jwlEnsureTag(db,name,positionCache){
  const clean=jwlCleanText(name);
  if(!clean)return 0;
  let id=Number(jwlScalar(db,'SELECT TagId FROM Tag WHERE Type=1 AND Name=? COLLATE NOCASE LIMIT 1',[clean])||0);
  if(!id){
    try{id=jwlInsert(db,'Tag',{Type:1,Name:clean})}
    catch(e){id=Number(jwlScalar(db,'SELECT TagId FROM Tag WHERE Type=1 AND Name=? COLLATE NOCASE LIMIT 1',[clean])||0)}
  }
  if(id&&positionCache&&!positionCache.has(id))positionCache.set(id,Number(jwlScalar(db,'SELECT COALESCE(MAX(Position),-1)+1 FROM TagMap WHERE TagId=?',[id])||0));
  return id;
}
async function jwlEnsureUserMark(db,highlight,note,locationId,columns,ctx){
  const seed=highlight&&highlight.jwlGuid?String(highlight.jwlGuid):await jwlStableGuid('highlight:'+String(highlight&&highlight.id||note&&note.id||''));
  let row=jwlRows(db,'UserMark','UserMarkGuid=? COLLATE NOCASE LIMIT 1',[seed])[0]||null;
  let id=row?Number(row.UserMarkId):0;
  const colorIndex=Number(highlight&&highlight.jwlColorIndex||jwlColorIndex(highlight&&highlight.color));
  if(!id){
    id=jwlInsert(db,'UserMark',{ColorIndex:colorIndex,LocationId:locationId,StyleIndex:0,UserMarkGuid:seed,Version:Number(highlight&&highlight.jwlVersion||1)});
  }
  const ranges=await jwlHighlightRanges(highlight,note,ctx);
  if(ranges){
    for(const r of ranges){
      const clauses=['UserMarkId=?','BlockType=?','Identifier=?'],params=[id,r.BlockType,r.Identifier];
      if(r.StartToken===null)clauses.push('StartToken IS NULL');else{clauses.push('StartToken=?');params.push(r.StartToken)}
      if(r.EndToken===null)clauses.push('EndToken IS NULL');else{clauses.push('EndToken=?');params.push(r.EndToken)}
      const exists=jwlRows(db,'BlockRange',clauses.join(' AND ')+' LIMIT 1',params);
      if(!exists.length)jwlInsert(db,'BlockRange',{BlockType:r.BlockType,Identifier:r.Identifier,StartToken:r.StartToken,EndToken:r.EndToken,UserMarkId:id});
    }
  }
  return id;
}
async function jwlExportToBase(file,opts,onProgress){
  opts=opts||{};
  // Flush the currently open note editor before reading the notes store. A
  // debounced edit must be on disk before the export snapshot is taken.
  try{if(typeof noteEditorState!=='undefined'&&noteEditorState)await persistNoteDraft()}catch(e){}
  const wantNotes=opts.notes!==false,wantTags=opts.tags!==false,wantHighlights=opts.highlights!==false,wantBookmarks=!!opts.bookmarks,wantInputFields=opts.inputFields!==false;
  if(onProgress)onProgress('正在读取底稿…');
  const archive=await jwlReadArchive(file);
  const db=await jwlOpenDb(archive.dbBytes,true);
  const report={notes:0,updated:0,tags:0,highlights:0,bookmarks:0,inputFields:0,skipped:0,deleted:0,unanchored:0};
  try{
    const info=jwlSchemaInfo(db,archive);
    const columns=jwlColumns(db,'Location');
    const noteColumns=jwlColumns(db,'Note');
    const [notes,tags,highlights,bookmarks,books]=await Promise.all([getAllUser('notes'),getAllUser('tags'),getAllUser('highlights'),getAllUser('bookmarks'),allBooks()]);
    const ctx={booksById:new Map(books.map(b=>[String(b.id),b]))};
    const locationCache=new Map(),positionCache=new Map();
    db.run('PRAGMA foreign_keys=OFF');
    db.run('BEGIN');
    try{
      if(opts.notesOnly){
        jwlRun(db,'DELETE FROM TagMap WHERE NoteId IS NOT NULL');
        jwlRun(db,'DELETE FROM BlockRange');
        jwlRun(db,'DELETE FROM Note');
        jwlRun(db,'DELETE FROM UserMark');
        jwlRun(db,'DELETE FROM Bookmark');
        if(info.tables.has('InputField'))jwlRun(db,'DELETE FROM InputField');
        jwlRun(db,'DELETE FROM Tag WHERE Type=1 AND TagId NOT IN (SELECT TagId FROM TagMap)');
        report.deleted++;
      }
      const tagById=new Map(tags.map(t=>[String(t.id),t]));
      const highlightById=new Map(highlights.map(h=>[String(h.id),h]));
      const exportedNotes=new Set();
      for(const note of notes){
        if(!wantNotes)break;
        if(note.kind==='jwlPlaylist')continue;
        // Answers typed in this app are official InputField values too. Write
        // them into the publication's answer box when its document is known.
        if(note.kind==='answer'&&wantInputFields&&note.fieldKey){
          const answerLoc=jwlStoredLocation(note)||jwlLocationForNote(note,ctx);
          const answerLocId=answerLoc?jwlEnsureLocation(db,answerLoc,columns,locationCache):null;
          if(answerLocId){
            const tag=String(note.fieldKey);
            const existing=jwlRows(db,'InputField','LocationId=? AND TextTag=? LIMIT 1',[answerLocId,tag])[0];
            if(existing)jwlUpdate(db,'InputField',{Value:jwlCleanText(note.text)},'LocationId=? AND TextTag=?',[answerLocId,tag]);
            else jwlInsert(db,'InputField',{LocationId:answerLocId,TextTag:tag,Value:jwlCleanText(note.text)});
            report.inputFields++;continue;
          }
        }
        if(note.kind==='answer'&&!note.jwlInputField){report.skipped++;continue}
        if(note.jwlInputField&&wantInputFields&&note.jwlTextTag){
          const fieldLoc=jwlStoredLocation(note)||jwlLocationForNote(note,ctx);
          const fieldLocId=fieldLoc?jwlEnsureLocation(db,fieldLoc,columns,locationCache):null;
          if(fieldLocId){
            const existing=jwlRows(db,'InputField','LocationId=? AND TextTag=? LIMIT 1',[fieldLocId,String(note.jwlTextTag)])[0];
            if(existing)jwlUpdate(db,'InputField',{Value:jwlCleanText(note.text)},'LocationId=? AND TextTag=?',[fieldLocId,String(note.jwlTextTag)]);
            else jwlInsert(db,'InputField',{LocationId:fieldLocId,TextTag:String(note.jwlTextTag),Value:jwlCleanText(note.text)});
            report.inputFields++;continue;
          }
          // Without the matching publication we cannot rebuild the field; keep
          // its text as an independent note below instead of dropping it.
        }
        const loc=jwlStoredLocation(note)||jwlLocationForNote(note,ctx);
        const locId=loc?jwlEnsureLocation(db,loc,columns,locationCache):null;
        let block=jwlNoteBlock(note);
        // Official paragraph/verse notes must point at a document location.
        // Without an imported document, keep the text as an independent note
        // instead of writing a structurally invalid row.
        if(block&&loc&&Number(loc.Type)===1)block=null;
        const guid=note.jwlGuid&&/^[0-9a-f-]{36}$/i.test(String(note.jwlGuid))?String(note.jwlGuid):await jwlStableGuid('note:'+String(note.id));
        const lastModified=jwlIsoDate(Number(note.updatedAt||note.createdAt||Date.now()));
        const created=jwlIsoDate(Number(note.createdAt||note.updatedAt||Date.now()));
        let row=jwlRows(db,'Note','Guid=? COLLATE NOCASE LIMIT 1',[guid])[0]||null;
        let noteId=row?Number(row.NoteId):0;
        const data={Guid:guid,Title:jwlCleanText(note.title),Content:jwlCleanText(note.text),LastModified:lastModified,Created:created};
        // When a local note cannot be re-anchored (its publication is missing
        // on this device), keep the official row's existing anchor instead of
        // detaching it. New notes start as independent notes.
        if(locId)data.LocationId=locId;
        else if(!row)data.LocationId=null;
        // A paragraph/verse anchor is only valid together with a Location.
        // Without one, keep the text as an independent note; otherwise the
        // official app may hide the row after restore.
        if(block&&locId){data.BlockType=block.type;data.BlockIdentifier=block.id}
        else if(!row){data.BlockType=0;data.BlockIdentifier=null}
        let highlight=note.highlightId?highlightById.get(String(note.highlightId)):null;
        if(wantHighlights&&highlight&&locId&&block){
          const markId=await jwlEnsureUserMark(db,highlight,note,locId,columns,ctx);
          data.UserMarkId=markId;report.highlights++;
        }
        if(noteId){
          const baseTime=jwlParseTime(row.LastModified);
          const ourTime=jwlParseTime(note.updatedAt);
          if(ourTime>baseTime){jwlUpdate(db,'Note',data,'NoteId=?',[noteId]);report.updated++}
        }else{
          noteId=jwlInsert(db,'Note',data);report.notes++;
        }
        exportedNotes.add(String(note.id));
        if(wantTags&&Array.isArray(note.tagIds)&&note.tagIds.length){
          for(const tagId of note.tagIds){
            const tag=tagById.get(String(tagId));if(!tag)continue;
            const jwTagId=await jwlEnsureTag(db,tag.name,positionCache);if(!jwTagId)continue;
            const mapped=jwlRows(db,'TagMap','TagId=? AND NoteId=? LIMIT 1',[jwTagId,noteId])[0];
            if(!mapped){
              const pos=Number(positionCache.get(jwTagId)||0);positionCache.set(jwTagId,pos+1);
              jwlInsert(db,'TagMap',{PlaylistItemId:null,LocationId:null,NoteId:noteId,TagId:jwTagId,Position:pos});
              report.tags++;
            }
          }
        }
      }
      if(wantHighlights){
        for(const h of highlights){
          if(h.noteId&&exportedNotes.has(String(h.noteId)))continue;
          if(!h.bookId||!h.docId)continue;
          const note={...h,kind:h.kind||'paragraph'};
          const loc=jwlStoredLocation(h)||jwlLocationForNote(note,ctx);if(!loc)continue;
          const locId=jwlEnsureLocation(db,loc,columns,locationCache);if(!locId)continue;
          const markId=await jwlEnsureUserMark(db,h,note,locId,columns,ctx);
          const related=notes.find(n=>String(n.highlightId||'')===String(h.id));
          if(related&&related.jwlGuid){
            const row=jwlRows(db,'Note','Guid=? COLLATE NOCASE LIMIT 1',[related.jwlGuid])[0];
            if(row&&!row.UserMarkId)jwlUpdate(db,'Note',{UserMarkId:markId},'NoteId=?',[Number(row.NoteId)]);
          }
          report.highlights++;
        }
      }
      if(wantBookmarks){
        for(const mark of bookmarks){
          const note={bookId:mark.bookId,docId:mark.docId,kind:'paragraph',mepsDocId:''};
          const book=ctx.booksById.get(String(mark.bookId));if(!book)continue;
          const doc=mark.docId?await getBookDoc(book.id,mark.docId):null;
          if(doc&&doc.mepsId)note.mepsDocId=String(doc.mepsId);
          const target=jwlLocationForNote(note,ctx);if(!target||target.Type===1)continue;
          const targetId=jwlEnsureLocation(db,target,columns,locationCache);
          const rootId=jwlEnsureLocation(db,jwlLocationForBookRoot(book),columns,locationCache);
          if(!targetId||!rootId)continue;
          const existing=jwlRows(db,'Bookmark','LocationId=? AND PublicationLocationId=? LIMIT 1',[targetId,rootId])[0];
          if(existing)continue;
          const used=new Set(jwlRows(db,'Bookmark','PublicationLocationId=?',[rootId]).map(r=>Number(r.Slot)));
          let slot=-1;for(let i=0;i<10;i++)if(!used.has(i)){slot=i;break}
          if(slot<0){report.skipped++;continue}
          jwlInsert(db,'Bookmark',{LocationId:targetId,PublicationLocationId:rootId,Slot:slot,Title:jwlCleanText(mark.title)||t('书签'),Snippet:null,BlockType:0,BlockIdentifier:null});
          report.bookmarks++;
        }
      }
      // A block/verse anchor without a Location is not meaningful and the
    // official app can hide such notes. Convert only those broken rows to
    // independent notes so the text survives the restore.
      const broken=jwlRows(db,'Note','BlockType IN (1,2) AND LocationId IS NULL');
      for(const row of broken){jwlUpdate(db,'Note',{BlockType:0,BlockIdentifier:null},'NoteId=?',[Number(row.NoteId)])}
      if(broken.length)report.unanchored=broken.length;
    // Keep manifest and DB in sync even if an old base lacks the triggers.
      try{jwlRun(db,"UPDATE LastModified SET LastModified=strftime('%Y-%m-%dT%H:%M:%SZ','now')")}catch(e){}
      db.run('COMMIT');
    }catch(e){try{db.run('ROLLBACK')}catch(_e){};throw e}
    let fk='';try{const q=db.exec('PRAGMA foreign_key_check');if(q.length&&q[0].values.length)fk=`foreign_key_check 返回 ${q[0].values.length} 条`}catch(e){}
    if(fk)report.warnings.push(fk);
    let last='';try{last=String(jwlScalar(db,'SELECT LastModified FROM LastModified LIMIT 1')||'')}catch(e){}
    if(!last)last=jwlIsoDate(Date.now());
    const dbBytes=new Uint8Array(db.export());
    const hash=jwlHex(await sha256Digest(dbBytes));
    const manifest=archive.manifest&&typeof archive.manifest==='object'?JSON.parse(JSON.stringify(archive.manifest)):{};
    const backup=manifest.userDataBackup&&typeof manifest.userDataBackup==='object'?manifest.userDataBackup:(manifest.userDataBackup={});
    const nowDate=new Date();
    manifest.name=`UserdataBackup_${nowDate.toISOString().slice(0,10)}_offline-library.jwlibrary`;
    // Preserve the base's creationDate shape: date-only (Android) or a full
    // local timestamp with offset (iOS).
    manifest.creationDate=String(manifest.creationDate||'').includes('T')?jwlIsoLocal(nowDate):jwlIsoDate(nowDate).slice(0,10);
    manifest.version=Number(manifest.version||1);
    manifest.type=Number(manifest.type||0);
    backup.lastModifiedDate=jwlDateInBaseStyle(backup.lastModifiedDate,Date.parse(last)||Date.now());
    backup.databaseName='userData.db';
    backup.hash=hash;
    backup.schemaVersion=Number(jwlScalar(db,'PRAGMA user_version')||info.version);
    if(!backup.deviceName)backup.deviceName='offline-library';
    const blob=jwlBuildArchive(archive,manifest,dbBytes);
    return {blob,report,manifest};
  }finally{try{db.close()}catch(e){}}
}

// ---- UI -------------------------------------------------------------------
function jwlPickedFile(accept){
  return new Promise(resolve=>{
    const input=document.createElement('input');
    input.type='file';
    // Do not filter by extension: iOS and some Android pickers do not know the
    // .jwlibrary UTI, so an accept list greys the backup out. Validate the ZIP
    // and userData.db after selection instead.
    if(accept)input.accept=accept;
    input.dataset.jwlFile='1';
    input.style.display='none';
    let done=false;
    const finish=v=>{if(done)return;done=true;input.remove();resolve(v)};
    input.onchange=()=>finish(input.files&&input.files[0]||null);
    input.addEventListener('cancel',()=>finish(null));
    document.body.appendChild(input);input.click();
  });
}
async function jwlImportFlow(){
  const file=await jwlPickedFile();
  if(!file){reopenMenuAfterDialog();return}
  try{
    say(t('导入官方笔记'),t('正在读取备份…'),true);
    const preview=await jwlImportFile(file,null,false);
    // Close the busy dialog before the confirmation so it cannot cover it.
    closeModal();
    const lines=[
      `新增笔记 ${preview.added} 条，更新 ${preview.updated} 条，已存在 ${preview.reused} 条`,
      `划线 ${preview.highlights} 条，标签 ${preview.tags} 个，研读答案 ${preview.inputFields} 条`,
      preview.unmatchedNotes?`无法对应到本机出版物的笔记 ${preview.unmatchedNotes} 条（仍会保留为独立笔记，正文不会丢失）`:'',
      preview.unmatchedHighlights?`无法对应到本机出版物的划线 ${preview.unmatchedHighlights} 个（不会导入）`:'',
      preview.skipped?`跳过无法识别的笔记 ${preview.skipped} 条`:'',
      preview.emptyInputFields?`空研读答案 ${preview.emptyInputFields} 个（没有文字，保持原样）`:'',
      preview.officialPlaylists||preview.officialBookmarks?`底稿还包含${preview.officialPlaylists?` ${preview.officialPlaylists} 个播放列表（${preview.officialPlaylistItems} 个条目）`:''}${preview.officialPlaylists&&preview.officialBookmarks?'、':''}${preview.officialBookmarks?`${preview.officialBookmarks} 个书签`:''}；关联已保存，暂不展示，导出时原样保留。`:''
    ].filter(Boolean).join('\n');
    if(!(await askConfirm(t('导入官方笔记'),lines+'\n\n导入只增不删；同一 GUID 的笔记会保留较新的一份。继续？',t('导入')))){reopenMenuAfterDialog();return}
    say(t('导入官方笔记'),t('正在写入笔记…'),true);
    const report=await jwlImportFile(file,null,true);
    invalidateNotesCache();
    try{await renderBooks()}catch(e){}
    try{if(typeof renderStudyNotes==='function')renderStudyNotes()}catch(e){}
    modalReturnToMenu=true;
    say(t('导入完成'),`笔记新增 ${report.added} 条，更新 ${report.updated} 条，划线 ${report.highlights} 条，标签 ${report.tags} 个。${report.unmatchedNotes?`\n有 ${report.unmatchedNotes} 条笔记未匹配到本机出版物，已作为独立笔记保留。`:''}${report.unmatchedHighlights?`\n有 ${report.unmatchedHighlights} 个划线未匹配到本机出版物，未导入。`:''}${report.emptyInputFields?`\n有 ${report.emptyInputFields} 个研读答案是空的，保持原样。`:''}`);
  }catch(err){
    modalReturnToMenu=true;
    say(t('导入失败'),err&&err.message||String(err));
    try{logDiag('error','导入官方笔记失败',{message:err&&err.message||String(err)})}catch(e){}
  }
}
function jwlExportDialog(){
  document.querySelectorAll('.jwl-overlay').forEach(el=>el.remove());
  const overlay=document.createElement('div');overlay.className='jwl-overlay vv-overlay';
  // Closing this panel returns to the menu level that opened it.
  const closeDialog=()=>{overlay.remove();reopenMenuAfterDialog()};
  const box=document.createElement('div');box.className='jwl-box vv-box';
  const title=document.createElement('div');title.className='jwl-title';title.textContent=t('导出为官方格式');
  const intro=document.createElement('p');intro.className='jwl-text';
  intro.textContent=t('必须选择一份由官方应用导出的完整备份作为底稿。导出只把本应用的笔记、标签、划线和书签叠加进去，底稿中已有的其他数据保持不动；恢复时请不要直接覆盖设备上的最新备份。');
  box.append(title,intro);
  const option=(key,label,desc,checked)=>{
    const row=document.createElement('label');row.className='jwl-option';
    const cb=document.createElement('input');cb.type='checkbox';cb.checked=checked;cb.dataset.jwlOption=key;
    const span=document.createElement('span');const strong=document.createElement('strong');strong.textContent=t(label);
    const small=document.createElement('small');small.textContent=t(desc);span.append(strong,small);
    row.append(cb,span);box.appendChild(row);return cb;
  };
  option('notes', '笔记', '本应用的笔记正文和标题', true);
  option('tags', '标签', '笔记上的标签；同名标签会复用', true);
  option('highlights', '划线', '段落和经文划线', true);
  option('bookmarks', '书签', '本应用的书签（可选）', false);
  option('inputFields', '研读答案', '导入的研读答案字段', true);
  const danger=document.createElement('label');danger.className='jwl-option jwl-danger';
  const dangerCb=document.createElement('input');dangerCb.type='checkbox';dangerCb.dataset.jwlOption='notesOnly';
  const dangerText=document.createElement('span');const ds=document.createElement('strong');ds.textContent=t('只保留这次导出的笔记');
  const dsmall=document.createElement('small');dsmall.textContent=t('会先清空底稿里已有的笔记、划线、书签和研读答案。恢复这份文件会删除设备上的其他笔记，风险很高。');
  dangerText.append(ds,dsmall);danger.append(dangerCb,dangerText);box.appendChild(danger);
  const hint=document.createElement('p');hint.className='jwl-hint';hint.textContent=t('文件选择器不再按扩展名过滤；选中后会检查是否为有效的官方备份 ZIP。不支持带 userData.db-wal 的目录压缩包。导出的文件是官方明文格式，不受本应用的应用锁保护。');box.appendChild(hint);
  const actions=document.createElement('div');actions.className='modal-actions';
  const cancel=document.createElement('button');cancel.type='button';cancel.className='secondary';cancel.textContent=t('取消');cancel.onclick=closeDialog;
  const go=document.createElement('button');go.type='button';go.textContent=t('选择底稿并导出');
  go.onclick=async()=>{
    const file=await jwlPickedFile();
    if(!file)return;
    const opts={};
    box.querySelectorAll('[data-jwl-option]').forEach(cb=>{opts[cb.dataset.jwlOption]=cb.checked});
    // Remove this dialog before the confirmation; otherwise its high z-index
    // would cover the confirm modal.
    overlay.remove();
    if(opts.notesOnly&&!(await askConfirm(t('只保留这次导出的笔记'),t('这会清空底稿中已有的笔记、划线、书签和研读答案。恢复后设备上的其他笔记会消失，无法从这份文件找回。确定继续？'),t('继续导出')))){reopenMenuAfterDialog();return}
    try{
      say(t('导出为官方格式'),t('正在写入底稿…'),true);
      const result=await jwlExportToBase(file,opts,null);
      const name=`offline-library-notes-${new Date().toISOString().slice(0,10)}.jwlibrary`;
      download(result.blob,name);
      const r=result.report;
      modalReturnToMenu=true;
      say(t('导出完成'),`笔记 ${r.notes} 条（更新 ${r.updated} 条）、划线 ${r.highlights} 条、标签 ${r.tags} 个、书签 ${r.bookmarks} 个、研读答案 ${r.inputFields} 条。${r.unanchored?`\n有 ${r.unanchored} 条笔记缺少原文位置，已作为独立笔记保留。`:''}\n请在官方应用中先用测试设备恢复验证，不要直接覆盖唯一备份。`);
    }catch(err){
      modalReturnToMenu=true;
      say(t('导出失败'),err&&err.message||String(err));
      try{logDiag('error','导出官方格式失败',{message:err&&err.message||String(err)})}catch(e){}
    }
  };
  actions.append(cancel,go);box.appendChild(actions);
  overlay.appendChild(box);document.body.appendChild(overlay);
  overlay.addEventListener('click',e=>{if(e.target===overlay)closeDialog()});
  setTimeout(()=>{try{cancel.focus()}catch(e){}},0);
}

Object.assign(I18N.en,{
  '导入官方笔记':'Import official notes','导出为官方格式':'Export as official format',
  '正在读取备份…':'Reading the backup…','正在写入笔记…':'Writing notes…','正在写入底稿…':'Writing into the base backup…',
  '导入完成':'Import complete','导入失败':'Import failed','导出完成':'Export complete','导出失败':'Export failed',
  '研读答案':'Study answer','书签':'Bookmark',
  '必须选择一份由官方应用导出的完整备份作为底稿。导出只把本应用的笔记、标签、划线和书签叠加进去，底稿中已有的其他数据保持不动；恢复时请不要直接覆盖设备上的最新备份。':'Choose a complete backup exported by the official app as the base. Only this app’s notes, tags, highlights and bookmarks are overlaid; other data in the base stays untouched. When restoring, do not overwrite the newest backup on your device.',
  '笔记':'Notes','本应用的笔记正文和标题':'Note text and titles from this app','标签':'Tags','笔记上的标签；同名标签会复用':'Tags on notes; identical names are reused','划线':'Highlights','段落和经文划线':'Paragraph and verse highlights','本应用的书签（可选）':'Bookmarks from this app (optional)','导入的研读答案字段':'Imported study-answer fields',
  '只保留这次导出的笔记':'Keep only the notes from this export','会先清空底稿里已有的笔记、划线、书签和研读答案。恢复这份文件会删除设备上的其他笔记，风险很高。':'Clears existing notes, highlights, bookmarks and study answers in the base first. Restoring this file removes the other notes on the device — high risk.',
  '文件选择器不再按扩展名过滤；选中后会检查是否为有效的官方备份 ZIP。不支持带 userData.db-wal 的目录压缩包。导出的文件是官方明文格式，不受本应用的应用锁保护。':'The file picker no longer filters by extension; the selected file is checked for a valid official backup ZIP. Folder archives containing userData.db-wal are not supported. The exported file uses the official plain-text format and is not protected by this app’s lock.',
  '选择底稿并导出':'Choose base and export','这会清空底稿中已有的笔记、划线、书签和研读答案。恢复后设备上的其他笔记会消失，无法从这份文件找回。确定继续？':'This clears existing notes, highlights, bookmarks and study answers in the base. After restoring, other notes on the device will be gone and cannot be recovered from this file. Continue?','继续导出':'Export anyway',
  '官方 · 研读答案':'Official · study answer','官方 · 未匹配原文':'Official · source not found','官方 · 媒体':'Official · media','官方 · 出版物':'Official · publication','官方 · 经文':'Official · verse','官方 · 段落':'Official · paragraph','官方 · 独立':'Official · independent'
});
Object.assign(I18N.ja,{
  '导入官方笔记':'公式のメモを読み込む','导出为官方格式':'公式形式で書き出す',
  '正在读取备份…':'バックアップを読み込んでいます…','正在写入笔记…':'メモを書き込んでいます…','正在写入底稿…':'ベースに書き込んでいます…',
  '导入完成':'読み込み完了','导入失败':'読み込み失敗','导出完成':'書き出し完了','导出失败':'書き出し失敗',
  '研读答案':'研究の答え','书签':'ブックマーク',
  '笔记':'メモ','本应用的笔记正文和标题':'このアプリのメモ本文とタイトル','标签':'タグ','笔记上的标签；同名标签会复用':'メモのタグ。同じ名前のタグは再利用します','划线':'ハイライト','段落和经文划线':'段落と聖句のハイライト','本应用的书签（可选）':'このアプリのブックマーク（任意）','导入的研读答案字段':'読み込んだ研究の答え',
  '只保留这次导出的笔记':'この書き出しのメモだけを残す','会先清空底稿里已有的笔记、划线、书签和研读答案。恢复这份文件会删除设备上的其他笔记，风险很高。':'ベースにあるメモ・ハイライト・ブックマーク・研究の答えを先に消去します。このファイルを復元すると端末上の他のメモも消えるため、リスクが高い操作です。',
  '必须选择一份由官方应用导出的完整备份作为底稿。导出只把本应用的笔记、标签、划线和书签叠加进去，底稿中已有的其他数据保持不动；恢复时请不要直接覆盖设备上的最新备份。':'公式アプリが書き出した完全なバックアップをベースに選んでください。このアプリのメモ・タグ・ハイライト・ブックマークだけを重ね、ベースの他のデータは変更しません。復元するときは端末上の最新バックアップを上書きしないでください。',
  '文件选择器不再按扩展名过滤；选中后会检查是否为有效的官方备份 ZIP。不支持带 userData.db-wal 的目录压缩包。导出的文件是官方明文格式，不受本应用的应用锁保护。':'ファイル選択は拡張子で絞り込まなくなりました。選択後に有効な公式バックアップ ZIP か確認します。userData.db-wal を含むフォルダー圧縮には対応していません。書き出したファイルは公式の平文形式で、このアプリのロックでは保護されません。',
  '选择底稿并导出':'ベースを選んで書き出す','这会清空底稿中已有的笔记、划线、书签和研读答案。恢复后设备上的其他笔记会消失，无法从这份文件找回。确定继续？':'ベースにあるメモ・ハイライト・ブックマーク・研究の答えを消去します。復元すると端末上の他のメモは消え、このファイルからは復元できません。続けますか？','继续导出':'このまま書き出す',
  '官方 · 研读答案':'公式 · 研究の答え','官方 · 未匹配原文':'公式 · 原文なし','官方 · 媒体':'公式 · メディア','官方 · 出版物':'公式 · 出版物','官方 · 经文':'公式 · 聖句','官方 · 段落':'公式 · 段落','官方 · 独立':'公式 · 独立'
});
Object.assign(I18N.ko,{
  '导入官方笔记':'공식 노트 가져오기','导出为官方格式':'공식 형식으로 내보내기',
  '正在读取备份…':'백업을 읽는 중…','正在写入笔记…':'노트를 쓰는 중…','正在写入底稿…':'기준 백업에 쓰는 중…',
  '导入完成':'가져오기 완료','导入失败':'가져오기 실패','导出完成':'내보내기 완료','导出失败':'내보내기 실패',
  '研读答案':'연구 답변','书签':'책갈피',
  '笔记':'노트','本应用的笔记正文和标题':'이 앱의 노트 본문과 제목','标签':'태그','笔记上的标签；同名标签会复用':'노트의 태그. 같은 이름의 태그는 재사용합니다','划线':'형광펜','段落和经文划线':'단락과 성구 형광펜','本应用的书签（可选）':'이 앱의 책갈피(선택)','导入的研读答案字段':'가져온 연구 답변',
  '只保留这次导出的笔记':'이번에 내보낸 노트만 남기기','会先清空底稿里已有的笔记、划线、书签和研读答案。恢复这份文件会删除设备上的其他笔记，风险很高。':'기준 백업의 노트, 형광펜, 책갈피, 연구 답변을 먼저 지웁니다. 이 파일을 복원하면 기기의 다른 노트도 사라지므로 위험이 큽니다.',
  '必须选择一份由官方应用导出的完整备份作为底稿。导出只把本应用的笔记、标签、划线和书签叠加进去，底稿中已有的其他数据保持不动；恢复时请不要直接覆盖设备上的最新备份。':'공식 앱에서 내보낸 전체 백업을 기준으로 선택해야 합니다. 이 앱의 노트, 태그, 형광펜, 책갈피만 덮어쓰고 기준 백업의 다른 데이터는 그대로 둡니다. 복원할 때 기기의 최신 백업을 덮어쓰지 마십시오.',
  '文件选择器不再按扩展名过滤；选中后会检查是否为有效的官方备份 ZIP。不支持带 userData.db-wal 的目录压缩包。导出的文件是官方明文格式，不受本应用的应用锁保护。':'파일 선택기가 더 이상 확장자로 거르지 않습니다. 선택한 파일이 유효한 공식 백업 ZIP인지 확인합니다. userData.db-wal이 포함된 폴더 압축은 지원하지 않습니다. 내보낸 파일은 공식 일반 텍스트 형식이며 이 앱의 잠금으로 보호되지 않습니다.',
  '选择底稿并导出':'기준 선택 후 내보내기','这会清空底稿中已有的笔记、划线、书签和研读答案。恢复后设备上的其他笔记会消失，无法从这份文件找回。确定继续？':'기준 백업의 노트, 형광펜, 책갈피, 연구 답변을 지웁니다. 복원하면 기기의 다른 노트가 사라지고 이 파일로 되돌릴 수 없습니다. 계속할까요?','继续导出':'그대로 내보내기',
  '官方 · 研读答案':'공식 · 연구 답변','官方 · 未匹配原文':'공식 · 원문 없음','官方 · 媒体':'공식 · 미디어','官方 · 出版物':'공식 · 출판물','官方 · 经文':'공식 · 성구','官方 · 段落':'공식 · 단락','官方 · 独立':'공식 · 독립'
});
Object.assign(I18N.en,{
  '播放列表':'Playlists','个':'items','个条目':'items','未命名条目':'Untitled item','媒体':'Media','音频':'Audio','视频':'Video','文档':'Document','书卷':'Book','轨道':'Track','文件未导入':'File not imported','经文':'Verses','这个播放列表还没有条目。':'This playlist has no items yet.','媒体文件尚未导入；播放列表和关联位置已保留。':'Media files are not imported yet; the playlist and its location links are kept.'
});
Object.assign(I18N.ja,{
  '播放列表':'プレイリスト','个':'件','个条目':'件','未命名条目':'無題の項目','媒体':'メディア','音频':'音声','视频':'動画','文档':'文書','书卷':'書','轨道':'トラック','文件未导入':'ファイル未読み込み','经文':'聖句','这个播放列表还没有条目。':'このプレイリストにはまだ項目がありません。','媒体文件尚未导入；播放列表和关联位置已保留。':'メディアファイルはまだ読み込まれていません。プレイリストと関連位置は保存されています。'
});
Object.assign(I18N.ko,{
  '播放列表':'재생목록','个':'개','个条目':'개 항목','未命名条目':'제목 없는 항목','媒体':'미디어','音频':'오디오','视频':'동영상','文档':'문서','书卷':'책','轨道':'트랙','文件未导入':'파일을 가져오지 않음','经文':'성구','这个播放列表还没有条目。':'이 재생목록에는 아직 항목이 없습니다.','媒体文件尚未导入；播放列表和关联位置已保留。':'미디어 파일은 아직 가져오지 않았습니다. 재생목록과 연결 위치는 보존됩니다.'
});
try{window.__offlineLibrarySync={jwlWordSpans,jwlTokenRange,jwlTokensToRange,jwlParseTime,jwlIsoDate,jwlStableGuid,jwlNaturalLocation,jwlLocationKey,jwlColorFromIndex,jwlColorIndex,jwlUuidBytes,jwlBuildArchive,jwlZipDirectory,jwlLocationForNote,jwlNoteBlock,jwlOfficialKeySymbol,jwlBookSymbols,jwlResolveLocation,jwlImportFile,jwlExportToBase,jwlReadArchive,jwlDebugState:async()=>({notes:(await getAllUser('notes')).length,tags:(await getAllUser('tags')).length,highlights:(await getAllUser('highlights')).length,books:(await allBooks()).length})};}catch(e){}
