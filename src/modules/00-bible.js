// Bible chapter store: one encrypted asset per chapter, a small in-memory
// cache, and the one-time split/repair migration.
// A Bible's verse/chapter bodies are split into one small asset per chapter.
// Opening a scripture then reads only the few KB of that chapter instead of the
// whole Bible, no matter how rare the chapter is.
const BIBLE_CHAPTER_PREFIX='bible/chapter/';
const BIBLE_CHAPTER_MEM_MAX=8;
const bibleChapterMemCache=new Map();

function bibleChapterAssetName(book,chapter){return `${BIBLE_CHAPTER_PREFIX}${Number(book)}:${Number(chapter)}`}

function isBibleChapterAsset(name){return String(name||'').startsWith(BIBLE_CHAPTER_PREFIX)}

async function mapLimit(items,limit,fn){
  const out=new Array(items.length);let next=0;
  const workers=Array.from({length:Math.min(Math.max(1,limit),items.length)},async()=>{
    while(true){const i=next++;if(i>=items.length)return;out[i]=await fn(items[i],i)}
  });
  await Promise.all(workers);
  return out;
}

function packBibleChapterBlob(rec){
  const payload={
    book:Number(rec.book),chapter:Number(rec.chapter),firstVerseId:Number(rec.firstVerseId||0),lastVerseId:Number(rec.lastVerseId||0),
    chapterContent:rec.chapterContent?toB64(rec.chapterContent):'',
    verses:(rec.verses||[]).map(v=>({id:Number(v.id)||0,label:String(v.label||''),content:v.content?toB64(v.content):''}))
  };
  return new Blob([JSON.stringify(payload)],{type:'application/json'});
}

function buildBibleChapterRecords(bookId,gen,data){
  const verseRows=data&&data.verseRows||[],chapterRows=data&&data.chapterRows||[];
  const chapters=data&&data.chapters||{};
  const keys=new Set(Object.keys(chapters));
  for(const row of chapterRows)keys.add(`${Number(row.book)}:${Number(row.chapter)}`);
  for(const key of Object.keys(data&&data.chapterIndex||{}))keys.add(key);
  const records=[];let bodyBytes=0;
  for(const key of keys){
    const parts=String(key).split(':'),book=Number(parts[0]),chapter=Number(parts[1]);
    if(!book||!chapter)continue;
    const ch=chapters[key]||{};
    const ci=data&&data.chapterIndex?data.chapterIndex[key]:undefined;
    const crow=ci!==undefined?chapterRows[ci]:null;
    const first=Number(ch.firstVerseId??(crow&&crow.firstVerseId)??0);
    const last=Number(ch.lastVerseId??(crow&&crow.lastVerseId)??0);
    const verses=[];
    if(first&&last&&last>=first&&last-first<=1000){
      for(let id=first;id<=last;id++){
        const ri=data&&data.verseIndex?data.verseIndex[id]:undefined;
        const row=ri===undefined?null:verseRows[ri];
        if(!row)continue;
        const content=bytes(row.content);
        if(content)bodyBytes+=content.byteLength;
        verses.push({id:Number(row.id!==undefined?row.id:id),label:String(row.label||''),content});
      }
    }
    const chapterContent=bytes(crow&&crow.content);
    if(chapterContent)bodyBytes+=chapterContent.byteLength;
    records.push({bookId,gen,book,chapter,firstVerseId:first,lastVerseId:last,chapterContent,verses});
  }
  return {records,bodyBytes};
}

function stripBibleDataForAux(data,bodyBytes){
  return {
    ...data,
    verseRows:(data.verseRows||[]).map(v=>({id:v.id,label:v.label})),
    chapterRows:(data.chapterRows||[]).map(c=>({book:c.book,chapter:c.chapter,firstVerseId:c.firstVerseId,lastVerseId:c.lastVerseId})),
    split:true,
    bibleBodyBytes:Number(bodyBytes||0)
  };
}

