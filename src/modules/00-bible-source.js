// Read Bible chapter/range HTML directly from a stored original package.
async function sourceBibleRangeHtml(bookId,first,last){
  const {db,ki}=await openBookSourceDb(bookId);
  const verseIdCol=sourceColumn(db,'BibleVerse',['BibleVerseId','Id']);
  let verses=[];
  // BibleVerseId is the rowid, so seek to the first verse and read only the
  // requested range instead of decoding every verse from the start.
  if(db.stream&&db.rangeById&&verseIdCol){
    try{verses=await db.rangeById('BibleVerse',verseIdCol,Number(first),Number(last))}catch(e){verses=[]}
  }
  if(!verses.length){
    let stmt=null;
    try{
      stmt=await dbPrepareAsync(db,'SELECT * FROM "BibleVerse" WHERE "BibleVerseId" BETWEEN ? AND ? ORDER BY "BibleVerseId"');
      stmt.bind([Number(first),Number(last)]);
      while(await stmt.step())verses.push(stmt.getAsObject());
    }catch(e){
      verses=(await dbRowsAsync(db,'BibleVerse')).filter(v=>{const id=Number(pick(v,['BibleVerseId','Id'],0));return id>=Number(first)&&id<=Number(last)});
    }finally{try{stmt&&stmt.free()}catch(e){}}
  }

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

async function warmBibleSourceDb(){
  if(lockEnabled()&&!vaultKey)return;
  if(typeof importBusy!=='undefined'&&importBusy)return;
  try{
    const metas=await allBooks();
    const candidates=metas.filter(m=>(m.hasBible||m.bibleIndex)&&sourceStateOf(m)!=='none').sort((a,b)=>Number(b.lastOpenedAt||0)-Number(a.lastOpenedAt||0));
    for(const m of candidates){
      let aux=null;try{aux=await getBookAux(m.id,m.gen)}catch(e){}
      if(!aux||!aux.bibleData||!aux.bibleData.sourceOnly)continue;
      try{await openBookSourceDb(m.id)}catch(e){}
      return;
    }
  }catch(e){}
}
async function prefetchBibleNeighbors(book,bookNum,chapter){
  if(!book||!book.bibleData||!book.bibleData.sourceOnly)return;
  const keys=Object.keys(book.bibleData.chapterIndex||{}).length?Object.keys(book.bibleData.chapterIndex):Object.keys(book.bibleData.chapters||{});
  const valid=new Set(keys.map(String));
  const meta=await getBookMeta(book.id).catch(()=>null);
  if(!meta)return;
  for(const next of [chapter+1,chapter-1]){
    const key=`${bookNum}:${next}`;
    if(!valid.has(key))continue;
    setTimeout(async()=>{
      try{
        if(lockEnabled()&&!vaultKey)return;
        await sourceBibleChapterHtml(book.id,bookNum,next);
      }catch(e){}
    },800);
  }
}

async function sourceBibleChapterHtml(bookId,bookNum,chapter){
  const cacheKey=`bible:${bookId}:${bookNum}:${chapter}`;
  if(sourceDocCache.has(cacheKey)){
    return sourceDocCache.get(cacheKey);
  }
  let gen=null;
  try{const meta=await getBookMeta(bookId);gen=meta&&meta.gen}catch(e){}
  if(gen!==null&&gen!==undefined){
    const cached=await getCachedBibleHtml(bookId,gen,bookNum,chapter);
    if(cached){sourceDocCache.set(cacheKey,cached);return cached}
  }
  const endPerf=perfStart('原始包取圣经章节',{bookId,docId:`${bookNum}:${chapter}`});
  const {db,ki}=await openBookSourceDb(bookId);
  let chapterId=0;
  try{
    const aux=await getBookAux(bookId,gen),bd=aux&&aux.bibleData,key=`${bookNum}:${chapter}`;
    const ci=bd&&bd.chapterIndex?bd.chapterIndex[key]:undefined;
    const cr=ci!==undefined&&bd.chapterRows?bd.chapterRows[ci]:null;
    chapterId=Number(cr&&cr.chapterId||0)||0;
  }catch(e){}
  let chapterRow=chapterId?await sourceRowByIdAsync(db,'BibleChapter',['BibleChapterId','Id'],chapterId):null;
  if(!chapterRow){
    const bookCol=sourceColumn(db,'BibleChapter',['BookNumber']);
    const chapterCol=sourceColumn(db,'BibleChapter',['ChapterNumber']);
    chapterRow=(bookCol&&chapterCol)
      ? (await sourceRowsWhereAsync(db,'SELECT * FROM "BibleChapter" WHERE "'+bookCol+'"=? AND "'+chapterCol+'"=? LIMIT 1',[Number(bookNum),Number(chapter)]))[0]||null
      : (await dbRowsAsync(db,'BibleChapter')).find(r=>Number(pick(r,['BookNumber'],0))===Number(bookNum)&&Number(pick(r,['ChapterNumber'],0))===Number(chapter));
  }
  let html='';
  if(chapterRow){
    const blob=bytes(pick(chapterRow,['Content'],null));
    if(blob){try{html=(await decryptContentAny(blob,ki)).html}catch(e){}}
    if(!html){
      const first=Number(pick(chapterRow,['FirstVerseId'],0)),last=Number(pick(chapterRow,['LastVerseId'],0));
      if(first&&last){
        const verseIdCol=sourceColumn(db,'BibleVerse',['BibleVerseId','Id']);
        let verseRows=[];
        if(db.stream&&db.rangeById&&verseIdCol)verseRows=await db.rangeById('BibleVerse',verseIdCol,first,last);
        if(!verseRows.length)verseRows=verseIdCol
          ? await sourceRowsWhereAsync(db,'SELECT * FROM "BibleVerse" WHERE "'+verseIdCol+'" BETWEEN ? AND ? ORDER BY "'+verseIdCol+'"',[first,last])
          : (await dbRowsAsync(db,'BibleVerse')).filter(v=>{const id=Number(pick(v,['BibleVerseId','Id'],0));return id>=first&&id<=last});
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
  if(html&&gen!==null&&gen!==undefined)await putCachedBibleHtml(bookId,gen,bookNum,chapter,html);
  sourceDocCache.set(cacheKey,html);
  endPerf({ok:html?1:0});
  return html;
}
