// Read a large SQLite database straight from a ZIP member without ever holding
// the whole file in one ArrayBuffer. Pages are fetched on demand from either a
// Blob (STORED member) or a temporary IndexedDB chunk store (DEFLATE member),
// so a 191MB database costs a few cached pages instead of 191MB of JS heap.
//
// Only the SQL shapes this app actually uses are supported: full table scans,
// simple column lists, equality/BETWEEN filters, ORDER BY one column and LIMIT.
// Anything else throws, and callers fall back to sql.js.

const SQLITE_TEMP_DB='OfflineJwLibrarySqliteTemp';
const SQLITE_TEMP_STORE='chunks';
const SQLITE_STREAM_CHUNK=8*1024*1024;
const SQLITE_STREAM_BATCH=4;
// Cache sizes come from the adaptive budget (00-memory.js) instead of fixed
// counts: a phone that is already under pressure keeps one 8MB chunk, while a
// roomy desktop may keep three. The database itself still streams either way.
function sqliteStreamLimits(){
  try{
    const b=memoryBudget();
    return {
      chunkCache:Math.max(1,Math.min(4,Number(b.streamChunkCache)||1)),
      pageCacheBytes:Math.max(256*1024,Number(b.streamPageCacheBytes)||1024*1024),
      dbStreamBytes:Math.max(48*1024*1024,Number(b.dbStreamBytes)||64*1024*1024)
    };
  }catch(e){return {chunkCache:2,pageCacheBytes:2*1024*1024,dbStreamBytes:96*1024*1024}}
}

function sqliteU16(b,o){return (b[o]<<8)|b[o+1]}
function sqliteBE16(b,o){return sqliteU16(b,o)}
function sqliteU32(b,o){return ((b[o]<<24)|(b[o+1]<<16)|(b[o+2]<<8)|b[o+3])>>>0}
function sqliteVarint(b,o){
  let v=0,off=o;
  for(let i=0;i<9;i++){
    const c=b[off++];
    if(i===8){v=v*256+c;break}
    v=v*128+(c&0x7f);
    if(!(c&0x80))break;
  }
  return [v,off];
}
function sqliteQuotedName(s){
  s=String(s||'').trim();
  if(!s)return '';
  if(s[0]==='"'||s[0]==='`'){
    const q=s[0];let out='';
    for(let i=1;i<s.length;i++){
      if(s[i]===q){if(s[i+1]===q){out+=q;i++}else break}
      else out+=s[i];
    }
    return out;
  }
  if(s[0]==='['){const e=s.indexOf(']');return e>0?s.slice(1,e):s.slice(1)}
  return s.split(/\s+/)[0];
}
function sqliteSplitTop(s,sep){
  const out=[];let depth=0,quote='',start=0;
  for(let i=0;i<s.length;i++){
    const c=s[i];
    if(quote){
      if(c===quote){if(s[i+1]===quote)i++;else quote=''}
      continue;
    }
    if(c==='"'||c==="'"||c==='`'){quote=c;continue}
    if(c==='['){quote=']';continue}
    if(c==='('){depth++;continue}
    if(c===')'){depth--;continue}
    if(c===sep&&depth===0){out.push(s.slice(start,i));start=i+1}
  }
  out.push(s.slice(start));
  return out;
}
function sqliteFirstToken(s){
  s=String(s||'').trim();
  if(!s)return ['',''];
  if(s[0]==='"'||s[0]==='`'){
    const q=s[0];let i=1;
    for(;i<s.length;i++){
      if(s[i]===q){if(s[i+1]===q)i++;else{i++;break}}
    }
    return [sqliteQuotedName(s.slice(0,i)),s.slice(i).trim()];
  }
  if(s[0]==='['){const e=s.indexOf(']');return [s.slice(1,e),s.slice(e+1).trim()]}
  const m=/^([^\s]+)([\s\S]*)$/.exec(s);
  return m?[m[1],m[2].trim()]:[s,''];
}
function sqliteParseCreateTable(sql){
  if(!sql)return [];
  const open=String(sql).indexOf('('),close=String(sql).lastIndexOf(')');
  if(open<0||close<=open)return [];
  const cols=[];
  for(let def of sqliteSplitTop(String(sql).slice(open+1,close),',')){
    def=def.trim();
    if(!def||/^(CONSTRAINT|PRIMARY|UNIQUE|CHECK|FOREIGN)\b/i.test(def))continue;
    const [name,rest]=sqliteFirstToken(def);
    if(!name)continue;
    const type=sqliteFirstToken(rest)[0]||'';
    const pk=/\bPRIMARY\s+KEY\b/i.test(rest);
    const rowidAlias=/^INTEGER\b/i.test(type)&&pk&&!/\bDESC\b/i.test(rest);
    cols.push({name,type,pk,rowidAlias});
  }
  return cols;
}

