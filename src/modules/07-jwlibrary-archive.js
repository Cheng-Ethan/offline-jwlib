// ZIP central-directory copying and the small sql.js helpers used by official
// .jwlibrary import/export.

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