async function bibleChapterPayload(bookId,gen,data,book,chapter){
  book=Number(book);chapter=Number(chapter);
  if(!book||!chapter)return {chapterContent:null,verses:[]};
  if(data&&data.split){
    const cacheKey=`${bookId}:${gen}:${book}:${chapter}`;
    const cached=bibleChapterMemCache.get(cacheKey);
    if(cached){bibleChapterMemCache.delete(cacheKey);bibleChapterMemCache.set(cacheKey,cached);return cached}
    let rec=null;try{rec=await getBookAsset(bookId,gen,bibleChapterAssetName(book,chapter))}catch(e){}
    if(rec&&rec.blob){
      try{
        const raw=typeof rec.blob.text==='function'?await rec.blob.text():new TextDecoder().decode(await rec.blob.arrayBuffer());
        const j=JSON.parse(raw);
        const payload={chapterContent:j.chapterContent?fromB64(j.chapterContent):null,verses:(j.verses||[]).map(v=>({id:Number(v.id)||0,label:String(v.label||''),content:v.content?fromB64(v.content):null}))};
        bibleChapterMemCache.set(cacheKey,payload);
        while(bibleChapterMemCache.size>BIBLE_CHAPTER_MEM_MAX)bibleChapterMemCache.delete(bibleChapterMemCache.keys().next().value);
        return payload;
      }catch(e){logDiag('warn','读取圣经章节缓存失败',{bookId,book,chapter,message:e&&e.message||String(e)})}
    }
    return {chapterContent:null,verses:[]};
  }
  const key=`${book}:${chapter}`;
  const ch=data&&data.chapters?data.chapters[key]:null;
  const first=Number(ch&&ch.firstVerseId),last=Number(ch&&ch.lastVerseId);
  const verses=[];
  if(Number.isFinite(first)&&Number.isFinite(last)){
    for(let id=first;id<=last;id++){
      const ri=data&&data.verseIndex?data.verseIndex[id]:undefined;
      const row=ri===undefined?null:data.verseRows?.[ri];
      if(!row)continue;
      verses.push({id:Number(row.id!==undefined?row.id:id),label:String(row.label||''),content:bytes(row.content)});
    }
  }
  const ci=data&&data.chapterIndex?data.chapterIndex[key]:undefined;
  const crow=ci!==undefined?data.chapterRows?.[ci]:null;
  return {chapterContent:bytes(crow&&crow.content),verses};
}

// Decrypted chapters are kept for the current session so a second click on the
// same chapter does not decrypt it again (important when WebCrypto is absent
// and the app has to use the slower JS AES fallback).
const BIBLE_TEXT_CACHE_MAX=8;
const bibleTextCache=new Map();

function bibleTextCacheKey(bookId,gen,book,chapter){return `${bookId}:${gen}:${book}:${chapter}`}

function bibleTextCacheGet(bookId,gen,book,chapter){
  const key=bibleTextCacheKey(bookId,gen,book,chapter);
  const hit=bibleTextCache.get(key);
  if(hit){bibleTextCache.delete(key);bibleTextCache.set(key,hit)}
  return hit||null;
}

function bibleTextCacheSet(bookId,gen,book,chapter,value){
  const key=bibleTextCacheKey(bookId,gen,book,chapter);
  bibleTextCache.delete(key);bibleTextCache.set(key,value);
  while(bibleTextCache.size>BIBLE_TEXT_CACHE_MAX)bibleTextCache.delete(bibleTextCache.keys().next().value);
}

async function bibleCacheStatus(meta){
  if(!meta||!meta.id)return {state:'none'};
  let aux=null;try{aux=await reqP(tx('bookAux').get(meta.id))}catch(e){}
  const data=aux&&aux.bibleData;
  if(!data)return {state:'none'};
  const keys=Object.keys(data.chapterIndex||{}).length?Object.keys(data.chapterIndex):Object.keys(data.chapters||{});
  const chapters=keys.length;
  if(data.split){
    let found=0,checked=0;
    for(const key of [keys[0],keys[Math.floor(keys.length/2)],keys[keys.length-1]]){
      if(!key)continue;checked++;
      const p=String(key).split(':');
      try{const rec=await getBookAsset(meta.id,meta.gen,bibleChapterAssetName(p[0],p[1]));if(rec&&rec.blob)found++}catch(e){}
    }
    return {state:checked&&found===checked?'ready':found?'partial':'empty',chapters,bytes:Number(data.bibleBodyBytes||0),checked,found};
  }
  const hasBodies=(data.verseRows||[]).some(v=>v&&v.content)||(data.chapterRows||[]).some(c=>c&&c.content);
  return {state:hasBodies?'unsplit':'stripped',chapters,bytes:0};
}