let sqliteTempDbPromise=null;
function openSqliteTempDb(){
  if(sqliteTempDbPromise)return sqliteTempDbPromise;
  sqliteTempDbPromise=new Promise((res,rej)=>{
    let settled=false;
    const fail=e=>{if(settled)return;settled=true;sqliteTempDbPromise=null;rej(e)};
    const open=version=>{
      let req=null;
      try{req=version?indexedDB.open(SQLITE_TEMP_DB,version):indexedDB.open(SQLITE_TEMP_DB)}catch(e){fail(e);return}
      req.onupgradeneeded=()=>{
        const d=req.result;
        try{if(!d.objectStoreNames.contains(SQLITE_TEMP_STORE))d.createObjectStore(SQLITE_TEMP_STORE,{keyPath:'id'})}catch(e){}
      };
      req.onsuccess=()=>{
        const d=req.result;
        if(d.objectStoreNames.contains(SQLITE_TEMP_STORE)){
          if(settled){try{d.close()}catch(e){};return}
          settled=true;res(d);return;
        }
        // An interrupted earlier upgrade can leave a version-1 database with
        // no object store. Bump the version once so onupgradeneeded runs.
        const next=d.version+1;
        try{d.close()}catch(e){}
        open(next);
      };
      req.onerror=()=>fail(req.error||new Error('无法打开临时数据库'));
      req.onblocked=()=>fail(new Error('临时数据库被其他页面占用'));
    };
    open(0);
  });
  return sqliteTempDbPromise;
}
function sqliteChunkKey(session,i){return session+':'+String(i).padStart(8,'0')}
async function sqliteTempPut(db,records){
  if(!records.length)return;
  await new Promise((res,rej)=>{
    const t=db.transaction(SQLITE_TEMP_STORE,'readwrite');
    const s=t.objectStore(SQLITE_TEMP_STORE);
    for(const r of records)s.put(r);
    t.oncomplete=res;
    t.onerror=()=>rej(t.error);
    t.onabort=()=>rej(t.error||new Error('临时数据库写入被中止'));
  });
}
async function sqliteTempGet(db,key){
  return new Promise((res,rej)=>{
    const t=db.transaction(SQLITE_TEMP_STORE,'readonly');
    const req=t.objectStore(SQLITE_TEMP_STORE).get(key);
    req.onsuccess=()=>res(req.result||null);
    req.onerror=()=>rej(req.error);
  });
}
async function sqliteTempCleanup(session){
  try{
    const db=await openSqliteTempDb();
    await new Promise((res,rej)=>{
      const t=db.transaction(SQLITE_TEMP_STORE,'readwrite');
      const s=t.objectStore(SQLITE_TEMP_STORE);
      const range=IDBKeyRange.bound(session+':',session+':\uffff');
      const req=s.openCursor(range);
      req.onsuccess=e=>{const c=e.target.result;if(!c){res();return}c.delete();c.continue()};
      req.onerror=()=>rej(req.error);
    });
  }catch(e){}
}
async function sqliteTempClearAll(db){
  try{
    await new Promise((res,rej)=>{
      const t=db.transaction(SQLITE_TEMP_STORE,'readwrite');
      const req=t.objectStore(SQLITE_TEMP_STORE).clear();
      req.onsuccess=()=>res();
      req.onerror=()=>rej(req.error);
      t.onabort=()=>rej(t.error||new Error('临时数据库清理被中止'));
    });
  }catch(e){}
}
async function clearSqliteTempStorage(){
  try{const db=await openSqliteTempDb();await sqliteTempClearAll(db)}catch(e){}
}

