async function parseJwpub(file,onProgress,opts){
  const memProbe=startMemoryProbe();
  const sessionOpts=Object.assign({},opts||{},{_memProbe:memProbe});
  let cleanup=null,stage='准备读取';
  const report=msg=>{stage=String(msg||stage);try{onProgress(msg)}catch(e){}};
  try{
    return await parseJwpubSession(file,report,sessionOpts,s=>{cleanup=s});
  }catch(e){
    try{const mem=memProbe.stop();logDiag('warn','导入阶段中止',{stage,peak:mem&&mem.peak||0,ms:mem&&mem.ms||0})}catch(_e){}
    if(e&&!e.importStage){try{e.importStage=stage;e.message=String(e.message||e)+`（阶段：${stage}）`}catch(_e){}}
    throw e;
  }finally{
    try{memProbe.stop()}catch(e){}
    if(cleanup){try{await cleanup()}catch(e){}}
  }
}
async function parseJwpubSession(file,onProgress,opts,setCleanup){
  const memProbe=opts&&opts._memProbe||null;
  const captureSource=!!(opts&&opts.captureSource);
  // A source-backed import keeps the original package and reads bodies and
  // images from it later. Decrypted text and every packaged image would be
  // discarded or duplicated, so do not hold them in memory at all.
  const discardBodies=!!(opts&&opts.discardBodies);
  const skipAssets=!!(opts&&opts.skipAssets);
  // For a source-backed book every body is thrown away after parsing, so the
  // streaming reader can skip BLOB payloads instead of allocating them.
  const shouldAbort=typeof opts.shouldAbort==='function'?opts.shouldAbort:null;
  // Called every few documents/assets so a tight device can trim caches and
  // yield once instead of being killed by the browser.
  const onCheckpoint=typeof opts.onCheckpoint==='function'?opts.onCheckpoint:null;
  const rowOpts={shouldAbort};
  if(discardBodies)rowOpts.skipBlobs=true;
  const abortCheck=()=>{if(shouldAbort&&shouldAbort())throw importCancelledError()};
  onProgress('正在读取 PUB 压缩包…');
  if(file&&Number(file.size||0)>JWPUB_MAX_BYTES)throw new Error(`文件过大：${file.name||''} ${pubSizeMb(file.size)} MB。当前浏览器版本单次最多处理 ${pubSizeMb(JWPUB_MAX_BYTES)} MB 的 PUB。`);
  const archive=await openJwpubArchiveCompat(file);
  const manifest=archive.manifest;
  const innerNames=archive.innerEntries.map(e=>e.name);
  if(innerNames.length>JWPUB_MAX_INNER_FILES)throw new Error(`压缩包内文件过多（${innerNames.length} 个），已停止导入以保护浏览器内存。`);
  onProgress('正在定位 SQLite 数据库…');
  const dbEntry=archive.dbEntry;
  if(!dbEntry)throw new Error('压缩包中没有找到数据库文件。');
  const manifestPub=manifest.publication||{};
  const manifestIndex=/^index$/i.test(String(manifestPub.publicationType||''))||/^rsg$/i.test(String(manifestPub.uniqueEnglishSymbol||''));
  const dbEntryBytes=pubEntryBytes(dbEntry);
  if(dbEntryBytes>JWPUB_MAX_DB_BYTES)throw new Error(`数据库过大：解压后约 ${pubSizeMb(dbEntryBytes)} MB，超过当前版本上限 ${pubSizeMb(JWPUB_MAX_DB_BYTES)} MB。`);
  const useStreamDb=manifestIndex||dbEntryBytes>48*1024*1024;
  let db=null,dbBytes=null,allocatedDbBytes=0;
  // Large databases are read in place. The streamed reader keeps a few pages
  // in memory and stores the decompressed file in temporary IndexedDB chunks
  // instead of one 190MB ArrayBuffer.
  if(useStreamDb&&typeof openJwpubDbStream==='function'){
    await checkImportTempSpace(dbEntryBytes);
    const session='db-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
    let lastPaint=0;
    try{
      db=await openJwpubDbStream(dbEntry,session,msg=>{
        const now=Date.now();
        if(now-lastPaint>=300){lastPaint=now;onProgress(msg)}
      },shouldAbort);
      setCleanup(()=>db&&db.cleanup?db.cleanup():null);
    }catch(e){
      const msg=String(e&&e.message||e||'');
      if(/quota|storage|空间|磁盘|full/i.test(msg)){
        throw new Error(`临时空间不足：这份资料解压后约 ${pubSizeMb(dbEntryBytes)} MB，需要同样的临时存储。请先清理不用的资料再试。`);
      }
      logDiag('warn','流式读取数据库失败，回退整库读取',{message:msg});
      db=null;
    }
  }
  if(!db){
    if(!window.initSqlJs)throw new Error('SQLite 组件未能加载，请重新打开完整的单文件 HTML。');
    try{dbBytes=await archive.readBytes(dbEntry,JWPUB_MAX_DB_BYTES)}
    catch(e){throw pubMemoryError(e,pubEntryBytes(dbEntry))}
    onProgress('正在打开数据库…');
    try{
      SQL=SQL||await initSqlJs();
      db=new SQL.Database(dbBytes);
    }catch(e){throw pubMemoryError(e,dbBytes.length)}
    allocatedDbBytes=dbBytes.length;
    dbBytes=null;
  }
  const pubRows=await dbRowsAsync(db,'Publication');
  if(!pubRows.length)throw new Error('数据库中没有 Publication 记录。');
  const p=pubRows[0];
  const mp=manifest.publication||{};
  const categoryRows=await dbRowsAsync(db,'PublicationCategory');
  const categoryCodes=[...new Set([...categoryRows.map(r=>String(pick(r,['Category'],'')||'')).filter(Boolean),...(Array.isArray(mp.categories)?mp.categories.map(String):[])])];
  const categorySymbol=String(pick(p,['PublicationCategorySymbol'],categoryCodes[0]||'')||'');
  const pub={
    lang:Number(pick(p,['MepsLanguageIndex','LanguageIndex','Language'],mp.language??0)),
    symbol:String(pick(p,['Symbol','PublicationSymbol'],mp.symbol||'unknown')),
    undatedSymbol:String(pick(p,['UndatedSymbol'],mp.undatedSymbol||'')),
    uniqueSymbol:String(pick(p,['UniqueSymbol'],mp.uniqueSymbol||'')),
    englishSymbol:String(pick(p,['EnglishSymbol'],mp.englishSymbol||'')),
    uniqueEnglishSymbol:String(pick(p,['UniqueEnglishSymbol'],mp.uniqueEnglishSymbol||'')),
    year:Number(pick(p,['Year'],mp.year||0)),
    issue:Number(pick(p,['IssueTagNumber'],mp.issueNumber||0)),
    publicationCategorySymbol:categorySymbol,
    categoryCodes,
    manifestHash:String(mp.hash||''),
    manifestTimestamp:String(mp.timestamp||''),
    title:String(pick(p,['Title','Name'],mp.title||manifest.name||file.name)),
    displayTitle:String(mp.displayTitle||mp.title||manifest.name||file.name),
    shortTitle:String(mp.shortTitle||mp.title||''),
    publicationType:String(mp.publicationType||''),
    manifestType:Number(mp.type||0),
    issueId:Number(mp.issueId||0),
    categories:Array.isArray(mp.categories)?mp.categories:[],
    attributes:Array.isArray(mp.attributes)?mp.attributes:[],
    schemaVersion:Number(mp.schemaVersion||0),
    firstDatedTextDateOffset:Number(pick(p,['FirstDatedTextDateOffset'],0)),
    manifestRaw:manifest
  };
  const isIndexPublication=/^index$/i.test(String(pub.publicationType||''))||/^rsg$/i.test(String(pub.uniqueEnglishSymbol||''));
  const importGen=Number(opts&&opts.gen)||Date.now();
  const ki=await keyIv(pub);
  const contentKey={keyHex:Array.from(ki.key).map(x=>x.toString(16).padStart(2,'0')).join(''),ivHex:Array.from(ki.iv).map(x=>x.toString(16).padStart(2,'0')).join('')};
  const importReport={startedAt:Date.now(),failedDocs:0,failedExtracts:0,failedDated:0,failedCommentary:0,decodeModes:{},warnings:[],streamDb:!!(db&&db.stream),dbCache:db&&db.streamCache||'',dbInflate:db&&db.inflateMode||'',dbOpenMs:db&&db.openMs||0};
  const noteMode=m=>{importReport.decodeModes[m]=(importReport.decodeModes[m]||0)+1};
  onProgress(isIndexPublication?'正在整理正文…':'正在解密正文…');
  const docRows=await dbRowsAsync(db,'Document',rowOpts);
  const totalDocRows=docRows.length;
  const documentMetadataRows=await dbRowsAsync(db,'DocumentMetadata',rowOpts);
  // Bible publications keep the verse text in dedicated tables, not Document.Content.
  // The index is read from the publication itself; no hard-coded versification table.
  let bibleData=null;
  // Keep the reference/link metadata from EVERY publication, even when it is not
  // itself a Bible publication. A normal publication can contain jwpub://b/ links
  // and BibleCitation rows without carrying the BibleVerse text table.
  // Index publications are imported as a compact on-demand form; their large
  // Hyperlink/BibleCitation/Extract tables are not needed at read time.
  const hyperlinkRows=isIndexPublication?[]:await dbRowsAsync(db,'Hyperlink');
  const hyperlinkById=new Map(hyperlinkRows.map(h=>[String(pick(h,['HyperlinkId'],'')),String(pick(h,['Link'],''))]));
  const refPublicationRows=isIndexPublication?[]:await dbRowsAsync(db,'RefPublication');
  const refPublicationById=new Map(refPublicationRows.map(r=>[String(pick(r,['RefPublicationId'],'')),r]));
  const citationRows=isIndexPublication?[]:await dbRowsAsync(db,'BibleCitation');
  const bibleVerseRows=isIndexPublication?[]:await dbRowsAsync(db,'BibleVerse',rowOpts);
  const bibleChapterRows=isIndexPublication?[]:await dbRowsAsync(db,'BibleChapter',rowOpts);
  // Read packaged extracts as well as full documents.
  const extractRows=isIndexPublication?[]:await dbRowsAsync(db,'Extract',rowOpts);
  const documentExtractRows=isIndexPublication?[]:await dbRowsAsync(db,'DocumentExtract');
  const paragraphCommentaryRows=isIndexPublication?[]:await dbRowsAsync(db,'ParagraphCommentary',rowOpts);
  const verseCommentaryRows=isIndexPublication?[]:await dbRowsAsync(db,'VerseCommentary',rowOpts);
  const datedTextRows=isIndexPublication?[]:await dbRowsAsync(db,'DatedText',rowOpts);
  let verseIndexRows=[];
  if(isIndexPublication){
    try{
      const stmt=await dbPrepareAsync(db,'SELECT VerseCommentaryId, Label, CommentaryMepsDocumentId, BeginParagraphOrdinal FROM VerseCommentary');
      try{while(await stmt.step())verseIndexRows.push(stmt.getAsObject())}finally{stmt.free()}
    }catch(e){
      verseIndexRows=(await dbRowsAsync(db,'VerseCommentary')).map(r=>({VerseCommentaryId:pick(r,['VerseCommentaryId'],0),Label:pick(r,['Label'],''),CommentaryMepsDocumentId:pick(r,['CommentaryMepsDocumentId'],0),BeginParagraphOrdinal:pick(r,['BeginParagraphOrdinal'],0)}));
    }
  }
  const dbTableNames=await dbTableNamesAsync(db);
  const bibleLinkRows=hyperlinkRows.filter(h=>/^jwpub:\/\/b\//i.test(String(pick(h,['Link'],''))));
  const databaseInfo={
    tables:dbTableNames,
    hyperlinkRows:hyperlinkRows.length,
    bibleLinkRows:bibleLinkRows.length,
    bibleCitationRows:citationRows.length,
    bibleVerseRows:bibleVerseRows.length,
    bibleChapterRows:bibleChapterRows.length,
    extractRows:extractRows.length,
    documentExtractRows:documentExtractRows.length,
    paragraphCommentaryRows:paragraphCommentaryRows.length,
    verseCommentaryRows:verseCommentaryRows.length,
    datedTextRows:datedTextRows.length,
    bibleLinkExamples:bibleLinkRows.slice(0,5).map(h=>String(pick(h,['Link'],'')))
  };
  // Index publications: keep only a compact verse index and the encrypted
  // reference excerpts. The database is not rebuilt; each excerpt is stored
  // once in a 4MB pack and decrypted only when the user opens it.
  let verseIndex=null,extractIndex=null,extractPacks=0,extractBytes=0;
  if(isIndexPublication){
    const docByMeps=new Map(),docParagraphs=new Map();
    for(const r of docRows){
      const meps=Number(pick(r,['MepsDocumentId'],0));
      if(!meps)continue;
      const docId=Number(pick(r,['DocumentId'],0));
      docByMeps.set(meps,docId);
      docParagraphs.set(docId,Number(pick(r,['ParagraphCount'],0))||0);
    }
    const byDoc=new Map();
    for(const row of verseIndexRows){
      const m=/jwpub:\/\/b\/[^/]+\/(\d+):(\d+):(\d+)/i.exec(String(pick(row,['Label'],'')));
      if(!m)continue;
      const docId=docByMeps.get(Number(pick(row,['CommentaryMepsDocumentId'],0)));
      const begin=Number(pick(row,['BeginParagraphOrdinal'],0));
      if(!docId||!begin)continue;
      const key=`${Number(m[1])}:${Number(m[2])}:${Number(m[3])}`;
      if(!byDoc.has(docId))byDoc.set(docId,[]);
      byDoc.get(docId).push({key,begin});
    }
    verseIndex={};
    for(const [docId,list] of byDoc){
      list.sort((a,b)=>a.begin-b.begin);
      const pc=Number(docParagraphs.get(docId)||0)||Number(list[list.length-1].begin)+2;
      for(let i=0;i<list.length;i++){
        const next=i+1<list.length?list[i+1].begin:pc+1;
        verseIndex[list[i].key]=[docId,list[i].begin,next>list[i].begin?next:list[i].begin+1];
      }
    }
    // Pack the compressed+encrypted Extract.Content streams. We never decrypt
    // 55k excerpts during import; the reader decrypts one on click.
    const packSize=4*1024*1024,bookId=idFor(pub);
    let packNo=0,used=0,buf=new Uint8Array(packSize),processed=0;
    const flushPack=async()=>{
      if(!used)return;
      const blob=new Blob([buf.subarray(0,used)]);
      await putBookAssetRaw(bookId,importGen,`extract/${String(packNo).padStart(4,'0')}`,blob);
      packNo++;used=0;buf=new Uint8Array(packSize);
    };
    extractIndex={};
    try{
      const stmt=await dbPrepareAsync(db,'SELECT ExtractId, Link, Content FROM Extract');
      try{
        while(await stmt.step()){
          const row=stmt.getAsObject();
          const link=String(pick(row,['Link'],'')||'').trim();
          const blob=bytes(pick(row,['Content'],null));
          if(!link||!blob||!blob.length)continue;
          if(blob.length>packSize){
            await flushPack();
            await putBookAssetRaw(bookId,importGen,`extract/${String(packNo).padStart(4,'0')}`,new Blob([blob]));
            extractIndex[link]=[packNo,0,blob.length];packNo++;extractBytes+=blob.length;continue;
          }
          if(used+blob.length>packSize)await flushPack();
          buf.set(blob,used);extractIndex[link]=[packNo,used,blob.length];used+=blob.length;extractBytes+=blob.length;
          processed++;
          if(processed%2000===0)onProgress(`正在整理参考摘录… ${processed}`);
        }
      }finally{stmt.free()}
      await flushPack();
    }catch(e){
      if(/no such table/i.test(String(e&&e.message||e))){
        importReport.warnings.push('这本索引出版物没有 Extract 表，参考摘录正文将不可用。');
      }else{
        try{await deleteBookAssetsByGen(bookId,importGen)}catch(_e){}
        throw e;
      }
    }
    extractPacks=packNo;
    importReport.verseIndexRows=Object.keys(verseIndex).length;
    importReport.extractPacks=extractPacks;
    importReport.extractBytes=extractBytes;
  }
  databaseInfo.verseIndexRows=verseIndex?Object.keys(verseIndex).length:0;
  databaseInfo.extractPacks=extractPacks;
  // DocumentExtract associates a source document with an Extract record.
  // Extract.Content is encrypted like Document.Content and can be rendered offline.
  const extractJoin=new Map();
  for(const de of documentExtractRows){
    const id=String(pick(de,['ExtractId','Id'],''));
    if(!extractJoin.has(id))extractJoin.set(id,[]);
    extractJoin.get(id).push(de);
  }
  const extracts=[];
  for(const er of extractRows){
    abortCheck();
    const id=String(pick(er,['ExtractId','Id'],''));
    const related=extractJoin.get(id)||[null];
    const rawContent=pick(er,['Content','Html','HTML','Data'],null),skipLen=skippedBlobLen(rawContent);
    const blob=skipLen>=0?null:bytes(rawContent);
    let html='';
    if(blob){try{const r=await decodeContentAny(blob,ki);html=r.html;noteMode(r.mode)}catch(e){importReport.failedExtracts++;console.warn('无法解密摘录',id,e)}}
    if(!html){const plain=pick(er,['Html','HTML','Text'],null);if(typeof plain==='string')html=plain;}
    if(!html&&!(discardBodies&&skipLen>0))continue;
    for(const de of related){
      const meta={...(er||{}),...(de||{})};
      // DocumentExtract.HyperlinkId is the link that actually appears in the
      // citing paragraph. Extract.Link is usually the same, but some
      // publications leave it empty or use another language prefix, so keep
      // both the source link and the canonical target fields.
      const sourceLink=String(hyperlinkById.get(String(pick(de||{},['HyperlinkId'],'')))||'').trim();
      const rawLink=String(pick(meta,['Link','Href','URL'],pick(er,['Link','Href','URL'],''))||'').trim();
      // Real Extract tables use RefMepsDocumentId / RefMepsDocumentClass /
      // RefBeginParagraphOrdinal / RefEndParagraphOrdinal. Older/other schemas
      // use RefDocID / RefClass / RefBegin / RefEnd, so accept both.
      const refDocId=Number(pick(meta,['RefMepsDocumentId','RefDocID','ReferencedDocumentId'],pick(er,['RefMepsDocumentId','RefDocID'],0))||0);
      const refPublicationId=Number(pick(meta,['RefPublicationId'],pick(er,['RefPublicationId'],0))||0);
      const refPub=refPublicationById.get(String(refPublicationId))||{};
      const refSymbol=String(pick(meta,['RefSymbol','PublicationSymbol'],pick(er,['RefSymbol'],''))||pick(refPub,['Symbol'],'')||'').trim();
      const refEnglishSymbol=String(pick(refPub,['EnglishSymbol','UniqueEnglishSymbol','RootSymbol'],'')||'').trim();
      const refUndated=String(pick(meta,['RefUndated'],pick(er,['RefUndated'],''))||pick(refPub,['UndatedSymbol'],'')||'').trim();
      const refIssue=Number(pick(meta,['RefIssue'],pick(er,['RefIssue'],0))||pick(refPub,['IssueTagNumber','IssueNumber'],0)||0);
      const refTitle=String(pick(refPub,['ReferenceTitle','DisplayTitle','Title','ShortTitle'],'')||'').trim();
      const refBegin=Number(pick(meta,['RefBeginParagraphOrdinal','RefBegin','BeginParagraph','FirstParagraph'],pick(er,['RefBeginParagraphOrdinal','RefBegin'],0))||0);
      const refEnd=Number(pick(meta,['RefEndParagraphOrdinal','RefEnd','EndParagraph','LastParagraph'],pick(er,['RefEndParagraphOrdinal','RefEnd'],refBegin))||refBegin);
      const generatedLink=(refEnglishSymbol||refSymbol)&&refDocId>0
        ?`p/${refEnglishSymbol||refSymbol}:${refDocId}${refBegin>0?`/${refBegin}${refEnd>refBegin?`-${refEnd}`:''}`:''}`
        :'';
      let link=rawLink||sourceLink||generatedLink;
      if(/^p\//i.test(link))link='jwpub://'+link;
      else if(/^\/p\//i.test(link))link='jwpub:/'+link;
      const caption=String(pick(meta,['Caption','CaptionRich','Title','Label'],pick(er,['Caption','CaptionRich','Title','Label'],''))||'');
      const captionText=caption.replace(/<[^>]+>/g,' ').replace(/[\s\u200b]+/g,' ').trim();
      // `html` is the decrypted Extracts.Content. Without storing it here the
      // link opens a popover with a title but no article text.
      extracts.push({id:`${id}:${String(pick(de||{},['DocumentId','DocId'],''))}`,extractId:id,sourceDocId:Number(pick(de||{},['DocumentId','DocId'],0)),link,sourceLink,html:discardBodies?'':html,caption,captionText,refDocId,refSymbol,refEnglishSymbol,refBegin,refEnd,refPublicationId,refClass:Number(pick(meta,['RefMepsDocumentClass','RefClass'],pick(er,['RefMepsDocumentClass','RefClass'],0))||0),refUndated,refIssue,refTitle,beginPid:Number(pick(meta,['BeginPID','BeginParagraphNumber','BeginParagraphOrdinal','ParagraphNumber'],0)),endPid:Number(pick(meta,['EndPID','EndParagraphNumber','EndParagraphOrdinal','LastParagraphNumber'],0)),sort:Number(pick(meta,['Sort','SortOrder','ViewOrder'],0))});
    }
  }
  extractRows.length=0;documentExtractRows.length=0;
  const datedTexts=[];
  for(const row of datedTextRows){
    abortCheck();
    const rawContent=pick(row,['Content'],null),skipLen=skippedBlobLen(rawContent),blob=skipLen>=0?null:bytes(rawContent);let html='';
    if(blob){try{const r=await decodeContentAny(blob,ki);html=r.html;noteMode(r.mode)}catch(e){importReport.failedDated++}}
    if(!html&&!(discardBodies&&skipLen>0))continue;
    datedTexts.push({id:Number(pick(row,['DatedTextId','Id'],0)),documentId:Number(pick(row,['DocumentId'],0)),link:String(pick(row,['Link'],'')),firstDateOffset:Number(pick(row,['FirstDateOffset'],0)),lastDateOffset:Number(pick(row,['LastDateOffset'],pick(row,['FirstDateOffset'],0))),caption:String(pick(row,['CaptionRich','Caption','Title'],'每日经文')||'每日经文'),html:discardBodies?'':html,beginParagraphOrdinal:Number(pick(row,['BeginParagraphOrdinal'],0)),endParagraphOrdinal:Number(pick(row,['EndParagraphOrdinal'],0))});
  }
  datedTextRows.length=0;
  const commentaries=[];
  for(const [kind,list] of [['paragraph',paragraphCommentaryRows],['verse',verseCommentaryRows]]){
    for(const row of list){
      const rawContent=pick(row,['Content'],null),skipLen=skippedBlobLen(rawContent),blob=skipLen>=0?null:bytes(rawContent);let html='';
      if(blob){try{const r=await decodeContentAny(blob,ki);html=r.html;noteMode(r.mode)}catch(e){importReport.failedCommentary++}}
      if(!html&&!(discardBodies&&skipLen>0))continue;
      commentaries.push({id:Number(pick(row,[kind==='paragraph'?'ParagraphCommentaryId':'VerseCommentaryId','Id'],0)),kind,label:String(pick(row,['Label','Title'],kind==='paragraph'?'段落注释':'经文注释')||''),html:discardBodies?'':html,commentaryMepsDocumentId:Number(pick(row,['CommentaryMepsDocumentId'],0)),beginParagraphOrdinal:Number(pick(row,['BeginParagraphOrdinal'],0)),endParagraphOrdinal:Number(pick(row,['EndParagraphOrdinal'],0)),commentaryType:Number(pick(row,['CommentaryType'],0))});
    }
  }
  if(bibleVerseRows.length||bibleChapterRows.length){
    const verseRows=[],verseIndex={},refs={},chapters={},chapterRows=[],chapterIndex={},bookNames={};
    for(const r of bibleVerseRows){
      if((verseRows.length&255)===0)abortCheck();
      const id=Number(pick(r,['BibleVerseId'],NaN)),rawContent=pick(r,['Content'],null),skipLen=skippedBlobLen(rawContent),blob=skipLen>=0?null:bytes(rawContent);
      if(!Number.isFinite(id)||!(skipLen>0||(skipLen<0&&!!blob)))continue;
      verseIndex[id]=verseRows.length;
      verseRows.push({id,label:String(pick(r,['Label'],'')),content:discardBodies?null:blob});
    }
    const hyperlinkById=new Map(hyperlinkRows.map(h=>[String(pick(h,['HyperlinkId'],'')),String(pick(h,['Link'],''))]));
    for(const c of citationRows){
      const href=hyperlinkById.get(String(pick(c,['HyperlinkId'],'')))||'';
      const m=href.match(/^jwpub:\/\/b\/([A-Za-z0-9]+)\/(\d+):(\d+):(\d+)/i);
      const verseId=Number(pick(c,['FirstBibleVerseId'],NaN));
      if(m&&Number.isFinite(verseId)){
        const key=`${Number(m[2])}:${Number(m[3])}:${Number(m[4])}`;
        if(refs[key]===undefined)refs[key]=verseId;
      }
    }
    for(const c of bibleChapterRows){
      abortCheck();
      const book=Number(pick(c,['BookNumber'],NaN)),chapter=Number(pick(c,['ChapterNumber'],NaN));
      const first=Number(pick(c,['FirstVerseId'],NaN)),last=Number(pick(c,['LastVerseId'],NaN));
      if(Number.isFinite(book)&&Number.isFinite(chapter)&&Number.isFinite(first)&&Number.isFinite(last)){
        const firstRow=verseRows[verseIndex[first]];
        const firstNumbered=firstRow&&String(firstRow.label||'').trim()===''&&first<last?first+1:first;
        chapters[`${book}:${chapter}`]={firstVerseId:first,firstNumberedVerseId:firstNumbered,lastVerseId:last};
      }
      // BibleChapter.Content is the full chapter HTML (encrypted). Keep it
      // encrypted and decrypt on demand, like BibleVerse.Content.
      const rawContent=pick(c,['Content'],null),skipLen=skippedBlobLen(rawContent),blob=skipLen>=0?null:bytes(rawContent);
      if(Number.isFinite(book)&&Number.isFinite(chapter)&&(skipLen>0||(skipLen<0&&!!blob))){
        const key=`${book}:${chapter}`;
        if(chapterIndex[key]===undefined){chapterIndex[key]=chapterRows.length;chapterRows.push({book,chapter,chapterId:Number(pick(c,['BibleChapterId','Id'],0)),content:discardBodies?null:blob,firstVerseId:first,lastVerseId:last});}
      }
    }
    const verseLocation={};
    for(const [key,ch] of Object.entries(chapters)){
      const parts=key.split(':'),book=Number(parts[0]),chapter=Number(parts[1]);
      const first=Number(ch.firstVerseId),last=Number(ch.lastVerseId),firstNumbered=Number(ch.firstNumberedVerseId||first);
      for(let id=first;id<=last;id++){
        const ri=verseIndex[id],label=ri!==undefined?String(verseRows[ri].label||'').trim():'';
        const verse=Number(label)||Math.max(1,id-firstNumbered+1);
        verseLocation[id]={b:book,c:chapter,v:verse};
      }
    }
    const bookByDocId=new Map();
    for(const r of docRows){const type=Number(pick(r,['Type'],0)),book=Number(pick(r,['ChapterNumber'],0));if(type===2&&book>=1&&book<=66)bookByDocId.set(String(pick(r,['DocumentId','Id','RowId'],'')),book)}
    const crossRefs={},blockRefs={};
    for(const c of citationRows){
      const sourceId=Number(pick(c,['BibleVerseId'],0));
      const block=Number(pick(c,['BlockNumber'],0));
      const first=Number(pick(c,['FirstBibleVerseId'],0)),last=Number(pick(c,['LastBibleVerseId'],first));
      const a=verseLocation[first];if(!a)continue;
      const z=verseLocation[last]||a;
      const item={b:a.b,c:a.c,v:a.v,ec:z.c,e:z.v};
      const key=`${item.b}:${item.c}:${item.v}-${item.ec}:${item.e}`;
      if(block>0){
        // Only the 66 book documents own margin-reference blocks. Study notes,
        // introductions and appendices have their own BlockNumber counters;
        // folding them into the target book made every same-numbered block
        // merge unrelated citations into one ABCD marker.
        const bookNum=bookByDocId.get(String(pick(c,['DocumentId'],'')));
        if(bookNum){
          const blockKey=`${bookNum}:${block}`;
          if(!blockRefs[blockKey])blockRefs[blockKey]=[];
          if(!blockRefs[blockKey].some(x=>`${x.b}:${x.c}:${x.v}-${x.ec}:${x.e}`===key))blockRefs[blockKey].push(item);
        }
      }
      if(sourceId>0){
        const src=verseLocation[sourceId];if(!src)continue;
        const sourceKey=`${src.b}:${src.c}:${src.v}`;
        if(!crossRefs[sourceKey])crossRefs[sourceKey]=[];
        if(!crossRefs[sourceKey].some(x=>`${x.b}:${x.c}:${x.v}-${x.ec}:${x.e}`===key))crossRefs[sourceKey].push(item);
      }
    }
    const docBooks={};
    for(const r of docRows){
      const type=Number(pick(r,['Type'],0)),book=Number(pick(r,['ChapterNumber'],0));
      if(type===2&&book>=1&&book<=66){bookNames[book]=String(pick(r,['Title','Name'],''));const mid=String(pick(r,['MepsDocumentId'],'')||'');if(mid)docBooks[mid]=book}
    }
    bibleData={versionCodes:[...new Set([...hyperlinkById.values()].map(h=>{const m=h.match(/^jwpub:\/\/b\/([A-Za-z0-9]+)\//i);return m?m[1]:''}).filter(Boolean))],verseRows,verseIndex,refs,crossRefs,blockRefs,docBooks,chapters,chapterRows,chapterIndex,bookNames,keyHex:Array.from(ki.key).map(x=>x.toString(16).padStart(2,'0')).join(''),ivHex:Array.from(ki.iv).map(x=>x.toString(16).padStart(2,'0')).join('')};
  }
  citationRows.length=0;hyperlinkRows.length=0;bibleVerseRows.length=0;bibleLinkRows.length=0;
  const metadataByDoc=new Map();
  for(const mr of documentMetadataRows){const did=normId(pick(mr,['DocumentId'],''));if(!metadataByDoc.has(did))metadataByDoc.set(did,[]);metadataByDoc.get(did).push({key:String(pick(mr,['MetadataKey'],'')),value:String(pick(mr,['ValueRich','Value'],''))});}
  const docs=[];
  // Keep several body decodes in flight: the worker pool can then use more than
  // one core for a single large publication instead of one document at a time.
  const decodeWindow=Math.max(2,Math.min(4,(typeof decodePoolLimit==='function'?decodePoolLimit():1)*2));
  let docNext=0;
  const docPending=[];
  const docFailure=(i,e)=>{importReport.failedDocs++;if(importReport.warnings.length<8)importReport.warnings.push(`文档 ${i} 解码失败：${e&&e.message||e}`)};
  const scheduleDocs=async()=>{
    while(docPending.length<decodeWindow&&docNext<docRows.length){
      const i=docNext++;
      if((i&15)===0){abortCheck();if(onCheckpoint)await onCheckpoint()}
      const r=docRows[i],rawContent=r.Content,skipLen=skippedBlobLen(rawContent),blob=skipLen>=0?null:bytes(rawContent);
      const hasBody=skipLen>0||(skipLen<0&&!!blob);
      if(!hasBody){importReport.emptyDocs=(importReport.emptyDocs||0)+1;docPending.push({i,kind:'empty'});continue}
      if(blob&&blob.length>JWPUB_MAX_DOC_BYTES){importReport.failedDocs++;importReport.warnings.push(`文档 ${i} 超过单篇上限`);docPending.push({i,kind:'dropped'});continue}
      try{
        const meta={id:Number(pick(r,['DocumentId','Id','RowId'],i)),mepsId:Number(pick(r,['MepsDocumentId'],0)),title:String(pick(r,['Title','Name'],`章节 ${i+1}`)),titleRich:String(pick(r,['TitleRich'],'')),subtitle:String(pick(r,['Subtitle'],'')),subtitleRich:String(pick(r,['SubtitleRich'],'')),contextTitle:String(pick(r,['ContextTitle'],'')),contextTitleRich:String(pick(r,['ContextTitleRich'],'')),featureTitleRich:String(pick(r,['FeatureTitleRich'],'')),documentClass:Number(pick(r,['Class'],0)),documentType:Number(pick(r,['Type'],0)),sectionNumber:Number(pick(r,['SectionNumber'],0)),chapterNumber:Number(pick(r,['ChapterNumber'],0)),tocTitle:String(pick(r,['TocTitle'],'')),firstPageNumber:Number(pick(r,['FirstPageNumber'],0)),lastPageNumber:Number(pick(r,['LastPageNumber'],0)),metadata:metadataByDoc.get(normId(pick(r,['DocumentId','Id','RowId'],i)))||[]};
        if(isIndexPublication){docPending.push({i,kind:'cipher',meta,cipher:blob});}
        else if(blob){
          const p=decodeContentAny(blob,ki);
          // A cancel may abort the scheduling loop before every promise is
          // awaited; keep those rejections from surfacing as unhandled.
          p.catch(()=>{});
          docPending.push({i,kind:'body',meta,p});
        }else{
          docPending.push({i,kind:'body',meta,p:Promise.resolve({html:'',mode:''})});
        }
      }catch(e){docFailure(i,e);docPending.push({i,kind:'dropped'});}
    }
  };
  for(let i=0;i<docRows.length;i++){
    await scheduleDocs();
    const item=docPending.shift();
    if(!item)break;
    if(item.kind==='cipher')docs.push({...item.meta,cipher:item.cipher});
    else if(item.kind==='body'){
      try{const decoded=await item.p;noteMode(decoded.mode);docs.push({...item.meta,rawHtml:discardBodies?'':decoded.html});}
      catch(e){docFailure(item.i,e);}
    }
    if(item.i%5===0)onProgress(isIndexPublication?`正在整理文档… ${item.i+1}/${docRows.length}`:`正在解密正文… ${item.i+1}/${docRows.length}`);
  }
  if(!docs.length&&!bibleData)throw new Error(`没有成功解密任何正文，也没有识别到圣经经文表。\n已读取 Document ${docRows.length} 条，失败 ${importReport.failedDocs} 条。\n请确认此 PUB 版本是否受支持，并把这条信息反馈。`);
  const attemptedDocs=docRows.length-Number(importReport.emptyDocs||0);
  if(attemptedDocs>0&&importReport.failedDocs/attemptedDocs>JWPUB_MAX_FAIL_RATIO)throw new Error(`正文解码失败过多（${importReport.failedDocs}/${attemptedDocs}），已停止导入以免保存残缺出版物。\n${importReport.warnings.join('\n')}`);
  if(!docs.length&&bibleData)docs.push({id:-1,mepsId:0,title:'圣经经文',html:'<h1>圣经经文</h1><p>此文件包含圣经经文数据。请从其他出版物中的经文链接进入具体章节。</p>'});
  documentMetadataRows.length=0;
  // Non-Bible books never look at the raw Document rows again; release their
  // encrypted content before the TOC and asset passes allocate more. Bible
  // books still need row metadata for navigation, so drop only Content.
  if(!bibleData)docRows.length=0;
  else for(const r of docRows){try{delete r.Content}catch(e){}}
  const datedByDoc=new Map(datedTexts.map(dt=>[String(dt.documentId),dt]));
  const articleDocs=docs.filter(d=>Number(d.documentClass)===40&&!d.datedText).sort((a,b)=>Number(a.id)-Number(b.id));
  const datedRows=datedTexts.filter(dt=>Number(dt.firstDateOffset)>0).sort((a,b)=>Number(a.firstDateOffset)-Number(b.firstDateOffset));
  const watchtowerStudyArticles=articleDocs.map(d=>{const dt=datedByDoc.get(String(d.id));return {docId:d.id,mepsId:Number(d.mepsId||0),title:d.title||'',contextTitle:d.contextTitle||'',contextTitleRich:d.contextTitleRich||'',firstDateOffset:dt?Number(dt.firstDateOffset):null,lastDateOffset:dt?Number(dt.lastDateOffset??dt.firstDateOffset):null}});
  // Study-edition JWPUBs usually point every DatedText row at the table of
  // contents instead of the individual STUDY ARTICLE documents. In that case
  // pair the dated rows with the articles in reading order.
  if(!watchtowerStudyArticles.some(a=>Number(a.firstDateOffset)>0)&&datedRows.length&&articleDocs.length){
    const directlyMatched=datedRows.some(dt=>articleDocs.some(d=>String(d.id)===String(dt.documentId)));
    if(!directlyMatched){const n=Math.min(datedRows.length,articleDocs.length);for(let i=0;i<n;i++){watchtowerStudyArticles[i].firstDateOffset=Number(datedRows[i].firstDateOffset);watchtowerStudyArticles[i].lastDateOffset=Number(datedRows[i].lastDateOffset??datedRows[i].firstDateOffset)}}
  }
  if(watchtowerStudyArticles.length)pub.watchtowerStudyArticles=watchtowerStudyArticles;
  const meetingWeeks=docs.filter(d=>Number(d.documentClass)===106&&!d.datedText).map(d=>{const dt=datedByDoc.get(String(d.id));return dt?{docId:d.id,title:d.title||'',firstDateOffset:Number(dt.firstDateOffset),lastDateOffset:Number(dt.lastDateOffset)}:null}).filter(Boolean);
  if(meetingWeeks.length)pub.meetingWeeks=meetingWeeks;
  onProgress('正在整理目录和图片…');
  // Prefer the publication's own "jwpub" view. Study Bibles also contain an
  // "alldocs" view; merging both duplicates every book and branch.
  const publicationViews=await dbRowsAsync(db,'PublicationView');
  const jwView=publicationViews.find(v=>String(pick(v,['Symbol'],'')).toLowerCase()==='jwpub');
  const chosenViewId=jwView?Number(pick(jwView,['PublicationViewId'],0)):0;
  const allViewRows=await dbRowsAsync(db,'PublicationViewItem');
  const rawViewRows=chosenViewId?allViewRows.filter(r=>Number(pick(r,['PublicationViewId'],0))===chosenViewId):allViewRows;
  // The real schema links a TOC item to its document in
  // PublicationViewItemDocument (and mirrors it in DefaultDocumentId);
  // PublicationViewItem has no DocumentId column. Reading the wrong column made
  // every TOC node a group and flattened the table of contents.
  const viewDocRows=await dbRowsAsync(db,'PublicationViewItemDocument');
  const viewDocMap=new Map();
  for(const r of viewDocRows){
    const vid=normId(pick(r,['PublicationViewItemId','Id'],''));
    if(!vid||viewDocMap.has(vid))continue;
    const did=Number(pick(r,['DocumentId'],-1));
    if(Number.isFinite(did)&&did>=0)viewDocMap.set(vid,did);
  }
  databaseInfo.publicationViews=publicationViews.map(v=>({id:Number(pick(v,['PublicationViewId'],0)),name:String(pick(v,['Name'],'')),symbol:String(pick(v,['Symbol'],''))}));
  databaseInfo.chosenView=chosenViewId||null;
  databaseInfo.viewItems=rawViewRows.length;
  databaseInfo.viewItemDocuments=viewDocRows.length;
  const viewRows=rawViewRows.map((r,i)=>({...r,__rowOrder:i,__sortOrder:sortOrder(r,i)}))
    .sort((a,b)=>a.__sortOrder-b.__sortOrder||a.__rowOrder-b.__rowOrder);
  const docMap=new Map(docs.map(d=>[normId(d.id),d]));
  const nodes=viewRows.map((r,i)=>{
    const id=normId(pick(r,['PublicationViewItemId','Id','ViewItemId'],i));
    const mapped=viewDocMap.get(id);
    let docId=mapped!==undefined?mapped:Number(pick(r,['DefaultDocumentId'],-1));
    if(!Number.isFinite(docId)||docId<0)docId=Number(pick(r,['DocumentId','DocumentIdRef'],-1));
    return {
      id,
      parent:normId(pick(r,['ParentPublicationViewItemId','ParentId'],-1)),
      docId:Number.isFinite(docId)?docId:-1,
      title:String(pick(r,['TocTitle','Title','Name','DisplayTitle'],'')),
      titleRich:String(pick(r,['TocTitleRich','TitleRich'],'')),
      order:Number(r.__sortOrder??i),
      children:[]
    };
  });
  const nodeMap=new Map(nodes.map(n=>[n.id,n])), roots=[];
  nodes.forEach(n=>{const parent=nodeMap.get(n.parent);if(parent&&parent!==n)parent.children.push(n);else roots.push(n)});
  const visited=new Set(),toc=[];
  function walk(n,depth=0){
    if(visited.has(n.id))return;
    visited.add(n.id);
    const d=n.docId>=0?docMap.get(normId(n.docId)):null;
    if(d)toc.push({nodeId:n.id,parentId:n.parent,docId:d.id,title:n.title||d.title,depth,group:false});
    else if(n.title)toc.push({nodeId:n.id,parentId:n.parent,docId:null,title:n.title,depth,group:true,tab:n.parent==='-1'});
    n.children.forEach(c=>walk(c,depth+1));
  }
  roots.forEach(n=>walk(n));
  const used=new Set(toc.filter(x=>x.docId!==null).map(x=>normId(x.docId)));
  // Bible publications use BibleChapter/BibleVerse for the actual text; the
  // remaining documents are study notes and appendices, not additional TOC
  // roots. Auto-adding them produces hundreds of flat entries.
  if(!bibleData)docs.forEach(d=>{if(!used.has(normId(d.id)))toc.push({nodeId:'auto_'+d.id,parentId:'-1',docId:d.id,title:d.title,depth:0,group:false,auto:true})});
  // Bible navigation: the publication's own view tree groups the 66 books and
  // the intro/search/appendix documents. Store that structure in metadata so the
  // Bible page does not have to guess from titles.
  let bibleStructure=null,bookChapters=null;
  if(bibleData&&Array.isArray(bibleData.verseRows)&&bibleData.verseRows.length){
    const cleanT=s=>String(s||'').replace(/[\u200b-\u200d\ufeff]/g,'').trim();
    const top=nodes.filter(n=>n.parent==='-1');
    const pickTop=pred=>top.filter(n=>pred(cleanT(n.title))).sort((a,b)=>Number(a.id)-Number(b.id))[0];
    const rowDocMap=new Map(docRows.map(r=>[normId(pick(r,['DocumentId','Id','RowId'],'')),r]));
    const docOf=n=>{const d=n&&n.docId>=0?rowDocMap.get(normId(n.docId)):null;return d||null};
    const allNodes=[];const collect=n=>{allNodes.push(n);(n.children||[]).forEach(collect)};top.forEach(collect);
    const introByBook=new Map(),outlineByBook=new Map();
    for(const d of docs){
      const bn=Number(d.chapterNumber||0);if(bn<1||bn>66)continue;
      if(Number(d.documentClass)===113&&!introByBook.has(bn))introByBook.set(bn,Number(d.id));
      if(Number(d.documentClass)===115&&!outlineByBook.has(bn))outlineByBook.set(bn,Number(d.id));
    }
    // In the jwpub view each book is represented by its text document directly
    // (Document.Type = 2). The document tree also contains more detailed
    // all-documents views, so do not assume the books are one level below top.
    const bookGroups=allNodes.filter(n=>{const d=docOf(n);return d&&Number(pick(d,['Type'],0))===2&&Number(pick(d,['ChapterNumber'],0))>=1&&Number(pick(d,['ChapterNumber'],0))<=66});
    const docsFromNode=n=>n?n.children.map(c=>({title:cleanT(c.title),docId:Number(c.docId)})).filter(x=>Number.isFinite(x.docId)&&x.docId>=0):[];
    const books=bookGroups.map(n=>{
      const d=docOf(n),num=Number(d&&pick(d,['ChapterNumber'],0)||0);
      return {num,name:cleanT(n.title),introDocId:introByBook.get(num)||null,outlineDocId:outlineByBook.get(num)||null,textDocId:Number(n.docId)>=0?Number(n.docId):null};
    }).sort((a,b)=>a.num-b.num);
    bookChapters={};
    for(const c of bibleChapterRows){const b=Number(pick(c,['BookNumber'],0)),ch=Number(pick(c,['ChapterNumber'],0));if(b>=1&&b<=66&&ch>0)bookChapters[b]=Math.max(bookChapters[b]||0,ch)}
    const introNode=pickTop(t=>/^(简介|introduction|introducción|introdução|紹介|소개)/i.test(t));
    const searchNode=pickTop(t=>/^(检索|index|índice|索引|색인)/i.test(t));
    const appendixNode=l=>pickTop(t=>new RegExp('^(附录|appendix|apéndice|付録|부록)\\s*'+l,'i').test(t));
    bibleStructure={books,intro:docsFromNode(introNode),search:docsFromNode(searchNode),appendixA:docsFromNode(appendixNode('A')),appendixB:docsFromNode(appendixNode('B')),appendixC:docsFromNode(appendixNode('C')),tabs:top.map(n=>({title:cleanT(n.title),docId:Number.isFinite(Number(n.docId))&&Number(n.docId)>=0?Number(n.docId):null})).filter(x=>x.title)};
  }
  pub.bibleStructure=bibleStructure;pub.bookChapters=bookChapters;
  docRows.length=0;bibleVerseRows.length=0;bibleChapterRows.length=0;

  // Daily-text publications can store each date in DatedText rather than
  // Document.Content. Meeting workbooks and Watchtower issues also have
  // DatedText rows, but those are week/article ranges and must not become
  // daily-text documents.
  if(isDailyTextPublication(pub)){
    const datedDocs=[],datedMonths=new Map();
    for(const dt of datedTexts){
      const dateKey=dailyDateKey(dt.firstDateOffset,pub.year);
      const title=dailyDateLabel(dateKey)||`每日经文 ${dt.firstDateOffset+1}`;
      const d={id:`dated-${dt.id}`,mepsId:0,title,html:dt.html,datedText:true,dateOffset:dt.firstDateOffset,lastDateOffset:dt.lastDateOffset,datedTextId:dt.id,dateKey,documentId:dt.documentId};
      datedDocs.push(d);docs.push(d);
      if(dateKey){
        const month=Math.floor(dateKey/100);
        if(!datedMonths.has(month))datedMonths.set(month,{first:d,documentId:dt.documentId});
      }
    }
    // Daily-text JWPUBs have one document per month and one DatedText row per
    // day. Adding every day to the TOC produced hundreds of identical entries;
    // expose months only, pointing at the month document when it exists.
    const tocDocIds=new Set(toc.filter(x=>x.docId!==null&&x.docId!==undefined).map(x=>normId(x.docId)));
    for(const [month,info] of [...datedMonths.entries()].sort((a,b)=>a[0]-b[0])){
      const monthDoc=(info.documentId&&docs.find(d=>!d.datedText&&String(d.id)===String(info.documentId)))||null;
      if(monthDoc&&tocDocIds.has(normId(monthDoc.id)))continue;
      const docId=monthDoc?monthDoc.id:info.first.id;
      toc.push({nodeId:`dated-month-${month}`,parentId:'-1',docId,title:dailyMonthLabel(info.first.dateKey),depth:0,group:false,datedMonth:true});
      tocDocIds.add(normId(docId));
    }
  }
  db.close();
  const assets=[];
  let assetIndex=0;
  if(!skipAssets||isIndexPublication)
  for(const entry of archive.innerEntries){
    abortCheck();
    if(onCheckpoint&&(++assetIndex&15)===0)await onCheckpoint();
    if(entry.dir||entry===dbEntry)continue;
    const name=entry.name;
    const lower=name.toLowerCase();
    if(/\.(jpg|jpeg|png|gif|webp|svg|pdf|woff2?|ttf|otf)$/i.test(lower)){
      try{const blob=await archive.readBlob(entry);if(Number(blob.size||0)>JWPUB_MAX_ASSET_BYTES)throw new Error('资源过大');assets.push({name,blob})}catch(e){logDiag('warn','读取 PUB 资源失败',{name,message:e&&e.message||String(e)})}
    }
  }
  importReport.totalDocs=totalDocRows;
  importReport.totalAssets=assets.length;
  importReport.ms=Date.now()-importReport.startedAt;
  importReport.dbBytes=dbEntryBytes;
  importReport.dbAllocatedBytes=allocatedDbBytes;
  if(memProbe){try{importReport.memory=memProbe.stop()}catch(e){}}
  logDiag('info','导入内存',{
    id:idFor(pub),mode:importReport.streamDb?'stream':'sqljs',
    dbBytes:dbEntryBytes,allocated:allocatedDbBytes,
    peak:importReport.memory&&importReport.memory.peak||0,
    heapLimit:importReport.memory&&importReport.memory.limit||0,
    ms:importReport.memory&&importReport.memory.ms||0
  });
  if(importReport.failedDocs||importReport.failedExtracts||importReport.failedDated||importReport.failedCommentary){
    logDiag('warn','PUB 部分内容解码失败',{id:idFor(pub),failedDocs:importReport.failedDocs,failedExtracts:importReport.failedExtracts,failedDated:importReport.failedDated,failedCommentary:importReport.failedCommentary,modes:importReport.decodeModes,warnings:importReport.warnings});
  }else{
    logDiag('info','PUB 解析完成',{id:idFor(pub),docs:docs.length,assets:assets.length,ms:importReport.ms,modes:importReport.decodeModes});
  }
  abortCheck();
  pub.bibleData=bibleData;pub.databaseInfo=databaseInfo;pub.categoryPath=classifyPublication(pub);
  const result={...pub,id:idFor(pub),gen:importGen,manifestName:manifest.name||file.name,originalFilename:file.name,commentaries,datedTexts,docs:docs.map(d=>{const {rawHtml,...meta}=d;return {...meta,html:rawHtml??d.html??''}}),toc,assets,bibleData,extracts,databaseInfo,importReport,importedAt:importGen,lastDocId:docs[0]?docs[0].id:0,isIndex:isIndexPublication,verseIndex,extractIndex,contentKey:isIndexPublication?contentKey:null,verseIndexCount:verseIndex?Object.keys(verseIndex).length:0,extractCount:extractIndex?Object.keys(extractIndex).length:0,extractBytes,extractPacks};
  if(captureSource){
    const sourceFile=file instanceof Blob?file:null;
    const sourceBytes=file instanceof Uint8Array?file:(file instanceof ArrayBuffer?new Uint8Array(file):null);
    Object.defineProperty(result,'source',{value:{
      name:(file&&file.name)||'publication.jwpub',
      size:Number((file&&file.size)||(file&&file.length)||0),
      file:sourceFile,
      bytes:sourceBytes,
      importedAt:Date.now()
    },enumerable:false,configurable:true});
  }
  return result;
}
