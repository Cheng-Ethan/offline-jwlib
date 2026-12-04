// Lazy v2→v3 book migration, stable IDs and canonical note anchors.
// Migrate v2 records lazily and once. Each book is moved in its own transaction;
// the legacy `books` record is replaced by a lightweight metadata mirror, so a
// failure leaves the original record intact.
let migrationPromise=null;
function ensureMigrated(){if(!migrationPromise)migrationPromise=migrateLegacyBooks().then(()=>ensureStableIds()).then(()=>ensureCanonicalAnchors()).catch(e=>{migrationPromise=null;throw e});return migrationPromise}
async function migrateLegacyBooks(){
  let flag=null;try{flag=await reqP(tx('system').get('migratedV3'))}catch(e){}
  if(flag&&flag.done)return;
  let keys=[];try{keys=await reqP(tx('books').getAllKeys())}catch(e){keys=[]}
  if(keys.length)say(t('正在升级本地数据'),`正在把 ${keys.length} 份已导入出版物拆分为更省内存的存储结构，请勿关闭页面…`);
  const failed=[];
  for(const key of keys){
    let rec=null;try{rec=await reqP(tx('books').get(key))}catch(e){failed.push({id:key,error:String(e&&e.message||e)});continue}
    if(!rec)continue;
    const id=rec.id===undefined?key:rec.id;
    const heavy=Array.isArray(rec.docs)||Array.isArray(rec.assets)||!!rec.rawDatabase||!!rec.bibleData||Array.isArray(rec.extracts)||Array.isArray(rec.commentaries)||Array.isArray(rec.datedTexts);
    try{
      if(heavy){await persistBook({...rec,id});}
      else{const meta=await getBookMeta(id);if(!meta)await saveBookMeta({...rec,id,gen:rec.gen||Date.now(),docCount:Number(rec.docCount||0)});}
    }catch(e){failed.push({id,error:String(e&&e.message||e)});console.warn('升级出版物失败',id,e);}
  }
  await reqP(tx('system','readwrite').put({id:'migratedV3',done:true,at:Date.now(),failed}));
  if(keys.length){
    if(failed.length)say(t('部分数据未升级'),`有 ${failed.length} 份出版物未能拆分存储，仍保留旧格式并可继续打开；其余 ${keys.length-failed.length} 份已完成。\n\n${failed.slice(0,5).map(f=>f.id+'：'+f.error).join('\n')}`);
    else try{$('modal').style.display='none'}catch(e){}
  }
}
// One-time migration from the old lang_symbol_year_issue key to the stable
// lang_keySymbol_issue key. Only records whose id still matches the old
// formula are touched, so custom/legacy test records keep their ids.
async function ensureStableIds(){
  let flag=null;try{flag=await reqP(tx('system').get('migratedStableIds'))}catch(e){}
  if(flag&&flag.done)return;
  const metas=[];
  try{for(const m of await reqP(tx('bookMeta').getAll()))metas.push(m)}catch(e){}
  try{
    const seen=new Set(metas.map(m=>String(m.id)));
    for(const b of await reqP(tx('books').getAll()))if(!seen.has(String(b.id))){metas.push(b);seen.add(String(b.id))}
  }catch(e){}
  const targets=new Set(metas.map(m=>String(m.id)));
  // If several old editions collapse to the same stable id, keep the newest
  // one and merge older notes into it instead of accidentally keeping an old
  // year because of key ordering.
  metas.sort((a,b)=>{
    const aNew=String(a.id)===idFor(a),bNew=String(b.id)===idFor(b);
    if(aNew!==bNew)return aNew?-1:1;
    const ay=Number(a.year||0),by=Number(b.year||0);
    if(ay!==by)return by-ay;
    return Number(b.importedAt||b.gen||0)-Number(a.importedAt||a.gen||0);
  });
  let notes=[],highlights=[],marks=[],history=[];
  try{notes=await getAllUser('notes')}catch(e){}
  try{highlights=await getAllUser('highlights')}catch(e){}
  try{marks=await getAllUser('bookmarks')}catch(e){}
  try{history=await getAllUser('history')}catch(e){}
  const remapId=(id,oldId,newId)=>{const s=String(id);if(s.startsWith('answer:'+oldId+':'))return 'answer:'+newId+s.slice(('answer:'+oldId).length);if(s.startsWith(oldId+':'))return newId+s.slice(oldId.length);return s};
  let migrated=0;const failed=[];
  for(const meta of metas){
    if(!shouldMigrateId(meta))continue;
    // Leave unsplit legacy records alone; they are still readable through the
    // legacy loadBook path. Splitting them first would risk losing data.
    if(Array.isArray(meta.docs)||Array.isArray(meta.assets)||meta.rawDatabase){
      failed.push({id:String(meta.id),error:'旧格式尚未拆分，已跳过 ID 迁移'});continue;
    }
    const oldId=String(meta.id),newId=idFor(meta);
    try{
      const targetExists=targets.has(newId);
      const docs=await reqP(tx('bookDocs').index('byBook').getAll(oldId));
      const assets=await reqP(tx('bookAssets').index('byBook').getAll(oldId));
      let aux=null;try{aux=await reqP(tx('bookAux').get(oldId))}catch(e){}
      // getAllUser() returns decrypted records; seal them again before the
      // synchronous ID migration transaction writes them back, so a locked
      // library never gets plaintext notes from a migration.
      const noteIdMap=new Map(),noteWrites=[],hlWrites=[],markWrites=[],histWrites=[];
      for(const n of notes){
        if(String(n.bookId)!==oldId)continue;
        const nid=remapId(n.id,oldId,newId);
        if(nid!==String(n.id))noteIdMap.set(String(n.id),nid);
        noteWrites.push({del:n.id,rec:await sealUserRecord('notes',{...n,id:nid,bookId:newId})});
      }
      for(const h of highlights){
        if(String(h.bookId)!==oldId)continue;
        const patch={...h,bookId:newId};
        if(patch.noteId&&noteIdMap.has(String(patch.noteId)))patch.noteId=noteIdMap.get(String(patch.noteId));
        hlWrites.push(await sealUserRecord('highlights',patch));
      }
      for(const m of marks){
        if(String(m.bookId)!==oldId)continue;
        const mid=remapId(m.id,oldId,newId);
        markWrites.push({del:mid!==String(m.id)?m.id:null,rec:await sealUserRecord('bookmarks',{...m,id:mid,bookId:newId})});
      }
      for(const h of history){
        if(String(h.bookId)!==oldId)continue;
        const hid=remapId(h.id,oldId,newId);
        histWrites.push({del:hid!==String(h.id)?h.id:null,rec:await sealUserRecord('history',{...h,id:hid,bookId:newId})});
      }
      const stores=['books','bookMeta','bookDocs','bookAssets','bookAux','notes','highlights','bookmarks','history'];
      const t=idb.transaction(stores,'readwrite');
      if(!targetExists){
        const moved={...meta,id:newId};
        t.objectStore('bookMeta').put(moved);t.objectStore('books').put(moved);
      }
      t.objectStore('bookMeta').delete(oldId);t.objectStore('books').delete(oldId);
      for(const d of docs){
        if(d.key!==undefined)t.objectStore('bookDocs').delete(d.key);
        if(!targetExists){
          const gen=d.gen!==undefined?d.gen:(meta.gen||'');
          t.objectStore('bookDocs').put({...d,key:`${newId}:${gen}:${d.docId}`,bookId:newId});
        }
      }
      for(const a of assets){
        if(a.key!==undefined)t.objectStore('bookAssets').delete(a.key);
        if(!targetExists){
          const gen=a.gen!==undefined?a.gen:(meta.gen||'');
          t.objectStore('bookAssets').put({...a,key:`${newId}:${gen}:${a.name}`,bookId:newId});
        }
      }
      if(aux){
        if(!targetExists)t.objectStore('bookAux').put({...aux,id:newId});
        t.objectStore('bookAux').delete(oldId);
      }
      for(const w of noteWrites){if(w.del!==null&&w.del!==undefined&&String(w.del)!==String(w.rec.id))t.objectStore('notes').delete(w.del);t.objectStore('notes').put(w.rec)}
      for(const rec of hlWrites)t.objectStore('highlights').put(rec);
      for(const w of markWrites){if(w.del!==null&&w.del!==undefined)t.objectStore('bookmarks').delete(w.del);t.objectStore('bookmarks').put(w.rec)}
      for(const w of histWrites){if(w.del!==null&&w.del!==undefined)t.objectStore('history').delete(w.del);t.objectStore('history').put(w.rec)}
      await new Promise((res,rej)=>{t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('稳定 ID 迁移事务被中止'))});
      targets.delete(oldId);targets.add(newId);migrated++;
    }catch(e){failed.push({id:oldId,error:String(e&&e.message||e)});console.warn('稳定 ID 迁移失败',oldId,e)}
  }
  try{await reqP(tx('system','readwrite').put({id:'migratedStableIds',done:true,at:Date.now(),migrated,failed}))}catch(e){}
  if(migrated||failed.length)logDiag(failed.length?'warn':'info','出版物 ID 已稳定化',{migrated,failed});
}
// Give existing notes/highlights a language-neutral anchor so the same
// paragraph can be found in a sibling-language edition.
async function ensureCanonicalAnchors(){
  let flag=null;try{flag=await reqP(tx('system').get('canonicalAnchorsV1'))}catch(e){}
  if(flag&&flag.done)return;
  let metas=[];try{metas=await reqP(tx('bookMeta').getAll())}catch(e){}
  const metaMap=new Map(metas.map(m=>[String(m.id),m]));
  let notes=[],highlights=[];try{notes=await getAllUser('notes')}catch(e){}try{highlights=await getAllUser('highlights')}catch(e){}
  const docCache=new Map();
  const docFor=async(bookId,docId)=>{
    const key=String(bookId)+':'+String(docId);
    if(docCache.has(key))return docCache.get(key);
    let d=null;try{d=await getBookDoc(bookId,docId)}catch(e){}
    docCache.set(key,d);return d;
  };
  const highlightByNote=new Map();for(const h of highlights)if(h.noteId)highlightByNote.set(String(h.noteId),h);
  let changed=0;
  for(const h of highlights){
    const meta=metaMap.get(String(h.bookId));if(!meta)continue;
    let dirty=false;
    if(!h.seriesKey){h.seriesKey=seriesKeyFor(meta);dirty=true}
    if(!h.mepsDocId&&h.docId!==undefined){const d=await docFor(h.bookId,h.docId);if(d&&d.mepsId){h.mepsDocId=String(d.mepsId);dirty=true}}
    if(dirty){try{await saveOne('highlights',h);changed++}catch(e){}}
  }
  for(const n of notes){
    const meta=metaMap.get(String(n.bookId));if(!meta)continue;
    let dirty=false;
    if(!n.seriesKey){n.seriesKey=seriesKeyFor(meta);dirty=true}
    if(!n.mepsDocId&&n.docId!==undefined){const d=await docFor(n.bookId,n.docId);if(d&&d.mepsId){n.mepsDocId=String(d.mepsId);dirty=true}}
    const h=highlightByNote.get(String(n.id))||(n.highlightId?highlights.find(x=>String(x.id)===String(n.highlightId)):null);
    if(!n.pid&&h&&h.pid){n.pid=String(h.pid);dirty=true}
    if(dirty){try{await saveOne('notes',n);changed++}catch(e){}}
  }
  try{await reqP(tx('system','readwrite').put({id:'canonicalAnchorsV1',done:true,at:Date.now(),changed}))}catch(e){}
  if(changed)logDiag('info','笔记/划线已补充跨语言定位',{changed});
}
async function countStore(name){try{return await reqP(tx(name).count())}catch(e){return -1}}
async function cleanOldGenerations(){
  const metas=await allBooks();let cleaned=0;
  for(const m of metas){if(!m.gen)continue;try{await purgeOldGenerations(m.id,m.gen);cleaned++}catch(e){logDiag('error','清理旧版本失败：'+m.id,e&&e.message)}}
  try{if(typeof clearSqliteTempStorage==='function')await clearSqliteTempStorage()}catch(e){}
  return cleaned;
}
function registerLanguagePack(code,meta,messages,persist=true){
  if(!code||!messages||typeof messages!=='object')return false;
  code=String(code).toLowerCase();if(!/^[a-z]{2,8}$/.test(code))return false;
  UI_LANGS[code]={name:(meta&&meta.name)||code,locale:(meta&&meta.locale)||code,button:(meta&&meta.button)||code.slice(0,2).toUpperCase()};
  I18N[code]=Object.assign({},I18N[code]||{},messages);
  if(persist){try{const saved=JSON.parse(localStorage.getItem('offlineLibraryLanguagePacks')||'{}');saved[code]={meta:{name:UI_LANGS[code].name,locale:UI_LANGS[code].locale,button:UI_LANGS[code].button},messages};localStorage.setItem('offlineLibraryLanguagePacks',JSON.stringify(saved))}catch(e){}}
  return true;
}