async function rebuildBibleChaptersFromSource(bookId,onProgress){
  const meta=await getBookMeta(bookId)||(await reqP(tx('books').get(bookId)));
  if(!meta)return {ok:false,error:'missing-book'};
  let aux=null;try{aux=await reqP(tx('bookAux').get(bookId))}catch(e){}
  const data=aux&&aux.bibleData;
  if(!data||!Object.keys(data.chapters||{}).length)return {ok:false,error:'no-index'};
  if(sourceStateOf(meta)==='none')return {ok:false,error:'no-source'};
  let source=null;
  try{source=await openBookSourceDb(bookId)}catch(e){return {ok:false,error:String(e&&e.message||e)}}
  const db=source.db,ki=source.ki;
  const gen=meta.gen??aux.gen??'';
  const keyHex=Array.from(ki.key).map(x=>x.toString(16).padStart(2,'0')).join('');
  const ivHex=Array.from(ki.iv).map(x=>x.toString(16).padStart(2,'0')).join('');
  const bookCol=sourceColumn(db,'BibleChapter',['BookNumber']);
  const chapterCol=sourceColumn(db,'BibleChapter',['ChapterNumber']);
  const verseIdCol=sourceColumn(db,'BibleVerse',['BibleVerseId','Id']);
  const keys=Object.keys(data.chapters||{});
  let totalBytes=0,done=0,records=0;
  const flush=async list=>{
    if(!list.length)return;
    const t=idb.transaction('bookAssets','readwrite');
    for(const rec of list){
      const name=bibleChapterAssetName(rec.book,rec.chapter);
      t.objectStore('bookAssets').put({key:`${bookId}:${gen}:${name}`,bookId,gen,name,blob:packBibleChapterBlob(rec)});
    }
    await new Promise((res,rej)=>{t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('重建圣经章节事务被中止'))});
  };
  let batch=[];
  for(const key of keys){
    const parts=String(key).split(':'),book=Number(parts[0]),chapter=Number(parts[1]);
    if(!book||!chapter)continue;
    const ch=data.chapters[key]||{};
    const first=Number(ch.firstVerseId)||0,last=Number(ch.lastVerseId)||0;
    let chapterContent=null;
    try{
      const crow=bookCol&&chapterCol
        ?sourceRowsWhere(db,'SELECT * FROM "BibleChapter" WHERE "'+bookCol+'"=? AND "'+chapterCol+'"=? LIMIT 1',[book,chapter])[0]
        :rows(db,'BibleChapter').find(r=>Number(pick(r,['BookNumber'],0))===book&&Number(pick(r,['ChapterNumber'],0))===chapter);
      chapterContent=bytes(pick(crow||{},['Content'],null));
    }catch(e){}
    let vrows=[];
    try{
      vrows=verseIdCol
        ?sourceRowsWhere(db,'SELECT * FROM "BibleVerse" WHERE "'+verseIdCol+'" BETWEEN ? AND ? ORDER BY "'+verseIdCol+'"',[first,last])
        :rows(db,'BibleVerse').filter(v=>{const id=Number(pick(v,['BibleVerseId','Id'],0));return id>=first&&id<=last});
    }catch(e){}
    const verses=[];
    for(const v of vrows){
      const content=bytes(pick(v,['Content'],null));if(!content)continue;
      const id=Number(pick(v,['BibleVerseId','Id'],0));if(!id)continue;
      totalBytes+=content.byteLength;
      verses.push({id,label:String(pick(v,['Label'],'')),content});
    }
    if(chapterContent)totalBytes+=chapterContent.byteLength;
    batch.push({book,chapter,firstVerseId:first,lastVerseId:last,chapterContent,verses});
    records++;done++;
    if(batch.length>=40){await flush(batch);batch=[];if(onProgress)onProgress(done,keys.length);await tick()}
  }
  if(batch.length){await flush(batch);if(onProgress)onProgress(done,keys.length)}
  const next={...data,split:true,keyHex,ivHex,bibleBodyBytes:totalBytes};
  await reqP(tx('bookAux','readwrite').put({...aux,gen,bibleData:next}));
  bookLoadCache.delete(String(bookId));bibleChapterMemCache.clear();bibleTextCache.clear();
  return {ok:true,chapters:records,bytes:totalBytes};
}

