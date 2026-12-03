// Reading an official .jwlibrary package and importing its notes, tags and
// highlights without touching unrelated rows.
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
