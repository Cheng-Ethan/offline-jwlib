// Export onto an official backup base: resolve locations, ensure note rows and
// write the updated userData.db back into the archive.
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
    const blob=await jwlBuildArchive(archive,manifest,dbBytes);
    return {blob,report,manifest};
  }finally{try{db.close()}catch(e){}}
}