let bibleRepairPromise=null;

async function repairMissingBibleChapters(onProgress){
  if(lockEnabled()&&!vaultKey)return [];
  const metas=await reqP(tx('bookMeta').getAll());
  const results=[];
  for(const m of metas){
    if(!m.hasBible&&!m.bibleIndex)continue;
    const st=await bibleCacheStatus(m);
    if(st.state==='ready'||st.state==='unsplit')continue;
    if(st.state!=='empty'&&st.state!=='stripped'&&st.state!=='partial')continue;
    try{const r=await rebuildBibleChaptersFromSource(m.id,onProgress);results.push({id:m.id,title:m.displayTitle||m.title,state:st.state,...r})}
    catch(e){results.push({id:m.id,title:m.displayTitle||m.title,state:st.state,ok:false,error:String(e&&e.message||e)})}
    await tick();
  }
  return results;
}

function scheduleBibleRepair(){
  if(!bibleRepairPromise)bibleRepairPromise=Promise.resolve(bibleSplitPromise).catch(()=>{}).then(()=>repairMissingBibleChapters()).catch(e=>{bibleRepairPromise=null;logDiag('warn','自动重建圣经章节缓存失败',{message:e&&e.message||String(e)})});
  return bibleRepairPromise;
}

async function splitBibleAux(bookId,gen,aux){
  if(!aux||!aux.bibleData||aux.bibleData.split)return 0;
  const effectiveGen=gen!==undefined&&gen!==''?gen:(aux.gen!==undefined?aux.gen:'');
  const {records,bodyBytes}=buildBibleChapterRecords(bookId,effectiveGen,aux.bibleData);
  const stripped=stripBibleDataForAux(aux.bibleData,bodyBytes);
  const t=idb.transaction(['bookAssets','bookAux'],'readwrite');
  for(const rec of records){
    const name=bibleChapterAssetName(rec.book,rec.chapter);
    t.objectStore('bookAssets').put({key:`${bookId}:${effectiveGen}:${name}`,bookId,gen:effectiveGen,name,blob:packBibleChapterBlob(rec)});
  }
  t.objectStore('bookAux').put({...aux,gen:effectiveGen,bibleData:stripped});
  await new Promise((res,rej)=>{t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('拆分圣经章节事务被中止'))});
  bookLoadCache.delete(String(bookId));
  return records.length;
}

let bibleSplitPromise=null;

async function ensureBibleSplit(){
  let flag=null;try{flag=await reqP(tx('system').get('bibleChaptersV1'))}catch(e){}
  if(flag&&flag.done)return;
  let metas=[];try{metas=await reqP(tx('bookMeta').getAll())}catch(e){}
  const failed=[];
  for(const m of metas){
    if(!m.hasBible&&!m.bibleIndex)continue;
    let aux=null;try{aux=await reqP(tx('bookAux').get(m.id))}catch(e){continue}
    if(!aux||!aux.bibleData||aux.bibleData.split)continue;
    const data=aux.bibleData;
    const hasBodies=(data.verseRows||[]).some(v=>v&&v.content)||(data.chapterRows||[]).some(c=>c&&c.content);
    // A source-first import deliberately removed the local bodies; splitting
    // would only create empty records. Those books keep reading the package.
    if(!hasBodies)continue;
    try{await splitBibleAux(m.id,aux.gen??m.gen??'',aux)}
    catch(e){failed.push({id:String(m.id),error:String(e&&e.message||e)});logDiag('warn','拆分圣经章节失败',{bookId:m.id,message:e&&e.message||String(e)})}
    await tick();
  }
  // Retry on the next launch when a split failed (for example, out of space).
  await reqP(tx('system','readwrite').put({id:'bibleChaptersV1',done:!failed.length,at:Date.now(),failed}));
}

