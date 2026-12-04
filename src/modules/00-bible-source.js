// Read Bible chapter/range HTML directly from a stored original package.
async function sourceBibleRangeHtml(bookId,first,last){
  const {db,ki}=await openBookSourceDb(bookId);
  let verses=[],stmt=null;
  try{
    stmt=await dbPrepareAsync(db,'SELECT * FROM "BibleVerse" WHERE "BibleVerseId" BETWEEN ? AND ? ORDER BY "BibleVerseId"');
    stmt.bind([Number(first),Number(last)]);
    while(await stmt.step())verses.push(stmt.getAsObject());
  }catch(e){
    verses=(await dbRowsAsync(db,'BibleVerse')).filter(v=>{const id=Number(pick(v,['BibleVerseId','Id'],0));return id>=Number(first)&&id<=Number(last)});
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
  let gen=null;
  try{const meta=await getBookMeta(bookId);gen=meta&&meta.gen}catch(e){}
  if(gen!==null&&gen!==undefined){
    const cached=await getCachedBibleHtml(bookId,gen,bookNum,chapter);
    if(cached){sourceDocCache.set(cacheKey,cached);return cached}
  }
  const endPerf=perfStart('原始包取圣经章节',{bookId,docId:`${bookNum}:${chapter}`});
  const {db,ki}=await openBookSourceDb(bookId);
  const bookCol=sourceColumn(db,'BibleChapter',['BookNumber']);
  const chapterCol=sourceColumn(db,'BibleChapter',['ChapterNumber']);
  const chapterRow=(bookCol&&chapterCol)
    ? (await sourceRowsWhereAsync(db,'SELECT * FROM "BibleChapter" WHERE "'+bookCol+'"=? AND "'+chapterCol+'"=? LIMIT 1',[Number(bookNum),Number(chapter)]))[0]||null
    : (await dbRowsAsync(db,'BibleChapter')).find(r=>Number(pick(r,['BookNumber'],0))===Number(bookNum)&&Number(pick(r,['ChapterNumber'],0))===Number(chapter));
  let html='';
  if(chapterRow){
    const blob=bytes(pick(chapterRow,['Content'],null));
    if(blob){try{html=(await decryptContentAny(blob,ki)).html}catch(e){}}
    if(!html){
      const first=Number(pick(chapterRow,['FirstVerseId'],0)),last=Number(pick(chapterRow,['LastVerseId'],0));
      if(first&&last){
        const verseIdCol=sourceColumn(db,'BibleVerse',['BibleVerseId','Id']);
        const verseRows=verseIdCol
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