function sqliteBlobStore(blob,opts){
  const size=Number(blob.size||0);
  const cache=new Map();
  const maxChunks=Math.max(1,Number(opts&&opts.chunkCache)||sqliteStreamLimits().chunkCache);
  const unregister=typeof memoryRegisterTrimmer==='function'?memoryRegisterTrimmer(()=>cache.clear()):()=>{};
  const getChunk=async i=>{
    if(cache.has(i)){const v=cache.get(i);cache.delete(i);cache.set(i,v);return v}
    const off=i*SQLITE_STREAM_CHUNK;
    const v=new Uint8Array(await blob.slice(off,Math.min(off+SQLITE_STREAM_CHUNK,size)).arrayBuffer());
    cache.set(i,v);
    while(cache.size>maxChunks)cache.delete(cache.keys().next().value);
    return v;
  };
  return {
    size,
    async read(offset,length){
      const n=Math.max(0,Number(length)||0);
      if(!n)return new Uint8Array(0);
      const out=new Uint8Array(n);let pos=0,at=Number(offset)||0;
      while(pos<n){
        const ci=Math.floor(at/SQLITE_STREAM_CHUNK),co=at%SQLITE_STREAM_CHUNK;
        const chunk=await getChunk(ci);
        const take=Math.min(n-pos,chunk.length-co);
        if(take<=0)break;
        out.set(chunk.subarray(co,co+take),pos);
        pos+=take;at+=take;
      }
      return out;
    },
    async cleanup(){cache.clear();unregister()},
    release(){cache.clear();unregister()}
  };
}

async function inflateZipEntryToIdbStore(entry,session,onProgress,shouldAbort){
  const start=await readZipEntryDataOffset(entry);
  const compressed=entry.source.slice(start,start+entry.csize);
  const db=await openSqliteTempDb();
  await sqliteTempClearAll(db);
  let index=0,total=0,used=0,buf=new Uint8Array(SQLITE_STREAM_CHUNK),batch=[];
  const flushBatch=async()=>{if(!batch.length)return;const r=batch;batch=[];await sqliteTempPut(db,r)};
  const storeBuffer=async(size)=>{
    const blob=new Blob([buf.subarray(0,size)]);
    batch.push({id:sqliteChunkKey(session,index),session,i:index,blob});
    index++;total+=size;used=0;buf=new Uint8Array(SQLITE_STREAM_CHUNK);
    if(batch.length>=SQLITE_STREAM_BATCH)await flushBatch();
  };
  const append=async(u8)=>{
    let off=0;
    while(off<u8.length){
      const n=Math.min(SQLITE_STREAM_CHUNK-used,u8.length-off);
      buf.set(u8.subarray(off,off+n),used);
      used+=n;off+=n;
      if(used===SQLITE_STREAM_CHUNK)await storeBuffer(SQLITE_STREAM_CHUNK);
    }
  };
  let nativeError=null;
  if(typeof DecompressionStream==='function'){
    try{
      const reader=compressed.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      for(;;){if(shouldAbort&&shouldAbort())throw importCancelledError();const r=await reader.read();if(r.done)break;await append(r.value)}
    }catch(e){nativeError=e;index=0;total=0;used=0;buf=new Uint8Array(SQLITE_STREAM_CHUNK);batch=[]}
  }
  if(nativeError||typeof DecompressionStream!=='function'){
    const p=window.pako;
    if(!p||typeof p.Inflate!=='function')throw nativeError||new Error('内置压缩组件未能加载。');
    const pending=[];
    const inflator=new p.Inflate({raw:true,chunkSize:SQLITE_STREAM_CHUNK});
    inflator.onData=chunk=>pending.push(chunk);
    const drain=async()=>{while(pending.length){const c=pending.shift();await append(c)}};
    try{
      const reader=compressed.stream().getReader();
      for(;;){if(shouldAbort&&shouldAbort())throw importCancelledError();const r=await reader.read();if(r.done)break;inflator.push(r.value,false);await drain()}
      inflator.push(new Uint8Array(0),true);await drain();
    }catch(e){throw nativeError||e}
  }
  if(used)await storeBuffer(used);
  await flushBatch();
  const cache=new Map();
  const maxChunks=sqliteStreamLimits().chunkCache;
  const unregister=typeof memoryRegisterTrimmer==='function'?memoryRegisterTrimmer(()=>cache.clear()):()=>{};
  const readChunk=async(i)=>{
    if(cache.has(i)){const v=cache.get(i);cache.delete(i);cache.set(i,v);return v}
    const rec=await sqliteTempGet(db,sqliteChunkKey(session,i));
    if(!rec)throw new Error('临时数据库分块缺失');
    const v=new Uint8Array(await rec.blob.arrayBuffer());
    cache.set(i,v);
    while(cache.size>maxChunks)cache.delete(cache.keys().next().value);
    return v;
  };
  return {
    size:total,
    async read(offset,length){
      const n=Math.max(0,Number(length)||0);
      if(!n)return new Uint8Array(0);
      const out=new Uint8Array(n);let pos=0,at=Number(offset)||0;
      while(pos<n){
        const ci=Math.floor(at/SQLITE_STREAM_CHUNK),co=at%SQLITE_STREAM_CHUNK;
        const chunk=await readChunk(ci);
        const take=Math.min(n-pos,chunk.length-co);
        if(take<=0)break;
        out.set(chunk.subarray(co,co+take),pos);
        pos+=take;at+=take;
      }
      return out;
    },
    async cleanup(){cache.clear();unregister();await sqliteTempCleanup(session)},
    release(){cache.clear();unregister()}
  };
}

