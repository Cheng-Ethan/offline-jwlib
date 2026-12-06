// Book metadata touch, orphan cleanup, deletion and generation purge.
async function touchedBookMeta(book,patch){
  if(!book||book.id===undefined)return;
  const meta=await getBookMeta(book.id);
  if(!meta)return;
  Object.assign(meta,patch||{});Object.assign(book,patch||{});
  await saveBookMeta(meta);
}
// Remove document/asset generations no longer referenced by the current book,
// plus records left behind by deleted books or failed imports. Runs after an
// import and from the More → settings repair button.
async function cleanupOrphanedData(){
  await ensureDatabase();
  const metas=await reqP(tx('bookMeta').getAll());
  const map=new Map(metas.map(m=>[String(m.id),m]));
  try{const legacy=await reqP(tx('books').getAll());for(const b of legacy)if(!map.has(String(b.id)))map.set(String(b.id),b)}catch(e){}
  const ids=new Set(map.keys());
  const genOf=id=>String((map.get(id)&&map.get(id).gen)??'');
  let removed=0;
  const cleanStore=name=>new Promise((res,rej)=>{
    const t=idb.transaction(name,'readwrite');
    const req=t.objectStore(name).openCursor();
    req.onsuccess=e=>{
      const c=e.target.result;if(!c)return;
      const rec=c.value||{},id=String(rec.bookId||'');
      const keep=ids.has(id)&&String(rec.gen??'')===genOf(id);
      if(!keep){t.objectStore(name).delete(c.primaryKey);removed++}
      c.continue();
    };
    t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('清理旧数据事务被中止'));
  });
  await cleanStore('bookDocs');
  await cleanStore('bookAssets');
  await new Promise((res,rej)=>{
    const t=idb.transaction('bookAux','readwrite');
    const req=t.objectStore('bookAux').openCursor();
    req.onsuccess=e=>{const c=e.target.result;if(!c)return;if(!ids.has(String((c.value||{}).id||''))){t.objectStore('bookAux').delete(c.primaryKey);removed++}c.continue()};
    t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('清理辅助数据事务被中止'));
  });
  try{
    const db=await openSourceDB();
    const keys=await reqP(db.transaction('sources','readonly').objectStore('sources').getAllKeys());
    await new Promise((res,rej)=>{
      const t=db.transaction('sources','readwrite');
      for(const id of keys)if(!ids.has(String(id))){t.objectStore('sources').delete(id);removed++}
      t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('清理原始包事务被中止'));
    });
  }catch(e){logDiag('warn','清理原始包库失败',{message:e&&e.message||String(e)})}
  try{if(typeof clearSqliteTempStorage==='function')await clearSqliteTempStorage()}catch(e){}
  // Keep the currently open book and Bible source databases warm. Closing them
  // after every import made the next scripture link re-open and decompress the
  // whole Bible package (several seconds on a low-memory tablet).
  if(removed){bookLoadCache.clear();try{closeSourceDbs()}catch(e){}}
  return removed;
}
function deleteBookData(bookId){
  bookLoadCache.delete(String(bookId));
  if(allBooksCache)allBooksCache=allBooksCache.filter(b=>String(b&&b.id)!==String(bookId));
  return new Promise((res,rej)=>{
    const t=idb.transaction(['bookDocs','bookAssets'],'readwrite');
    const del=name=>{const idx=t.objectStore(name).index('byBook');const r=idx.openKeyCursor(IDBKeyRange.only(bookId));r.onsuccess=e=>{const c=e.target.result;if(c){t.objectStore(name).delete(c.primaryKey);c.continue();}};};
    del('bookDocs');del('bookAssets');
    t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('删除事务被中止'));
  });
}
// Remove a publication that failed to import completely (books, metadata and
// split stores) so a locked library never keeps a body without its package.
async function deleteBookRecord(bookId){
  try{await deleteBookData(bookId)}catch(e){}
  await new Promise((res,rej)=>{
    const t=idb.transaction(['books','bookMeta','bookAux'],'readwrite');
    t.objectStore('books').delete(bookId);t.objectStore('bookMeta').delete(bookId);t.objectStore('bookAux').delete(bookId);
    t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('删除事务被中止'));
  });
  bookLoadCache.delete(String(bookId));
  if(allBooksCache)allBooksCache=allBooksCache.filter(b=>String(b&&b.id)!==String(bookId));
}
// Re-importing a publication creates a new generation. Remove older document
// and asset generations only after the new transaction has committed.
function purgeOldGenerations(bookId,keepGen){
  return new Promise((res,rej)=>{
    const t=idb.transaction(['bookDocs','bookAssets'],'readwrite');
    const purge=name=>{const idx=t.objectStore(name).index('byBook');const r=idx.openCursor(IDBKeyRange.only(bookId));r.onsuccess=e=>{const c=e.target.result;if(c){if(c.value&&c.value.gen!==keepGen)t.objectStore(name).delete(c.primaryKey);c.continue();}};};
    purge('bookDocs');purge('bookAssets');
    t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('清理旧版本事务被中止'));
  });
}