function scheduleBibleSplit(){
  if(!bibleSplitPromise)bibleSplitPromise=ensureBibleSplit().catch(e=>{bibleSplitPromise=null;logDiag('warn','拆分圣经章节任务失败',{message:e&&e.message||String(e)})});
  return bibleSplitPromise;
}

async function sourceBibleRangeHtml(bookId,first,last){
  const {db,ki}=await openBookSourceDb(bookId);
  let verses=[],stmt=null;
  try{
    stmt=db.prepare('SELECT * FROM "BibleVerse" WHERE "BibleVerseId" BETWEEN ? AND ? ORDER BY "BibleVerseId"');
    stmt.bind([Number(first),Number(last)]);
    while(stmt.step())verses.push(stmt.getAsObject());
  }catch(e){
    verses=rows(db,'BibleVerse').filter(v=>{const id=Number(pick(v,['BibleVerseId','Id'],0));return id>=Number(first)&&id<=Number(last)});
  }finally{try{stmt&&stmt.free()}catch(e){}}

  let html='';
  for(const v of verses){
    const id=Number(pick(v,['BibleVerseId','Id'],0));
    const blob=bytes(pick(v,['Content'],null));if(!blob)continue;
    try{
      const text=(await decryptContentAny(blob,ki)).html;
      const label=String(pick(v,['Label'],'')).replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
      html+=`<div class="bible-verse" data-bible-verse="${id}"><sup>${safeText(label)}</sup> ${text}</div>`;
    }catch(e){}
  }
  return html;
}

async function sourceBibleChapterHtml(bookId,bookNum,chapter){
  const cacheKey=`bible:${bookId}:${bookNum}:${chapter}`;
  if(sourceDocCache.has(cacheKey)){
    return sourceDocCache.get(cacheKey);
  }
  const endPerf=perfStart('原始包取圣经章节',{bookId,docId:`${bookNum}:${chapter}`});
  const {db,ki}=await openBookSourceDb(bookId);
  const bookCol=sourceColumn(db,'BibleChapter',['BookNumber']);
  const chapterCol=sourceColumn(db,'BibleChapter',['ChapterNumber']);
  const chapterRow=(bookCol&&chapterCol)
    ? sourceRowsWhere(db,'SELECT * FROM "BibleChapter" WHERE "'+bookCol+'"=? AND "'+chapterCol+'"=? LIMIT 1',[Number(bookNum),Number(chapter)])[0]||null
    : rows(db,'BibleChapter').find(r=>Number(pick(r,['BookNumber'],0))===Number(bookNum)&&Number(pick(r,['ChapterNumber'],0))===Number(chapter));
  let html='';
  if(chapterRow){
    const blob=bytes(pick(chapterRow,['Content'],null));
    if(blob){try{html=(await decryptContentAny(blob,ki)).html}catch(e){}}
    if(!html){
      const first=Number(pick(chapterRow,['FirstVerseId'],0)),last=Number(pick(chapterRow,['LastVerseId'],0));
      if(first&&last){
        const verseIdCol=sourceColumn(db,'BibleVerse',['BibleVerseId','Id']);
        const verseRows=verseIdCol
          ? sourceRowsWhere(db,'SELECT * FROM "BibleVerse" WHERE "'+verseIdCol+'" BETWEEN ? AND ? ORDER BY "'+verseIdCol+'"',[first,last])
          : rows(db,'BibleVerse').filter(v=>{const id=Number(pick(v,['BibleVerseId','Id'],0));return id>=first&&id<=last});
        for(const v of verseRows){
          const id=Number(pick(v,['BibleVerseId','Id'],0));
          const vb=bytes(pick(v,['Content'],null));if(!vb)continue;
          try{
            const text=(await decryptContentAny(vb,ki)).html;
            const label=String(pick(v,['Label'],'')).replace(/<[^>]+>/g,' ').trim();
            html+=`<div class="bible-verse" data-bible-verse="${id}"><sup>${safeText(label)}</sup> ${text}</div>`;
          }catch(e){}
        }
      }
    }
  }
  sourceDocCache.set(cacheKey,html);
  endPerf({ok:html?1:0});
  return html;
}