async function openStreamingSqlite(source){
  const limits=sqliteStreamLimits();
  const store=source&&typeof source.read==='function'?source:sqliteBlobStore(source,limits);
  const head=await store.read(0,100);
  if(head.length<100||String.fromCharCode(...head.subarray(0,15))!=='SQLite format 3')throw new Error('不是有效的 SQLite 数据库');
  const raw=sqliteBE16(head,16);
  const pageSize=raw===1?65536:raw;
  if(pageSize<512||pageSize>65536||(pageSize&(pageSize-1)))throw new Error('SQLite 页大小不可用');
  const reserved=Number(head[20]||0);
  const usable=pageSize-reserved;
  const encoding=Number(head[56]||1);
  let decoder=null;
  try{decoder=new TextDecoder(encoding===2?'utf-16le':encoding===3?'utf-16be':'utf-8')}catch(e){decoder=new TextDecoder('utf-8')}
  const pageCache=new Map();
  let pageCacheBytes=0,pageLimit=limits.pageCacheBytes;
  const unregister=typeof memoryRegisterTrimmer==='function'?memoryRegisterTrimmer(()=>{pageCache.clear();pageCacheBytes=0}):()=>{};
  const tables=new Map();
  const db={
    stream:true,
    pageSize,
    async close(){
      pageCache.clear();pageCacheBytes=0;unregister();
      // Release the chunk store's cache and its global trim hook too, or a
      // closed reader would keep its 8 MB chunks reachable forever.
      try{if(store.release)store.release()}catch(e){}
    },
    trimCaches(){pageCache.clear();pageCacheBytes=0},
    async cleanup(){await store.cleanup()},
    rows,
    execAsync,
    prepareAsync,rowById,rangeById,
    tableNames,
    columnNames(table){const t=tables.get(String(table));return t?t.columns.map(c=>c.name):[]}
  };
  async function leafForRowid(root,target){
    let pageNo=Number(root)||1;const stack=[];
    for(;;){
      const page=await getPage(pageNo);const hdr=pageNo===1?100:0;const type=page[hdr];
      if(type===0x0d)return {pageNo,page,stack};
      if(type!==0x05)return null;
      const count=sqliteU16(page,hdr+3);
      let child=sqliteU32(page,hdr+8),chosen=count;
      for(let i=0;i<count;i++){
        const cell=sqliteU16(page,hdr+12+i*2);
        const key=sqliteVarint(page,cell+4)[0];
        if(target<=key){child=sqliteU32(page,cell);chosen=i;break}
      }
      stack.push({pageNo,index:chosen,count});
      pageNo=child;
    }
  }
  async function advanceLeaf(stack){
    while(stack.length){
      const top=stack[stack.length-1];
      const page=await getPage(top.pageNo);const hdr=top.pageNo===1?100:0;
      const next=top.index+1;
      if(next>top.count){stack.pop();continue}
      let child=next<top.count?sqliteU32(page,sqliteU16(page,hdr+12+next*2)):sqliteU32(page,hdr+8);
      top.index=next;
      for(;;){
        const pg=await getPage(child);const h=child===1?100:0;const typ=pg[h];
        if(typ===0x0d)return {pageNo:child,page:pg,stack};
        if(typ!==0x05)return null;
        const cnt=sqliteU16(pg,h+3);
        const c0=cnt?sqliteU16(pg,h+12):0;
        const child2=cnt?sqliteU32(pg,c0):sqliteU32(pg,h+8);
        stack.push({pageNo:child,index:0,count:cnt});
        child=child2;
      }
    }
    return null;
  }
  // Walk the table B-tree directly to a rowid instead of decoding every row.
  // A scripture link knows the chapter's BibleChapterId (INTEGER PRIMARY KEY),
  // so this turns a whole-Bible table scan into a short tree descent.
  async function readRowRange(root,start,end,limit){
    let leaf=await leafForRowid(root,start);const out=[];
    while(leaf){
      const hdr=leaf.pageNo===1?100:0,count=sqliteU16(leaf.page,hdr+3);
      for(let i=0;i<count;i++){
        const cell=sqliteU16(leaf.page,hdr+8+i*2);
        const [size,p1]=sqliteVarint(leaf.page,cell);
        const [rid,p2]=sqliteVarint(leaf.page,p1);
        if(rid<start)continue;
        if(rid>end)return out;
        out.push({rowid:rid,payload:await readPayload(leaf.page,p2,size,'table')});
        if(limit&&out.length>=limit)return out;
      }
      leaf=await advanceLeaf(leaf.stack);
    }
    return out;
  }
  function rowidAliasColumn(schema,name){
    return schema.columns.find(c=>c.name.toLowerCase()===String(name).toLowerCase()&&c.rowidAlias)||null;
  }
  async function rowById(table,name,id){
    const schema=schemaFor(table),col=rowidAliasColumn(schema,name),target=Number(id);
    if(!col||!Number.isFinite(target))return null;
    const rows=await readRowRange(schema.rootpage,target,target,1);
    if(!rows.length)return null;
    return rowObject(schema,rows[0].rowid,decodeRecord(rows[0].payload));
  }
  async function rangeById(table,name,first,last){
    const schema=schemaFor(table),col=rowidAliasColumn(schema,name);
    const start=Number(first),end=Number(last);
    if(!col||!Number.isFinite(start)||!Number.isFinite(end)||end<start)return [];
    const rows=await readRowRange(schema.rootpage,start,end,0);
    return rows.map(r=>rowObject(schema,r.rowid,decodeRecord(r.payload)));
  }
  async function getPage(n){
    const page=Number(n)||0;
    if(page<1)throw new Error('SQLite 页号无效');
    if(pageCache.has(page)){const v=pageCache.get(page);pageCache.delete(page);pageCache.set(page,v);return v}
    const bytes=await store.read((page-1)*pageSize,pageSize);
    pageCache.set(page,bytes);pageCacheBytes+=bytes.length;
    while(pageCacheBytes>pageLimit&&pageCache.size>1){
      const k=pageCache.keys().next().value;
      pageCacheBytes-=pageCache.get(k).length;
      pageCache.delete(k);
    }
    return bytes;
  }
  async function readPayload(page,off,size,leafKind){
    const maxLocal=leafKind==='table'?usable-35:Math.floor(((usable-12)*64)/255)-23;
    const minLocal=Math.floor(((usable-12)*32)/255)-23;
    let local=size;
    if(size>maxLocal){const k=minLocal+((size-minLocal)%(usable-4));local=k<=maxLocal?k:minLocal}
    const out=new Uint8Array(size);
    const first=Math.min(local,size);
    out.set(page.subarray(off,off+first),0);
    if(first<size){
      let ov=sqliteU32(page,off+local),pos=first;
      while(ov&&pos<size){
        const p=await getPage(ov);
        ov=sqliteU32(p,0);
        const n=Math.min(usable-4,size-pos);
        out.set(p.subarray(4,4+n),pos);
        pos+=n;
      }
      if(pos<size)throw new Error('SQLite 溢出页不完整');
    }
    return out;
  }
  async function* walk(root){
    const stack=[Number(root)||1];
    while(stack.length){
      const pageNo=stack.pop();
      const page=await getPage(pageNo);
      const hdr=pageNo===1?100:0;
      const type=page[hdr];
      if(type===0x0d||type===0x0a){
        const count=sqliteU16(page,hdr+3);
        for(let i=0;i<count;i++){
          const cell=sqliteU16(page,hdr+8+i*2);
          if(type===0x0d){
            const [size,p1]=sqliteVarint(page,cell);
            const [rowid,p2]=sqliteVarint(page,p1);
            yield {rowid,payload:await readPayload(page,p2,size,'table')};
          }else{
            const [size,p1]=sqliteVarint(page,cell);
            yield {rowid:null,payload:await readPayload(page,p1,size,'index')};
          }
        }
      }else if(type===0x05||type===0x02){
        const count=sqliteU16(page,hdr+3);
        const children=[];
        for(let i=0;i<count;i++)children.push(sqliteU32(page,sqliteU16(page,hdr+12+i*2)));
        children.push(sqliteU32(page,hdr+8));
        for(let i=children.length-1;i>=0;i--)stack.push(children[i]);
      }else throw new Error('未知的 SQLite 页类型');
    }
  }
  function decodeRecord(payload,skipBlobs){
    const [hsize,start]=sqliteVarint(payload,0);
    let p=start;const types=[];
    while(p<hsize){const [t,n]=sqliteVarint(payload,p);types.push(t);p=n}
    let body=hsize;const vals=[];
    for(const t of types){
      if(t===0){vals.push(null);continue}
      if(t>=1&&t<=6){
        let v=0;
        if(t===1)v=(payload[body]<<24)>>24;
        else if(t===2)v=(sqliteU16(payload,body)<<16)>>16;
        else if(t===3)v=((payload[body]<<24)|(payload[body+1]<<16)|(payload[body+2]<<8))>>8;
        else if(t===4)v=(payload[body]|(payload[body+1]<<8)|(payload[body+2]<<16)|(payload[body+3]<<24))|0;
        else if(t===5){
          const hi=(sqliteU16(payload,body)<<16)>>16,lo=sqliteU32(payload,body+2);
          v=hi*4294967296+lo;
        }else{
          const dv=new DataView(payload.buffer,payload.byteOffset+body,8);
          v=Number(dv.getBigInt64(0,false));
        }
        vals.push(v);body+=t===1?1:t===2?2:t===3?3:t===4?4:t===5?6:8;continue;
      }
      if(t===7){vals.push(new DataView(payload.buffer,payload.byteOffset+body,8).getFloat64(0,false));body+=8;continue}
      if(t===8){vals.push(0);continue}
      if(t===9){vals.push(1);continue}
      if(t>=12){
        const len=(t-12)>>1;
        // Parsing a source-backed book discards every body, so never allocate
        // the BLOB payload in the first place. Text columns are still decoded.
        if(skipBlobs&&t%2===0){body+=len;vals.push(len>0?{__skipBlob:len}:null);continue}
        const part=payload.slice(body,body+len);
        vals.push(t%2===0?part:decoder.decode(part));
        body+=len;continue;
      }
      vals.push(null);
    }
    return vals;
  }
  function rowObject(schema,rowid,vals){
    const obj={};
    for(let i=0;i<schema.columns.length;i++){
      const col=schema.columns[i];
      let v=vals[i];
      if(col.rowidAlias&&(v===null||v===undefined))v=rowid;
      obj[col.name]=v===undefined?null:v;
    }
    return obj;
  }
  function schemaFor(table){
    const schema=tables.get(String(table));
    if(!schema)throw new Error('没有这个表：'+table);
    return schema;
  }
  async function rows(table,opts){
    const schema=schemaFor(table),out=[],skipBlobs=!!(opts&&opts.skipBlobs),shouldAbort=opts&&opts.shouldAbort;
    let n=0;
    for await(const {rowid,payload} of walk(schema.rootpage)){
      if(shouldAbort&&(++n&63)===0&&shouldAbort())throw importCancelledError();
      out.push(rowObject(schema,rowid,decodeRecord(payload,skipBlobs)));
    }
    return out;
  }
  function tableNames(){return [...tables.keys()].sort()}
  function parseSelect(sql){
    const s=String(sql||'').trim();
    const m=/^select\s+([\s\S]+?)\s+from\s+("[^"]+"|`[^`]+`|\[[^\]]+\]|[A-Za-z0-9_]+)([\s\S]*)$/i.exec(s);
    if(!m)return null;
    const list=m[1].trim(),table=sqliteQuotedName(m[2]),rest=m[3]||'';
    let cols;
    if(list==='*')cols=null;
    else cols=sqliteSplitTop(list,',').map(x=>sqliteQuotedName(x));
    const wm=/\bwhere\s+([\s\S]+?)(?=\border\s+by\b|\blimit\b|$)/i.exec(rest);
    const om=/\border\s+by\s+([\s\S]+?)(?=\blimit\b|$)/i.exec(rest);
    const lm=/\blimit\s+(\d+)/i.exec(rest);
    return {table,cols,where:wm?wm[1].trim():'',order:om?om[1].trim():'',limit:lm?Number(lm[1]):0};
  }
  function columnIndex(schema,name){
    const n=String(name||'').replace(/^["`\[]|["`\]]$/g,'');
    return schema.columns.findIndex(c=>c.name.toLowerCase()===n.toLowerCase());
  }
  function parseWhere(sql){
    if(!sql)return [];
    const between=/^(.+?)\s+between\s+\?\s+and\s+\?$/i.exec(sql.trim());
    if(between)return [{col:between[1],op:'between',n:2}];
    return sql.split(/\s+and\s+/i).map(x=>x.trim()).filter(Boolean).map(cond=>{
      let m=/^cast\((.+?)\s+as\s+text\)\s*=\s*\?$/i.exec(cond);
      if(m)return {col:m[1],op:'text=',n:1};
      m=/^(.+?)\s*=\s*\?$/.exec(cond);
      if(m)return {col:m[1],op:'=',n:1};
      m=/^(.+?)\s*=\s*'([^']*)'$/.exec(cond);
      if(m)return {col:m[1],op:'=',value:m[2]};
      return null;
    }).filter(Boolean);
  }
  async function* queryRows(q,params){
    const schema=schemaFor(q.table);
    const conditions=parseWhere(q.where);
    let p=0;
    const tests=conditions.map(c=>{
      const idx=columnIndex(schema,c.col);
      if(idx<0)return ()=>false;
      if(c.op==='between'){const a=params[p++],b=params[p++];return v=>Number(v)>=Number(a)&&Number(v)<=Number(b)}
      const val=c.value!==undefined?c.value:params[p++];
      if(c.op==='text=')return v=>String(v)===String(val);
      return v=>v===val||String(v)===String(val);
    });
    const picked=q.cols?q.cols.map(name=>columnIndex(schema,name)):schema.columns.map((_,i)=>i);
    if(picked.some(i=>i<0))throw new Error('查询列不存在');
    const order=q.order?columnIndex(schema,sqliteQuotedName(q.order)):-1;
    const out=order>=0?[]:null;
    let count=0;
    for await(const {rowid,payload} of walk(schema.rootpage)){
      const vals=decodeRecord(payload);
      if(tests.length&&!tests.every((t,i)=>{
        const idx=columnIndex(schema,conditions[i].col);
        return idx>=0&&t(vals[idx]===null&&schema.columns[idx].rowidAlias?rowid:vals[idx]);
      }))continue;
      const obj={};
      if(q.cols)for(let i=0;i<q.cols.length;i++){const idx=picked[i];obj[q.cols[i]]=vals[idx]===null&&schema.columns[idx].rowidAlias?rowid:vals[idx]}
      else for(let i=0;i<schema.columns.length;i++){obj[schema.columns[i].name]=vals[i]===null&&schema.columns[i].rowidAlias?rowid:vals[i]}
      if(out){out.push(obj);continue}
      yield obj;
      count++;
      if(q.limit&&count>=q.limit)return;
    }
    if(out){
      const key=q.cols?q.cols[0]:schema.columns[0].name;
      out.sort((a,b)=>{const x=a[key],y=b[key];return x<y?-1:x>y?1:0});
      for(let i=0;i<out.length;i++){if(q.limit&&i>=q.limit)break;yield out[i]}
    }
  }
  async function prepareAsync(sql){
    const q=parseSelect(sql);
    if(!q)throw new Error('不支持的 SQL');
    let params=[],started=false,iter=null,current=null;
    return {
      bind(p){params=Array.isArray(p)?p:[]},
      async step(){
        if(!started){started=true;iter=queryRows(q,params)}
        const r=await iter.next();
        if(r.done){current=null;return false}
        current=r.value;return true;
      },
      getAsObject(){return current||{}},
      free(){current=null;iter=null}
    };
  }
  async function execAsync(sql){
    const s=String(sql||'').trim();
    let m=/^pragma\s+table_info\s*\(\s*("[^"]+"|`[^`]+`|\[[^\]]+\]|[A-Za-z0-9_]+)\s*\)$/i.exec(s);
    if(m){
      const schema=schemaFor(sqliteQuotedName(m[1]));
      return [{columns:['cid','name','type','notnull','dflt_value','pk'],values:schema.columns.map((c,i)=>[i,c.name,c.type,0,null,c.pk?1:0])}];
    }
    if(/^select\s+name\s+from\s+sqlite_master\s+where\s+type\s*=\s*'table'/i.test(s)){
      return [{columns:['name'],values:tableNames().map(n=>[n])}];
    }
    const q=parseSelect(s);
    if(!q)throw new Error('不支持的 SQL');
    const stmt=await prepareAsync(s);
    const list=[];
    while(await stmt.step())list.push(stmt.getAsObject());
    stmt.free();
    const cols=q.cols||schemaFor(q.table).columns.map(c=>c.name);
    return [{columns:cols,values:list.map(o=>cols.map(c=>o[c]))}];
  }
  // Load sqlite_master (page 1). Its record layout is fixed, so this works
  // before the rest of the schema is known.
  for await(const {payload} of walk(1)){
    const v=decodeRecord(payload);
    if(String(v[0])!=='table')continue;
    const name=String(v[1]||'');
    if(!name||!/^\d+$/.test(String(v[3])))continue;
    tables.set(name,{name,rootpage:Number(v[3]),columns:sqliteParseCreateTable(v[4])});
  }
  if(!tables.size)throw new Error('SQLite 架构为空');
  return db;
}

