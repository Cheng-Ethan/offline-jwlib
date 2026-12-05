// On-demand Bible chapter HTML cache. Kept separate from the chapter split
// store so the cache can be versioned and cleared without touching books.
const BIBLE_HTML_PREFIX='bible-html/';
const BIBLE_HTML_CACHE_VERSION=2;
function bibleHtmlCacheName(book,chapter){return `${BIBLE_HTML_PREFIX}${Number(book)}:${Number(chapter)}`}
function isBibleHtmlCacheAsset(name){return String(name||'').startsWith(BIBLE_HTML_PREFIX)}
async function getCachedBibleHtml(bookId,gen,book,chapter){
  try{
    const rec=await getBookAsset(bookId,gen,bibleHtmlCacheName(book,chapter));
    if(!rec||!rec.blob)return '';
    if(rec.encrypted){
      if(!vaultKey)return '';
      try{
        const bytes=await decryptVaultBytes(new Uint8Array(await rec.blob.arrayBuffer()),`bibleHtml:${bookId}:${gen}:${book}:${chapter}`);
        return new TextDecoder().decode(bytes);
      }catch(e){return ''}
    }
    if(lockEnabled())return '';
    return typeof rec.blob.text==='function'?await rec.blob.text():new TextDecoder().decode(await rec.blob.arrayBuffer());
  }catch(e){}
  return '';
}
async function putCachedBibleHtml(bookId,gen,book,chapter,html){
  if(!html)return;
  const name=bibleHtmlCacheName(book,chapter);
  if(lockEnabled()){
    if(!vaultKey)return;
    try{
      const cipher=await encryptVaultBytes(new TextEncoder().encode(html),`bibleHtml:${bookId}:${gen}:${book}:${chapter}`);
      await putBookAssetRaw(bookId,gen,name,new Blob([cipher]),{encrypted:true});
    }catch(e){}
    return;
  }
  try{await putBookAssetRaw(bookId,gen,name,new Blob([html],{type:'text/html'}))}catch(e){}
}
async function clearBibleCacheForBook(bookId){
  let removed=0;
  try{
    await new Promise((res,rej)=>{
      const t=idb.transaction('bookAssets','readwrite');
      const req=t.objectStore('bookAssets').index('byBook').openCursor(IDBKeyRange.only(bookId));
      req.onsuccess=e=>{const c=e.target.result;if(!c){res();return}const n=String(c.value&&c.value.name||'');if(n.startsWith(BIBLE_HTML_PREFIX)||n.startsWith('bible/chapter/')){t.objectStore('bookAssets').delete(c.primaryKey);removed++}c.continue()};
      req.onerror=()=>rej(req.error);
      t.onabort=()=>rej(t.error||new Error('清理章节缓存事务被中止'));
    });
  }catch(e){}
  try{bookLoadCache.delete(String(bookId))}catch(e){}
  return removed;
}
async function ensureBibleHtmlCacheVersion(){
  let rec=null;try{rec=await reqP(tx('system').get('bibleHtmlCacheSchema'))}catch(e){}
  if(rec&&Number(rec.version)===BIBLE_HTML_CACHE_VERSION)return 0;
  let removed=0;
  try{
    await new Promise((res,rej)=>{
      const t=idb.transaction('bookAssets','readwrite');
      const req=t.objectStore('bookAssets').openCursor();
      req.onsuccess=e=>{const c=e.target.result;if(!c){res();return}if(isBibleHtmlCacheAsset(c.value&&c.value.name)){t.objectStore('bookAssets').delete(c.primaryKey);removed++}c.continue()};
      req.onerror=()=>rej(req.error);
      t.onabort=()=>rej(t.error||new Error('清理旧章节缓存事务被中止'));
    });
  }catch(e){logDiag('warn','清理旧版章节缓存失败',{message:e&&e.message||String(e)})}
  try{await reqP(tx('system','readwrite').put({id:'bibleHtmlCacheSchema',version:BIBLE_HTML_CACHE_VERSION,at:Date.now(),removed}))}catch(e){}
  if(removed)logDiag('info','已清理旧版圣经章节缓存',{removed});
  return removed;
}