async function openJwpubDbStream(entry,session,onProgress,shouldAbort){
  const raw=entry&&entry.zip?entry.zip:entry;
  if(!raw)throw new Error('缺少数据库条目');
  const started=Date.now();
  const usize=Number(raw.usize||0);
  if(usize>JWPUB_MAX_DB_BYTES)throw new Error(`数据库过大：解压后约 ${pubSizeMb(usize)} MB，超过当前版本上限 ${pubSizeMb(JWPUB_MAX_DB_BYTES)} MB。`);
  if(raw.method===0){
    const blob=await readZipEntryBlob(raw);
    const db=await openStreamingSqlite(sqliteBlobStore(blob));
    db.streamCache='memory';db.inflateMode='stored';db.openMs=Date.now()-started;
    return db;
  }
  if(onProgress)onProgress('正在流式解压数据库…');
  // Phones with enough memory read the decompressed database from chunked
  // Blobs directly; this avoids writing and re-reading 200MB through
  // IndexedDB. Chunks are separate Blobs, never one huge ArrayBuffer.
  if(usize<=sqliteStreamLimits().dbStreamBytes){
    try{
      const blob=await inflateZipEntryToBlob(raw,onProgress,shouldAbort);
      const db=await openStreamingSqlite(sqliteBlobStore(blob));
      db.streamCache='memory';db.inflateMode=typeof DecompressionStream==='function'?'native':'pako';db.openMs=Date.now()-started;
      return db;
    }catch(e){
      logDiag('warn','内存分块读取失败，改用临时分块',{message:e&&e.message||String(e)});
    }
  }
  let store=null;
  try{
    store=await inflateZipEntryToIdbStore(raw,session,onProgress,shouldAbort);
  }catch(e){
    const msg=String(e&&e.message||e||'');
    try{await sqliteTempCleanup(session)}catch(_e){}
    if(/quota|storage|空间|磁盘|full/i.test(msg))throw e;
    logDiag('warn','临时分块存储失败，改用内存分块',{message:msg});
    const blob=await inflateZipEntryToBlob(raw,onProgress,shouldAbort);
    const db=await openStreamingSqlite(sqliteBlobStore(blob));
    db.streamCache='memory';db.inflateMode=typeof DecompressionStream==='function'?'native':'pako';db.openMs=Date.now()-started;
    return db;
  }
  try{
    const db=await openStreamingSqlite(store);
    const close=db.close;
    db.close=async()=>{try{await close()}finally{await store.cleanup()}};
    db.streamCache='indexeddb';db.inflateMode=typeof DecompressionStream==='function'?'native':'pako';db.openMs=Date.now()-started;
    return db;
  }catch(e){
    await store.cleanup();
    throw e;
  }
}

async function dbRowsAsync(db,table,opts){return db&&db.stream?db.rows(table,opts):rows(db,table)}
// -1 when the value was read normally; otherwise the skipped BLOB byte length.
function skippedBlobLen(v){return v&&typeof v==='object'&&v.__skipBlob!==undefined?Number(v.__skipBlob):-1}
async function dbTableNamesAsync(db){
  if(db&&db.stream)return db.tableNames();
  try{const q=db.exec("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name");return q.length?q[0].values.map(r=>String(r[0])):[]}catch(e){return []}
}
async function dbPrepareAsync(db,sql){
  if(db&&db.stream)return db.prepareAsync(sql);
  const stmt=db.prepare(sql);
  return {
    bind(p){try{stmt.bind(p)}catch(e){}},
    async step(){return stmt.step()},
    getAsObject(){return stmt.getAsObject()},
    free(){stmt.free()}
  };
}
